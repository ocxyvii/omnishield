import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const defaultTargets = ['chrome', 'edge', 'firefox'];
const allowedPermissions = [
  'alarms',
  'declarativeNetRequest',
  'declarativeNetRequestFeedback',
  'storage',
  'tabs',
];
const forbiddenPermissions = [
  'webRequest',
  'webRequestBlocking',
  'scripting',
  'cookies',
  'history',
  'bookmarks',
  'downloads',
  'identity',
  'management',
  'nativeMessaging',
  'clipboardRead',
  'clipboardWrite',
  'geolocation',
  'notifications',
];
const requiredPages = ['popup.html', 'dashboard.html', 'options.html', 'onboarding.html'];

function parseArgs(): string[] {
  const args = process.argv.slice(2);
  if (args.length === 0) return defaultTargets;
  const value = args.join(' ');
  return value
    .split(/[,\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

async function hashDirectory(directory: string): Promise<string> {
  const hash = createHash('sha256');
  const entries: string[] = [];
  async function visit(current: string, relative: string): Promise<void> {
    const items = (await readdir(current, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const item of items) {
      // Chromium writes unpacked-extension metadata into the loaded folder.
      // It is not part of the source build and must not affect build hashes.
      if (item.name === '_metadata' && relative === '') continue;
      const full = path.join(current, item.name);
      const rel = path.join(relative, item.name);
      if (item.isDirectory()) {
        await visit(full, rel);
      } else {
        entries.push(rel.replaceAll(path.sep, '/'));
      }
    }
  }
  await visit(directory, '');
  for (const entry of entries) {
    hash.update(entry);
    hash.update('\0');
    hash.update(await readFile(path.join(directory, entry)));
    hash.update('\0');
  }
  return hash.digest('hex');
}

async function exists(file: string): Promise<boolean> {
  return Boolean(await stat(file).catch(() => null));
}

interface Manifest {
  manifest_version?: number;
  name?: string;
  version?: string;
  permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
  background?: { service_worker?: string; scripts?: string[] };
  browser_specific_settings?: { gecko?: { id?: string; strict_min_version?: string } };
  declarative_net_request?: { rule_resources?: Array<{ path?: string; id?: string }> };
  content_scripts?: Array<{ matches?: string[]; js?: string[]; all_frames?: boolean }>;
  web_accessible_resources?: Array<{ resources?: string[] }>;
  content_security_policy?: unknown;
  externally_connectable?: unknown;
}

interface TargetResult {
  target: string;
  directory: string;
  files: number;
  version: string;
  sha256: string;
  buildManifestSha256: string | null;
  validatedAt: string;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  passed: boolean;
}

const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')) as {
  version: string;
};
const expectedVersion = packageJson.version;
const targets = parseArgs();
const buildsInfo = JSON.parse(
  await readFile(path.join(root, 'dist/builds.json'), 'utf8').catch(() => '{"targets":[]}'),
) as { targets?: Array<{ target: string; sha256: string; files: number }> };
const buildHashes = new Map(
  (buildsInfo.targets ?? []).map((item) => [item.target, item.sha256]),
);

const results: TargetResult[] = [];

for (const target of targets) {
  const directory = path.join(root, 'dist', target);
  const checks: Array<{ name: string; passed: boolean; detail: string }> = [];
  const check = (name: string, passed: boolean, detail: string): void => {
    checks.push({ name, passed, detail });
  };

  if (!(await exists(directory))) {
    check('directory-exists', false, `Missing build directory dist/${target}. Run bun run build:release first.`);
    results.push({
      target,
      directory: `dist/${target}`,
      files: 0,
      version: expectedVersion,
      sha256: '',
      buildManifestSha256: buildHashes.get(target) ?? null,
      validatedAt: new Date().toISOString(),
      checks,
      passed: false,
    });
    continue;
  }

  const manifestPath = path.join(directory, 'manifest.json');
  let manifest: Manifest = {};
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Manifest;
    check('manifest-json', true, 'manifest.json is valid JSON.');
  } catch {
    check('manifest-json', false, 'manifest.json is missing or invalid JSON.');
  }

  check('manifest-v3', manifest.manifest_version === 3, `manifest_version is ${String(manifest.manifest_version)}.`);
  check('version-match', manifest.version === expectedVersion, `manifest version ${String(manifest.version)} vs package ${expectedVersion}.`);
  check('name', manifest.name === 'OmniShield', `manifest name is ${String(manifest.name)}.`);

  const permissions = [...(manifest.permissions ?? [])].sort();
  check(
    'permissions-exact',
    JSON.stringify(permissions) === JSON.stringify(allowedPermissions),
    `permissions: ${permissions.join(', ') || 'none'}.`,
  );
  const forbidden = (manifest.permissions ?? []).filter((item) => forbiddenPermissions.includes(item));
  check('permissions-no-forbidden', forbidden.length === 0, forbidden.length === 0 ? 'No unrelated permissions.' : `Forbidden: ${forbidden.join(', ')}.`);
  check(
    'host-permissions',
    JSON.stringify(manifest.host_permissions ?? []) === JSON.stringify(['http://*/*', 'https://*/*']),
    'host_permissions must be exactly http://*/* and https://*/*.',
  );
  check(
    'optional-host-permissions',
    JSON.stringify(manifest.optional_host_permissions ?? []) === JSON.stringify(['http://*/*', 'https://*/*']),
    'optional_host_permissions must be exactly http://*/* and https://*/*.',
  );
  check('no-externally-connectable', manifest.externally_connectable === undefined, 'No externally_connectable setting.');
  check('default-csp', manifest.content_security_policy === undefined, 'No relaxed custom content_security_policy.');

  if (target === 'firefox') {
    const gecko = manifest.browser_specific_settings?.gecko;
    check('firefox-gecko-id', gecko?.id === 'omnishield@omnitrust.africa', `gecko id: ${String(gecko?.id)}.`);
    check('firefox-min-version', gecko?.strict_min_version === '140.0', `strict_min_version: ${String(gecko?.strict_min_version)}.`);
    check('firefox-background-scripts', Array.isArray(manifest.background?.scripts) && manifest.background!.scripts!.length > 0, 'Firefox uses background.scripts.');
  } else {
    check('chromium-service-worker', manifest.background?.service_worker === 'background.js', `service_worker: ${String(manifest.background?.service_worker)}.`);
  }

  const content = manifest.content_scripts?.[0];
  check(
    'content-script-matches',
    JSON.stringify(content?.matches ?? []) === JSON.stringify(['http://*/*', 'https://*/*']) &&
      content?.all_frames === true,
    'Content script runs in all frames on http/https only.',
  );

  for (const page of requiredPages) {
    check(`page-${page}`, await exists(path.join(directory, page)), `${page} is present.`);
  }
  check('background-file', await exists(path.join(directory, 'background.js')), 'background.js is present.');
  for (const icon of ['16', '32', '48', '128']) {
    check(`icon-${icon}`, await exists(path.join(directory, `icon/${icon}.png`)), `icon/${icon}.png is present.`);
  }
  for (const redirect of ['noop.js', 'noop.txt', 'noop.html']) {
    check(`redirect-${redirect}`, await exists(path.join(directory, `redirect/${redirect}`)), `redirect/${redirect} is present.`);
  }

  const ruleResources = manifest.declarative_net_request?.rule_resources ?? [];
  check('dnr-rule-resources', ruleResources.length === 6, `Found ${ruleResources.length} static rulesets.`);
  let ruleCount = 0;
  for (const resource of ruleResources) {
    const resourcePath = resource.path ?? '';
    let valid = false;
    try {
      if (!resourcePath.startsWith('dnr/') || resourcePath.includes('..')) throw new Error('bad path');
      const parsed = JSON.parse(await readFile(path.join(directory, resourcePath), 'utf8')) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        valid = true;
        ruleCount += parsed.length;
      }
    } catch {
      valid = false;
    }
    check(`dnr-${resource.id ?? resourcePath}`, valid, `${resourcePath} is a non-empty JSON ruleset.`);
  }
  check('dnr-rule-total', ruleCount >= 20, `${ruleCount} compiled static rules found.`);

  const htmlFiles = ['popup.html', 'dashboard.html', 'options.html', 'onboarding.html'];
  for (const htmlFile of htmlFiles) {
    const full = path.join(directory, htmlFile);
    if (!(await exists(full))) continue;
    const html = await readFile(full, 'utf8');
    check(
      `html-local-assets-${htmlFile}`,
      !/<script[^>]+src\s*=\s*["']https?:\/\//i.test(html) &&
        !/<link[^>]+href\s*=\s*["']https?:\/\//i.test(html),
      'No remote script or stylesheet URLs.',
    );
  }

  const packageSource = await readFile(path.join(root, 'apps/extension/wxt.config.ts'), 'utf8');
  check(
    'source-csp-compatible',
    !packageSource.includes('unsafe-eval'),
    'No unsafe-eval in extension config.',
  );

  let fileCount = 0;
  async function count(dir: string, relative = ''): Promise<void> {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      if (item.isDirectory()) {
        if (item.name === '_metadata' && relative === '') continue;
        await count(path.join(dir, item.name), path.join(relative, item.name));
      } else {
        fileCount += 1;
      }
    }
  }
  await count(directory);

  const sha256 = await hashDirectory(directory);
  const buildHash = buildHashes.get(target) ?? null;
  check(
    'matches-builds-json',
    buildHash !== null && buildHash === sha256,
    buildHash === null
      ? 'No dist/builds.json record for this target.'
      : buildHash === sha256
        ? `Directory SHA-256 matches dist/builds.json (${sha256.slice(0, 16)}...).`
        : `Directory SHA-256 ${sha256.slice(0, 16)}... differs from builds.json ${buildHash.slice(0, 16)}...`,
  );

  const passed = checks.every((item) => item.passed);
  results.push({
    target,
    directory: `dist/${target}`,
    files: fileCount,
    version: expectedVersion,
    sha256,
    buildManifestSha256: buildHash,
    validatedAt: new Date().toISOString(),
    checks,
    passed,
  });
  console.log(`\n${target}: ${passed ? 'PASS' : 'FAIL'} (${fileCount} files, sha256 ${sha256.slice(0, 16)}...)`);
  for (const item of checks) {
    if (!item.passed) console.log(`  FAIL ${item.name}: ${item.detail}`);
  }
}

const allPassed = results.length > 0 && results.every((item) => item.passed);
await mkdir(path.join(root, 'releases'), { recursive: true });
await writeFile(
  path.join(root, 'releases/validation.json'),
  `${JSON.stringify(
    {
      schemaVersion: 1,
      version: expectedVersion,
      validatedAt: new Date().toISOString(),
      targets: results,
      passed: allPassed,
    },
    null,
    2,
  )}\n`,
);
console.log(`\nBuild validation ${allPassed ? 'passed' : 'failed'}. Report: releases/validation.json`);
if (!allPassed) process.exit(1);

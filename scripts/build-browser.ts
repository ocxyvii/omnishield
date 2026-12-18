import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const BROWSER_TARGETS = ['chrome', 'edge', 'brave', 'opera', 'vivaldi', 'firefox'] as const;
type BrowserTarget = (typeof BROWSER_TARGETS)[number];

const root = process.cwd();
const extensionDir = path.join(root, 'apps/extension');
const distDir = path.join(root, 'dist');

function run(command: string, args: string[], env: Record<string, string> = {}): void {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) {
    throw new Error(`Command failed: ${command} ${args.join(' ')}`);
  }
}

async function hashDirectory(directory: string): Promise<string> {
  const hash = createHash('sha256');
  const entries: string[] = [];
  async function visit(current: string, relative: string): Promise<void> {
    const { readdir } = await import('node:fs/promises');
    const items = (await readdir(current, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const item of items) {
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

async function buildTarget(target: BrowserTarget): Promise<{
  target: BrowserTarget;
  output: string;
  manifestVersion: number;
  sha256: string;
  files: number;
}> {
  const output = path.join(distDir, target);
  const wxtOutput =
    target === 'firefox'
      ? path.join(extensionDir, '.output/firefox-mv3')
      : path.join(extensionDir, '.output/chrome-mv3');

  await rm(output, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });

  if (target === 'firefox') {
    run('bun', ['run', '--cwd', 'apps/extension', 'build:firefox', '--mv3'], {
      OMNISHIELD_TARGET: target,
    });
  } else {
    run('bun', ['run', '--cwd', 'apps/extension', 'build:chrome'], {
      OMNISHIELD_TARGET: target,
    });
  }

  await cp(wxtOutput, output, { recursive: true });

  const manifestPath = path.join(output, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
    manifest_version?: number;
    background?: { scripts?: string[]; service_worker?: string };
    browser_specific_settings?: { gecko?: { id?: string } };
    declarative_net_request?: { rule_resources?: Array<{ path: string }> };
  };
  if (manifest.manifest_version !== 3) {
    throw new Error(`${target}: expected manifest version 3.`);
  }
  if (target === 'firefox') {
    if (!manifest.browser_specific_settings?.gecko?.id) {
      throw new Error('firefox: missing browser_specific_settings.gecko.id.');
    }
    if (!Array.isArray(manifest.background?.scripts) || manifest.background.scripts.length === 0) {
      throw new Error('firefox: expected background.scripts for the MV3 event page.');
    }
  } else if (!manifest.background?.service_worker) {
    throw new Error(`${target}: expected background.service_worker.`);
  }
  for (const resource of manifest.declarative_net_request?.rule_resources ?? []) {
    const rulesetPath = path.join(output, resource.path);
    const info = await stat(rulesetPath).catch(() => null);
    if (!info) {
      throw new Error(`${target}: missing static ruleset ${resource.path}.`);
    }
  }

  const sha256 = await hashDirectory(output);
  const { readdir } = await import('node:fs/promises');
  let files = 0;
  async function count(dir: string): Promise<void> {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      if (item.isDirectory()) {
        await count(path.join(dir, item.name));
      } else {
        files += 1;
      }
    }
  }
  await count(output);
  return {
    target,
    output: path.relative(root, output),
    manifestVersion: manifest.manifest_version,
    sha256,
    files,
  };
}

const requested = process.argv.slice(2);
const targets: BrowserTarget[] =
  requested.length > 0
    ? requested.map((value) => {
        if (!(BROWSER_TARGETS as readonly string[]).includes(value)) {
          throw new Error(
            `Unknown target "${value}". Allowed: ${BROWSER_TARGETS.join(', ')} (Safari is not built in Stage 7).`,
          );
        }
        return value as BrowserTarget;
      })
    : [...BROWSER_TARGETS];

run('bun', ['run', 'scripts/build-filter-rules.ts']);

const results = [];
for (const target of targets) {
  results.push(await buildTarget(target));
}
await writeFile(
  path.join(distDir, 'builds.json'),
  `${JSON.stringify({ generatedBy: 'scripts/build-browser.ts', targets: results }, null, 2)}\n`,
);
for (const result of results) {
  console.log(
    `Built ${result.target}: ${result.output} (${result.files} files, sha256 ${result.sha256.slice(0, 16)}...)`,
  );
}

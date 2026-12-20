import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const releaseTargets = [
  { target: 'chrome', store: 'Chrome Web Store', label: 'Google Chrome' },
  { target: 'edge', store: 'Microsoft Edge Add-ons', label: 'Microsoft Edge' },
  { target: 'firefox', store: 'Firefox Add-ons (AMO)', label: 'Mozilla Firefox' },
];

async function sha256File(file: string): Promise<string> {
  const bytes = await readFile(file);
  return createHash('sha256').update(bytes).digest('hex');
}

function run(command: string, args: string[], cwd: string): void {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`Command failed: ${command} ${args.join(' ')}`);
  }
}

// ZIP stores file modification times. Normalize them so the same validated
// build always produces the same package bytes and checksum.
async function setTreeTimes(directory: string, time: Date): Promise<void> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) await setTreeTimes(full, time);
    await utimes(full, time, time);
  }
}

const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')) as {
  version: string;
};
const version = pkg.version;

const validationPath = path.join(root, 'releases/validation.json');
const validationRaw = await readFile(validationPath, 'utf8').catch(() => null);
if (!validationRaw) {
  console.error('Missing releases/validation.json. Run bun run validate:builds first.');
  process.exit(1);
}
const validation = JSON.parse(validationRaw) as {
  version: string;
  passed: boolean;
  validatedAt: string;
  targets: Array<{ target: string; passed: boolean; sha256: string; validatedAt: string; files: number }>;
};
if (!validation.passed || validation.version !== version) {
  console.error('Build validation did not pass for this version. Refusing to package.');
  process.exit(1);
}
const validated = new Map(validation.targets.map((item) => [item.target, item]));

const releasesDir = path.join(root, 'releases');
const siteDownloads = path.join(root, 'site/downloads');
await mkdir(releasesDir, { recursive: true });
await mkdir(siteDownloads, { recursive: true });

const checksumLines: string[] = [];
const artifacts: Array<{
  browser: string;
  store: string;
  packageFile: string;
  sourceDirectory: string;
  sourceSha256: string;
  zipSha256: string;
  bytes: number;
  files: number;
  validatedAt: string;
}> = [];

for (const item of releaseTargets) {
  const record = validated.get(item.target);
  if (!record?.passed) {
    console.error(`Target ${item.target} is not validated. Refusing to package.`);
    process.exit(1);
  }
  const sourceDir = path.join(root, 'dist', item.target);
  const zipName = `omnishield-${version}-${item.target}.zip`;
  const zipPath = path.join(releasesDir, zipName);
  await rm(zipPath, { force: true });
  // Stage a clean copy without browser-generated _metadata, normalize file
  // times for deterministic archives, and store entries at the archive root
  // so stores and unpacked installs can read manifest.json at the top level.
  const stagingDir = await mkdtemp(path.join(tmpdir(), `omnishield-zip-${item.target}-`));
  try {
    await cp(sourceDir, stagingDir, {
      recursive: true,
      filter: (source) => {
        const rel = path.relative(sourceDir, source).replaceAll(path.sep, '/');
        return rel !== '_metadata' && !rel.startsWith('_metadata/');
      },
    });
    const fixedTime = new Date('2000-01-01T00:00:00Z');
    await setTreeTimes(stagingDir, fixedTime);
    await utimes(stagingDir, fixedTime, fixedTime);
    run('zip', ['-r', '-X', '-q', zipPath, '.'], stagingDir);
  } finally {
    await rm(stagingDir, { recursive: true, force: true });
  }
  const zipSha256 = await sha256File(zipPath);
  const zipInfo = await stat(zipPath);
  checksumLines.push(`${zipSha256}  ${zipName}`);
  checksumLines.push(`${record.sha256}  dist/${item.target}/`);

  if (item.target === 'firefox') {
    const xpiName = `omnishield-${version}-firefox.xpi`;
    const xpiPath = path.join(releasesDir, xpiName);
    await copyFile(zipPath, xpiPath);
    checksumLines.push(`${zipSha256}  ${xpiName}`);
  }

  await copyFile(zipPath, path.join(siteDownloads, zipName));
  if (item.target === 'firefox') {
    await copyFile(path.join(releasesDir, `omnishield-${version}-firefox.xpi`), path.join(siteDownloads, `omnishield-${version}-firefox.xpi`));
  }
  artifacts.push({
    browser: item.label,
    store: item.store,
    packageFile: `releases/${zipName}`,
    sourceDirectory: `dist/${item.target}/`,
    sourceSha256: record.sha256,
    zipSha256,
    bytes: zipInfo.size,
    files: record.files,
    validatedAt: record.validatedAt,
  });
  console.log(`Packaged ${zipName} (${zipInfo.size} bytes, sha256 ${zipSha256.slice(0, 16)}...)`);
}

await writeFile(path.join(releasesDir, 'SHA256SUMS.txt'), `${checksumLines.join('\n')}\n`);
await copyFile(path.join(releasesDir, 'SHA256SUMS.txt'), path.join(siteDownloads, 'SHA256SUMS.txt'));

const notesSource = path.join(root, `docs/release/release-notes-${version}.md`);
const notesText = await readFile(notesSource, 'utf8');
await writeFile(path.join(releasesDir, 'RELEASE_NOTES.md'), notesText);
await writeFile(path.join(siteDownloads, 'RELEASE_NOTES.md'), notesText);

const manifest = {
  schemaVersion: 1,
  product: 'OmniShield',
  publisher: 'OmniTrust Africa',
  version,
  generatedAt: new Date().toISOString(),
  validatedAt: validation.validatedAt,
  artifacts,
  checksumsFile: 'releases/SHA256SUMS.txt',
  releaseNotes: 'releases/RELEASE_NOTES.md',
  note: 'Only builds validated by scripts/release/validate-builds.ts are packaged. Store submission status is prepared; no store approval or publication is claimed.',
};
await writeFile(path.join(releasesDir, 'release-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote releases/release-manifest.json, releases/SHA256SUMS.txt and releases/RELEASE_NOTES.md for ${version}.`);

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DnrRule } from '../packages/filtering/compiler/types';
import { compileNetworkRules } from '../packages/filtering/compiler/index';
import { normalizeParsedList } from '../packages/filtering/normalizer/index';
import { parseFilterList } from '../packages/filtering/parser/index';
import type { RuleCategory } from '../packages/filtering/types';
import { YOUTUBE_NETWORK_RULES } from '../packages/youtube-protection/src/rules';

interface BundledListConfig {
  id: string;
  title: string;
  category: RuleCategory;
  description: string;
  license: string;
  homepage: string;
  version: string;
  fileName: string;
  rulesetId: string;
}

const BUNDLED_LISTS: readonly BundledListConfig[] = [
  {
    id: 'omnishield-advertising',
    title: 'OmniShield Demo Advertising List',
    category: 'advertising',
    description: 'Project-owned demonstration advertising rules.',
    license: 'CC0-1.0',
    homepage: 'https://omnishield.example/filters/advertising',
    version: '2026.12.1',
    fileName: 'bundled-advertising.txt',
    rulesetId: 'advertising',
  },
  {
    id: 'omnishield-tracking',
    title: 'OmniShield Demo Tracking List',
    category: 'tracking',
    description: 'Project-owned demonstration tracking rules. Trackers are not classified as malware.',
    license: 'CC0-1.0',
    homepage: 'https://omnishield.example/filters/tracking',
    version: '2026.12.1',
    fileName: 'bundled-tracking.txt',
    rulesetId: 'tracking',
  },
  {
    id: 'omnishield-analytics',
    title: 'OmniShield Demo Analytics List',
    category: 'analytics',
    description: 'Project-owned demonstration analytics rules.',
    license: 'CC0-1.0',
    homepage: 'https://omnishield.example/filters/analytics',
    version: '2026.12.1',
    fileName: 'bundled-analytics.txt',
    rulesetId: 'analytics',
  },
  {
    id: 'omnishield-malvertising',
    title: 'OmniShield Demo Malvertising List',
    category: 'malvertising',
    description: 'Project-owned demonstration rules for malicious advertising infrastructure.',
    license: 'CC0-1.0',
    homepage: 'https://omnishield.example/filters/malvertising',
    version: '2026.12.1',
    fileName: 'bundled-malvertising.txt',
    rulesetId: 'malvertising',
  },
  {
    id: 'omnishield-annoyances',
    title: 'OmniShield Demo Annoyances List',
    category: 'annoyances',
    description: 'Project-owned demonstration annoyance rules, including a cosmetic rule.',
    license: 'CC0-1.0',
    homepage: 'https://omnishield.example/filters/annoyances',
    version: '2026.12.1',
    fileName: 'bundled-annoyances.txt',
    rulesetId: 'annoyances',
  },
  {
    id: 'omnishield-social',
    title: 'OmniShield Demo Social List',
    category: 'social',
    description: 'Project-owned demonstration social widget rules.',
    license: 'CC0-1.0',
    homepage: 'https://omnishield.example/filters/social',
    version: '2026.12.1',
    fileName: 'bundled-social.txt',
    rulesetId: 'social',
  },
];

async function main(): Promise<void> {
  const root = process.cwd();
  const fixtureDir = join(root, 'tests/fixtures/filter-lists/bundled');
  const dnrDir = join(root, 'apps/extension/public/dnr');
  const generatedPath = join(
    root,
    'packages/filtering/subscriptions/bundled-rulesets.generated.ts',
  );

  await mkdir(dnrDir, { recursive: true });
  await mkdir(join(root, 'packages/filtering/subscriptions'), { recursive: true });

  const existingFiles = await readdir(dnrDir).catch(() => [] as string[]);
  for (const file of existingFiles) {
    if (file.endsWith('.json')) {
      await rm(join(dnrDir, file));
    }
  }

  const definitions: Array<{
    id: string;
    title: string;
    category: RuleCategory;
    description: string;
    license: string;
    homepage: string;
    version: string;
    fileName: string;
    rulesetId: string;
  }> = [];
  const texts: Record<string, string> = {};
  const rulesets: Record<string, DnrRule[]> = {};
  let totalCompiled = 0;
  let totalRejected = 0;
  let totalUnsupported = 0;

  for (const config of BUNDLED_LISTS) {
    const text = await readFile(join(fixtureDir, config.fileName), 'utf8');
    const parsed = parseFilterList({
      listId: config.id,
      category: config.category,
      text,
    });
    const normalized = normalizeParsedList(parsed);
    const compiled = compileNetworkRules([normalized]);
    if (compiled.rejected.length > 0) {
      throw new Error(
        `Bundled list ${config.id} has rejected network rules: ${JSON.stringify(compiled.rejected)}`,
      );
    }
    if (compiled.rules.length === 0) {
      throw new Error(`Bundled list ${config.id} compiled no network rules.`);
    }

    const rulesForRuleset: DnrRule[] =
      config.rulesetId === 'advertising'
        ? [
            ...compiled.rules,
            ...(YOUTUBE_NETWORK_RULES as unknown as DnrRule[]),
          ].sort((left, right) => left.id - right.id)
        : compiled.rules;

    await writeFile(
      join(dnrDir, `${config.rulesetId}.json`),
      `${JSON.stringify(rulesForRuleset, null, 2)}\n`,
      'utf8',
    );

    definitions.push({
      id: config.id,
      title: config.title,
      category: config.category,
      description: config.description,
      license: config.license,
      homepage: config.homepage,
      version: config.version,
      fileName: config.fileName,
      rulesetId: config.rulesetId,
    });
    texts[config.id] = text;
    rulesets[config.rulesetId] = rulesForRuleset;
    totalCompiled += rulesForRuleset.length;
    totalRejected += compiled.stats.rejected;
    totalUnsupported += parsed.stats.unsupportedRules;

    console.log(
      `${config.id}: loaded=${parsed.stats.totalLines} parsed=${parsed.stats.rulesParsed} compiled=${compiled.stats.compiled} rejected=${parsed.stats.rejectedRules} unsupported=${parsed.stats.unsupportedRules} omitted=${compiled.stats.omitted}`,
    );
  }

  const generated = `// AUTO-GENERATED by scripts/build-filter-rules.ts. Do not edit by hand.\n// Run: bun run build:rules\nimport type { DnrRule } from '../compiler/types';\nimport type { RuleCategory } from '../types';\n\nexport interface BundledFilterListDefinition {\n  id: string;\n  title: string;\n  category: RuleCategory;\n  description: string;\n  license: string;\n  homepage: string;\n  version: string;\n  fileName: string;\n  rulesetId: string;\n}\n\nexport const BUNDLED_FILTER_LISTS: readonly BundledFilterListDefinition[] = ${JSON.stringify(definitions, null, 2)};\n\nexport const BUNDLED_FILTER_LIST_TEXTS: Record<string, string> = ${JSON.stringify(texts, null, 2)};\n\nexport const BUNDLED_RULESET_RULES: Record<string, DnrRule[]> = ${JSON.stringify(rulesets)};\n`;
  await writeFile(generatedPath, generated, 'utf8');

  console.log(
    `Generated ${BUNDLED_LISTS.length} static rulesets, ${totalCompiled} compiled rules, ${totalRejected} rejected, ${totalUnsupported} unsupported.`,
  );
}

await main();

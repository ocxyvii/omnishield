import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BUNDLED_FILTER_LISTS,
  BUNDLED_FILTER_LIST_TEXTS,
  FilterEngine,
  compileCosmeticRules,
  compileNetworkRules,
  normalizeParsedList,
  parseFilterList,
  type DnrPort,
  type DnrRule,
} from '@omnishield/filtering';
import type { StorageArea } from '@omnishield/storage';

const ROOT = process.cwd();
const OUTPUT = process.env.STAGE13_ENGINE_OUTPUT ?? 'docs/testing/engine-performance-results.json';
const COMPILE_REPEATS = Number(process.env.STAGE13_COMPILE_REPEATS ?? 15);
const SYNTHETIC_REPEATS = Number(process.env.STAGE13_SYNTHETIC_REPEATS ?? 7);
const UPDATE_REPEATS = Number(process.env.STAGE13_UPDATE_REPEATS ?? 7);

class MemoryStorage implements StorageArea {
  private readonly data = new Map<string, unknown>();
  async get(keys: string | string[] | null): Promise<Record<string, unknown>> {
    const list = keys === null ? [...this.data.keys()] : Array.isArray(keys) ? keys : [keys];
    const result: Record<string, unknown> = {};
    for (const key of list) {
      if (this.data.has(key)) result[key] = structuredClone(this.data.get(key));
    }
    return result;
  }
  async set(items: Record<string, unknown>): Promise<void> {
    for (const [key, value] of Object.entries(items)) this.data.set(key, structuredClone(value));
  }
  async remove(keys: string | string[]): Promise<void> {
    for (const key of Array.isArray(keys) ? keys : [keys]) this.data.delete(key);
  }
}

class MemoryDnrPort implements DnrPort {
  enabled = new Set<string>();
  dynamic: DnrRule[] = [];
  session: DnrRule[] = [];
  async getDynamicRules() {
    return structuredClone(this.dynamic);
  }
  async updateDynamicRules(options: { removeRuleIds?: number[]; addRules?: DnrRule[] }) {
    const remove = new Set(options.removeRuleIds ?? []);
    this.dynamic = [...this.dynamic.filter((rule) => !remove.has(rule.id)), ...(options.addRules ?? [])];
  }
  async getSessionRules() {
    return structuredClone(this.session);
  }
  async updateSessionRules(options: { removeRuleIds?: number[]; addRules?: DnrRule[] }) {
    const remove = new Set(options.removeRuleIds ?? []);
    this.session = [...this.session.filter((rule) => !remove.has(rule.id)), ...(options.addRules ?? [])];
  }
  async getEnabledRulesets() {
    return [...this.enabled];
  }
  async updateEnabledRulesets(options: { enableRulesetIds?: string[]; disableRulesetIds?: string[] }) {
    for (const id of options.enableRulesetIds ?? []) this.enabled.add(id);
    for (const id of options.disableRulesetIds ?? []) this.enabled.delete(id);
  }
  async getAvailableStaticRuleCount() {
    return 30_000;
  }
  async isRegexSupported() {
    return { isSupported: true } as const;
  }
}

function percentile(values: number[], p: number): number | null {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return Number((sorted[index] ?? 0).toFixed(3));
}

function summarize(values: number[]) {
  return {
    count: values.length,
    medianMs: percentile(values, 0.5),
    p95NearestRankMs: percentile(values, 0.95),
    minMs: Number(Math.min(...values).toFixed(3)),
    maxMs: Number(Math.max(...values).toFixed(3)),
  };
}

function timeIt(task: () => void): number {
  const started = performance.now();
  task();
  return performance.now() - started;
}

function compileBundledOnce() {
  for (const definition of BUNDLED_FILTER_LISTS) {
    const parsed = parseFilterList({
      listId: definition.id,
      category: definition.category,
      text: BUNDLED_FILTER_LIST_TEXTS[definition.id] ?? '',
    });
    const normalized = normalizeParsedList(parsed);
    compileNetworkRules([normalized]);
    compileCosmeticRules([
      {
        listId: definition.id,
        listTitle: definition.title,
        category: definition.category,
        rules: normalized.cosmeticRules,
      },
    ]);
  }
}

const syntheticText = Array.from(
  { length: 5000 },
  (_, index) => `||ads${index}.example.test/ad-${index}.js$script,third-party`,
).join('\n');
const syntheticParsedList = parseFilterList({
  listId: 'synthetic',
  category: 'advertising',
  text: syntheticText,
});

function compileSyntheticOnce() {
  const parsed = parseFilterList({
    listId: 'synthetic',
    category: 'advertising',
    text: syntheticText,
  });
  const normalized = normalizeParsedList(parsed);
  compileNetworkRules([normalized]);
}

const cosmeticText = Array.from(
  { length: 500 },
  (_, index) => `site${index}.example.test##.ad-slot-${index}`,
).join('\n');
const cosmeticParsed = parseFilterList({
  listId: 'cosmetic',
  category: 'advertising',
  text: cosmeticText,
});
const cosmeticNormalized = normalizeParsedList(cosmeticParsed);

function compileCosmeticOnce() {
  const parsed = parseFilterList({
    listId: 'cosmetic',
    category: 'advertising',
    text: cosmeticText,
  });
  const normalized = normalizeParsedList(parsed);
  compileCosmeticRules([
    { listId: 'cosmetic', listTitle: 'Cosmetic', category: 'advertising', rules: normalized.cosmeticRules },
  ]);
}

const compilation = {
  bundled: [] as number[],
  synthetic: [] as number[],
  cosmetic: [] as number[],
};
for (let index = 0; index < COMPILE_REPEATS; index += 1) {
  compilation.bundled.push(timeIt(compileBundledOnce));
}
for (let index = 0; index < SYNTHETIC_REPEATS; index += 1) {
  compilation.synthetic.push(timeIt(compileSyntheticOnce));
}
for (let index = 0; index < SYNTHETIC_REPEATS; index += 1) {
  compilation.cosmetic.push(timeIt(compileCosmeticOnce));
}

// Local update pipeline: download over loopback HTTP, validate, parse,
// compile, deploy through the same FilterEngine path used by the extension.
let updateVersion = 0;
const updateServer = createServer((_request, response) => {
  updateVersion += 1;
  const lines = [
    '[Adblock Plus 2.0]',
    `! Title: Benchmark Update List`,
    `! Version: ${updateVersion}.0`,
    '! Licence: CC0-1.0',
    ...Array.from(
      { length: 1000 },
      (_, index) => `||update${index}.example.test/v${updateVersion}/ad.js$script`,
    ),
  ].join('\n');
  response.writeHead(200, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(lines);
});
await new Promise<void>((resolve) => updateServer.listen(0, '127.0.0.1', resolve));
const address = updateServer.address();
const port = typeof address === 'object' && address ? address.port : 0;
const updateUrl = `http://127.0.0.1:${port}/list.txt`;

const engine = new FilterEngine({
  storage: new MemoryStorage(),
  dnr: new MemoryDnrPort(),
});
await engine.initialize();
const addStarted = performance.now();
await engine.addSubscriptionUrl(updateUrl, 'custom');
const addDurationMs = performance.now() - addStarted;
const state = await engine.getState();
const listId = state.subscriptions.find((item) => item.sourceType === 'url')?.id;
const updateSamples: number[] = [];
if (listId) {
  for (let index = 0; index < UPDATE_REPEATS; index += 1) {
    const started = performance.now();
    await engine.refreshSubscription(listId);
    updateSamples.push(performance.now() - started);
  }
}
updateServer.close();

const results = {
  metadata: {
    stage: 'Stage 13 engine performance microbenchmarks',
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    runtime: `Bun ${process.versions.bun ?? 'unknown'}`,
    machine: process.platform,
    script: 'scripts/run-stage13-engine-bench.ts',
    note:
      'Measured in the Bun runtime with real parser/compiler/deployment code. Update duration includes a real loopback HTTP GET, validation, parsing, compilation, in-memory declarativeNetRequest deployment and verification. No browser process is involved in these microbenchmarks.',
    repeats: {
      compile: COMPILE_REPEATS,
      synthetic: SYNTHETIC_REPEATS,
      update: UPDATE_REPEATS,
    },
  },
  compilation: {
    bundled: {
      lists: BUNDLED_FILTER_LISTS.length,
      rules: BUNDLED_FILTER_LISTS.length,
      samplesMs: compilation.bundled.map((value) => Number(value.toFixed(3))),
      summary: summarize(compilation.bundled),
    },
    synthetic5000: {
      inputRules: 5000,
      compiledRules: compileNetworkRules([normalizeParsedList(syntheticParsedList)]).rules.length,
      samplesMs: compilation.synthetic.map((value) => Number(value.toFixed(3))),
      summary: summarize(compilation.synthetic),
    },
    cosmetic500: {
      inputRules: 500,
      compiledRules: compileCosmeticRules([
        {
          listId: 'cosmetic',
          listTitle: 'Cosmetic',
          category: 'advertising',
          rules: cosmeticNormalized.cosmeticRules,
        },
      ]).hideRules.length,
      samplesMs: compilation.cosmetic.map((value) => Number(value.toFixed(3))),
      summary: summarize(compilation.cosmetic),
    },
  },
  update: {
    url: updateUrl,
    listRulesPerUpdate: 1000,
    initialAddDurationMs: Number(addDurationMs.toFixed(3)),
    samplesMs: updateSamples.map((value) => Number(value.toFixed(3))),
    summary: summarize(updateSamples),
    finalState: {
      dynamicRuleCount: (await engine.getState()).stats.dynamicRuleCount,
      lastDeploymentStatus: (await engine.getState()).stats.lastDeploymentStatus,
    },
  },
};

await mkdir(path.dirname(path.resolve(ROOT, OUTPUT)), { recursive: true });
await writeFile(path.resolve(ROOT, OUTPUT), `${JSON.stringify(results, null, 2)}\n`);
console.log(JSON.stringify(results, null, 2));
process.exit(0);

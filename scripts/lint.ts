import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const roots = ['apps/extension', 'packages', 'scripts', 'site'];
const skipDirectories = new Set([
  'node_modules',
  '.output',
  '.wxt',
  'dist',
  'public',
  'node_modules',
]);
const extensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.html', '.css']);

interface Rule {
  name: string;
  pattern: RegExp;
  message: string;
}

// These checks guard source-level safety properties. Type checking is a
// separate mandatory step (`bun run typecheck`).
const rules: Rule[] = [
  {
    name: 'no-eval',
    pattern: /\beval\s*\(/,
    message: 'Dynamic code execution with eval() is not allowed.',
  },
  {
    name: 'no-new-function',
    pattern: /\bnew\s+Function\s*\(/,
    message: 'Dynamic code execution with new Function() is not allowed.',
  },
  {
    name: 'no-dangerous-html',
    pattern: /dangerouslySetInnerHTML/,
    message: 'Raw HTML injection in React is not allowed.',
  },
  {
    name: 'no-inner-html',
    pattern: /\.innerHTML\s*=/,
    message: 'Assigning innerHTML is not allowed.',
  },
  {
    name: 'no-document-write',
    pattern: /document\.write\s*\(/,
    message: 'document.write() is not allowed.',
  },
  {
    name: 'no-remote-script',
    pattern: /<script[^>]+src\s*=\s*["']https?:\/\//i,
    message: 'Remote script tags are not allowed in extension pages or the website.',
  },
];

const violations: string[] = [];
let scanned = 0;

async function visit(directory: string): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (skipDirectories.has(entry.name)) continue;
      if (entry.name === 'generated') continue;
      await visit(path.join(directory, entry.name));
      continue;
    }
    if (entry.name.endsWith('.generated.ts')) continue;
    if (!extensions.has(path.extname(entry.name))) continue;
    if (entry.name === 'lint.ts') continue;
    const file = path.join(directory, entry.name);
    const text = await readFile(file, 'utf8');
    scanned += 1;
    const lines = text.split('\n');
    for (const rule of rules) {
      if (rule.name === 'no-remote-script' && !entry.name.endsWith('.html')) continue;
      lines.forEach((line, index) => {
        if (rule.pattern.test(line)) {
          violations.push(`${file}:${index + 1}: [${rule.name}] ${rule.message}`);
        }
      });
    }
  }
}

for (const root of roots) {
  await visit(root);
}

if (violations.length > 0) {
  console.error(`Lint failed with ${violations.length} violation(s):`);
  for (const violation of violations) console.error(violation);
  process.exit(1);
}
console.log(`Lint passed: ${scanned} source files scanned, no blocked patterns found.`);

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');

function walk(directory: string, extensions: string[]): string[] {
  const results: string[] = [];
  for (const name of readdirSync(directory)) {
    if (name === 'node_modules' || name === '.output' || name === '.wxt' || name === 'dist') {
      continue;
    }
    const full = path.join(directory, name);
    if (statSync(full).isDirectory()) {
      results.push(...walk(full, extensions));
    } else if (extensions.some((extension) => name.endsWith(extension))) {
      results.push(full);
    }
  }
  return results;
}

describe('security: outbound network and extension surface scan', () => {
  it('keeps outbound network APIs limited to the injected filter and threat-feed fetch', () => {
    const files = [
      ...walk(path.join(ROOT, 'apps/extension'), ['.ts', '.tsx', '.html']),
      ...walk(path.join(ROOT, 'packages'), ['.ts', '.tsx']),
    ];
    const networkPattern =
      /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/;
    const filesWithNetwork = new Set<string>();
    for (const file of files) {
      const relative = path.relative(ROOT, file).replaceAll(path.sep, '/');
      if (relative.includes('.generated.')) {
        continue;
      }
      const text = readFileSync(file, 'utf8');
      if (networkPattern.test(text)) {
        filesWithNetwork.add(relative);
      }
    }

    // Network capability is injected only into the filter subscription and
    // threat-feed managers. No content script or UI page contains a network API.
    expect([...filesWithNetwork].sort()).toEqual([
      'apps/extension/entrypoints/background.ts',
      'packages/filtering/engine.ts',
      'packages/filtering/subscriptions/manager.ts',
      'packages/threat-intelligence/src/manager.ts',
    ]);
    expect([...filesWithNetwork].some((file) => file.includes('content.ts'))).toBe(false);
    expect([...filesWithNetwork].some((file) => file.includes('components/'))).toBe(false);
    expect([...filesWithNetwork].some((file) => file.includes('entrypoints/dashboard'))).toBe(false);
    expect([...filesWithNetwork].some((file) => file.includes('entrypoints/options'))).toBe(false);
    expect([...filesWithNetwork].some((file) => file.includes('entrypoints/popup'))).toBe(false);
    expect(
      readFileSync(path.join(ROOT, 'apps/extension/entrypoints/background.ts'), 'utf8'),
    ).toMatch(/fetch: \(url, init\) => fetch\(url, init\)/);
    expect(
      readFileSync(path.join(ROOT, 'packages/filtering/subscriptions/manager.ts'), 'utf8'),
    ).toMatch(/credentials: 'omit'/);
    expect(
      readFileSync(path.join(ROOT, 'packages/threat-intelligence/src/manager.ts'), 'utf8'),
    ).toMatch(/credentials: 'omit'/);
  });

  it('contains no hard-coded remote endpoints in extension source outside authored docs', () => {
    const files = [...walk(path.join(ROOT, 'apps/extension'), ['.ts', '.tsx'])];
    const urls: string[] = [];
    for (const file of files) {
      const relative = path.relative(ROOT, file).replaceAll(path.sep, '/');
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, index) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) {
          return;
        }
        for (const match of line.matchAll(/https?:\/\/[^\s'"`)]+/g)) {
          const value = match[0];
          if (value === 'http://*/*' || value === 'https://*/*' || value === 'https://example.org/filter-list.txt') {
            continue;
          }
          urls.push(`${relative}:${index + 1}: ${value}`);
        }
      });
    }
    expect(urls).toEqual([]);
  });

  it('keeps the built manifest least-privilege and free of remote script or relaxed CSP', () => {
    const manifestPath = path.join(ROOT, 'dist/chrome/manifest.json');
    const manifest = readFileSync(manifestPath, 'utf8');
    const built = JSON.parse(manifest) as {
      permissions?: string[];
      host_permissions?: string[];
      optional_host_permissions?: string[];
      externally_connectable?: unknown;
      content_security_policy?: unknown;
      web_accessible_resources?: unknown;
      content_scripts?: Array<{ matches?: string[]; all_frames?: boolean }>;
    };
    expect([...(built.permissions ?? [])].sort()).toEqual([
      'alarms',
      'declarativeNetRequest',
      'declarativeNetRequestFeedback',
      'storage',
      'tabs',
    ]);
    expect(built.host_permissions).toEqual(['http://*/*', 'https://*/*']);
    expect(built.optional_host_permissions).toEqual(['http://*/*', 'https://*/*']);
    expect(built.externally_connectable).toBeUndefined();
    expect(built.content_security_policy).toBeUndefined();
    expect(built.web_accessible_resources).toEqual([
      { resources: ['redirect/*'], matches: ['<all_urls>'] },
    ]);
    expect(built.content_scripts?.[0]?.matches).toEqual(['http://*/*', 'https://*/*']);
    expect(built.content_scripts?.[0]?.all_frames).toBe(true);
  });

  it('contains no remote script or inline executable code in extension HTML pages', () => {
    const directory = path.join(ROOT, 'apps/extension/entrypoints');
    andCheckHtml(directory);
  });
});

function andCheckHtml(directory: string): void {
  for (const file of walk(directory, ['.html'])) {
    const html = readFileSync(file, 'utf8');
    expect(html).not.toMatch(/<script[^>]+src\s*=\s*["']https?:\/\//i);
    expect(html).not.toMatch(/<link[^>]+href\s*=\s*["']https?:\/\//i);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=\s*["']/i);
  }
}

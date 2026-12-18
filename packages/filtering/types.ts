import type { RuleCategory } from '@omnishield/shared';

export type { RuleCategory };

export const NETWORK_RESOURCE_TYPES = [
  'script',
  'image',
  'stylesheet',
  'font',
  'media',
  'object',
  'xmlhttprequest',
  'subdocument',
  'ping',
  'websocket',
  'other',
] as const;

export type NetworkResourceType = (typeof NETWORK_RESOURCE_TYPES)[number];

export type SafeRedirectToken = 'noopjs' | 'noop.txt' | 'empty' | 'noop.html';

export const SAFE_REDIRECT_TOKENS: readonly SafeRedirectToken[] = [
  'noopjs',
  'noop.txt',
  'empty',
  'noop.html',
];

/**
 * Safe local redirect targets. Rule files never redirect to remote URLs or
 * JavaScript URLs.
 */
export const SAFE_REDIRECT_PATHS: Record<SafeRedirectToken, string> = {
  noopjs: '/redirect/noop.js',
  'noop.txt': '/redirect/noop.txt',
  empty: '/redirect/noop.txt',
  'noop.html': '/redirect/noop.html',
};

export const FILTER_LIST_MAX_BYTES = 2_000_000;
export const FILTER_LIST_MAX_LINES = 100_000;

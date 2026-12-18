import {
  FILTER_LIST_MAX_BYTES,
  FILTER_LIST_MAX_LINES,
} from '../types';
import { parseFilterList } from '../parser/index';
import type { ListValidationResult } from './types';

const HTML_PATTERN = /<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<script[\s>]/i;

function countRuleLines(text: string): number {
  let count = 0;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (line.startsWith('!') || line.startsWith('#') || line.startsWith('[')) {
      continue;
    }
    count += 1;
  }
  return count;
}

/**
 * Validate downloaded or imported filter-list content before it is stored or
 * compiled. Content is only parsed as data and is never executed.
 */
export function validateFilterListContent(input: {
  text: string;
  contentType?: string | null;
  previousText?: string | null;
  allowEmpty?: boolean;
}): ListValidationResult {
  const { text } = input;

  if (new TextEncoder().encode(text).length > FILTER_LIST_MAX_BYTES) {
    return {
      ok: false,
      code: 'too-large',
      reason: 'The filter list exceeds the 2 MB size limit.',
    };
  }

  if (
    text.includes('\u0000') ||
    text.includes('\uFFFD') ||
    /[\u0001-\u0008\u000e-\u001f]/.test(text)
  ) {
    return {
      ok: false,
      code: 'binary',
      reason: 'The filter list contains binary or invalid text data.',
    };
  }

  const contentType = (input.contentType ?? '').toLowerCase();
  const head = text.slice(0, 1024);
  if (
    contentType.includes('text/html') ||
    contentType.includes('application/xhtml') ||
    HTML_PATTERN.test(head)
  ) {
    return {
      ok: false,
      code: 'malformed-html',
      reason: 'The response looks like an HTML page, not a filter list.',
    };
  }

  if (!text.trim()) {
    if (input.allowEmpty) {
      return { ok: true };
    }
    return {
      ok: false,
      code: 'empty',
      reason: 'The filter list is empty.',
    };
  }

  if (text.split(/\r?\n/).length > FILTER_LIST_MAX_LINES) {
    return {
      ok: false,
      code: 'too-large',
      reason: 'The filter list exceeds the 100,000-line limit.',
    };
  }

  const parsed = parseFilterList({
    listId: 'validation',
    category: 'custom',
    text,
  });
  if (parsed.rules.length === 0) {
    return {
      ok: false,
      code: 'no-supported-rules',
      reason: 'The list contains no supported filter rules.',
    };
  }

  if (input.previousText) {
    const previousRuleLines = countRuleLines(input.previousText);
    const nextRuleLines = countRuleLines(text);
    if (previousRuleLines >= 20 && nextRuleLines < previousRuleLines * 0.5) {
      return {
        ok: false,
        code: 'truncated',
        reason: 'The update dropped more than 50% of the previous rule lines.',
      };
    }
  }

  return { ok: true };
}

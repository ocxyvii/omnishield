import { fnv1a32 } from '../compiler/compiler';
import {
  BUNDLED_FILTER_LISTS,
  BUNDLED_FILTER_LIST_TEXTS,
  BUNDLED_RULESET_RULES,
  type BundledFilterListDefinition,
} from './bundled-rulesets.generated';
import type { DnrRule } from '../compiler/types';

export { BUNDLED_FILTER_LISTS, BUNDLED_FILTER_LIST_TEXTS, BUNDLED_RULESET_RULES };
export type { BundledFilterListDefinition };

export function getBundledDefinition(id: string): BundledFilterListDefinition | undefined {
  return BUNDLED_FILTER_LISTS.find((item) => item.id === id);
}

export function getBundledText(id: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(BUNDLED_FILTER_LIST_TEXTS, id)
    ? BUNDLED_FILTER_LIST_TEXTS[id]
    : undefined;
}

export function getBundledRulesetRules(rulesetId: string): DnrRule[] {
  return Object.prototype.hasOwnProperty.call(BUNDLED_RULESET_RULES, rulesetId)
    ? BUNDLED_RULESET_RULES[rulesetId] ?? []
    : [];
}

export function getBundledRulesetIdForList(listId: string): string | null {
  return getBundledDefinition(listId)?.rulesetId ?? null;
}

export function hashContent(text: string): string {
  const first = fnv1a32(text).toString(16).padStart(8, '0');
  const second = fnv1a32(`omnishield:${text.length}:${text.slice(0, 256)}`).toString(16).padStart(8, '0');
  return `${first}${second}`;
}

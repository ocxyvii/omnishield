export interface CosmeticSelectorAssessment {
  safe: boolean;
  reason?: string;
}

const PROTECTED_TAGS =
  'html|body|main|article|nav|header|footer|aside|form|video|audio|iframe|input|button|select|textarea|label';

const PROTECTED_TAG_PATTERN = new RegExp(`^(?:${PROTECTED_TAGS})(?![A-Za-z0-9_-])`, 'i');
const PROTECTED_ANCESTOR_TAG_PATTERN = new RegExp(
  `(?:^|[\\s>+~])(?:${PROTECTED_TAGS})(?=[\\s>+~.#:\\[]|$)`,
  'i',
);

const GENERIC_AD_MARKERS = new Set([
  'ad',
  'ads',
  'advert',
  'adverts',
  'advertise',
  'advertisement',
  'advertising',
  'advertiser',
  'advertisers',
  'sponsor',
  'sponsored',
  'sponsorship',
  'adsense',
  'adsbygoogle',
  'doubleclick',
  'adslot',
  'adbanner',
  'adcontainer',
  'adunit',
  'adwrapper',
  'adoverlay',
]);

function getLastCompound(selector: string): string {
  let bracketDepth = 0;
  let parenDepth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index] ?? '';
    if (quote) {
      if (char === '\\') {
        index += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '[') {
      bracketDepth += 1;
      continue;
    }
    if (char === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      continue;
    }
    if (char === '(') {
      parenDepth += 1;
      continue;
    }
    if (char === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      continue;
    }
    if (bracketDepth === 0 && parenDepth === 0) {
      if (char === '>' || char === '+' || char === '~' || /\s/.test(char)) {
        start = index + 1;
      }
    }
  }
  return selector.slice(start).trim();
}

function hasTopLevelComma(selector: string): boolean {
  let bracketDepth = 0;
  let parenDepth = 0;
  let quote: string | null = null;
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index] ?? '';
    if (quote) {
      if (char === '\\') {
        index += 1;
      } else if (char === quote) {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '[') {
      bracketDepth += 1;
    } else if (char === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (char === '(') {
      parenDepth += 1;
    } else if (char === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (char === ',' && bracketDepth === 0 && parenDepth === 0) {
      return true;
    }
  }
  return false;
}

function hookTokens(selector: string): string[] {
  const tokens = new Set<string>();
  const addToken = (value: string): void => {
    const normalized = value.toLowerCase();
    if (normalized) {
      tokens.add(normalized);
    }
    for (const part of normalized.split(/[^a-z0-9]+/)) {
      if (part) {
        tokens.add(part);
      }
    }
  };

  for (const match of selector.matchAll(/\.([A-Za-z_][\w-]*)/g)) {
    addToken(match[1] ?? '');
  }
  for (const match of selector.matchAll(/#([A-Za-z_][\w-]*)/g)) {
    addToken(match[1] ?? '');
  }
  for (const match of selector.matchAll(/\[\s*([A-Za-z_][\w-]*)([^\]]*)\]/g)) {
    addToken(match[1] ?? '');
    const rest = match[2] ?? '';
    const valueMatch = /=\s*["']?([^\]"']+)["']?/.exec(rest);
    if (valueMatch?.[1]) {
      addToken(valueMatch[1]);
    }
  }
  for (const match of selector.matchAll(/(?:^|[>+~\s])([a-z][a-z0-9]*-[a-z0-9-]+)/gi)) {
    addToken(match[1] ?? '');
  }
  return [...tokens];
}

export function selectorHasAdSpecificHook(selector: string): boolean {
  return hookTokens(selector).some((token) => GENERIC_AD_MARKERS.has(token));
}

/**
 * Safety check that runs before a cosmetic rule is offered to pages.
 * Generic rules need an explicit ad-specific class, id or attribute token.
 * Domain-specific rules may use other explicit hooks, but no rule may target
 * page landmarks, interactive controls, selector lists or broad substring
 * class/id matching.
 */
export function assessCosmeticSelector(input: {
  selector: string;
  includeDomains: readonly string[];
  isException: boolean;
}): CosmeticSelectorAssessment {
  const selector = input.selector.trim();
  if (!selector) {
    return { safe: false, reason: 'The cosmetic selector is empty.' };
  }
  if (selector.length > 512) {
    return { safe: false, reason: 'The cosmetic selector is longer than 512 characters.' };
  }
  if (/:has\s*\(/i.test(selector)) {
    return {
      safe: false,
      reason: 'The :has() selector is not supported because it can be very expensive on hostile pages.',
    };
  }
  if (hasTopLevelComma(selector)) {
    return { safe: false, reason: 'Selector lists with commas are not supported.' };
  }
  if (
    /\[\s*(?:class|id)\s*[~|^$*]?=/.test(selector) ||
    /\[\s*(?:class|id)\s*\]/.test(selector)
  ) {
    return {
      safe: false,
      reason: 'Broad class and id attribute selectors are not supported. Use an exact class or id selector.',
    };
  }
  if (/\[\s*(?:class|id)\s*[*^$]=/.test(selector)) {
    return {
      safe: false,
      reason: 'Partial class and id matching is too broad for cosmetic filtering.',
    };
  }
  if (/\[\s*[A-Za-z_][\w-]*\s*[*^$]=/.test(selector)) {
    return {
      safe: false,
      reason: 'Partial attribute substring matching is too broad for cosmetic filtering.',
    };
  }

  if (PROTECTED_ANCESTOR_TAG_PATTERN.test(selector)) {
    return {
      safe: false,
      reason: 'The selector includes a protected page region or control.',
    };
  }

  const lastCompound = getLastCompound(selector);
  if (!lastCompound) {
    return { safe: false, reason: 'The cosmetic selector has no target element.' };
  }
  if (PROTECTED_TAG_PATTERN.test(lastCompound)) {
    return {
      safe: false,
      reason: 'The selector targets a protected page region or control.',
    };
  }
  // Pseudo-class arguments contain selectors of their own; only hooks in the
  // compound target itself count as a specific target.
  const targetWithoutFunctionalPseudo = lastCompound.replace(/\([^)]*\)/g, '()');
  const hasCustomElementTarget = /^[a-z][a-z0-9]*-[a-z0-9-]+/i.test(targetWithoutFunctionalPseudo);
  if (!/[.#[]/.test(targetWithoutFunctionalPseudo) && !hasCustomElementTarget) {
    return {
      safe: false,
      reason: 'The selector must target an explicit class, id, attribute or custom element.',
    };
  }

  if (!input.isException && input.includeDomains.length === 0) {
    if (!selectorHasAdSpecificHook(selector)) {
      return {
        safe: false,
        reason:
          'Generic cosmetic rules need an ad-specific class, id or attribute token so legitimate page content is not hidden.',
      };
    }
  }

  return { safe: true };
}

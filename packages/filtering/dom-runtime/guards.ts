export type ElementSkipReason =
  | 'not-connected'
  | 'protected-tag'
  | 'protected-role'
  | 'protected-token'
  | 'protected-ancestor'
  | 'protected-content'
  | 'video-content'
  | 'interactive-control'
  | 'large-page-region';

export interface ElementRuleSafety {
  generic: boolean;
  adSpecific: boolean;
}

const PROTECTED_TAGS = new Set([
  'HTML',
  'BODY',
  'MAIN',
  'ARTICLE',
  'NAV',
  'HEADER',
  'FOOTER',
  'ASIDE',
  'FORM',
  'VIDEO',
  'AUDIO',
  'IFRAME',
  'INPUT',
  'BUTTON',
  'SELECT',
  'TEXTAREA',
  'LABEL',
  'SCRIPT',
  'STYLE',
  'LINK',
  'META',
  'NOSCRIPT',
  'TEMPLATE',
]);

const PROTECTED_ROLES = new Set([
  'main',
  'navigation',
  'search',
  'banner',
  'contentinfo',
  'form',
]);

const INTERACTIVE_TAGS = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL']);

const PROTECTED_TOKENS = new Set([
  'nav',
  'navbar',
  'navigation',
  'menu',
  'menubar',
  'search',
  'searchbar',
  'searchbox',
  'account',
  'accounts',
  'login',
  'signin',
  'signup',
  'profile',
  'user-menu',
  'masthead',
  'site-header',
  'site-footer',
  'site-nav',
  'article-content',
  'sidebar',
  'video',
  'video-player',
  'player',
  'article',
  'article-body',
  'post-content',
  'entry-content',
  'main-content',
  'movie_player',
  'html5-video-player',
  'ytp-chrome-bottom',
  'ytp-chrome-top',
]);

const PROTECTED_ANCESTOR_SELECTOR =
  'nav, [role="navigation"], [role="search"], form, [contenteditable="true"]';

const PROTECTED_CONTENT_SELECTOR =
  'main, article, nav, form, video, audio, [role="main"], [role="navigation"], [role="search"], [role="banner"], [role="contentinfo"]';

function hasProtectedToken(element: Element): boolean {
  const values = [element.getAttribute('class') ?? '', element.id ?? ''];
  for (const value of values) {
    for (const token of value.toLowerCase().split(/[^a-z0-9_-]+/)) {
      if (token && PROTECTED_TOKENS.has(token)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Element-level safeguard. It runs before every hide operation and is the
 * second line of defence against broad selectors hiding real page content.
 */
export function getElementSkipReason(
  element: Element,
  rule: ElementRuleSafety,
): ElementSkipReason | null {
  if (!element.isConnected) {
    return 'not-connected';
  }
  if (PROTECTED_TAGS.has(element.tagName.toUpperCase())) {
    return 'protected-tag';
  }
  const role = (element.getAttribute('role') ?? '').toLowerCase();
  if (role && PROTECTED_ROLES.has(role)) {
    return 'protected-role';
  }
  if (hasProtectedToken(element)) {
    return 'protected-token';
  }
  const parent = element.parentElement;
  if (parent && parent.closest(PROTECTED_ANCESTOR_SELECTOR)) {
    return 'protected-ancestor';
  }
  if (element.closest(PROTECTED_ANCESTOR_SELECTOR)) {
    return 'protected-ancestor';
  }
  if (INTERACTIVE_TAGS.has(element.tagName.toUpperCase()) && !rule.adSpecific) {
    return 'interactive-control';
  }
  if (element.querySelector('video, audio')) {
    return 'video-content';
  }
  if (element.querySelector(PROTECTED_CONTENT_SELECTOR)) {
    return 'protected-content';
  }
  if (!rule.adSpecific && element.querySelector('iframe')) {
    return 'protected-content';
  }

  const doc = element.ownerDocument;
  const view = doc.defaultView;
  if (view) {
    const rect = element.getBoundingClientRect();
    const viewportWidth = Math.max(view.innerWidth, 1);
    const viewportHeight = Math.max(view.innerHeight, 1);
    const viewportArea = viewportWidth * viewportHeight;
    const area = Math.max(rect.width, 0) * Math.max(rect.height, 0);
    const textLength = (element.textContent ?? '').trim().length;
    if (rule.generic && area > viewportArea * 0.5) {
      return 'large-page-region';
    }
    if (rect.height > viewportHeight * 1.5 && textLength > 500) {
      return 'large-page-region';
    }
    if (!rule.generic && area > viewportArea * 0.6 && textLength > 300) {
      return 'large-page-region';
    }
  }
  return null;
}

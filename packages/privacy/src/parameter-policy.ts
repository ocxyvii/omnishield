export interface TrackingParameterDefinition {
  name: string;
  category: 'analytics' | 'ad-click' | 'email' | 'social' | 'marketing';
  description: string;
}

/**
 * Curated list of known tracking parameters that are safe to remove from
 * ordinary web URLs. Functional, authentication, payment and search
 * parameters are deliberately not in this list and are guarded in code.
 */
export const TRACKING_PARAMETERS: readonly TrackingParameterDefinition[] = Object.freeze([
  { name: 'utm_source', category: 'analytics', description: 'Campaign source' },
  { name: 'utm_medium', category: 'analytics', description: 'Campaign medium' },
  { name: 'utm_campaign', category: 'analytics', description: 'Campaign name' },
  { name: 'utm_term', category: 'analytics', description: 'Campaign search term' },
  { name: 'utm_content', category: 'analytics', description: 'Campaign content variant' },
  { name: 'utm_id', category: 'analytics', description: 'Campaign identifier' },
  { name: 'utm_name', category: 'analytics', description: 'Campaign name' },
  { name: 'utm_cid', category: 'analytics', description: 'Campaign identifier' },
  { name: 'utm_reader', category: 'analytics', description: 'Campaign reader' },
  { name: 'utm_referrer', category: 'analytics', description: 'Campaign referrer' },
  { name: 'gclid', category: 'ad-click', description: 'Google Ads click identifier' },
  { name: 'dclid', category: 'ad-click', description: 'Google Display click identifier' },
  { name: 'gbraid', category: 'ad-click', description: 'Google Ads app-to-web click identifier' },
  { name: 'wbraid', category: 'ad-click', description: 'Google Ads web-to-app click identifier' },
  { name: 'gad_source', category: 'ad-click', description: 'Google Ads source' },
  { name: 'fbclid', category: 'social', description: 'Meta click identifier' },
  { name: 'igshid', category: 'social', description: 'Instagram share identifier' },
  { name: 'msclkid', category: 'ad-click', description: 'Microsoft Ads click identifier' },
  { name: 'ttclid', category: 'social', description: 'TikTok click identifier' },
  { name: 'twclid', category: 'social', description: 'X click identifier' },
  { name: 'yclid', category: 'ad-click', description: 'Yandex click identifier' },
  { name: 'mc_cid', category: 'email', description: 'Mailchimp campaign identifier' },
  { name: 'mc_eid', category: 'email', description: 'Mailchimp subscriber identifier' },
  { name: 'mkt_tok', category: 'email', description: 'Market identification token' },
  { name: '_hsenc', category: 'email', description: 'HubSpot email click token' },
  { name: '_hsmi', category: 'email', description: 'HubSpot email message identifier' },
  { name: 'hsCtaTracking', category: 'email', description: 'HubSpot call-to-action tracking' },
  { name: 'vero_id', category: 'email', description: 'Vero email identifier' },
  { name: 'ml_subscriber', category: 'email', description: 'MailerLite subscriber identifier' },
  { name: 'ml_subscriber_hash', category: 'email', description: 'MailerLite subscriber hash' },
  { name: 'oly_anon_id', category: 'marketing', description: 'Omeda anonymous identifier' },
  { name: 'oly_enc_id', category: 'marketing', description: 'Omeda encoded identifier' },
  { name: 'rb_clickid', category: 'marketing', description: 'Click identifier' },
  { name: 's_cid', category: 'analytics', description: 'Campaign identifier' },
  { name: 'wickedid', category: 'marketing', description: 'Wicked Reports click identifier' },
  { name: 'ref_src', category: 'social', description: 'Referrer source' },
  { name: 'ref_url', category: 'social', description: 'Referrer URL' },
] satisfies TrackingParameterDefinition[]);

export const TRACKING_PARAMETER_NAMES: readonly string[] = Object.freeze(
  TRACKING_PARAMETERS.map((entry) => entry.name),
);

const TRACKING_PARAMETER_SET = new Set(TRACKING_PARAMETER_NAMES.map((name) => name.toLowerCase()));

/**
 * Functionality that must never be removed or disturbed. If a URL contains
 * any of these keys, parameter removal is skipped for the whole URL.
 */
export const PROTECTED_FUNCTIONAL_PARAMETERS: readonly string[] = Object.freeze([
  'token',
  'access_token',
  'id_token',
  'refresh_token',
  'auth',
  'authorization',
  'code',
  'state',
  'nonce',
  'signature',
  'sig',
  'key',
  'api_key',
  'apikey',
  'password',
  'pwd',
  'session',
  'sessionid',
  'sid',
  'oauth_token',
  'oauth_verifier',
  'redirect_uri',
  'redirect',
  'return',
  'returnurl',
  'next',
  'callback',
  'payment',
  'payment_id',
  'payment_intent',
  'card',
  'cvv',
  'account',
  'account_id',
  'invoice',
  'order',
  'order_id',
  'q',
  'query',
  'search',
  's',
  'lang',
  'locale',
]);

const PROTECTED_PARAMETER_SET = new Set(PROTECTED_FUNCTIONAL_PARAMETERS);

const SENSITIVE_PATH_SEGMENTS = [
  '/auth',
  '/oauth',
  '/login',
  '/signin',
  '/sign-in',
  '/register',
  '/signup',
  '/sign-up',
  '/account',
  '/session',
  '/reset',
  '/verify',
  '/checkout',
  '/payment',
  '/pay',
  '/billing',
  '/cart',
  '/purchase',
  '/order',
  '/orders',
  '/subscribe',
  '/wallet',
  '/transfer',
  '/admin',
  '/settings',
];

function normalizeDomain(value: string): string {
  return value.trim().toLowerCase().replace(/\.+$/, '');
}

function matchesDomain(hostname: string, listed: readonly string[]): boolean {
  return listed.some(
    (entry) =>
      hostname === entry || hostname === `www.${entry}` || hostname.endsWith(`.${entry}`),
  );
}

function isSensitivePath(pathname: string): boolean {
  const path = pathname.toLowerCase();
  return SENSITIVE_PATH_SEGMENTS.some(
    (segment) => path === segment || path.startsWith(`${segment}/`) || path.includes(`${segment}/`),
  );
}

export type ParameterSkipReason =
  | 'invalid-url'
  | 'unsupported-scheme'
  | 'disabled'
  | 'site-exception'
  | 'sensitive-path'
  | 'protected-parameter';

export interface ParameterPolicyOptions {
  enabled: boolean;
  protectionEnabled?: boolean;
  pausedSites?: readonly string[];
  parameterExceptionSites?: readonly string[];
}

export interface ParameterPolicyResult {
  changed: boolean;
  originalUrl: string;
  url: string;
  removedParameters: string[];
  preservedParameters: string[];
  skippedReason: ParameterSkipReason | null;
}

function safeDecodeComponent(value: string): string {
  const spaced = value.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

function readKey(segment: string): string {
  const equals = segment.indexOf('=');
  return safeDecodeComponent(equals === -1 ? segment : segment.slice(0, equals));
}

function normalizeParameterKey(key: string): string {
  return key.trim().toLowerCase();
}

export function isTrackingParameter(key: string): boolean {
  return TRACKING_PARAMETER_SET.has(normalizeParameterKey(key));
}

export function isProtectedFunctionalParameter(key: string): boolean {
  return PROTECTED_PARAMETER_SET.has(normalizeParameterKey(key));
}

/**
 * Remove only curated tracking parameters from a URL. Preserve the exact
 * fragment, the path, the host and every other parameter in original order
 * and encoding. Never remove an unknown parameter.
 */
export function applyTrackingParameterPolicy(
  rawUrl: string,
  options: ParameterPolicyOptions,
): ParameterPolicyResult {
  const unchanged = (skippedReason: ParameterSkipReason): ParameterPolicyResult => ({
    changed: false,
    originalUrl: rawUrl,
    url: rawUrl,
    removedParameters: [],
    preservedParameters: [],
    skippedReason,
  });

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return unchanged('invalid-url');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return unchanged('unsupported-scheme');
  }
  if (!options.enabled || options.protectionEnabled === false) {
    return unchanged('disabled');
  }
  const hostname = normalizeDomain(parsed.hostname);
  const exceptions = [...(options.pausedSites ?? []), ...(options.parameterExceptionSites ?? [])];
  if (hostname && matchesDomain(hostname, exceptions)) {
    return unchanged('site-exception');
  }
  if (isSensitivePath(parsed.pathname)) {
    return unchanged('sensitive-path');
  }

  const hashIndex = rawUrl.indexOf('#');
  const beforeHash = hashIndex === -1 ? rawUrl : rawUrl.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : rawUrl.slice(hashIndex);
  const queryIndex = beforeHash.indexOf('?');
  if (queryIndex === -1) {
    return {
      changed: false,
      originalUrl: rawUrl,
      url: rawUrl,
      removedParameters: [],
      preservedParameters: [],
      skippedReason: null,
    };
  }
  const base = beforeHash.slice(0, queryIndex);
  const query = beforeHash.slice(queryIndex + 1);
  if (!query) {
    return {
      changed: false,
      originalUrl: rawUrl,
      url: rawUrl,
      removedParameters: [],
      preservedParameters: [],
      skippedReason: null,
    };
  }

  const segments = query.split('&');
  const keys = segments.map((segment) => readKey(segment));
  if (keys.some((key) => isProtectedFunctionalParameter(key))) {
    return unchanged('protected-parameter');
  }

  const kept: string[] = [];
  const removedParameters: string[] = [];
  const preservedParameters: string[] = [];
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index] ?? '';
    const key = keys[index] ?? '';
    if (!key) {
      kept.push(segment);
      continue;
    }
    if (isTrackingParameter(key)) {
      removedParameters.push(key);
    } else {
      kept.push(segment);
      preservedParameters.push(key);
    }
  }

  if (removedParameters.length === 0) {
    return {
      changed: false,
      originalUrl: rawUrl,
      url: rawUrl,
      removedParameters: [],
      preservedParameters,
      skippedReason: null,
    };
  }

  const keptQuery = kept.filter((segment) => segment.length > 0).join('&');
  const nextUrl = `${base}${keptQuery ? `?${keptQuery}` : ''}${hash}`;
  return {
    changed: nextUrl !== rawUrl,
    originalUrl: rawUrl,
    url: nextUrl,
    removedParameters,
    preservedParameters,
    skippedReason: null,
  };
}

/** Extract only the names of curated tracking parameters present in a URL. */
export function findTrackingParametersInUrl(rawUrl: string): string[] {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const key of parsed.searchParams.keys()) {
    if (isTrackingParameter(key) && !found.includes(key)) {
      found.push(key);
    }
  }
  return found;
}

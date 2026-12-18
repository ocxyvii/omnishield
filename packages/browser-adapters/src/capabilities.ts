import type {
  BrowserCapabilities,
  BrowserTarget,
  BrowserNetworkCapabilities,
} from '@omnishield/shared';

export const BROWSER_TARGETS: readonly BrowserTarget[] = [
  'chrome',
  'edge',
  'firefox',
  'brave',
  'opera',
  'vivaldi',
  'unknown',
];

export interface BrowserProfile {
  target: Exclude<BrowserTarget, 'unknown'>;
  label: string;
  engine: 'chromium' | 'gecko';
  manifestVersion: number;
  hostAccessNote: string;
  storageBehavior: string;
  updateBehavior: BrowserCapabilities['updateBehavior'];
  fallbackQuotas: {
    maxStaticRules: number;
    maxDynamicRules: number;
    maxSessionRules: number;
    maxRegexRules: number;
    maxEnabledStaticRulesets: number;
  };
  notes: string[];
}

const CHROMIUM_HOST_NOTE =
  'Chromium grants host permissions during install after the user accepts the permission prompt. Content scripts run on matching http/https pages.';
const CHROMIUM_UPDATE_BEHAVIOR: BrowserCapabilities['updateBehavior'] = {
  staticData: 'Bundled rulesets and the bundled threat snapshot update with the extension package.',
  filterLists: 'URL filter lists check for updates every 12 hours with retry backoff, can be checked manually, and keep last good content and rules active on failure.',
  threatFeeds: 'The malicious-domain feed updates only when the user requests it.',
};

export const BROWSER_PROFILES: Record<Exclude<BrowserTarget, 'unknown'>, BrowserProfile> = {
  chrome: {
    target: 'chrome',
    label: 'Google Chrome',
    engine: 'chromium',
    manifestVersion: 3,
    hostAccessNote: CHROMIUM_HOST_NOTE,
    storageBehavior: 'chrome.storage.local is asynchronous and persists in the browser profile.',
    updateBehavior: {
      ...CHROMIUM_UPDATE_BEHAVIOR,
      staticData: 'Bundled data updates through the Chrome Web Store or manual extension updates.',
    },
    fallbackQuotas: {
      maxStaticRules: 30000,
      maxDynamicRules: 30000,
      maxSessionRules: 5000,
      maxRegexRules: 1000,
      maxEnabledStaticRulesets: 50,
    },
    notes: ['Chrome branded builds may block command-line side-loading. Store or policy installs are the supported distribution path.'],
  },
  edge: {
    target: 'edge',
    label: 'Microsoft Edge',
    engine: 'chromium',
    manifestVersion: 3,
    hostAccessNote: CHROMIUM_HOST_NOTE,
    storageBehavior: 'chrome.storage.local is asynchronous and persists in the browser profile.',
    updateBehavior: {
      ...CHROMIUM_UPDATE_BEHAVIOR,
      staticData: 'Bundled data updates through Microsoft Edge Add-ons or manual extension updates.',
    },
    fallbackQuotas: {
      maxStaticRules: 30000,
      maxDynamicRules: 30000,
      maxSessionRules: 5000,
      maxRegexRules: 1000,
      maxEnabledStaticRulesets: 50,
    },
    notes: ['Edge uses the Chromium extension APIs and extension packaging differs from Chrome.'],
  },
  brave: {
    target: 'brave',
    label: 'Brave',
    engine: 'chromium',
    manifestVersion: 3,
    hostAccessNote: CHROMIUM_HOST_NOTE,
    storageBehavior: 'chrome.storage.local is asynchronous and persists in the Brave profile.',
    updateBehavior: {
      ...CHROMIUM_UPDATE_BEHAVIOR,
      staticData: 'Bundled data updates through manual extension updates or a future Chrome Web Store listing.',
    },
    fallbackQuotas: {
      maxStaticRules: 30000,
      maxDynamicRules: 30000,
      maxSessionRules: 5000,
      maxRegexRules: 1000,
      maxEnabledStaticRulesets: 50,
    },
    notes: ['Brave has its own Shields feature. OmniShield keeps its own rules and does not change Brave Shields settings.'],
  },
  opera: {
    target: 'opera',
    label: 'Opera',
    engine: 'chromium',
    manifestVersion: 3,
    hostAccessNote: CHROMIUM_HOST_NOTE,
    storageBehavior: 'chrome.storage.local is asynchronous and persists in the Opera profile.',
    updateBehavior: {
      ...CHROMIUM_UPDATE_BEHAVIOR,
      staticData: 'Bundled data updates through the Opera add-ons store or manual extension updates.',
    },
    fallbackQuotas: {
      maxStaticRules: 30000,
      maxDynamicRules: 30000,
      maxSessionRules: 5000,
      maxRegexRules: 1000,
      maxEnabledStaticRulesets: 50,
    },
    notes: ['Opera accepts Chromium MV3 builds. Verify each Opera release before claiming store readiness.'],
  },
  vivaldi: {
    target: 'vivaldi',
    label: 'Vivaldi',
    engine: 'chromium',
    manifestVersion: 3,
    hostAccessNote: CHROMIUM_HOST_NOTE,
    storageBehavior: 'chrome.storage.local is asynchronous and persists in the Vivaldi profile.',
    updateBehavior: {
      ...CHROMIUM_UPDATE_BEHAVIOR,
      staticData: 'Bundled data updates through manual extension updates. Vivaldi has no dedicated extension store.',
    },
    fallbackQuotas: {
      maxStaticRules: 30000,
      maxDynamicRules: 30000,
      maxSessionRules: 5000,
      maxRegexRules: 1000,
      maxEnabledStaticRulesets: 50,
    },
    notes: ['Vivaldi uses the Chromium extension engine without its own extension store.'],
  },
  firefox: {
    target: 'firefox',
    label: 'Mozilla Firefox',
    engine: 'gecko',
    manifestVersion: 3,
    hostAccessNote:
      'Firefox MV3 asks the user to grant site access for content scripts and host permissions. Network blocking rules can still load, but page-level cosmetic scripts need this grant. Temporary test add-ons can override the grant.',
    storageBehavior: 'browser.storage.local is promise-based and persists in the Firefox profile.',
    updateBehavior: {
      staticData: 'Bundled data updates through addons.mozilla.org or a signed self-distributed update manifest.',
      filterLists: 'URL filter lists check for updates every 12 hours with retry backoff, can be checked manually, and keep last good content and rules active on failure.',
      threatFeeds: 'The malicious-domain feed updates only when the user requests it.',
    },
    fallbackQuotas: {
      maxStaticRules: 30000,
      maxDynamicRules: 5000,
      maxSessionRules: 5000,
      maxRegexRules: 1000,
      maxEnabledStaticRulesets: 50,
    },
    notes: [
      'Firefox MV3 uses a non-persistent background event page. It does not use a Chrome service worker.',
      'Firefox exposes a promise-based browser.* API. The Firefox adapter uses that API and maps it to the shared ports.',
    ],
  },
};

export interface CapabilityProbe {
  manifestVersion: number;
  userAgent: string;
  /** Build-time target from scripts/build-browser.ts. */
  buildTarget?: string;
  /** True when navigator.brave is present in the page or worker. */
  braveAvailable?: boolean;
  runtime: {
    storage: boolean;
    tabs: boolean;
    action: boolean;
    dnr: boolean;
    dnrMethods: Partial<Record<keyof BrowserNetworkCapabilities, boolean>> & {
      staticRulesets?: boolean;
      dynamicRules?: boolean;
      sessionRules?: boolean;
      regexRules?: boolean;
      redirectTransform?: boolean;
      debugFeedback?: boolean;
    };
    dnrQuotas?: Partial<{
      maxStaticRules: number;
      maxDynamicRules: number;
      maxSessionRules: number;
      maxRegexRules: number;
      maxEnabledStaticRulesets: number;
    }>;
    permissionsRequest: boolean;
  };
}

function isBrowserTarget(value: string): value is BrowserTarget {
  return (BROWSER_TARGETS as readonly string[]).includes(value);
}

export function detectBrowserTarget(input: {
  buildTarget?: string;
  userAgent: string;
  braveAvailable?: boolean;
}): BrowserTarget {
  if (input.buildTarget && isBrowserTarget(input.buildTarget)) {
    return input.buildTarget;
  }
  const ua = input.userAgent;
  if (/Firefox\//i.test(ua)) {
    return 'firefox';
  }
  if (/Edg\//i.test(ua)) {
    return 'edge';
  }
  if (/OPR\//i.test(ua)) {
    return 'opera';
  }
  if (/Vivaldi/i.test(ua)) {
    return 'vivaldi';
  }
  if (input.braveAvailable) {
    return 'brave';
  }
  if (/Chrome\//i.test(ua) || /Chromium\//i.test(ua)) {
    return 'chrome';
  }
  return 'unknown';
}

function positiveNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Builds a capability snapshot from runtime probes and the target profile.
 * Runtime probes win over table defaults. Missing APIs are reported false.
 */
export function detectBrowserCapabilities(probe: CapabilityProbe): BrowserCapabilities {
  const target = detectBrowserTarget({
    buildTarget: probe.buildTarget,
    userAgent: probe.userAgent,
    braveAvailable: probe.braveAvailable,
  });
  const profile = target === 'unknown' ? null : BROWSER_PROFILES[target];
  const quotas = probe.runtime.dnrQuotas ?? {};
  const fallback = profile?.fallbackQuotas;
  // Only report a DNR method when the runtime probe found it. A profile
  // fallback must never turn a missing API into an available feature.
  const networkFiltering: BrowserNetworkCapabilities = {
    staticRulesets: Boolean(probe.runtime.dnr && probe.runtime.dnrMethods.staticRulesets === true),
    dynamicRules: Boolean(probe.runtime.dnr && probe.runtime.dnrMethods.dynamicRules === true),
    sessionRules: Boolean(probe.runtime.dnr && probe.runtime.dnrMethods.sessionRules === true),
    regexRules: Boolean(probe.runtime.dnr && probe.runtime.dnrMethods.regexRules === true),
    redirectTransform: Boolean(
      probe.runtime.dnr && probe.runtime.dnrMethods.redirectTransform === true,
    ),
    debugFeedback: Boolean(probe.runtime.dnr && probe.runtime.dnrMethods.debugFeedback === true),
    maxStaticRules:
      positiveNumber(quotas.maxStaticRules) ?? fallback?.maxStaticRules ?? null,
    maxDynamicRules:
      positiveNumber(quotas.maxDynamicRules) ?? fallback?.maxDynamicRules ?? null,
    maxSessionRules:
      positiveNumber(quotas.maxSessionRules) ?? fallback?.maxSessionRules ?? null,
    maxRegexRules:
      positiveNumber(quotas.maxRegexRules) ?? fallback?.maxRegexRules ?? null,
    maxEnabledStaticRulesets:
      positiveNumber(quotas.maxEnabledStaticRulesets) ??
      fallback?.maxEnabledStaticRulesets ??
      null,
  };

  const notes = profile ? [...profile.notes] : ['Unknown browser target. Only basic APIs are reported.'];
  if (!probe.runtime.permissionsRequest) {
    notes.push('The permissions.request API is not available. Per-origin permission prompts are disabled.');
  }

  const unsupportedFeatures: string[] = [];
  if (!networkFiltering.dynamicRules) {
    unsupportedFeatures.push('Dynamic declarativeNetRequest rules are not available. Filter-list deployment is limited.');
  }
  if (!networkFiltering.sessionRules) {
    unsupportedFeatures.push('Session declarativeNetRequest rules are not available. Tracker, parameter and threat-feed rules cannot deploy.');
  }
  if (!networkFiltering.redirectTransform) {
    unsupportedFeatures.push('declarativeNetRequest redirect transforms are not available. Safe tracking-parameter removal is disabled.');
  }
  if (!networkFiltering.debugFeedback) {
    unsupportedFeatures.push('Rule-match debug feedback is not available. Live network counters show Unavailable, not zero.');
  }
  if (!probe.runtime.permissionsRequest) {
    unsupportedFeatures.push('Per-origin permission requests are not available in this browser context.');
  }
  if (!probe.runtime.action) {
    unsupportedFeatures.push('Toolbar badge API is not available. Badge text is disabled.');
  }

  return {
    browser: target,
    browserLabel: profile?.label ?? 'Unknown browser',
    engine: profile?.engine ?? 'unknown',
    manifestVersion: probe.manifestVersion,
    storage: probe.runtime.storage,
    storageArea: 'local',
    storageBehavior: profile?.storageBehavior ?? 'Local storage behavior is unknown for this browser.',
    tabs: probe.runtime.tabs,
    actionBadge: probe.runtime.action,
    declarativeNetRequest: probe.runtime.dnr,
    networkFiltering,
    dnrFeedback: networkFiltering.debugFeedback,
    contentScripts: {
      allFrames: true,
      runAtDocumentIdle: true,
      hostAccessNote:
        profile?.hostAccessNote ?? 'Host access behavior is unknown for this browser.',
    },
    permissions: {
      hostPermissions: true,
      optionalHostPermissions: true,
      permissionsRequest: probe.runtime.permissionsRequest,
      note:
        target === 'firefox'
          ? 'Firefox MV3 host access is user-granted. The build requests http and https access.'
          : 'The build requests http and https host permissions for safe DNR redirect transforms. Optional host permissions remain declared for the existing URL list flow.',
    },
    updateBehavior: profile?.updateBehavior ?? {
      staticData: 'Unknown update path.',
      filterLists: 'URL filter lists check for updates every 12 hours with retry backoff, can be checked manually, and keep last good content and rules active on failure.',
      threatFeeds: 'User-triggered updates only.',
    },
    unsupportedFeatures,
    notes,
  };
}

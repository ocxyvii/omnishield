import { describe, expect, it } from 'vitest';
import {
  BROWSER_PROFILES,
  BROWSER_TARGETS,
  detectBrowserCapabilities,
  detectBrowserTarget,
  type CapabilityProbe,
} from '@omnishield/browser-adapters';

const ALL_DNR_METHODS = {
  staticRulesets: true,
  dynamicRules: true,
  sessionRules: true,
  regexRules: true,
  redirectTransform: true,
  debugFeedback: true,
} as const;

type ProbeOverrides = Omit<Partial<CapabilityProbe>, 'runtime'> & {
  runtime?: Partial<CapabilityProbe['runtime']>;
};

function probe(overrides: ProbeOverrides = {}): CapabilityProbe {
  const { runtime = {}, ...rest } = overrides;
  return {
    manifestVersion: 3,
    userAgent: '',
    buildTarget: 'chrome',
    ...rest,
    runtime: {
      storage: true,
      tabs: true,
      action: true,
      dnr: true,
      dnrMethods: { ...ALL_DNR_METHODS },
      permissionsRequest: true,
      ...runtime,
    },
  };
}

describe('cross-browser target detection', () => {
  it('uses the build target when the build script sets one', () => {
    expect(
      detectBrowserTarget({
        buildTarget: 'opera',
        userAgent: 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36',
      }),
    ).toBe('opera');
    expect(
      detectBrowserTarget({
        buildTarget: 'vivaldi',
        userAgent: 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36',
      }),
    ).toBe('vivaldi');
  });

  it('detects browser families from runtime signals without a build target', () => {
    expect(
      detectBrowserTarget({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0',
      }),
    ).toBe('firefox');
    expect(
      detectBrowserTarget({
        userAgent: 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0',
      }),
    ).toBe('edge');
    expect(
      detectBrowserTarget({
        userAgent: 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36 OPR/122.0.0.0',
      }),
    ).toBe('opera');
    expect(
      detectBrowserTarget({
        userAgent: 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36 Vivaldi/8.3.0.0',
      }),
    ).toBe('vivaldi');
    expect(
      detectBrowserTarget({
        userAgent: 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36',
        braveAvailable: true,
      }),
    ).toBe('brave');
    expect(
      detectBrowserTarget({
        userAgent: 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36',
      }),
    ).toBe('chrome');
    expect(detectBrowserTarget({ userAgent: 'curl/8.0' })).toBe('unknown');
  });
});

describe('browser capability profiles', () => {
  it('covers all Stage 7 targets and does not include Safari', () => {
    expect([...BROWSER_TARGETS]).toEqual([
      'chrome',
      'edge',
      'firefox',
      'brave',
      'opera',
      'vivaldi',
      'unknown',
    ]);
    expect([...BROWSER_TARGETS]).not.toContain('safari');
    for (const target of ['chrome', 'edge', 'firefox', 'brave', 'opera', 'vivaldi'] as const) {
      const profile = BROWSER_PROFILES[target];
      expect(profile.target).toBe(target);
      expect(profile.manifestVersion).toBe(3);
      expect(profile.fallbackQuotas.maxStaticRules).toBeGreaterThan(0);
      expect(profile.fallbackQuotas.maxDynamicRules).toBeGreaterThan(0);
      expect(profile.fallbackQuotas.maxSessionRules).toBeGreaterThan(0);
      expect(profile.fallbackQuotas.maxRegexRules).toBeGreaterThan(0);
      expect(profile.fallbackQuotas.maxEnabledStaticRulesets).toBeGreaterThan(0);
      expect(profile.updateBehavior.staticData.length).toBeGreaterThan(10);
      expect(profile.storageBehavior.length).toBeGreaterThan(10);
    }
    expect(BROWSER_PROFILES.firefox.engine).toBe('gecko');
    for (const target of ['chrome', 'edge', 'brave', 'opera', 'vivaldi'] as const) {
      expect(BROWSER_PROFILES[target].engine).toBe('chromium');
    }
    expect(BROWSER_PROFILES.firefox.fallbackQuotas.maxDynamicRules).toBe(5000);
    expect(BROWSER_PROFILES.chrome.fallbackQuotas.maxDynamicRules).toBe(30000);
  });

  it('reports Firefox runtime probes and discloses the missing rule-match feedback', () => {
    const capabilities = detectBrowserCapabilities(
      probe({
        buildTarget: 'firefox',
        userAgent: 'Mozilla/5.0 Gecko/20100101 Firefox/150.0',
        runtime: {
          dnrMethods: { ...ALL_DNR_METHODS, debugFeedback: false },
        },
      }),
    );
    expect(capabilities).toMatchObject({
      browser: 'firefox',
      browserLabel: 'Mozilla Firefox',
      engine: 'gecko',
      manifestVersion: 3,
      dnrFeedback: false,
    });
    expect(capabilities.networkFiltering).toMatchObject({
      staticRulesets: true,
      dynamicRules: true,
      sessionRules: true,
      regexRules: true,
      redirectTransform: true,
      debugFeedback: false,
      maxStaticRules: 30000,
      maxDynamicRules: 5000,
      maxSessionRules: 5000,
      maxRegexRules: 1000,
      maxEnabledStaticRulesets: 50,
    });
    expect(capabilities.unsupportedFeatures).toEqual([
      'Rule-match debug feedback is not available. Live network counters show Unavailable, not zero.',
    ]);
    expect(capabilities.notes.some((note) => note.includes('background event page'))).toBe(true);
    expect(capabilities.contentScripts.hostAccessNote).toContain('grant site access');
  });

  it('uses runtime quotas ahead of profile fallbacks', () => {
    const capabilities = detectBrowserCapabilities(
      probe({
        buildTarget: 'edge',
        runtime: {
          dnrQuotas: { maxStaticRules: 12345, maxDynamicRules: 6789, maxSessionRules: 4321 },
        },
      }),
    );
    expect(capabilities.networkFiltering.maxStaticRules).toBe(12345);
    expect(capabilities.networkFiltering.maxDynamicRules).toBe(6789);
    expect(capabilities.networkFiltering.maxSessionRules).toBe(4321);
    expect(capabilities.networkFiltering.maxRegexRules).toBe(1000);
  });

  it('does not assume DNR methods are present when the probe omits them', () => {
    const capabilities = detectBrowserCapabilities(
      probe({
        buildTarget: 'chrome',
        runtime: { dnrMethods: {} },
      }),
    );
    expect(capabilities.networkFiltering).toMatchObject({
      staticRulesets: false,
      dynamicRules: false,
      sessionRules: false,
      regexRules: false,
      redirectTransform: false,
      debugFeedback: false,
    });
    expect(capabilities.unsupportedFeatures).toEqual(
      expect.arrayContaining([
        'Dynamic declarativeNetRequest rules are not available. Filter-list deployment is limited.',
        'Session declarativeNetRequest rules are not available. Tracker, parameter and threat-feed rules cannot deploy.',
        'declarativeNetRequest redirect transforms are not available. Safe tracking-parameter removal is disabled.',
        'Rule-match debug feedback is not available. Live network counters show Unavailable, not zero.',
      ]),
    );
  });

  it('reports missing APIs and permissions as unavailable rather than guessing', () => {
    const capabilities = detectBrowserCapabilities(
      probe({
        buildTarget: 'vivaldi',
        runtime: {
          dnr: false,
          storage: false,
          tabs: false,
          action: false,
          permissionsRequest: false,
        },
      }),
    );
    expect(capabilities).toMatchObject({
      browser: 'vivaldi',
      engine: 'chromium',
      storage: false,
      tabs: false,
      actionBadge: false,
      declarativeNetRequest: false,
      dnrFeedback: false,
    });
    expect(capabilities.networkFiltering.staticRulesets).toBe(false);
    expect(capabilities.networkFiltering.dynamicRules).toBe(false);
    expect(capabilities.networkFiltering.sessionRules).toBe(false);
    expect(capabilities.networkFiltering.redirectTransform).toBe(false);
    expect(capabilities.permissions.permissionsRequest).toBe(false);
    expect(capabilities.unsupportedFeatures).toEqual(
      expect.arrayContaining([
        'Per-origin permission requests are not available in this browser context.',
        'Toolbar badge API is not available. Badge text is disabled.',
      ]),
    );
    expect(capabilities.notes.some((note) => note.includes('permissions.request'))).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import {
  FINGERPRINTING_PROTECTION_DOCUMENTATION,
  TRACKER_DOMAIN_REGISTRY,
  TRACKING_PARAMETER_NAMES,
  buildPrivacySessionRules,
} from '@omnishield/privacy';
import { validateDnrRules, type DnrRule } from '@omnishield/filtering';

const baseOptions = {
  protectionEnabled: true,
  trackingProtectionEnabled: true,
  safeParameterRemovalEnabled: true,
  maliciousDomainProtectionEnabled: true,
  pausedSites: [],
  parameterExceptionSites: [],
  maliciousDomains: [{ domain: 'malicious.example.test', sourceTitle: 'Test Threat Feed' }],
};

function toDnrRules(options = baseOptions): DnrRule[] {
  return buildPrivacySessionRules(options).rules as unknown as DnrRule[];
}

describe('tracker intelligence registry and rules', () => {
  it('contains unique ASCII tracker domains across the supported categories', () => {
    const domains = TRACKER_DOMAIN_REGISTRY.map((entry) => entry.domain);
    expect(new Set(domains).size).toBe(domains.length);
    for (const domain of domains) {
      expect(domain).toMatch(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/);
    }
    const kinds = new Set(TRACKER_DOMAIN_REGISTRY.map((entry) => entry.kind));
    expect(kinds).toEqual(
      new Set([
        'analytics',
        'ad-attribution',
        'tracking-pixel',
        'tracking-redirect',
        'cross-site-tracker',
        'fingerprinting',
      ]),
    );
  });

  it('builds third-party tracker rules and keeps main-frame navigation open except tracking redirects', () => {
    const result = buildPrivacySessionRules(baseOptions);
    const trackerMeta = result.metadata.filter((item) => item.kind === 'tracker');
    const fingerprintMeta = result.metadata.filter((item) => item.kind === 'fingerprinting');
    expect(trackerMeta.length).toBeGreaterThan(20);
    expect(fingerprintMeta.length).toBeGreaterThanOrEqual(3);
    for (const meta of [...trackerMeta, ...fingerprintMeta]) {
      const rule = result.rules.find((item) => item.id === meta.ruleId);
      expect(rule).toBeDefined();
      expect(rule?.condition.domainType).toBe('thirdParty');
      expect(rule?.condition.requestDomains).toHaveLength(1);
      expect(rule?.action.type).toBe('block');
      if (meta.trackerKind === 'tracking-redirect') {
        expect(rule?.condition.excludedResourceTypes).toBeUndefined();
      } else {
        expect(rule?.condition.excludedResourceTypes).toEqual(['main_frame']);
      }
      expect(meta.reason).toContain('not labelled as malware');
    }
    expect(validateDnrRules(toDnrRules())).toEqual([]);
  });

  it('builds a conservative parameter-removal rule with exclusions', () => {
    const result = buildPrivacySessionRules({
      ...baseOptions,
      pausedSites: ['paused.example.test'],
      parameterExceptionSites: ['exception.example.test'],
    });
    const parameterRule = result.rules.find((rule) => rule.action.type === 'redirect');
    expect(parameterRule).toBeDefined();
    expect(parameterRule?.condition.resourceTypes).toEqual(['main_frame']);
    expect(parameterRule?.condition.requestMethods).toEqual(['get']);
    expect(parameterRule?.condition.excludedInitiatorDomains).toEqual([
      'exception.example.test',
      'paused.example.test',
    ]);
    expect(parameterRule?.action.redirect?.transform?.queryTransform?.removeParams).toEqual(
      TRACKING_PARAMETER_NAMES,
    );
    expect(parameterRule?.action.redirect?.transform?.queryTransform?.removeParams).toContain(
      'utm_source',
    );
    expect(parameterRule?.action.redirect?.transform?.queryTransform?.removeParams).not.toContain(
      'token',
    );
    expect(parameterRule?.action.redirect?.transform?.queryTransform?.removeParams).not.toContain(
      'q',
    );
    expect(parameterRule?.action.redirect?.transform?.queryTransform?.removeParams).not.toContain(
      'ref',
    );
  });

  it('builds distinct malicious-domain rules with paused-site exclusions', () => {
    const result = buildPrivacySessionRules({
      ...baseOptions,
      pausedSites: ['paused.example.test'],
    });
    const malicious = result.metadata.filter((item) => item.kind === 'malicious-domain');
    expect(malicious).toHaveLength(1);
    expect(malicious[0]).toMatchObject({
      category: 'malvertising',
      sourceList: 'Threat feed: Test Threat Feed',
    });
    expect(malicious[0]?.reason).toContain('not a judgement about the website itself');
    const rule = result.rules.find((item) => item.id === malicious[0]?.ruleId);
    expect(rule?.condition.requestDomains).toEqual(['malicious.example.test']);
    expect(rule?.condition.excludedInitiatorDomains).toEqual(['paused.example.test']);
    expect(rule?.priority).toBeGreaterThan(40);
  });

  it('removes all privacy rules when protection or the specific setting is off', () => {
    expect(buildPrivacySessionRules({ ...baseOptions, protectionEnabled: false }).rules).toEqual([]);
    const noTracking = buildPrivacySessionRules({ ...baseOptions, trackingProtectionEnabled: false });
    expect(noTracking.metadata.some((item) => item.category === 'tracking' && item.kind !== 'tracking-parameter')).toBe(false);
    const noParameter = buildPrivacySessionRules({ ...baseOptions, safeParameterRemovalEnabled: false });
    expect(noParameter.metadata.some((item) => item.kind === 'tracking-parameter')).toBe(false);
    const noMalicious = buildPrivacySessionRules({ ...baseOptions, maliciousDomainProtectionEnabled: false });
    expect(noMalicious.metadata.some((item) => item.kind === 'malicious-domain')).toBe(false);
    expect(
      noMalicious.rules.some((rule) => rule.condition.requestDomains?.includes('malicious.example.test')),
    ).toBe(false);
    expect(noMalicious.rules.some((rule) => rule.action.type === 'redirect')).toBe(true);
  });

  it('rejects unsafe redirect transforms during local validation', () => {
    const unsafe = [
      {
        id: 1,
        priority: 10,
        action: { type: 'redirect', redirect: { extensionPath: '//evil.example/remote.js' } },
        condition: { urlFilter: '*', resourceTypes: ['main_frame'], requestMethods: ['get'] },
      },
      {
        id: 2,
        priority: 10,
        action: {
          type: 'redirect',
          redirect: {
            transform: {
              queryTransform: { removeParams: ['utm_source'], addOrReplaceParams: [] },
            },
          },
        },
        condition: { urlFilter: '*', resourceTypes: ['main_frame'], requestMethods: ['get'] },
      },
      {
        id: 3,
        priority: 10,
        action: {
          type: 'redirect',
          redirect: { transform: { queryTransform: { removeParams: ['utm_source'] } } },
        },
        condition: { urlFilter: '*', resourceTypes: ['main_frame'], requestMethods: ['post'] },
      },
      {
        id: 4,
        priority: 10,
        action: {
          type: 'redirect',
          redirect: { transform: { queryTransform: { removeParams: ['bad param'] } } },
        },
        condition: { urlFilter: '*', resourceTypes: ['main_frame'], requestMethods: ['get'] },
      },
      {
        id: 5,
        priority: 10,
        action: { type: 'redirect', redirect: { extensionPath: 'https://evil.example/remote' } },
        condition: { urlFilter: '*', resourceTypes: ['main_frame'] },
      },
    ] as unknown as DnrRule[];
    const issues = validateDnrRules(unsafe);
    expect(issues.length).toBeGreaterThanOrEqual(5);
  });

  it('documents fingerprinting limits and avoids API spoofing claims', () => {
    expect(FINGERPRINTING_PROTECTION_DOCUMENTATION.protects.length).toBeGreaterThan(2);
    expect(FINGERPRINTING_PROTECTION_DOCUMENTATION.doesNotProtect.join(' ')).toContain(
      'First-party',
    );
    expect(FINGERPRINTING_PROTECTION_DOCUMENTATION.avoidedTechniques.join(' ')).toContain(
      'Randomising',
    );
    expect(FINGERPRINTING_PROTECTION_DOCUMENTATION.fingerprintingDomainsBlocked).toContain(
      'fingerprintjs.com',
    );
  });
});

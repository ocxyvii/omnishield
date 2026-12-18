import { describe, expect, it } from 'vitest';
import {
  BUNDLED_FILTER_LISTS,
  BUNDLED_RULESET_RULES,
  DeploymentManager,
  compileNetworkRules,
  normalizeParsedList,
  parseFilterList,
  type DesiredDeploymentState,
  type DesiredStaticRuleset,
  type DnrRule,
} from '@omnishield/filtering';
import { FakeDnrPort } from '../helpers/fake-dnr';

const STATIC_COUNTS: Record<string, number> = Object.fromEntries(
  BUNDLED_FILTER_LISTS.map((definition) => [
    definition.rulesetId,
    BUNDLED_RULESET_RULES[definition.rulesetId]?.length ?? 0,
  ]),
);

function staticRulesets(disabled: string[] = []): DesiredStaticRuleset[] {
  return BUNDLED_FILTER_LISTS.map((definition) => ({
    id: definition.rulesetId,
    enabled: !disabled.includes(definition.rulesetId),
    rules: BUNDLED_RULESET_RULES[definition.rulesetId] ?? [],
  }));
}

function compileText(text: string, listId = 'dynamic-list'): DnrRule[] {
  return compileNetworkRules([
    normalizeParsedList(parseFilterList({ listId, category: 'custom', text })),
  ]).rules;
}

function desired(
  options: {
    disabledStatic?: string[];
    dynamicText?: string;
    sessionText?: string;
  } = {},
): DesiredDeploymentState {
  return {
    staticRulesets: staticRulesets(options.disabledStatic ?? []),
    dynamicRules: options.dynamicText ? compileText(options.dynamicText) : [],
    ...(options.sessionText ? { sessionRules: compileText(options.sessionText, 'session') } : {}),
  };
}

describe('deployment manager: apply, compare and verify', () => {
  it('applies a fresh deployment, then reports unchanged for identical desired state', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    const target = desired({ dynamicText: '/custom/a.js$script' });

    const first = await manager.deploy(target);
    expect(first).toMatchObject({
      status: 'applied',
      activeRulesets: ['advertising', 'analytics', 'annoyances', 'malvertising', 'social', 'tracking'],
      dynamicRuleCount: 1,
      sessionRuleCount: 0,
      diagnostics: [],
    });
    expect([...port.enabledRulesets].sort()).toEqual(first.activeRulesets);
    expect(port.dynamicRules).toHaveLength(1);
    expect(first.installedDynamicRuleIds).toEqual(port.dynamicRules.map((rule) => rule.id));

    const second = await manager.deploy(target);
    expect(second.status).toBe('unchanged');
    expect(second.dynamicRuleCount).toBe(1);
    expect(port.dynamicRules).toHaveLength(1);
  });

  it('updates static rulesets, replaces dynamic rules and manages session rules', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    await manager.deploy(desired({ dynamicText: '/custom/a.js$script' }));

    const changed = await manager.deploy(
      desired({ disabledStatic: ['advertising'], dynamicText: '/custom/b.js$script' }),
    );
    expect(changed.status).toBe('applied');
    expect(port.enabledRulesets.has('advertising')).toBe(false);
    expect(port.enabledRulesets.has('tracking')).toBe(true);
    expect(port.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/custom/b.js']);
    expect(changed.activeRulesets).not.toContain('advertising');

    const withSession = await manager.deploy({
      ...desired({ disabledStatic: ['advertising'], dynamicText: '/custom/b.js$script' }),
      sessionRules: compileText('/session/only.js$script', 'session'),
    });
    expect(withSession.status).toBe('applied');
    expect(withSession.sessionRuleCount).toBe(1);
    expect(port.sessionRules.map((rule) => rule.condition.urlFilter)).toEqual([
      '/session/only.js',
    ]);

    const none = await manager.deploy({
      staticRulesets: staticRulesets(['advertising', 'tracking', 'analytics', 'malvertising', 'annoyances', 'social']),
      dynamicRules: [],
      sessionRules: [],
    });
    expect(none.status).toBe('applied');
    expect(none.activeRulesets).toEqual([]);
    expect(none.dynamicRuleCount).toBe(0);
    expect(none.sessionRuleCount).toBe(0);
    expect(port.enabledRulesets.size).toBe(0);
    expect(port.dynamicRules).toEqual([]);
    expect(port.sessionRules).toEqual([]);

    const emptyAgain = await manager.deploy({
      staticRulesets: staticRulesets(['advertising', 'tracking', 'analytics', 'malvertising', 'annoyances', 'social']),
      dynamicRules: [],
      sessionRules: [],
    });
    expect(emptyAgain.status).toBe('unchanged');
  });
});

describe('deployment manager: preflight validation and capacity', () => {
  it('fails before changing state when static capacity is exhausted', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    port.availableStaticRuleCount = 0;
    const manager = new DeploymentManager(port);

    const result = await manager.deploy(desired());
    expect(result.status).toBe('failed');
    expect(result.diagnostics.map((item) => item.code)).toContain('capacity-exceeded');
    expect(result.message).toContain('available');
    expect(port.enabledRulesets.size).toBe(0);
  });

  it('accounts for currently enabled rulesets when checking static capacity', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    port.enabledRulesets.add('advertising');
    port.enabledRulesets.add('tracking');
    port.availableStaticRuleCount = 11;
    const manager = new DeploymentManager(port);

    const result = await manager.deploy(desired());
    // availableStatic = 11 - 11 = 0; current enabled rules = 11; desired = 22.
    expect(result.status).toBe('failed');
    expect(result.diagnostics.map((item) => item.code)).toContain('capacity-exceeded');
    expect([...port.enabledRulesets].sort()).toEqual(['advertising', 'tracking']);
  });

  it('reports a failed capacity read and unknown or mismatched static rulesets', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    port.failAvailableStaticCount = true;
    const manager = new DeploymentManager(port);
    const readFail = await manager.deploy(desired());
    expect(readFail.status).toBe('failed');
    expect(readFail.diagnostics.map((item) => item.code)).toContain('read-failed');

    port.failAvailableStaticCount = false;
    const unknown = await manager.deploy({
      staticRulesets: [
        ...staticRulesets(),
        { id: 'not-bundled', enabled: true, rules: [] },
      ],
      dynamicRules: [],
    });
    expect(unknown.status).toBe('failed');
    expect(unknown.diagnostics.map((item) => item.code)).toContain('unknown-ruleset');

    const wrongRules = await manager.deploy({
      staticRulesets: [
        ...staticRulesets().slice(1),
        { id: 'advertising', enabled: true, rules: [] },
      ],
      dynamicRules: [],
    });
    expect(wrongRules.status).toBe('failed');
    expect(wrongRules.diagnostics.map((item) => item.code)).toContain('validation-failed');
    expect(port.enabledRulesets.size).toBe(0);
  });

  it('rejects unsafe redirect quota exhaustion and invalid dynamic rules during preflight', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    const unsafeRules: DnrRule[] = Array.from({ length: 5001 }, (_, index) => ({
      id: index + 1,
      priority: 10,
      action: { type: 'redirect', redirect: { extensionPath: '/redirect/noop.js' } },
      condition: { urlFilter: `/redirect-${index}` },
    }));
    const oversized = await manager.deploy({
      staticRulesets: staticRulesets(),
      dynamicRules: unsafeRules,
    });
    expect(oversized.status).toBe('failed');
    expect(oversized.diagnostics.map((item) => item.code)).toContain('capacity-exceeded');
    expect(port.dynamicRules).toEqual([]);

    const base = compileText('/valid.js$script')[0]!;
    const duplicate = await manager.deploy({
      staticRulesets: staticRulesets(),
      dynamicRules: [base, { ...base }],
    });
    expect(duplicate.status).toBe('failed');
    expect(duplicate.diagnostics.map((item) => item.code)).toContain('validation-failed');
    expect(port.dynamicRules).toEqual([]);
  });

  it('rejects browser-unsupported regular expressions before installing anything', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    port.unsupportedRegexes.add('tracker[0-9]+\\.js');
    const target = desired({ dynamicText: '/tracker[0-9]+\\.js/$script' });
    // The parser reads the leading and closing slashes as a regex literal.
    const regexRule = compileText('/tracker[0-9]+\\.js/$script')[0];
    if (!regexRule?.condition.regexFilter) {
      throw new Error('Expected a compiled regex rule.');
    }
    port.unsupportedRegexes.add(regexRule.condition.regexFilter);

    const result = await manager.deploy(target);
    expect(result.status).toBe('failed');
    expect(result.diagnostics.map((item) => item.code)).toContain('regex-unsupported');
    expect(port.enabledRulesets.size).toBe(0);
    expect(port.dynamicRules).toEqual([]);

    port.failRegexCheck = true;
    const checkFailed = await manager.deploy(target);
    expect(checkFailed.status).toBe('failed');
    expect(checkFailed.diagnostics.map((item) => item.code)).toContain('regex-unsupported');
  });

  it('reports read failures without touching installed state', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    await manager.deploy(desired({ dynamicText: '/custom/a.js$script' }));
    const beforeEnabled = [...port.enabledRulesets];
    const beforeDynamic = structuredClone(port.dynamicRules);

    port.failReads = true;
    const result = await manager.deploy(desired({ dynamicText: '/custom/b.js$script' }));
    expect(result.status).toBe('failed');
    expect(result.diagnostics.map((item) => item.code)).toContain('read-failed');
    port.failReads = false;
    expect([...port.enabledRulesets]).toEqual(beforeEnabled);
    expect(port.dynamicRules).toEqual(beforeDynamic);
  });
});

describe('deployment manager: failure rollback and last-good preservation', () => {
  it('preserves existing dynamic rules when a dynamic update fails', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    await manager.deploy(desired({ dynamicText: '/custom/old.js$script' }));
    const oldRules = structuredClone(port.dynamicRules);

    port.failNextUpdateDynamicRules = new Error('browser quota reached');
    const result = await manager.deploy(desired({ dynamicText: '/custom/new.js$script' }));
    expect(result.status).toBe('failed');
    expect(result.diagnostics.map((item) => item.code)).toContain('apply-failed');
    expect(port.dynamicRules).toEqual(oldRules);
    expect(port.enabledRulesets.size).toBe(6);
    expect(result.activeRulesets).toHaveLength(6);

    // The port recovers and the next deployment succeeds.
    const retry = await manager.deploy(desired({ dynamicText: '/custom/new.js$script' }));
    expect(retry.status).toBe('applied');
    expect(port.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/custom/new.js']);
  });

  it('restores dynamic rules when enabling a replacement static ruleset fails', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    const allIds = ['advertising', 'tracking', 'analytics', 'malvertising', 'annoyances', 'social'];
    await manager.deploy(
      desired({ disabledStatic: allIds, dynamicText: '/custom/old.js$script' }),
    );
    const beforeDynamic = structuredClone(port.dynamicRules);
    const beforeEnabled = [...port.enabledRulesets];

    // Dynamic rules update first, then enabling the static replacement fails.
    port.failNextUpdateEnabledRulesets = new Error('static install failed');
    const result = await manager.deploy(desired({ dynamicText: '/custom/new.js$script' }));
    expect(result.status).toBe('rolled-back');
    expect(result.diagnostics.map((item) => item.code)).toContain('apply-failed');
    expect(port.dynamicRules).toEqual(beforeDynamic);
    expect([...port.enabledRulesets]).toEqual(beforeEnabled);
    expect(port.enabledRulesets.size).toBe(0);

    // The failure flag was consumed; the retry installs both layers.
    const retry = await manager.deploy(desired({ dynamicText: '/custom/new.js$script' }));
    expect(retry.status).toBe('applied');
    expect(port.enabledRulesets.size).toBe(6);
    expect(port.dynamicRules.map((rule) => rule.condition.urlFilter)).toEqual(['/custom/new.js']);
  });

  it('restores previously enabled rulesets when disabling old rulesets fails after enabling new ones', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    await manager.deploy(
      desired({ disabledStatic: ['tracking', 'analytics', 'malvertising', 'annoyances', 'social'] }),
    );
    expect([...port.enabledRulesets]).toEqual(['advertising']);

    port.failOnDisableRulesetId = 'advertising';
    const result = await manager.deploy(
      desired({ disabledStatic: ['advertising', 'analytics', 'malvertising', 'annoyances'] }),
    );
    // Desired enables social and disables advertising; disabling fails after social was enabled.
    expect(result.status).toBe('rolled-back');
    expect(result.diagnostics.map((item) => item.code)).toContain('apply-failed');
    expect(port.enabledRulesets.has('advertising')).toBe(true);
    expect(port.enabledRulesets.has('social')).toBe(false);
    expect(result.activeRulesets).toEqual(['advertising']);
  });

  it('rolls back to previous rules when post-install verification fails', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    await manager.deploy(desired({ dynamicText: '/custom/old.js$script' }));
    const oldRules = structuredClone(port.dynamicRules);

    port.corruptAfterNextDynamicUpdate = true;
    const result = await manager.deploy(desired({ dynamicText: '/custom/new.js$script' }));
    expect(result.status).toBe('rolled-back');
    expect(result.diagnostics.map((item) => item.code)).toContain('verify-failed');
    expect(port.dynamicRules).toEqual(oldRules);
    expect(result.installedDynamicRuleIds).toEqual(oldRules.map((rule) => rule.id));
    expect(result.message).toContain('previous working configuration was restored');

    const retry = await manager.deploy(desired({ dynamicText: '/custom/new.js$script' }));
    expect(retry.status).toBe('applied');
  });

  it('rolls back session rules when session verification fails', async () => {
    const port = new FakeDnrPort(STATIC_COUNTS);
    const manager = new DeploymentManager(port);
    await manager.deploy(desired());
    port.failNextUpdateSessionRules = new Error('session limit reached');
    const failed = await manager.deploy(desired({ sessionText: '/session/x.js$script' }));
    expect(failed.status).toBe('failed');
    expect(port.sessionRules).toEqual([]);
    expect(failed.activeRulesets).toHaveLength(6);
  });
});

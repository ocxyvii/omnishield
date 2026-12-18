import type {
  DnrMatchedRuleDebug,
  DnrPort,
  DnrRule,
  DnrUpdateRulesOptions,
  DnrUpdateRulesetsOptions,
  RegexSupportResult,
} from '@omnishield/filtering';

/** In-memory declarativeNetRequest port with failure injection for tests. */
export class FakeDnrPort implements DnrPort {
  enabledRulesets = new Set<string>();
  dynamicRules: DnrRule[] = [];
  sessionRules: DnrRule[] = [];
  availableStaticRuleCount = 30_000;
  unsupportedRegexes = new Set<string>();

  failNextUpdateDynamicRules: Error | null = null;
  failNextUpdateSessionRules: Error | null = null;
  failNextUpdateEnabledRulesets: Error | null = null;
  failOnDisableRulesetId: string | null = null;
  failAddDynamicRuleIds = new Set<number>();
  failAvailableStaticCount = false;
  failRegexCheck = false;
  failReads = false;

  corruptAfterNextDynamicUpdate = false;
  private corruptDynamicActive = false;
  private staticRuleCounts = new Map<string, number>();
  private debugListeners = new Set<(info: DnrMatchedRuleDebug) => void>();

  emitRuleMatchedDebug(info: DnrMatchedRuleDebug): void {
    for (const listener of this.debugListeners) {
      listener(info);
    }
  }

  onRuleMatchedDebug(listener: (info: DnrMatchedRuleDebug) => void): () => void {
    this.debugListeners.add(listener);
    return () => this.debugListeners.delete(listener);
  }

  constructor(bundledRuleCounts: Record<string, number> = {}) {
    for (const [id, count] of Object.entries(bundledRuleCounts)) {
      this.staticRuleCounts.set(id, count);
    }
  }

  setStaticRuleCount(id: string, count: number): void {
    this.staticRuleCounts.set(id, count);
  }

  async getDynamicRules(): Promise<DnrRule[]> {
    if (this.failReads) {
      throw new Error('dynamic rules read failed');
    }
    return this.corruptDynamicActive ? [] : structuredClone(this.dynamicRules);
  }

  async getSessionRules(): Promise<DnrRule[]> {
    if (this.failReads) {
      throw new Error('session rules read failed');
    }
    return structuredClone(this.sessionRules);
  }

  async updateDynamicRules(options: DnrUpdateRulesOptions): Promise<void> {
    if (this.failNextUpdateDynamicRules) {
      const error = this.failNextUpdateDynamicRules;
      this.failNextUpdateDynamicRules = null;
      throw error;
    }
    if (options.addRules.some((rule) => this.failAddDynamicRuleIds.has(rule.id))) {
      throw new Error('browser rejected a dynamic rule');
    }
    const removed = new Set(options.removeRuleIds);
    this.dynamicRules = [
      ...this.dynamicRules.filter((rule) => !removed.has(rule.id)),
      ...structuredClone(options.addRules),
    ];
    if (this.corruptAfterNextDynamicUpdate) {
      this.corruptAfterNextDynamicUpdate = false;
      this.corruptDynamicActive = true;
    } else {
      this.corruptDynamicActive = false;
    }
  }

  async updateSessionRules(options: DnrUpdateRulesOptions): Promise<void> {
    if (this.failNextUpdateSessionRules) {
      const error = this.failNextUpdateSessionRules;
      this.failNextUpdateSessionRules = null;
      throw error;
    }
    const removed = new Set(options.removeRuleIds);
    this.sessionRules = [
      ...this.sessionRules.filter((rule) => !removed.has(rule.id)),
      ...structuredClone(options.addRules),
    ];
  }

  async getEnabledRulesets(): Promise<string[]> {
    if (this.failReads) {
      throw new Error('enabled rulesets read failed');
    }
    return [...this.enabledRulesets];
  }

  async updateEnabledRulesets(options: DnrUpdateRulesetsOptions): Promise<void> {
    if (this.failNextUpdateEnabledRulesets) {
      const error = this.failNextUpdateEnabledRulesets;
      this.failNextUpdateEnabledRulesets = null;
      throw error;
    }
    if (
      this.failOnDisableRulesetId &&
      options.disableRulesetIds?.includes(this.failOnDisableRulesetId)
    ) {
      throw new Error('browser rejected disabling the static ruleset');
    }
    for (const id of options.enableRulesetIds ?? []) {
      this.enabledRulesets.add(id);
    }
    for (const id of options.disableRulesetIds ?? []) {
      this.enabledRulesets.delete(id);
    }
  }

  async getAvailableStaticRuleCount(): Promise<number> {
    if (this.failAvailableStaticCount) {
      throw new Error('static capacity read failed');
    }
    const enabledRuleCount = [...this.enabledRulesets].reduce(
      (total, id) => total + (this.staticRuleCounts.get(id) ?? 0),
      0,
    );
    return Math.max(0, this.availableStaticRuleCount - enabledRuleCount);
  }

  async isRegexSupported(regex: string): Promise<RegexSupportResult> {
    if (this.failRegexCheck) {
      throw new Error('regex capability check failed');
    }
    if (this.unsupportedRegexes.has(regex)) {
      return { isSupported: false, reason: 'RE2 syntax is not supported by this test browser' };
    }
    return { isSupported: true };
  }
}

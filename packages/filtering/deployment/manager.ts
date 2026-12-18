import {
  DNR_LIMITS,
  validateDnrRules,
  type DnrRule,
} from '../compiler/index';
import { BUNDLED_RULESET_RULES } from '../subscriptions/bundled';
import type {
  DeploymentDiagnostic,
  DeploymentManagerOptions,
  DeploymentResult,
  DesiredDeploymentState,
  DnrPort,
  InstalledDeploymentState,
} from './types';

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableValue);
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      // Firefox DNR returns unset optional fields as null. Chrome omits them.
      // Ignore null/undefined so the same rule compares equal across browsers.
      if (entry !== undefined && entry !== null) {
        sorted[key] = stableValue(entry);
      }
    }
    return sorted;
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

function rulesEqual(left: readonly DnrRule[], right: readonly DnrRule[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const sortedLeft = [...left].sort((a, b) => a.id - b.id);
  const sortedRight = [...right].sort((a, b) => a.id - b.id);
  return stableStringify(sortedLeft) === stableStringify(sortedRight);
}

function stringSetsEqual(left: readonly string[], right: readonly string[]): boolean {
  const sortedLeft = [...new Set(left)].sort();
  const sortedRight = [...new Set(right)].sort();
  return (
    sortedLeft.length === sortedRight.length &&
    sortedLeft.every((value, index) => value === sortedRight[index])
  );
}

function zeroState(): InstalledDeploymentState {
  return { enabledRulesets: [], dynamicRules: [], sessionRules: [] };
}

/**
 * Plans, applies, verifies and rolls back declarativeNetRequest deployments.
 * A failed replacement never removes the previous working configuration.
 */
export class DeploymentManager {
  private readonly bundledRulesets: Record<string, DnrRule[]>;

  constructor(
    private readonly port: DnrPort,
    options: DeploymentManagerOptions = {},
  ) {
    this.bundledRulesets = options.bundledRulesets ?? BUNDLED_RULESET_RULES;
  }

  private async readInstalled(): Promise<InstalledDeploymentState> {
    const [enabledRulesets, dynamicRules, sessionRules] = await Promise.all([
      this.port.getEnabledRulesets(),
      this.port.getDynamicRules(),
      this.port.getSessionRules(),
    ]);
    return {
      enabledRulesets: [...enabledRulesets],
      dynamicRules: [...dynamicRules],
      sessionRules: [...sessionRules],
    };
  }

  private async preflight(
    desired: DesiredDeploymentState,
    installed: InstalledDeploymentState,
  ): Promise<DeploymentDiagnostic[]> {
    const diagnostics: DeploymentDiagnostic[] = [];
    const sessionRules = desired.sessionRules ?? [];
    const enabledDesired = desired.staticRulesets.filter((ruleset) => ruleset.enabled);
    const knownIds = new Set(Object.keys(this.bundledRulesets));

    for (const ruleset of desired.staticRulesets) {
      if (!knownIds.has(ruleset.id)) {
        diagnostics.push({
          code: 'unknown-ruleset',
          severity: 'error',
          message: `Static ruleset "${ruleset.id}" is not in the bundled ruleset manifest.`,
        });
      } else if (!rulesEqual(ruleset.rules, this.bundledRulesets[ruleset.id] ?? [])) {
        diagnostics.push({
          code: 'validation-failed',
          severity: 'error',
          message: `Static ruleset "${ruleset.id}" does not match the bundled build artifacts.`,
        });
      }
    }

    if (enabledDesired.length > DNR_LIMITS.MAX_NUMBER_OF_ENABLED_STATIC_RULESETS) {
      diagnostics.push({
        code: 'capacity-exceeded',
        severity: 'error',
        message: `Enabling ${enabledDesired.length} static rulesets exceeds the limit of ${DNR_LIMITS.MAX_NUMBER_OF_ENABLED_STATIC_RULESETS}.`,
      });
    }
    if (desired.staticRulesets.length > DNR_LIMITS.MAX_NUMBER_OF_STATIC_RULESETS) {
      diagnostics.push({
        code: 'capacity-exceeded',
        severity: 'error',
        message: `The build declares more than ${DNR_LIMITS.MAX_NUMBER_OF_STATIC_RULESETS} static rulesets.`,
      });
    }

    const enabledRuleCount = enabledDesired.reduce((total, ruleset) => {
      return total + (this.bundledRulesets[ruleset.id]?.length ?? 0);
    }, 0);
    const currentEnabledRuleCount = installed.enabledRulesets.reduce(
      (total, id) => total + (this.bundledRulesets[id]?.length ?? 0),
      0,
    );

    let availableStatic = 0;
    try {
      availableStatic = await this.port.getAvailableStaticRuleCount();
    } catch {
      diagnostics.push({
        code: 'read-failed',
        severity: 'error',
        message: 'Could not read available static rule capacity.',
      });
    }
    if (enabledRuleCount > availableStatic + currentEnabledRuleCount) {
      diagnostics.push({
        code: 'capacity-exceeded',
        severity: 'error',
        message: `The deployment needs ${enabledRuleCount} static rules, but only ${availableStatic + currentEnabledRuleCount} are available.`,
      });
    }

    const staticRuleIssues = enabledDesired.flatMap((ruleset) =>
      validateDnrRules(this.bundledRulesets[ruleset.id] ?? []).map((issue) => ({
        ruleset: ruleset.id,
        issue,
      })),
    );
    for (const entry of staticRuleIssues) {
      diagnostics.push({
        code: 'validation-failed',
        severity: 'error',
        message: `Static ruleset "${entry.ruleset}" rule ${entry.issue.ruleId ?? 'unknown'}: ${entry.issue.message}`,
      });
    }

    const dynamicIssues = validateDnrRules(desired.dynamicRules).map(
      (issue) => `Dynamic rule ${issue.ruleId ?? 'unknown'}: ${issue.message}`,
    );
    const sessionIssues = validateDnrRules(sessionRules).map(
      (issue) => `Session rule ${issue.ruleId ?? 'unknown'}: ${issue.message}`,
    );
    for (const message of [...dynamicIssues, ...sessionIssues]) {
      diagnostics.push({ code: 'validation-failed', severity: 'error', message });
    }

    if (desired.dynamicRules.length > DNR_LIMITS.MAX_NUMBER_OF_DYNAMIC_RULES) {
      diagnostics.push({
        code: 'capacity-exceeded',
        severity: 'error',
        message: `Dynamic rule count ${desired.dynamicRules.length} exceeds ${DNR_LIMITS.MAX_NUMBER_OF_DYNAMIC_RULES}.`,
      });
    }
    if (sessionRules.length > DNR_LIMITS.MAX_NUMBER_OF_SESSION_RULES) {
      diagnostics.push({
        code: 'capacity-exceeded',
        severity: 'error',
        message: `Session rule count ${sessionRules.length} exceeds ${DNR_LIMITS.MAX_NUMBER_OF_SESSION_RULES}.`,
      });
    }

    const dynamicUnsafe = desired.dynamicRules.filter(
      (rule) => rule.action.type === 'redirect',
    ).length;
    if (dynamicUnsafe > DNR_LIMITS.MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES) {
      diagnostics.push({
        code: 'capacity-exceeded',
        severity: 'error',
        message: `Unsafe dynamic rule count ${dynamicUnsafe} exceeds ${DNR_LIMITS.MAX_NUMBER_OF_UNSAFE_DYNAMIC_RULES}.`,
      });
    }
    const staticRegex = enabledDesired.reduce(
      (total, ruleset) =>
        total +
        (this.bundledRulesets[ruleset.id] ?? []).filter((rule) => Boolean(rule.condition.regexFilter))
          .length,
      0,
    );
    const dynamicRegex = desired.dynamicRules.filter((rule) =>
      Boolean(rule.condition.regexFilter),
    ).length;
    const sessionRegex = sessionRules.filter((rule) => Boolean(rule.condition.regexFilter)).length;
    if (staticRegex + dynamicRegex + sessionRegex > DNR_LIMITS.MAX_NUMBER_OF_REGEX_RULES) {
      diagnostics.push({
        code: 'capacity-exceeded',
        severity: 'error',
        message: `Regular-expression rule count ${staticRegex + dynamicRegex + sessionRegex} exceeds ${DNR_LIMITS.MAX_NUMBER_OF_REGEX_RULES}.`,
      });
    }

    for (const [label, rules] of [
      ['Dynamic', desired.dynamicRules],
      ['Session', sessionRules],
    ] as const) {
      for (const rule of rules) {
        if (!rule.condition.regexFilter) {
          continue;
        }
        try {
          const support = await this.port.isRegexSupported(rule.condition.regexFilter);
          if (!support.isSupported) {
            diagnostics.push({
              code: 'regex-unsupported',
              severity: 'error',
              message: `${label} rule ${rule.id}: ${support.reason ?? 'regular expression is not supported by this browser'}.`,
            });
          }
        } catch {
          diagnostics.push({
            code: 'regex-unsupported',
            severity: 'error',
            message: `${label} rule ${rule.id}: browser regex capability check failed.`,
          });
        }
      }
    }

    return diagnostics;
  }

  private async rollback(
    before: InstalledDeploymentState,
    desired: DesiredDeploymentState,
  ): Promise<DeploymentDiagnostic[]> {
    const diagnostics: DeploymentDiagnostic[] = [];

    let current: InstalledDeploymentState;
    try {
      current = await this.readInstalled();
    } catch {
      current = zeroState();
    }

    const desiredDynamicIds = desired.dynamicRules.map((rule) => rule.id);
    const desiredSessionIds = (desired.sessionRules ?? []).map((rule) => rule.id);
    try {
      if (!rulesEqual(current.dynamicRules, before.dynamicRules)) {
        await this.port.updateDynamicRules({
          removeRuleIds: [
            ...new Set([
              ...current.dynamicRules.map((rule) => rule.id),
              ...desiredDynamicIds,
            ]),
          ],
          addRules: before.dynamicRules,
        });
      }
    } catch {
      diagnostics.push({
        code: 'rollback-failed',
        severity: 'error',
        message: 'Could not restore the previous dynamic rules.',
      });
    }

    try {
      if (!rulesEqual(current.sessionRules, before.sessionRules)) {
        await this.port.updateSessionRules({
          removeRuleIds: [
            ...new Set([
              ...current.sessionRules.map((rule) => rule.id),
              ...desiredSessionIds,
            ]),
          ],
          addRules: before.sessionRules,
        });
      }
    } catch {
      diagnostics.push({
        code: 'rollback-failed',
        severity: 'error',
        message: 'Could not restore the previous session rules.',
      });
    }

    try {
      const enableRulesetIds = before.enabledRulesets.filter(
        (id) => !current.enabledRulesets.includes(id),
      );
      const disableRulesetIds = current.enabledRulesets.filter(
        (id) => !before.enabledRulesets.includes(id),
      );
      if (enableRulesetIds.length > 0 || disableRulesetIds.length > 0) {
        await this.port.updateEnabledRulesets({ enableRulesetIds, disableRulesetIds });
      }
    } catch {
      diagnostics.push({
        code: 'rollback-failed',
        severity: 'error',
        message: 'Could not restore the previous enabled static rulesets.',
      });
    }

    return diagnostics;
  }

  async deploy(desired: DesiredDeploymentState): Promise<DeploymentResult> {
    const failed = (
      message: string,
      diagnostics: DeploymentDiagnostic[],
      installed: InstalledDeploymentState,
    ): DeploymentResult => ({
      status: 'failed',
      message,
      activeRulesets: installed.enabledRulesets,
      dynamicRuleCount: installed.dynamicRules.length,
      sessionRuleCount: installed.sessionRules.length,
      diagnostics,
      installedDynamicRuleIds: installed.dynamicRules.map((rule) => rule.id),
    });

    let before: InstalledDeploymentState;
    try {
      before = await this.readInstalled();
    } catch {
      return {
        status: 'failed',
        message: 'Could not read the installed declarativeNetRequest state.',
        activeRulesets: [],
        dynamicRuleCount: 0,
        sessionRuleCount: 0,
        diagnostics: [
          {
            code: 'read-failed',
            severity: 'error',
            message: 'Reading installed dynamic, session or static rules failed.',
          },
        ],
        installedDynamicRuleIds: [],
      };
    }

    const preflightDiagnostics = await this.preflight(desired, before);
    if (preflightDiagnostics.length > 0) {
      return failed(
        preflightDiagnostics[0]?.message ?? 'Deployment validation failed.',
        preflightDiagnostics,
        before,
      );
    }

    const sessionRules = desired.sessionRules ?? [];
    const desiredEnabledIds = desired.staticRulesets
      .filter((ruleset) => ruleset.enabled)
      .map((ruleset) => ruleset.id)
      .sort();
    const staticChanged = !stringSetsEqual(before.enabledRulesets, desiredEnabledIds);
    const dynamicChanged = !rulesEqual(before.dynamicRules, desired.dynamicRules);
    const sessionChanged = !rulesEqual(before.sessionRules, sessionRules);

    if (!staticChanged && !dynamicChanged && !sessionChanged) {
      return {
        status: 'unchanged',
        message: 'Installed rules already match the desired state.',
        activeRulesets: [...before.enabledRulesets].sort(),
        dynamicRuleCount: before.dynamicRules.length,
        sessionRuleCount: before.sessionRules.length,
        diagnostics: [],
        installedDynamicRuleIds: before.dynamicRules.map((rule) => rule.id),
      };
    }

    const diagnostics: DeploymentDiagnostic[] = [];
    const newlyEnabled = desiredEnabledIds.filter((id) => !before.enabledRulesets.includes(id));
    const toDisable = before.enabledRulesets.filter((id) => !desiredEnabledIds.includes(id));
    let dynamicTouched = false;
    let sessionTouched = false;
    let staticTouched = false;

    try {
      if (dynamicChanged) {
        await this.port.updateDynamicRules({
          removeRuleIds: before.dynamicRules.map((rule) => rule.id),
          addRules: desired.dynamicRules,
        });
        dynamicTouched = true;
      }
      // Enable replacement static rulesets before disabling old ones so a
      // working configuration is never deleted first.
      if (staticChanged) {
        if (newlyEnabled.length > 0) {
          await this.port.updateEnabledRulesets({ enableRulesetIds: newlyEnabled });
          staticTouched = true;
        }
        const enabledAfterAdd = await this.port.getEnabledRulesets();
        for (const id of newlyEnabled) {
          if (!enabledAfterAdd.includes(id)) {
            throw new Error(`Static ruleset "${id}" was not enabled by the browser.`);
          }
        }
        if (toDisable.length > 0) {
          await this.port.updateEnabledRulesets({ disableRulesetIds: toDisable });
          staticTouched = true;
        }
      }
      if (sessionChanged) {
        await this.port.updateSessionRules({
          removeRuleIds: before.sessionRules.map((rule) => rule.id),
          addRules: sessionRules,
        });
        sessionTouched = true;
      }

      const after = await this.readInstalled();
      const staticVerified = stringSetsEqual(after.enabledRulesets, desiredEnabledIds);
      const dynamicVerified = rulesEqual(after.dynamicRules, desired.dynamicRules);
      const sessionVerified = rulesEqual(after.sessionRules, sessionRules);
      if (!staticVerified || !dynamicVerified || !sessionVerified) {
        const message = 'Installed rules did not match the desired state after deployment.';
        diagnostics.push({ code: 'verify-failed', severity: 'error', message });
        const rollbackDiagnostics = await this.rollback(before, desired);
        diagnostics.push(...rollbackDiagnostics);
        const rollbackOk = rollbackDiagnostics.length === 0;
        const restored = rollbackOk ? await this.readInstalled().catch(() => zeroState()) : zeroState();
        return {
          status: rollbackOk ? 'rolled-back' : 'failed',
          message: rollbackOk
            ? 'Deployment verification failed. The previous working configuration was restored.'
            : 'Deployment verification failed and rollback was incomplete.',
          activeRulesets: restored.enabledRulesets,
          dynamicRuleCount: restored.dynamicRules.length,
          sessionRuleCount: restored.sessionRules.length,
          diagnostics,
          installedDynamicRuleIds: restored.dynamicRules.map((rule) => rule.id),
        };
      }

      return {
        status: 'applied',
        message: `Applied deployment: ${desiredEnabledIds.length} static rulesets, ${desired.dynamicRules.length} dynamic rules, ${sessionRules.length} session rules.`,
        activeRulesets: desiredEnabledIds,
        dynamicRuleCount: desired.dynamicRules.length,
        sessionRuleCount: sessionRules.length,
        diagnostics: [],
        installedDynamicRuleIds: after.dynamicRules.map((rule) => rule.id),
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown deployment error.';
      diagnostics.push({
        code: 'apply-failed',
        severity: 'error',
        message: `Deployment failed: ${reason}`,
      });
      let rollbackDiagnostics: DeploymentDiagnostic[] = [];
      if (dynamicTouched || sessionTouched || staticTouched) {
        rollbackDiagnostics = await this.rollback(before, desired);
        diagnostics.push(...rollbackDiagnostics);
      }
      const rollbackOk = rollbackDiagnostics.length === 0;
      const restored = await this.readInstalled().catch(() => before);
      return {
        status: dynamicTouched || sessionTouched || staticTouched
          ? rollbackOk
            ? 'rolled-back'
            : 'failed'
          : 'failed',
        message:
          dynamicTouched || sessionTouched || staticTouched
            ? rollbackOk
              ? 'Deployment failed. The previous working configuration was restored.'
              : 'Deployment failed and rollback was incomplete.'
            : 'Deployment failed before any installed state changed.',
        activeRulesets: restored.enabledRulesets,
        dynamicRuleCount: restored.dynamicRules.length,
        sessionRuleCount: restored.sessionRules.length,
        diagnostics,
        installedDynamicRuleIds: restored.dynamicRules.map((rule) => rule.id),
      };
    }
  }
}

import type { DnrRule } from '../compiler/types';

export interface DnrUpdateRulesOptions {
  removeRuleIds: number[];
  addRules: DnrRule[];
}

export interface DnrUpdateRulesetsOptions {
  enableRulesetIds?: string[];
  disableRulesetIds?: string[];
}

export interface RegexSupportResult {
  isSupported: boolean;
  reason?: string;
}

export interface DnrMatchedRuleDebug {
  ruleId: number;
  /** Static ruleset id, or '_dynamic' / '_session' for dynamic rules. */
  rulesetId: string;
  tabId: number | null;
  url: string;
  requestType?: string;
}

/** Browser-neutral declarativeNetRequest contract used by deployment. */
export interface DnrPort {
  getDynamicRules(): Promise<DnrRule[]>;
  getSessionRules(): Promise<DnrRule[]>;
  updateDynamicRules(options: DnrUpdateRulesOptions): Promise<void>;
  updateSessionRules(options: DnrUpdateRulesOptions): Promise<void>;
  getEnabledRulesets(): Promise<string[]>;
  updateEnabledRulesets(options: DnrUpdateRulesetsOptions): Promise<void>;
  getAvailableStaticRuleCount(): Promise<number>;
  isRegexSupported(regex: string): Promise<RegexSupportResult>;
  /** Development-only feedback API used for real per-rule match counters. */
  onRuleMatchedDebug?(listener: (info: DnrMatchedRuleDebug) => void): () => void;
}

export interface DesiredStaticRuleset {
  id: string;
  enabled: boolean;
  rules: DnrRule[];
}

export interface DesiredDeploymentState {
  staticRulesets: DesiredStaticRuleset[];
  dynamicRules: DnrRule[];
  sessionRules?: DnrRule[];
}

export interface InstalledDeploymentState {
  enabledRulesets: string[];
  dynamicRules: DnrRule[];
  sessionRules: DnrRule[];
}

export type DeploymentDiagnosticCode =
  | 'validation-failed'
  | 'capacity-exceeded'
  | 'regex-unsupported'
  | 'unknown-ruleset'
  | 'read-failed'
  | 'apply-failed'
  | 'verify-failed'
  | 'rollback-failed';

export interface DeploymentDiagnostic {
  code: DeploymentDiagnosticCode;
  severity: 'warn' | 'error';
  message: string;
}

export type DeploymentStatus = 'unchanged' | 'applied' | 'failed' | 'rolled-back';

export interface DeploymentResult {
  status: DeploymentStatus;
  message: string;
  activeRulesets: string[];
  dynamicRuleCount: number;
  sessionRuleCount: number;
  diagnostics: DeploymentDiagnostic[];
  installedDynamicRuleIds: number[];
}

export interface DeploymentManagerOptions {
  now?: () => Date;
  bundledRulesets?: Record<string, DnrRule[]>;
}

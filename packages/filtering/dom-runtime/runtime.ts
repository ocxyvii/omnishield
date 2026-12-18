import type {
  CosmeticAppliedRule,
  CosmeticAppliedRuleReport,
  CosmeticConfig,
  CosmeticPageReport,
  CosmeticRuntimeMetrics,
} from '@omnishield/shared';
import { selectorHasAdSpecificHook } from '../cosmetic/safety';
import { getElementSkipReason } from './guards';

export interface CosmeticRuntimeOptions {
  document?: Document;
  window?: Window;
  debounceMs?: number;
  maxWaitMs?: number;
  maxNodesPerFlush?: number;
  flushBudgetMs?: number;
  now?: () => number;
  nowIso?: () => string;
  onReport?: (report: CosmeticPageReport) => void;
  onNavigation?: (href: string) => void;
}

interface RuntimeRule extends CosmeticAppliedRule {
  adSpecific: boolean;
  hiddenCount: number;
  skippedCount: number;
}

interface HiddenRecord {
  ruleKey: string;
  selector: string;
  previousDisplay: string;
  previousPriority: string;
}

interface MutableMetrics {
  initialScanMs: number;
  initialElementsScanned: number;
  mutationBatches: number;
  mutationRecords: number;
  addedNodesProcessed: number;
  attributeChangesProcessed: number;
  selectorChecks: number;
  restoredElements: number;
  lastFlushMs: number;
  totalProcessingMs: number;
}

const ATTRIBUTE_SELECTOR_PATTERN = /\[\s*([A-Za-z_][\w-]*)/g;

function isElementNode(node: Node): node is Element {
  return node.nodeType === 1;
}

function isHtmlElement(element: Element): element is HTMLElement | SVGElement {
  return 'style' in element;
}

/**
 * Page-level cosmetic runtime.
 * It applies only the rules supplied for the current hostname, processes
 * inserted nodes in debounced batches, records which rule hid each element,
 * and restores everything when rules, navigation or protection changes.
 */
export class CosmeticDomRuntime {
  private readonly doc: Document;
  private readonly win: Window;
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private readonly maxNodesPerFlush: number;
  private readonly flushBudgetMs: number;
  private readonly now: () => number;
  private readonly nowIso: () => string;

  private activeConfig: CosmeticConfig | null = null;
  private activeRules: RuntimeRule[] = [];
  private appliedRevision: string | null = null;
  private activeUrl = '';
  private hidden = new Map<Element, HiddenRecord>();
  private observer: MutationObserver | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingNodes = new Set<Element>();
  private pendingAttributes = new Set<Element>();
  private destroyed = false;

  private metrics: MutableMetrics = {
    initialScanMs: 0,
    initialElementsScanned: 0,
    mutationBatches: 0,
    mutationRecords: 0,
    addedNodesProcessed: 0,
    attributeChangesProcessed: 0,
    selectorChecks: 0,
    restoredElements: 0,
    lastFlushMs: 0,
    totalProcessingMs: 0,
  };

  constructor(private readonly options: CosmeticRuntimeOptions = {}) {
    const win = options.window ?? window;
    const doc = options.document ?? win.document;
    this.win = win;
    this.doc = doc;
    this.debounceMs = options.debounceMs ?? 40;
    this.maxWaitMs = options.maxWaitMs ?? 120;
    this.maxNodesPerFlush = options.maxNodesPerFlush ?? 400;
    this.flushBudgetMs = options.flushBudgetMs ?? 8;
    this.now =
      options.now ??
      (() => {
        const perf = this.win.performance;
        return perf ? perf.now() : Date.now();
      });
    this.nowIso = options.nowIso ?? (() => new Date().toISOString());
  }

  applyConfig(config: CosmeticConfig, options: { force?: boolean } = {}): void {
    if (this.destroyed) {
      return;
    }
    if (!options.force && this.appliedRevision === config.revision) {
      return;
    }
    this.clearTimers();
    this.disconnectObserver();
    this.restoreAllHidden();
    this.pendingNodes.clear();
    this.pendingAttributes.clear();
    this.activeConfig = config;
    this.appliedRevision = config.revision;
    this.activeUrl = this.win.location.href;

    if (!config.enabled) {
      this.activeRules = [];
      this.emitReport();
      return;
    }

    this.activeRules = config.rules.map((rule) => ({
      ...rule,
      adSpecific: selectorHasAdSpecificHook(rule.selector),
      hiddenCount: 0,
      skippedCount: 0,
    }));

    if (this.activeRules.length === 0) {
      this.emitReport();
      return;
    }

    this.startObserver();
    this.initialScan();
    this.emitReport();
  }

  reset(): void {
    this.clearTimers();
    this.disconnectObserver();
    this.restoreAllHidden();
    this.pendingNodes.clear();
    this.pendingAttributes.clear();
    this.activeRules = [];
    this.activeConfig = null;
    this.appliedRevision = null;
    for (const rule of this.activeRules) {
      rule.hiddenCount = 0;
      rule.skippedCount = 0;
    }
  }

  destroy(): void {
    this.reset();
    this.destroyed = true;
  }

  getReport(): CosmeticPageReport {
    const hiddenCount = this.hidden.size;
    const skippedUnsafe = this.activeRules.reduce((total, rule) => total + rule.skippedCount, 0);
    const appliedRules: CosmeticAppliedRuleReport[] = this.activeRules.map((rule) => ({
      ruleKey: rule.ruleKey,
      selector: rule.selector,
      category: rule.category,
      generic: rule.generic,
      sources: rule.sources.map((source) => ({ ...source })),
      hiddenCount: rule.hiddenCount,
      skippedCount: rule.skippedCount,
    }));
    const metrics: CosmeticRuntimeMetrics = {
      ...this.metrics,
      hiddenElements: hiddenCount,
      skippedUnsafe,
      pendingNodes: this.pendingNodes.size + this.pendingAttributes.size,
      observerActive: this.observer !== null,
    };
    const config = this.activeConfig;
    return {
      revision: config?.revision ?? 'inactive',
      hostname:
        config?.hostname ?? this.win.location.hostname.toLowerCase().replace(/\.+$/, ''),
      url: this.win.location.href,
      enabled: config?.enabled ?? false,
      pauseReason: config?.pauseReason ?? null,
      hiddenCount,
      appliedRules,
      skippedUnsafe,
      metrics,
      updatedAt: this.nowIso(),
    };
  }

  private startObserver(): void {
    const Observer = globalThis.MutationObserver;
    if (typeof Observer !== 'function') {
      return;
    }
    const root = this.doc.documentElement ?? this.doc;
    if (!root) {
      return;
    }
    const attributeFilter = new Set<string>(['class', 'id']);
    for (const rule of this.activeRules) {
      for (const match of rule.selector.matchAll(ATTRIBUTE_SELECTOR_PATTERN)) {
        const attribute = (match[1] ?? '').toLowerCase();
        if (attribute && attribute !== 'style') {
          attributeFilter.add(attribute);
        }
      }
    }
    const observer = new Observer((records: MutationRecord[]) => this.onMutation(records));
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [...attributeFilter],
    });
    this.observer = observer;
  }

  private disconnectObserver(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }

  private clearTimers(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.maxWaitTimer !== null) {
      clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private initialScan(): void {
    const start = this.now();
    const elements = this.doc.querySelectorAll('*');
    this.metrics.initialElementsScanned = elements.length;
    for (const rule of this.activeRules) {
      let matches: NodeListOf<Element>;
      try {
        this.metrics.selectorChecks += 1;
        matches = this.doc.querySelectorAll(rule.selector);
      } catch {
        continue;
      }
      for (const candidate of matches) {
        this.hideCandidate(candidate, rule);
      }
    }
    this.metrics.initialScanMs = this.now() - start;
  }

  private onMutation(records: MutationRecord[]): void {
    if (this.destroyed || !this.observer) {
      return;
    }
    this.metrics.mutationRecords += records.length;
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) {
          if (isElementNode(node)) {
            this.pendingNodes.add(node);
          }
        }
      } else if (record.type === 'attributes' && isElementNode(record.target)) {
        this.pendingAttributes.add(record.target);
      }
    }
    if (this.pendingNodes.size > 0 || this.pendingAttributes.size > 0) {
      this.scheduleFlush();
    }
  }

  private scheduleFlush(): void {
    if (this.destroyed || !this.observer) {
      return;
    }
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => this.flush(), this.debounceMs);
    if (this.maxWaitTimer === null) {
      this.maxWaitTimer = setTimeout(() => this.flush(), this.maxWaitMs);
    }
  }

  private flush(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.maxWaitTimer !== null) {
      clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.destroyed || !this.observer || this.activeRules.length === 0) {
      return;
    }

    const href = this.win.location.href;
    if (href !== this.activeUrl && this.options.onNavigation) {
      this.options.onNavigation(href);
      return;
    }
    if (href !== this.activeUrl) {
      this.activeUrl = href;
    }

    const start = this.now();
    const deadline = start + this.flushBudgetMs;
    let processedNodes = 0;

    const nodes = [...this.pendingNodes];
    this.pendingNodes.clear();
    let nodeIndex = 0;
    for (; nodeIndex < nodes.length; nodeIndex += 1) {
      if (processedNodes >= this.maxNodesPerFlush || this.now() >= deadline) {
        break;
      }
      const element = nodes[nodeIndex];
      if (element) {
        processedNodes += 1;
        this.metrics.addedNodesProcessed += 1;
        this.processElement(element);
      }
    }
    for (let index = nodeIndex; index < nodes.length; index += 1) {
      const element = nodes[index];
      if (element) {
        this.pendingNodes.add(element);
      }
    }

    const attributes = [...this.pendingAttributes];
    this.pendingAttributes.clear();
    let attributeIndex = 0;
    for (; attributeIndex < attributes.length; attributeIndex += 1) {
      if (processedNodes >= this.maxNodesPerFlush || this.now() >= deadline) {
        break;
      }
      const element = attributes[attributeIndex];
      if (element) {
        processedNodes += 1;
        this.metrics.attributeChangesProcessed += 1;
        this.processAttributeChange(element);
      }
    }
    for (let index = attributeIndex; index < attributes.length; index += 1) {
      const element = attributes[index];
      if (element) {
        this.pendingAttributes.add(element);
      }
    }

    // Clean up elements that left the document so records do not leak and a
    // later reinsertion is treated as a fresh dynamic element.
    for (const element of [...this.hidden.keys()]) {
      if (!element.isConnected) {
        this.restoreElement(element);
      }
    }

    const elapsed = this.now() - start;
    this.metrics.mutationBatches += 1;
    this.metrics.lastFlushMs = elapsed;
    this.metrics.totalProcessingMs += elapsed;

    if (this.pendingNodes.size > 0 || this.pendingAttributes.size > 0) {
      this.retryTimer = setTimeout(() => this.flush(), 0);
    }
    this.emitReport();
  }

  private processElement(element: Element): void {
    if (!element.isConnected || this.hidden.has(element)) {
      return;
    }
    for (const rule of this.activeRules) {
      if (!element.isConnected || this.hidden.has(element)) {
        break;
      }
      let selfMatches = false;
      try {
        this.metrics.selectorChecks += 1;
        selfMatches = element.matches(rule.selector);
      } catch {
        continue;
      }
      if (selfMatches) {
        this.hideCandidate(element, rule);
      }
      if (element.childElementCount > 0 && element.isConnected) {
        let descendants: NodeListOf<Element> | null = null;
        try {
          this.metrics.selectorChecks += 1;
          descendants = element.querySelectorAll(rule.selector);
        } catch {
          descendants = null;
        }
        if (descendants) {
          for (const candidate of descendants) {
            if (!candidate.isConnected) {
              continue;
            }
            if (this.hidden.has(candidate)) {
              continue;
            }
            this.hideCandidate(candidate, rule);
          }
        }
      }
    }
  }

  private processAttributeChange(element: Element): void {
    if (!element.isConnected) {
      if (this.hidden.has(element)) {
        this.restoreElement(element);
      }
      return;
    }
    const record = this.hidden.get(element);
    if (record) {
      let stillMatches = false;
      try {
        stillMatches = element.matches(record.selector);
      } catch {
        stillMatches = false;
      }
      if (!stillMatches) {
        this.metrics.selectorChecks += 1;
        this.restoreElement(element);
      } else {
        return;
      }
    }
    this.processElement(element);
  }

  private hideCandidate(candidate: Element, rule: RuntimeRule): void {
    if (this.hidden.has(candidate) || !candidate.isConnected) {
      return;
    }
    const skipReason = getElementSkipReason(candidate, {
      generic: rule.generic,
      adSpecific: rule.adSpecific,
    });
    if (skipReason !== null) {
      rule.skippedCount += 1;
      return;
    }
    if (!isHtmlElement(candidate)) {
      rule.skippedCount += 1;
      return;
    }
    const style = candidate.style;
    const previousDisplay = style.getPropertyValue('display');
    const previousPriority = style.getPropertyPriority('display');
    style.setProperty('display', 'none', 'important');
    candidate.setAttribute('data-omni-cosmetic-hidden', 'true');
    candidate.setAttribute('data-omni-hidden-rule', rule.ruleKey);
    this.hidden.set(candidate, {
      ruleKey: rule.ruleKey,
      selector: rule.selector,
      previousDisplay,
      previousPriority,
    });
    rule.hiddenCount += 1;
  }

  private restoreElement(element: Element): void {
    const record = this.hidden.get(element);
    if (!record) {
      return;
    }
    if (isHtmlElement(element)) {
      const style = element.style;
      if (record.previousDisplay === '') {
        style.removeProperty('display');
      } else {
        style.setProperty('display', record.previousDisplay, record.previousPriority);
      }
    }
    element.removeAttribute('data-omni-cosmetic-hidden');
    element.removeAttribute('data-omni-hidden-rule');
    this.hidden.delete(element);
    this.metrics.restoredElements += 1;
    const rule = this.activeRules.find((item) => item.ruleKey === record.ruleKey);
    if (rule && rule.hiddenCount > 0) {
      rule.hiddenCount -= 1;
    }
  }

  private restoreAllHidden(): void {
    for (const element of [...this.hidden.keys()]) {
      this.restoreElement(element);
    }
    this.hidden.clear();
    for (const rule of this.activeRules) {
      rule.hiddenCount = 0;
      rule.skippedCount = 0;
    }
  }

  private emitReport(): void {
    try {
      this.options.onReport?.(this.getReport());
    } catch {
      // A report callback must never break page processing.
    }
  }
}

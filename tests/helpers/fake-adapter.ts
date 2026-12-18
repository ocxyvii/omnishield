import { detectBrowserCapabilities } from '@omnishield/browser-adapters';
import type {
  ActionPort,
  ActiveTab,
  BrowserAdapter,
  RuntimePort,
  TabChange,
  TabsPort,
} from '@omnishield/browser-adapters';
import type { BrowserCapabilities } from '@omnishield/shared';
import { FakeDnrPort } from './fake-dnr';
import { MemoryStorageArea } from './memory-storage';

export const TEST_EXTENSION_ID = 'omnishield-test-extension';

export interface FakeTab {
  id: number;
  url: string | null;
  title: string | null;
  windowId: number;
}

export class FakeBrowserAdapter implements BrowserAdapter {
  readonly extensionId = TEST_EXTENSION_ID;
  readonly storage = new MemoryStorageArea();
  readonly dnr = new FakeDnrPort();
  readonly tabsMap = new Map<number, FakeTab>();
  readonly contentScriptReadyTabs = new Set<number>();
  readonly badges = new Map<number, { text: string; color: string }>();
  readonly clearedBadges: number[] = [];
  readonly openedPages: string[] = [];
  readonly installedListeners: Array<(details: { reason: string }) => void> = [];
  readonly startupListeners: Array<() => void> = [];
  messageHandler:
    | ((
        message: unknown,
        sender: { id: string | null; tabId: number | null; url: string | null; origin: string | null },
        sendResponse: (response: unknown) => void,
      ) => boolean | void)
    | null = null;

  private activeTabId: number | null = null;
  private capabilities: BrowserCapabilities = detectBrowserCapabilities({
    manifestVersion: 3,
    userAgent: 'Mozilla/5.0 Chrome/150.0.0.0 Safari/537.36',
    buildTarget: 'chrome',
    runtime: {
      storage: true,
      tabs: true,
      action: true,
      dnr: true,
      dnrMethods: {
        staticRulesets: true,
        dynamicRules: true,
        sessionRules: true,
        regexRules: true,
        redirectTransform: true,
        debugFeedback: true,
      },
      dnrQuotas: {
        maxStaticRules: 30000,
        maxDynamicRules: 30000,
        maxSessionRules: 5000,
        maxRegexRules: 1000,
        maxEnabledStaticRulesets: 50,
      },
      permissionsRequest: true,
    },
  });

  setCapabilities(capabilities: BrowserCapabilities): void {
    this.capabilities = capabilities;
  }

  addTab(id: number, url: string | null, title = 'Test tab', windowId = 1): void {
    this.tabsMap.set(id, { id, url, title, windowId });
  }

  setActiveTab(id: number): void {
    if (!this.tabsMap.has(id)) {
      throw new Error(`Tab ${id} does not exist.`);
    }
    this.activeTabId = id;
  }

  openTab(id: number, url: string | null, title = 'Test tab'): void {
    this.addTab(id, url, title);
    this.setActiveTab(id);
  }

  setContentScriptReady(tabId: number, ready: boolean): void {
    if (ready) {
      this.contentScriptReadyTabs.add(tabId);
    } else {
      this.contentScriptReadyTabs.delete(tabId);
    }
  }

  getCapabilities(): BrowserCapabilities {
    return { ...this.capabilities };
  }

  readonly tabs: TabsPort = {
    queryActiveTab: async (): Promise<ActiveTab | null> => {
      if (this.activeTabId === null) {
        return null;
      }
      const tab = this.tabsMap.get(this.activeTabId);
      return tab ? { ...tab } : null;
    },
    getTab: async (tabId: number): Promise<ActiveTab | null> => {
      const tab = this.tabsMap.get(tabId);
      return tab ? { ...tab } : null;
    },
    queryAllTabs: async (): Promise<ActiveTab[]> =>
      [...this.tabsMap.values()].map((tab) => ({ ...tab })),
    sendMessageToTab: async (tabId: number, _message: unknown): Promise<unknown> => {
      if (!this.contentScriptReadyTabs.has(tabId)) {
        throw new Error('Could not establish connection.');
      }
      const tab = this.tabsMap.get(tabId);
      return {
        ok: true,
        data: { version: 1, url: tab?.url ?? '' },
      };
    },
    onActivated: (_listener: (tabId: number) => void) => () => undefined,
    onUpdated: (_listener: (tabId: number, change: TabChange) => void) => () => undefined,
  };

  readonly action: ActionPort = {
    setBadge: async (tabId: number, text: string, color: string): Promise<void> => {
      this.badges.set(tabId, { text, color });
    },
    clearBadge: async (tabId: number): Promise<void> => {
      this.badges.delete(tabId);
      this.clearedBadges.push(tabId);
    },
  };

  readonly runtime: RuntimePort = {
    onMessage: (handler) => {
      this.messageHandler = (message, sender, sendResponse) =>
        handler(message, sender, sendResponse);
    },
    onInstalled: (handler) => {
      this.installedListeners.push(handler);
    },
    onStartup: (handler) => {
      this.startupListeners.push(handler);
    },
    openPage: async (path: string): Promise<void> => {
      this.openedPages.push(path);
    },
  };
}

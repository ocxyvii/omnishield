import type { DnrPort } from '@omnishield/filtering';
import type {
  BackgroundResponse,
  BrowserCapabilities,
  ClientRequest,
} from '@omnishield/shared';
import type { StorageArea } from '@omnishield/storage';

export interface ActiveTab {
  id: number;
  url: string | null;
  title: string | null;
  windowId: number;
}

export interface TabChange {
  url?: string;
  status?: string;
}

export interface MessageSenderInfo {
  id: string | null;
  tabId: number | null;
  url: string | null;
  origin: string | null;
  frameId?: number | null;
}

export interface TabsPort {
  queryActiveTab(): Promise<ActiveTab | null>;
  queryAllTabs(): Promise<ActiveTab[]>;
  getTab(tabId: number): Promise<ActiveTab | null>;
  sendMessageToTab(tabId: number, message: unknown): Promise<unknown>;
  onActivated(listener: (tabId: number) => void): () => void;
  onUpdated(listener: (tabId: number, change: TabChange) => void): () => void;
}

export interface ActionPort {
  setBadge(tabId: number, text: string, color: string): Promise<void>;
  clearBadge(tabId: number): Promise<void>;
}

export interface RuntimePort {
  onMessage(
    handler: (
      message: unknown,
      sender: MessageSenderInfo,
      sendResponse: (response: unknown) => void,
    ) => boolean | void,
  ): void;
  onInstalled(handler: (details: { reason: string }) => void): void;
  onStartup(handler: () => void): void;
  openPage(path: string): Promise<void>;
}

export interface AlarmsPort {
  create(name: string, info: { periodInMinutes: number; delayInMinutes?: number }): void | Promise<void>;
  get(name: string): Promise<{ name: string } | undefined>;
  onAlarm(listener: (name: string) => void): void;
}

/** Browser-specific APIs live behind this port. */
export interface BrowserAdapter {
  readonly extensionId: string;
  getCapabilities(): BrowserCapabilities;
  readonly storage: StorageArea;
  readonly tabs: TabsPort;
  readonly action: ActionPort;
  readonly runtime: RuntimePort;
  readonly dnr: DnrPort;
  readonly alarms?: AlarmsPort;
}

/** UI-to-background bridge used by popup, settings and dashboard pages. */
export interface ExtensionClient {
  request(request: ClientRequest): Promise<BackgroundResponse>;
  openPage(path: string): Promise<void>;
  requestHostPermission(url: string): Promise<boolean>;
  onTabChanged(listener: () => void): () => void;
}

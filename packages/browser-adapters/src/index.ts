import type { BrowserTarget } from '@omnishield/shared';
import { createChromeAdapter } from './chrome-adapter';
import { detectBrowserTarget } from './capabilities';
import { createFirefoxAdapter } from './firefox-adapter';
import type { BrowserAdapter } from './types';

export { createChromeAdapter, createChromeClient } from './chrome-adapter';
export { createFirefoxAdapter } from './firefox-adapter';
export {
  createBrowserClient,
  getExtensionApi,
  hasPromiseExtensionApi,
  sendRuntimeMessage,
} from './extension-api';
export {
  BROWSER_PROFILES,
  BROWSER_TARGETS,
  detectBrowserCapabilities,
  detectBrowserTarget,
} from './capabilities';
export type { BrowserProfile, CapabilityProbe } from './capabilities';
export type {
  ActionPort,
  ActiveTab,
  AlarmsPort,
  BrowserAdapter,
  ExtensionClient,
  MessageSenderInfo,
  RuntimePort,
  TabChange,
  TabsPort,
} from './types';

/**
 * Chooses the adapter for the running browser. The build script sets the
 * target, and runtime detection is the fallback for development builds.
 */
export function createBrowserAdapter(options: { target?: string } = {}): BrowserAdapter {
  const ua =
    (globalThis as unknown as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? '';
  const detected: BrowserTarget = detectBrowserTarget({
    buildTarget: options.target,
    userAgent: ua,
  });
  const target = detected === 'unknown' ? 'chrome' : detected;
  if (target === 'firefox') {
    return createFirefoxAdapter({ target: 'firefox' });
  }
  return createChromeAdapter({ target });
}

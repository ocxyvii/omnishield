import type { BackgroundResponse, ClientRequest } from '@omnishield/shared';
import { isBackgroundResponse } from '@omnishield/shared';
import type { ExtensionClient } from './types';

type AnyRecord = Record<string, unknown>;

/** Returns the Firefox promise API when present, otherwise Chrome's callback API. */
export function getExtensionApi(): AnyRecord & {
  runtime?: AnyRecord;
  tabs?: AnyRecord;
  windows?: AnyRecord;
  permissions?: AnyRecord;
} {
  const scope = globalThis as unknown as {
    browser?: AnyRecord;
    chrome?: AnyRecord;
  };
  return (scope.browser ?? scope.chrome ?? {}) as AnyRecord & {
    runtime?: AnyRecord;
    tabs?: AnyRecord;
    windows?: AnyRecord;
    permissions?: AnyRecord;
  };
}

export function hasPromiseExtensionApi(): boolean {
  return typeof (globalThis as { browser?: unknown }).browser !== 'undefined';
}

function runtimeError(api: AnyRecord): Error | null {
  const runtime = api.runtime as { lastError?: { message?: string } } | undefined;
  const error = runtime?.lastError;
  return error ? new Error(error.message ?? 'Extension runtime error') : null;
}

export function sendRuntimeMessage<T = unknown>(message: unknown): Promise<T> {
  const api = getExtensionApi();
  const runtime = api.runtime as
    | {
        sendMessage?: (
          payload: unknown,
          callback?: (response: unknown) => void,
        ) => Promise<T> | void;
      }
    | undefined;
  const sendMessage = runtime?.sendMessage;
  if (!sendMessage) {
    return Promise.reject(new Error('Extension messaging API is not available.'));
  }
  if (hasPromiseExtensionApi()) {
    return Promise.resolve(sendMessage.call(runtime, message) as Promise<T>);
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const maybePromise = sendMessage.call(runtime, message, (response: unknown) => {
      const error = runtimeError(api);
      if (settled) {
        return;
      }
      settled = true;
      if (error) {
        reject(error);
      } else {
        resolve(response as T);
      }
    });
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(
        (response) => {
          if (!settled) {
            settled = true;
            resolve(response as T);
          }
        },
        (error: unknown) => {
          if (!settled) {
            settled = true;
            reject(error);
          }
        },
      );
    }
  });
}

function runtimeUnavailable(): BackgroundResponse {
  return {
    ok: false,
    error: {
      code: 'RUNTIME_UNAVAILABLE',
      message: 'OmniShield background service is not available. Reload the extension and try again.',
    },
  };
}

function openPageWithExtensionApi(path: string): Promise<void> {
  const api = getExtensionApi();
  const runtime = api.runtime as { getURL?: (value: string) => string } | undefined;
  const tabs = api.tabs as
    | {
        create?: (
          properties: { url: string },
          callback?: () => void,
        ) => Promise<unknown> | void;
      }
    | undefined;
  if (!runtime?.getURL || !tabs?.create) {
    return Promise.reject(new Error('Tabs API is not available.'));
  }
  const url = runtime.getURL(path);
  if (hasPromiseExtensionApi()) {
    return Promise.resolve(tabs.create({ url })).then(() => undefined);
  }
  return new Promise<void>((resolve, reject) => {
    const maybe = tabs.create?.({ url }, () => {
      const error = runtimeError(api);
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
    if (maybe && typeof (maybe as Promise<unknown>).then === 'function') {
      (maybe as Promise<unknown>).then(() => resolve(), reject);
    }
  });
}

function requestHostPermissionWithExtensionApi(url: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return Promise.resolve(false);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return Promise.resolve(false);
  }
  const originPattern = `${parsed.protocol}//${parsed.host}/*`;
  const api = getExtensionApi();
  const permissions = api.permissions as
    | {
        request?: (
          permissions: { origins: string[] },
          callback?: (granted: boolean) => void,
        ) => Promise<boolean> | void;
      }
    | undefined;
  if (!permissions?.request) {
    return Promise.resolve(false);
  }
  if (hasPromiseExtensionApi()) {
    return Promise.resolve(permissions.request({ origins: [originPattern] }))
      .then((granted) => Boolean(granted))
      .catch(() => false);
  }
  return new Promise<boolean>((resolve) => {
    const maybe = permissions.request?.({ origins: [originPattern] }, (granted) => {
      const error = runtimeError(api);
      resolve(error ? false : Boolean(granted));
    });
    if (maybe && typeof (maybe as Promise<boolean>).then === 'function') {
      (maybe as Promise<boolean>).then(
        (granted) => resolve(Boolean(granted)),
        () => resolve(false),
      );
    }
  });
}

function onTabChangedWithExtensionApi(listener: () => void): () => void {
  const api = getExtensionApi();
  const tabs = api.tabs as
    | {
        onActivated?: {
          addListener: (callback: () => void) => void;
          removeListener: (callback: () => void) => void;
        };
        onUpdated?: {
          addListener: (
            callback: (tabId: number, changeInfo: { url?: string; status?: string }) => void,
          ) => void;
          removeListener: (
            callback: (tabId: number, changeInfo: { url?: string; status?: string }) => void,
          ) => void;
        };
      }
    | undefined;
  const windows = api.windows as
    | {
        onFocusChanged?: {
          addListener: (callback: () => void) => void;
          removeListener: (callback: () => void) => void;
        };
      }
    | undefined;
  const onActivated = (): void => listener();
  const onUpdated = (
    _tabId: number,
    changeInfo: { url?: string; status?: string },
  ): void => {
    if (changeInfo.url || changeInfo.status === 'complete') {
      listener();
    }
  };
  const onFocusChanged = (): void => listener();
  tabs?.onActivated?.addListener(onActivated);
  tabs?.onUpdated?.addListener(onUpdated);
  windows?.onFocusChanged?.addListener(onFocusChanged);
  return () => {
    tabs?.onActivated?.removeListener(onActivated);
    tabs?.onUpdated?.removeListener(onUpdated);
    windows?.onFocusChanged?.removeListener(onFocusChanged);
  };
}

/** Browser-neutral UI client used by popup, dashboard and settings pages. */
export function createBrowserClient(): ExtensionClient {
  return {
    async request(request: ClientRequest): Promise<BackgroundResponse> {
      try {
        const response: unknown = await sendRuntimeMessage(request);
        if (!isBackgroundResponse(response)) {
          return runtimeUnavailable();
        }
        return response;
      } catch {
        return runtimeUnavailable();
      }
    },
    async openPage(path: string): Promise<void> {
      await openPageWithExtensionApi(path);
    },
    requestHostPermission(url: string): Promise<boolean> {
      return requestHostPermissionWithExtensionApi(url);
    },
    onTabChanged(listener: () => void): () => void {
      return onTabChangedWithExtensionApi(listener);
    },
  };
}

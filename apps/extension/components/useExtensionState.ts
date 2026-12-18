import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createBrowserClient } from '@omnishield/browser-adapters';
import type { ClientRequest, DashboardState } from '@omnishield/shared';

export interface ExtensionStateResult {
  data: DashboardState | null;
  loading: boolean;
  busy: boolean;
  error: string | null;
  notice: string | null;
  refresh: () => Promise<void>;
  send: (request: ClientRequest) => Promise<boolean>;
  openPage: (path: string) => Promise<void>;
  requestHostPermission: (url: string) => Promise<boolean>;
  clearError: () => void;
  clearNotice: () => void;
}

export interface ExtensionStateOptions {
  /** Popup sets this to false so it never loads the diagnostic history. */
  includeEvents?: boolean;
}

function isDashboardState(value: unknown): value is DashboardState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const settings = record.settings;
  const activeSite = record.activeSite;
  const engineStatus = record.engineStatus;
  const blockingActivity = record.blockingActivity;
  const capabilities = record.capabilities;
  const filterEngine = record.filterEngine;
  const updates = record.updates;
  const cosmetic = record.cosmetic;
  const youtube = record.youtube;
  const privacy = record.privacy;
  const threatIntelligence = record.threatIntelligence;

  if (
    typeof settings !== 'object' ||
    settings === null ||
    typeof activeSite !== 'object' ||
    activeSite === null ||
    typeof engineStatus !== 'object' ||
    engineStatus === null ||
    typeof blockingActivity !== 'object' ||
    blockingActivity === null ||
    typeof capabilities !== 'object' ||
    capabilities === null ||
    typeof filterEngine !== 'object' ||
    filterEngine === null ||
    typeof updates !== 'object' ||
    updates === null ||
    typeof cosmetic !== 'object' ||
    cosmetic === null ||
    typeof youtube !== 'object' ||
    youtube === null ||
    typeof privacy !== 'object' ||
    privacy === null ||
    typeof threatIntelligence !== 'object' ||
    threatIntelligence === null ||
    !Array.isArray(record.events)
  ) {
    return false;
  }

  const engineRecord = filterEngine as Record<string, unknown>;
  const settingsRecord = settings as Record<string, unknown>;
  const blockingRecord = blockingActivity as Record<string, unknown>;
  const updatesRecord = updates as Record<string, unknown>;
  const scheduleRecord = updatesRecord.schedule as Record<string, unknown> | undefined;
  const updatesShapeValid =
    typeof scheduleRecord === 'object' &&
    scheduleRecord !== null &&
    typeof scheduleRecord.intervalHours === 'number' &&
    typeof scheduleRecord.retryBaseMinutes === 'number' &&
    typeof scheduleRecord.retryMaxMinutes === 'number' &&
    typeof scheduleRecord.nextScheduledCheckAt === 'string' &&
    (scheduleRecord.lastScheduledCheckAt === null ||
      typeof scheduleRecord.lastScheduledCheckAt === 'string') &&
    (scheduleRecord.lastManualCheckAt === null ||
      typeof scheduleRecord.lastManualCheckAt === 'string') &&
    Array.isArray(updatesRecord.history) &&
    Array.isArray(updatesRecord.changelog) &&
    Array.isArray(updatesRecord.retry) &&
    updatesRecord.history.every((entry) => {
      if (typeof entry !== 'object' || entry === null) return false;
      const item = entry as Record<string, unknown>;
      return (
        typeof item.id === 'string' &&
        typeof item.listTitle === 'string' &&
        typeof item.outcome === 'string' &&
        typeof item.trigger === 'string' &&
        typeof item.finishedAt === 'string' &&
        Array.isArray(item.steps) &&
        item.steps.every(
          (step) =>
            typeof step === 'object' &&
            step !== null &&
            typeof (step as Record<string, unknown>).step === 'string' &&
            typeof (step as Record<string, unknown>).status === 'string' &&
            typeof (step as Record<string, unknown>).detail === 'string',
        )
      );
    }) &&
    updatesRecord.changelog.every((entry) => {
      if (typeof entry !== 'object' || entry === null) return false;
      const item = entry as Record<string, unknown>;
      return (
        typeof item.timestamp === 'string' &&
        typeof item.listTitle === 'string' &&
        typeof item.summary === 'string'
      );
    }) &&
    updatesRecord.retry.every((entry) => {
      if (typeof entry !== 'object' || entry === null) return false;
      const item = entry as Record<string, unknown>;
      return typeof item.listId === 'string' && typeof item.attempts === 'number';
    });
  return (
    updatesShapeValid &&
    typeof settingsRecord.protectionEnabled === 'boolean' &&
    Array.isArray(settingsRecord.pausedSites) &&
    Array.isArray(settingsRecord.cosmeticDisabledSites) &&
    Array.isArray(settingsRecord.temporaryCosmeticExceptions) &&
    Array.isArray(settingsRecord.disabledCosmeticRules) &&
    typeof settingsRecord.theme === 'string' &&
    typeof settingsRecord.onboardingComplete === 'boolean' &&
    typeof settingsRecord.notificationsEnabled === 'boolean' &&
    typeof settingsRecord.diagnosticsEnabled === 'boolean' &&
    typeof settingsRecord.safeParameterRemovalEnabled === 'boolean' &&
    typeof settingsRecord.maliciousDomainProtectionEnabled === 'boolean' &&
    Array.isArray(settingsRecord.parameterExceptionSites) &&
    typeof (privacy as Record<string, unknown>).safeParameterRemovalEnabled === 'boolean' &&
    Array.isArray(
      ((privacy as Record<string, unknown>).parameterRemovals as Record<string, unknown> | undefined)
        ?.recent,
    ) &&
    Array.isArray((threatIntelligence as Record<string, unknown>).feeds) &&
    Array.isArray((threatIntelligence as Record<string, unknown>).reports) &&
    typeof (activeSite as Record<string, unknown>).status === 'string' &&
    typeof (activeSite as Record<string, unknown>).supported === 'boolean' &&
    typeof (engineStatus as Record<string, unknown>).stage === 'string' &&
    typeof blockingRecord.implemented === 'boolean' &&
    typeof blockingRecord.feedbackAvailable === 'boolean' &&
    typeof engineRecord.categories === 'object' &&
    engineRecord.categories !== null &&
    Array.isArray(engineRecord.subscriptions) &&
    typeof engineRecord.customRules === 'string' &&
    typeof engineRecord.stats === 'object' &&
    engineRecord.stats !== null &&
    typeof (cosmetic as Record<string, unknown>).available === 'boolean' &&
    typeof (cosmetic as Record<string, unknown>).enabled === 'boolean' &&
    typeof (youtube as Record<string, unknown>).active === 'boolean'
  );
}

function noticeForRequest(request: ClientRequest): string | null {
  switch (request.type) {
    case 'RUN_FILTER_UPDATES':
      return 'Filter update check finished.';
    case 'SET_GLOBAL_PROTECTION':
      return request.enabled ? 'Protection turned on.' : 'Protection paused.';
    case 'SET_SITE_PAUSED':
      return request.paused
        ? 'Protection paused on this site.'
        : 'Protection resumed on this site.';
    case 'ADD_ALLOWLIST_ENTRY':
      return 'Site added to the allowlist.';
    case 'REMOVE_ALLOWLIST_ENTRY':
      return 'Site removed from the allowlist.';
    case 'SET_THEME':
      return 'Theme saved.';
    case 'SET_NOTIFICATIONS_ENABLED':
      return request.enabled
        ? 'Confirmation messages turned on.'
        : 'Confirmation messages turned off.';
    case 'SET_DIAGNOSTICS_ENABLED':
      return request.enabled
        ? 'Local diagnostic recording turned on.'
        : 'Local diagnostic recording turned off.';
    case 'SET_SAFE_PARAMETER_REMOVAL_ENABLED':
      return request.enabled
        ? 'Safe tracking-parameter removal turned on.'
        : 'Safe tracking-parameter removal turned off.';
    case 'SET_MALICIOUS_DOMAIN_PROTECTION_ENABLED':
      return request.enabled
        ? 'Malicious-domain protection turned on.'
        : 'Malicious-domain protection turned off.';
    case 'SET_PARAMETER_SITE_EXCEPTION':
      return request.excepted
        ? 'Tracking-parameter exception saved.'
        : 'Tracking-parameter exception removed.';
    case 'UPDATE_THREAT_FEED':
      return 'Threat feed updated.';
    case 'REPORT_FALSE_POSITIVE':
      return request.allowDomain
        ? 'False-positive report saved and domain allowed.'
        : 'False-positive report saved locally.';
    case 'IMPORT_SETTINGS':
      return 'Settings imported.';
    case 'RESET_SETTINGS':
      return 'Settings reset to defaults.';
    case 'CLEAR_DIAGNOSTICS':
      return 'Diagnostics cleared.';
    case 'SET_CATEGORY_ENABLED':
      return 'Category setting saved.';
    case 'SET_SUBSCRIPTION_ENABLED':
      return 'Filter list setting saved.';
    case 'REFRESH_SUBSCRIPTION':
      return 'Filter list refreshed.';
    case 'REMOVE_SUBSCRIPTION':
      return 'Filter list removed.';
    case 'ADD_SUBSCRIPTION_URL':
      return 'Filter list added.';
    case 'IMPORT_SUBSCRIPTION_FILE':
      return 'Filter list imported.';
    case 'SET_CUSTOM_RULES':
      return 'Custom rules saved.';
    case 'SET_COSMETIC_SITE_PAUSED':
      return 'Cosmetic filtering setting saved.';
    case 'SET_TEMPORARY_COSMETIC_EXCEPTION':
      return 'Temporary cosmetic exception saved.';
    case 'CLEAR_TEMPORARY_COSMETIC_EXCEPTION':
      return 'Temporary cosmetic exception cleared.';
    case 'SET_COSMETIC_RULE_DISABLED':
      return 'Cosmetic rule setting saved.';
    case 'YOUTUBE_RECOVER':
      return 'YouTube player recovery requested.';
    case 'COMPLETE_ONBOARDING':
      return 'Setup complete.';
    case 'SET_ONBOARDING_COMPLETE':
      return request.complete ? 'Setup complete.' : 'Setup restarted.';
    default:
      return null;
  }
}

export function useExtensionState(options: ExtensionStateOptions = {}): ExtensionStateResult {
  const includeEvents = options.includeEvents !== false;
  const client = useMemo(() => createBrowserClient(), []);
  const [data, setData] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (noticeTimerRef.current !== null) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const showNotice = useCallback((message: string): void => {
    setNotice(message);
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      if (mountedRef.current) {
        setNotice(null);
      }
    }, 4000);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const response = await client.request(
      includeEvents ? { type: 'GET_STATE' } : { type: 'GET_STATE', includeEvents: false },
    );
    if (!mountedRef.current) {
      return;
    }
    if (response.ok) {
      if (isDashboardState(response.data)) {
        setData(response.data);
        setError(null);
      } else {
        setError('The background service returned an invalid state response.');
      }
    } else {
      setError(response.error.message);
    }
    setLoading(false);
  }, [client, includeEvents]);

  const send = useCallback(
    async (request: ClientRequest): Promise<boolean> => {
      setBusy(true);
      const response = await client.request(request);
      if (!mountedRef.current) {
        return false;
      }
      setBusy(false);
      if (response.ok) {
        if (isDashboardState(response.data)) {
          setData(response.data);
          setError(null);
          if (response.data.settings.notificationsEnabled) {
            const message = noticeForRequest(request);
            if (message) {
              showNotice(message);
            }
          }
          return true;
        }
        setError('The background service returned an invalid state response.');
        return false;
      }
      setError(response.error.message);
      return false;
    },
    [client, showNotice],
  );

  const openPage = useCallback(
    async (path: string): Promise<void> => {
      try {
        await client.openPage(path);
      } catch {
        setError('Could not open the OmniShield page. Reload the extension and try again.');
      }
    },
    [client],
  );

  const requestHostPermission = useCallback(
    async (url: string): Promise<boolean> => {
      try {
        return await client.requestHostPermission(url);
      } catch {
        return false;
      }
    },
    [client],
  );

  const clearError = useCallback((): void => {
    setError(null);
  }, []);

  const clearNotice = useCallback((): void => {
    setNotice(null);
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    void refresh();

    const unsubscribe = client.onTabChanged(() => {
      if (active) {
        void refresh();
      }
    });
    const onFocus = (): void => {
      if (active) {
        void refresh();
      }
    };
    window.addEventListener('focus', onFocus);
    const onVisibility = (): void => {
      if (active && document.visibilityState === 'visible') {
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [client, refresh]);

  return {
    data,
    loading,
    busy,
    error,
    notice,
    refresh,
    send,
    openPage,
    requestHostPermission,
    clearError,
    clearNotice,
  };
}

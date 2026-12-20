import type {
  YoutubePlayerHealthIssue,
  YoutubePlayerHealthIssueCode,
  YoutubePlayerHealthSnapshot,
  YoutubePlayerHealthStatus,
  YoutubePlayerSnapshot,
} from '@omnishield/shared';
import { readYoutubePlayerSnapshot } from './detection';

export interface YoutubePlayerMonitorOptions {
  document: Document;
  pollIntervalMs?: number;
  initializationGraceMs?: number;
  controlsGraceMs?: number;
  startupGraceMs?: number;
  navigationGraceMs?: number;
  expectPlayer?: () => boolean;
  onUpdate?: (snapshot: YoutubePlayerSnapshot) => void;
  onError?: (error: { code: number | null; message: string | null }) => void;
  onHealthIssue?: (issue: YoutubePlayerHealthIssue) => void;
}

export interface YoutubeRecoveryResult {
  action: 'media-reload' | 'play-attempt' | 'none';
  ok: boolean;
}

/**
 * Read-only player health monitor with a small, safe recovery action.
 * It never modifies player scripts, network state or playback speed.
 */
export class YoutubePlayerMonitor {
  private readonly doc: Document;
  private readonly pollIntervalMs: number;
  private readonly initializationGraceMs: number;
  private readonly controlsGraceMs: number;
  private readonly startupGraceMs: number;
  private readonly navigationGraceMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastErrorKey: string | null = null;
  private snapshot: YoutubePlayerSnapshot;
  private observedErrors = 0;
  private recoveryAttempts = 0;
  private videoListeners: Array<() => void> = [];
  private attachedVideo: HTMLVideoElement | null = null;
  private startedAt = 0;
  private issues = new Map<string, YoutubePlayerHealthIssue>();
  private playbackStarted = false;
  private startupComplete = false;
  private wasPlaying = false;
  private pendingNavigation: { from: string; to: string; since: number } | null = null;

  constructor(private readonly options: YoutubePlayerMonitorOptions) {
    this.doc = options.document;
    this.pollIntervalMs = options.pollIntervalMs ?? 1000;
    this.initializationGraceMs = options.initializationGraceMs ?? 8000;
    this.controlsGraceMs = options.controlsGraceMs ?? 6000;
    this.startupGraceMs = options.startupGraceMs ?? 12000;
    this.navigationGraceMs = options.navigationGraceMs ?? 15000;
    this.snapshot = readYoutubePlayerSnapshot(this.doc);
  }

  start(): void {
    if (this.timer !== null) {
      return;
    }
    if (this.startedAt === 0) {
      this.startedAt = Date.now();
    }
    this.attachVideoListeners();
    this.poll();
    this.timer = setInterval(() => {
      this.attachVideoListeners();
      this.poll();
    }, this.pollIntervalMs);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.detachVideoListeners();
  }

  /** Reset per-page health state after a real navigation. */
  resetHealth(): void {
    this.issues.clear();
    this.startedAt = Date.now();
    this.playbackStarted = false;
    this.startupComplete = false;
    this.lastErrorKey = null;
    this.wasPlaying = false;
  }

  /** Record a client-side navigation so a broken SPA route can be detected. */
  noteNavigation(fromUrl: string, toUrl: string): void {
    if (!fromUrl || !toUrl || fromUrl === toUrl) {
      return;
    }
    this.pendingNavigation = { from: fromUrl, to: toUrl, since: Date.now() };
  }

  getSnapshot(): YoutubePlayerSnapshot {
    this.poll();
    return { ...this.snapshot };
  }

  getHealth(): YoutubePlayerHealthSnapshot {
    const issues = [...this.issues.values()];
    const currentError = this.snapshot.errorCode !== null;
    const critical = issues.some(
      (issue) =>
        issue.code === 'player-initialization-failure' ||
        issue.code === 'broken-spa-navigation',
    );
    let status: YoutubePlayerHealthStatus = 'starting';
    if (currentError || critical) {
      status = 'failed';
    } else if (issues.length > 0) {
      status = 'degraded';
    } else if (this.playbackStarted) {
      status = 'healthy';
    }
    return {
      status,
      startupComplete: this.startupComplete,
      playbackStarted: this.playbackStarted,
      issues: issues.map((issue) => ({ ...issue })),
      lastIssue: issues.length > 0 ? { ...issues[issues.length - 1]! } : null,
    };
  }

  getObservedErrors(): number {
    return this.observedErrors;
  }

  getRecoveryAttempts(): number {
    return this.recoveryAttempts;
  }

  private currentUrl(): string {
    try {
      return this.doc.location?.href ?? '';
    } catch {
      return '';
    }
  }

  private addIssue(code: YoutubePlayerHealthIssueCode, detail: string): void {
    const key = `${code}:${detail}`;
    if (this.issues.has(key)) {
      return;
    }
    const issue: YoutubePlayerHealthIssue = {
      code,
      detail: detail.slice(0, 1000),
      detectedAt: new Date().toISOString(),
    };
    this.issues.set(key, issue);
    this.options.onHealthIssue?.({ ...issue });
  }

  private detachVideoListeners(): void {
    for (const remove of this.videoListeners) {
      remove();
    }
    this.videoListeners = [];
    this.attachedVideo = null;
  }

  private attachVideoListeners(): void {
    const video = this.doc.querySelector(
      'video.html5-main-video, video.video-stream, #movie_player video',
    ) as HTMLVideoElement | null;
    if (video === this.attachedVideo) {
      return;
    }
    this.detachVideoListeners();
    this.attachedVideo = video;
    if (!video) {
      return;
    }
    const onError = (): void => {
      if (this.wasPlaying) {
        this.addIssue('unexpected-interruption', 'The media element reported an error during playback.');
      }
      this.poll();
    };
    const onPlaying = (): void => {
      this.poll();
    };
    const onLoaded = (): void => {
      this.poll();
    };
    const onEmptied = (): void => {
      // SPA navigation and normal source changes empty the media element.
      // That is not a playback failure by itself; real media errors are
      // reported by the error event and the video.error field.
      this.poll();
    };
    const onStalled = (): void => {
      this.poll();
    };
    video.addEventListener('error', onError);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('emptied', onEmptied);
    video.addEventListener('stalled', onStalled);
    this.videoListeners = [
      () => video.removeEventListener('error', onError),
      () => video.removeEventListener('playing', onPlaying),
      () => video.removeEventListener('loadedmetadata', onLoaded),
      () => video.removeEventListener('emptied', onEmptied),
      () => video.removeEventListener('stalled', onStalled),
    ];
  }

  private poll(): void {
    const now = Date.now();
    const next = readYoutubePlayerSnapshot(this.doc);
    this.snapshot = next;
    const url = this.currentUrl();

    if (this.pendingNavigation) {
      const pending = this.pendingNavigation;
      const playerRestored =
        url === pending.to &&
        next.playerPresent &&
        next.videoPresent &&
        next.errorCode === null &&
        ((next.readyState ?? 0) >= 1 || (next.currentTime ?? 0) > 0);
      if (playerRestored) {
        this.pendingNavigation = null;
      } else if (now - pending.since > this.navigationGraceMs) {
        this.addIssue(
          'broken-spa-navigation',
          `Navigation from ${pending.from} to ${pending.to} did not restore a working player.`,
        );
        this.pendingNavigation = null;
      }
    }

    const expectPlayer = this.options.expectPlayer ? this.options.expectPlayer() : true;
    if (
      expectPlayer &&
      !next.playerPresent &&
      !next.videoPresent &&
      now - this.startedAt > this.initializationGraceMs
    ) {
      this.addIssue(
        'player-initialization-failure',
        'The YouTube player and video element did not initialize.',
      );
    }
    if (
      next.playerPresent &&
      !next.controlsPresent &&
      now - this.startedAt > this.controlsGraceMs
    ) {
      this.addIssue('missing-controls', 'The YouTube player controls were not found.');
    }

    if (next.errorCode !== null) {
      const key = `${next.errorCode}:${next.errorMessage ?? ''}`;
      if (key !== this.lastErrorKey) {
        this.lastErrorKey = key;
        this.observedErrors += 1;
        this.options.onError?.({ code: next.errorCode, message: next.errorMessage });
      }
      this.addIssue(
        'media-error',
        `Media error ${next.errorCode}${next.errorMessage ? `: ${next.errorMessage}` : ''}.`,
      );
      if (this.wasPlaying || this.playbackStarted) {
        this.addIssue(
          'unexpected-interruption',
          'Playback was interrupted by a media error after it had started.',
        );
      }
    } else {
      this.lastErrorKey = null;
    }

    if (next.videoPresent && next.paused === false && next.errorCode === null) {
      const progressed = (next.currentTime ?? 0) > 0.1 || (next.readyState ?? 0) >= 2;
      if (progressed) {
        this.playbackStarted = true;
        this.startupComplete = true;
      } else if (!this.playbackStarted && now - this.startedAt > this.startupGraceMs) {
        this.addIssue(
          'playback-startup-failure',
          'Playback did not start after the startup grace period.',
        );
      }
    }
    if (next.videoPresent && next.paused === true && (next.readyState ?? 0) >= 2) {
      this.startupComplete = true;
    }
    this.wasPlaying = next.videoPresent && next.paused === false && next.errorCode === null;
    this.options.onUpdate?.({ ...next });
  }

  /**
   * Safe recovery: if the media element has a media error, reload it and try
   * to start playback again. If it is only paused, attempt play once. This
   * does not change rules or bypass any access control.
   */
  recoverPlayback(): YoutubeRecoveryResult {
    const video = this.doc.querySelector(
      'video.html5-main-video, video.video-stream, #movie_player video',
    ) as HTMLVideoElement | null;
    this.recoveryAttempts += 1;
    if (!video) {
      return { action: 'none', ok: false };
    }
    try {
      if (video.error) {
        video.load();
        void video.play().catch(() => undefined);
        return { action: 'media-reload', ok: true };
      }
      if (video.paused) {
        const result = video.play() as Promise<void> | undefined;
        if (result && typeof result.catch === 'function') {
          void result.catch(() => undefined);
        }
        return { action: 'play-attempt', ok: true };
      }
    } catch {
      return { action: 'none', ok: false };
    }
    return { action: 'none', ok: true };
  }
}

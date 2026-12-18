import type { YoutubePlayerSnapshot } from '@omnishield/shared';
import { readYoutubePlayerSnapshot } from './detection';

export interface YoutubePlayerMonitorOptions {
  document: Document;
  pollIntervalMs?: number;
  onUpdate?: (snapshot: YoutubePlayerSnapshot) => void;
  onError?: (error: { code: number | null; message: string | null }) => void;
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
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastErrorKey: string | null = null;
  private snapshot: YoutubePlayerSnapshot;
  private observedErrors = 0;
  private recoveryAttempts = 0;
  private videoListeners: Array<() => void> = [];

  constructor(private readonly options: YoutubePlayerMonitorOptions) {
    this.doc = options.document;
    this.pollIntervalMs = options.pollIntervalMs ?? 1000;
    this.snapshot = readYoutubePlayerSnapshot(this.doc);
  }

  start(): void {
    if (this.timer !== null) {
      return;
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
    for (const remove of this.videoListeners) {
      remove();
    }
    this.videoListeners = [];
  }

  getSnapshot(): YoutubePlayerSnapshot {
    this.poll();
    return { ...this.snapshot };
  }

  getObservedErrors(): number {
    return this.observedErrors;
  }

  getRecoveryAttempts(): number {
    return this.recoveryAttempts;
  }

  private attachVideoListeners(): void {
    const video = this.doc.querySelector('video') as HTMLVideoElement | null;
    if (!video || this.videoListeners.length > 0) {
      return;
    }
    const onError = (): void => {
      this.poll();
    };
    const onPlaying = (): void => {
      this.poll();
    };
    video.addEventListener('error', onError);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('loadedmetadata', onPlaying);
    this.videoListeners = [
      () => video.removeEventListener('error', onError),
      () => video.removeEventListener('playing', onPlaying),
      () => video.removeEventListener('loadedmetadata', onPlaying),
    ];
  }

  private poll(): void {
    const next = readYoutubePlayerSnapshot(this.doc);
    this.snapshot = next;
    if (next.errorCode !== null) {
      const key = `${next.errorCode}:${next.errorMessage ?? ''}`;
      if (key !== this.lastErrorKey) {
        this.lastErrorKey = key;
        this.observedErrors += 1;
        this.options.onError?.({ code: next.errorCode, message: next.errorMessage });
      }
    } else {
      this.lastErrorKey = null;
    }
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

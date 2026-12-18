import { FINGERPRINTING_TRACKER_DOMAINS } from './tracker-registry';

export interface FingerprintingDocumentation {
  approach: string;
  protects: readonly string[];
  doesNotProtect: readonly string[];
  avoidedTechniques: readonly string[];
  fingerprintingDomainsBlocked: readonly string[];
}

/**
 * Conservative fingerprinting strategy:
 * block known fingerprinting/tracking hosts and rely on documented browser
 * controls. Do not spoof or randomise browser APIs, because distinctive
 * values can make a browser easier to identify.
 */
export const FINGERPRINTING_PROTECTION_DOCUMENTATION: FingerprintingDocumentation = {
  approach:
    'Block known fingerprinting script hosts as third-party resources and keep browser APIs untouched. Use the browser own anti-tracking and partition controls where the user enables them.',
  protects: [
    'Third-party requests to a curated list of known fingerprinting script and service hosts.',
    'Known fingerprinting requests are counted with tracking rules and are not labelled as malware.',
    'No browser API is modified, so OmniShield does not add a new fingerprinting signal.',
    'Users can turn tracking protection off or pause protection for a site to recover a broken page.',
  ],
  doesNotProtect: [
    'First-party or self-hosted fingerprinting scripts loaded from the visited site own domain.',
    'Fingerprinting done entirely with browser features such as canvas, audio, fonts or WebGL by a site own script.',
    'Server-side correlation of IP address, TLS details, timing or login identity.',
    'Trackers that use a new or unlisted domain before the curated registry is updated.',
    'Browser-level anti-fingerprinting. OmniShield does not control Brave Shields or Firefox resistFingerprinting.',
  ],
  avoidedTechniques: [
    'Randomising or spoofing Canvas, WebGL, AudioContext, screen, timezone, language or user-agent values.',
    'Adding unique CSS, DOM or JavaScript hooks that page scripts can detect.',
    'Blocking all first-party scripts or disabling browser storage APIs.',
    'Pretending that blocking scripts removes every possible fingerprinting signal.',
  ],
  fingerprintingDomainsBlocked: FINGERPRINTING_TRACKER_DOMAINS,
};

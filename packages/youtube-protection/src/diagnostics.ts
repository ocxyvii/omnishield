export interface YoutubeDiagnosticsCounters {
  networkRequestsBlockedByYoutubeRules: number;
  cosmeticElementsHidden: number;
  advertisingCasesDetected: number;
  advertisingCasesNotHandled: number;
  creatorSponsoredLabelsDetected: number;
  playerErrors: number;
  recoveryEvents: number;
  testCasesPassed: number;
  testCasesFailed: number;
}

export function createYoutubeDiagnosticsCounters(): YoutubeDiagnosticsCounters {
  return {
    networkRequestsBlockedByYoutubeRules: 0,
    cosmeticElementsHidden: 0,
    advertisingCasesDetected: 0,
    advertisingCasesNotHandled: 0,
    creatorSponsoredLabelsDetected: 0,
    playerErrors: 0,
    recoveryEvents: 0,
    testCasesPassed: 0,
    testCasesFailed: 0,
  };
}

/**
 * Separate, monotonic diagnostic counters. A hidden page element is never
 * counted as a blocked network request; creator sponsorship labels are never
 * counted as unhandled advertising.
 */
export class YoutubeDiagnosticsTracker {
  private counters = createYoutubeDiagnosticsCounters();

  recordNetworkBlocked(count = 1): void {
    this.counters.networkRequestsBlockedByYoutubeRules += count;
  }

  observePage(input: {
    cosmeticElementsHidden: number;
    advertisingCasesDetected: number;
    advertisingCasesNotHandled: number;
    creatorSponsoredLabelsDetected: number;
  }): void {
    this.counters.cosmeticElementsHidden = Math.max(0, input.cosmeticElementsHidden);
    this.counters.advertisingCasesDetected = Math.max(0, input.advertisingCasesDetected);
    this.counters.advertisingCasesNotHandled = Math.max(0, input.advertisingCasesNotHandled);
    this.counters.creatorSponsoredLabelsDetected = Math.max(
      0,
      input.creatorSponsoredLabelsDetected,
    );
  }

  recordPlayerError(count = 1): void {
    this.counters.playerErrors += count;
  }

  recordRecovery(count = 1): void {
    this.counters.recoveryEvents += count;
  }

  recordTestCase(passed: boolean): void {
    if (passed) {
      this.counters.testCasesPassed += 1;
    } else {
      this.counters.testCasesFailed += 1;
    }
  }

  snapshot(): YoutubeDiagnosticsCounters {
    return { ...this.counters };
  }
}

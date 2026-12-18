import { describe, expect, it } from 'vitest';
import {
  PROTECTED_FUNCTIONAL_PARAMETERS,
  TRACKING_PARAMETER_NAMES,
  applyTrackingParameterPolicy,
  findTrackingParametersInUrl,
  isProtectedFunctionalParameter,
  isTrackingParameter,
} from '@omnishield/privacy';

const enabled = { enabled: true, protectionEnabled: true };

describe('safe tracking-parameter policy', () => {
  it('removes only curated tracking parameters and preserves functional parameters, order and fragment', () => {
    const result = applyTrackingParameterPolicy(
      'https://shop.example.test/item/42?utm_source=news&item=42&gclid=abc123&size=M&fbclid=xyz#reviews',
      enabled,
    );
    expect(result.changed).toBe(true);
    expect(result.url).toBe('https://shop.example.test/item/42?item=42&size=M#reviews');
    expect(result.removedParameters).toEqual(['utm_source', 'gclid', 'fbclid']);
    expect(result.preservedParameters).toEqual(['item', 'size']);
    expect(result.skippedReason).toBeNull();
  });

  it('never removes unfamiliar or functional parameters', () => {
    const result = applyTrackingParameterPolicy(
      'https://example.test/search?q=shoes&ref=homepage&campaign=spring&utm_unknown=keep&lang=en#top',
      enabled,
    );
    expect(result.changed).toBe(false);
    expect(result.url).toBe(
      'https://example.test/search?q=shoes&ref=homepage&campaign=spring&utm_unknown=keep&lang=en#top',
    );
    expect(result.removedParameters).toEqual([]);
    expect(result.skippedReason).toBe('protected-parameter');
  });

  it('does not remove unknown lookalike parameters even without protected keys', () => {
    const url = 'https://example.test/article?ref=newsletter&campaign=launch&utm_custom=1#section';
    const result = applyTrackingParameterPolicy(url, enabled);
    expect(result.changed).toBe(false);
    expect(result.url).toBe(url);
    expect(result.removedParameters).toEqual([]);
  });

  it('preserves exact encoding and repeated tracking parameters are removed once each name', () => {
    const result = applyTrackingParameterPolicy(
      'https://example.test/p?utm_source=a&name=Jane+Doe&utm_source=b&path=%2Ffoo%2Fbar#frag%20ment',
      enabled,
    );
    expect(result.url).toBe('https://example.test/p?name=Jane+Doe&path=%2Ffoo%2Fbar#frag%20ment');
    expect(result.removedParameters).toEqual(['utm_source', 'utm_source']);
  });

  it('skips authentication, payment and search workflows', () => {
    const auth = applyTrackingParameterPolicy(
      'https://accounts.example.test/authorize?client_id=1&redirect_uri=https%3A%2F%2Fapp.example.test%2Fcb&state=abc&code=123&utm_source=x',
      enabled,
    );
    expect(auth.changed).toBe(false);
    expect(auth.skippedReason).toBe('protected-parameter');

    const payment = applyTrackingParameterPolicy(
      'https://shop.example.test/checkout?step=2&payment_intent=pi_1&utm_campaign=sale',
      enabled,
    );
    expect(payment.changed).toBe(false);
    expect(payment.skippedReason).toBe('sensitive-path');

    const login = applyTrackingParameterPolicy(
      'https://example.test/login?next=%2Fdashboard&utm_source=email',
      enabled,
    );
    expect(login.changed).toBe(false);
    expect(login.skippedReason).toBe('sensitive-path');

    const search = applyTrackingParameterPolicy(
      'https://example.test/results?q=privacy&gclid=abc',
      enabled,
    );
    expect(search.changed).toBe(false);
    expect(search.skippedReason).toBe('protected-parameter');
  });

  it('honours global, site and parameter-exception settings', () => {
    const url = 'https://news.example.test/story?utm_source=home&id=7#comments';
    expect(
      applyTrackingParameterPolicy(url, { enabled: false, protectionEnabled: true }).skippedReason,
    ).toBe('disabled');
    expect(
      applyTrackingParameterPolicy(url, { enabled: true, protectionEnabled: false }).skippedReason,
    ).toBe('disabled');
    expect(
      applyTrackingParameterPolicy(url, {
        ...enabled,
        pausedSites: ['example.test'],
      }).skippedReason,
    ).toBe('site-exception');
    expect(
      applyTrackingParameterPolicy(url, {
        ...enabled,
        parameterExceptionSites: ['news.example.test'],
      }).skippedReason,
    ).toBe('site-exception');
    expect(
      applyTrackingParameterPolicy('https://other.example.test/?utm_source=a', {
        ...enabled,
        parameterExceptionSites: ['news.example.test'],
      }).changed,
    ).toBe(true);
  });

  it('handles missing queries, unsupported schemes and invalid URLs safely', () => {
    expect(applyTrackingParameterPolicy('https://example.test/', enabled).changed).toBe(false);
    expect(
      applyTrackingParameterPolicy('javascript:alert(1)?utm_source=x', enabled).skippedReason,
    ).toBe('unsupported-scheme');
    expect(applyTrackingParameterPolicy('not a url', enabled).skippedReason).toBe('invalid-url');
  });

  it('keeps the curated removal list disjoint from protected functional parameters', () => {
    expect(new Set(TRACKING_PARAMETER_NAMES).size).toBe(TRACKING_PARAMETER_NAMES.length);
    for (const name of TRACKING_PARAMETER_NAMES) {
      expect(isTrackingParameter(name)).toBe(true);
      expect(isProtectedFunctionalParameter(name)).toBe(false);
    }
    for (const name of PROTECTED_FUNCTIONAL_PARAMETERS) {
      expect(isProtectedFunctionalParameter(name)).toBe(true);
      expect(isTrackingParameter(name)).toBe(false);
    }
    expect(findTrackingParametersInUrl('https://example.test/?utm_source=a&q=b&gclid=c')).toEqual([
      'utm_source',
      'gclid',
    ]);
  });
});

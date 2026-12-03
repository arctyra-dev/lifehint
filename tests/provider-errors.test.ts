import { describe, expect, it } from 'vitest';
import { ProviderError } from '../src/integrations/types';
import { providerFailure } from '../src/server/provider-errors';

describe('safe provider errors', () => {
  it.each([
    [401, 'GARMIN_KEY_REJECTED', 400],
    [403, 'GARMIN_ACCESS_REJECTED', 502],
    [429, 'GARMIN_RATE_LIMITED', 503],
    [0, 'GARMIN_UNREACHABLE', 503],
    [500, 'GARMIN_UNAVAILABLE', 503],
  ])('classifies Garmin status %s without exposing response or credentials', (upstream, code, status) => {
    const result = providerFailure(new ProviderError('garmin', upstream, null, 'synthetic-internal-detail'));
    expect(result).toMatchObject({ code, status });
    expect(result.message).toContain('Garmin');
    expect(JSON.stringify(result)).not.toContain('synthetic-internal-detail');
  });
  it('keeps other providers generic', () => {
    expect(providerFailure(new ProviderError('frost',401))).toMatchObject({code:'PROVIDER_UNAVAILABLE',status:503});
  });
});

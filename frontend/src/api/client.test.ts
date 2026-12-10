import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiRequestError } from './client';

describe('API client error handling', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('preserves useful details when a proxy returns a non-JSON error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('upstream unavailable', { status: 502 })));

    await expect(api.getHealth()).rejects.toMatchObject({
      status: 502,
      errorCode: 'http_error',
      message: 'upstream unavailable',
    } satisfies Partial<ApiRequestError>);
  });
});

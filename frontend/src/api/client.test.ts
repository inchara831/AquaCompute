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

  it('connects collection, footprint status, and full history query APIs', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await api.getHistoricalMetrics({
      instanceId: 'i-0123456789abcdef0',
      startTime: '2026-12-10T00:00:00Z',
      endTime: '2026-12-10T01:00:00Z',
      periodSeconds: 60,
    });
    await api.getCollectionHistory({ instanceId: 'i-0123456789abcdef0', limit: 10 });
    await api.collectNow({ instance_id: 'i-0123456789abcdef0', export_to_s3: false });
    await api.getFootprintStatus();

    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'instance_id=i-0123456789abcdef0&start_time=2026-12-10T00%3A00%3A00Z'
    );
    expect(String(fetchMock.mock.calls[0][0])).toContain('period_seconds=60');
    expect(String(fetchMock.mock.calls[1][0])).toContain('/api/v1/collections?');
    expect(String(fetchMock.mock.calls[2][0])).toContain('/api/v1/collections/collect');
    expect(fetchMock.mock.calls[2][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ instance_id: 'i-0123456789abcdef0', export_to_s3: false }),
    });
    expect(String(fetchMock.mock.calls[3][0])).toContain('/api/v1/footprint/status');

    await api.getHistoricalMetrics('i-0123456789abcdef0');
    expect(String(fetchMock.mock.calls[4][0])).toContain(
      '/api/v1/metrics/history?instance_id=i-0123456789abcdef0'
    );
  });
});

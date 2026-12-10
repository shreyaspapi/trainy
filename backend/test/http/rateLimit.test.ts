import { describe, expect, it } from 'vitest';
import { MINUTE, SECOND } from '../helpers.js';
import { createTestApp } from './testApp.js';

const from = (ip: string) => ({ method: 'GET' as const, url: '/v1/stations/search?q=pune', remoteAddress: ip });

describe('per-client rate limit', () => {
  it('answers 429 with Retry-After once a client goes over its limit, and counts each address separately', async () => {
    const { app, clock } = createTestApp({ RATE_LIMIT_PER_MINUTE: '3' });
    for (let i = 0; i < 3; i += 1) {
      const ok = await app.inject(from('10.0.0.1'));
      expect(ok.statusCode).toBe(200);
      expect(ok.headers['x-ratelimit-remaining']).toBe(String(2 - i));
    }
    clock.advance(15 * SECOND);
    const refused = await app.inject(from('10.0.0.1'));
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toEqual({
      error: { code: 'rate_limited', message: 'Too many requests from this device. Please wait a moment.' },
    });
    expect(refused.headers['retry-after']).toBe('45');

    expect((await app.inject(from('10.0.0.2'))).statusCode).toBe(200);

    clock.advance(MINUTE);
    expect((await app.inject(from('10.0.0.1'))).statusCode).toBe(200);
  });

  it('never limits /health', async () => {
    const { app } = createTestApp({ RATE_LIMIT_PER_MINUTE: '1' });
    for (let i = 0; i < 5; i += 1) {
      expect((await app.inject({ method: 'GET', url: '/health', remoteAddress: '10.0.0.9' })).statusCode).toBe(200);
    }
  });

  it('is off when set to 0', async () => {
    const { app } = createTestApp({ RATE_LIMIT_PER_MINUTE: '0' });
    for (let i = 0; i < 20; i += 1) {
      const response = await app.inject(from('10.0.0.3'));
      expect(response.statusCode).toBe(200);
      expect(response.headers['x-ratelimit-limit']).toBeUndefined();
    }
  });
});

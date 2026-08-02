import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  enforceRateLimit,
  RATE_LIMIT_POLICIES,
  resetMemoryRateLimits,
} from './rate-limit';

function request(ip: string) {
  return {
    headers: { 'x-forwarded-for': ip },
    socket: {},
  } as unknown as VercelRequest;
}

function response() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: unknown;

  const res = {
    statusCode,
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    status(code: number) {
      statusCode = code;
      (this as { statusCode: number }).statusCode = code;
      return this;
    },
    json(value: unknown) {
      body = value;
      return this;
    },
  } as unknown as VercelResponse;

  return {
    res,
    headers,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
  };
}

beforeEach(() => {
  resetMemoryRateLimits();
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('LOG_LEVEL', 'silent');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
});

afterEach(() => {
  resetMemoryRateLimits();
  vi.unstubAllEnvs();
});

describe('rate limit', () => {
  it('bloqueia a sexta tentativa de login e informa quando tentar novamente', async () => {
    const req = request('203.0.113.10');

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const current = response();
      expect(
        await enforceRateLimit(req, current.res, RATE_LIMIT_POLICIES.login)
      ).toBe(true);
      expect(current.headers.get('ratelimit-remaining')).toBe(String(5 - attempt));
    }

    const blocked = response();
    expect(
      await enforceRateLimit(req, blocked.res, RATE_LIMIT_POLICIES.login)
    ).toBe(false);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
    expect(blocked.body).toMatchObject({
      error: { code: 'RATE_LIMITED' },
    });
  });

  it('mantém contadores independentes para endereços diferentes', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await enforceRateLimit(
        request('203.0.113.20'),
        response().res,
        RATE_LIMIT_POLICIES.login
      );
    }

    expect(
      await enforceRateLimit(
        request('203.0.113.21'),
        response().res,
        RATE_LIMIT_POLICIES.login
      )
    ).toBe(true);
  });

  it('falha de forma segura em produção sem Redis configurado', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RATE_LIMIT_ALLOW_MEMORY', '');
    const current = response();

    expect(
      await enforceRateLimit(
        request('203.0.113.30'),
        current.res,
        RATE_LIMIT_POLICIES.register
      )
    ).toBe(false);
    expect(current.statusCode).toBe(503);
    expect(current.body).toMatchObject({
      error: { code: 'SERVICE_UNAVAILABLE' },
    });
  });
});

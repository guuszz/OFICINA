import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getRequestId,
  withObservability,
  writeLog,
} from './observability';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('observability', () => {
  it('emite JSON estruturado e remove dados sensíveis em qualquer nível', () => {
    vi.stubEnv('LOG_LEVEL', 'info');
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    writeLog('info', 'security.test', {
      userId: 'user-123',
      password: 'não-pode-vazar',
      nested: {
        authorization: 'Bearer segredo',
        safe: 'visível',
      },
    });

    const entry = JSON.parse(String(info.mock.calls[0][0]));
    expect(entry).toMatchObject({
      level: 'info',
      service: 'oficina-api',
      event: 'security.test',
      userId: 'user-123',
      password: '[REDACTED]',
      nested: {
        authorization: '[REDACTED]',
        safe: 'visível',
      },
    });
    expect(entry.timestamp).toBeTruthy();
  });

  it('preserva um request ID válido recebido e rejeita valores inseguros', () => {
    const valid = {
      headers: { 'x-request-id': 'trace_12345678' },
    } as unknown as VercelRequest;
    const invalid = {
      headers: { 'x-request-id': '<script>' },
    } as unknown as VercelRequest;

    expect(getRequestId(valid)).toBe('trace_12345678');
    expect(getRequestId(invalid)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
  });

  it('correlaciona a resposta e registra status e duração', async () => {
    vi.stubEnv('LOG_LEVEL', 'info');
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const headers = new Map<string, string>();
    const req = {
      method: 'POST',
      headers: { 'x-request-id': 'request-12345678' },
    } as unknown as VercelRequest;
    const res = {
      statusCode: 200,
      setHeader(name: string, value: string) {
        headers.set(name.toLowerCase(), value);
      },
      getHeader(name: string) {
        return headers.get(name.toLowerCase());
      },
    } as unknown as VercelResponse;

    const handler = withObservability(async (_req, response) => {
      response.statusCode = 201;
    }, 'POST /api/test');

    await handler(req, res);

    expect(headers.get('x-request-id')).toBe('request-12345678');
    const entry = JSON.parse(String(info.mock.calls.at(-1)?.[0]));
    expect(entry).toMatchObject({
      event: 'request.completed',
      requestId: 'request-12345678',
      route: 'POST /api/test',
      method: 'POST',
      statusCode: 201,
    });
    expect(entry.durationMs).toBeTypeOf('number');
  });
});

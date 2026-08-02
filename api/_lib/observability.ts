import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

type LogLevel = 'info' | 'warn' | 'error';
type Handler = (req: VercelRequest, res: VercelResponse) => unknown | Promise<unknown>;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const SENSITIVE_KEY_PATTERN =
  /authorization|cookie|password|passwd|secret|token|api[-_]?key/i;
const MAX_SANITIZE_DEPTH = 5;

function sanitize(value: unknown, depth = 0): unknown {
  if (depth >= MAX_SANITIZE_DEPTH) return '[MAX_DEPTH]';
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
    return value;
  }
  if (value === undefined) return undefined;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      ...(process.env.NODE_ENV === 'production' ? {} : { stack: value.stack }),
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitize(item, depth + 1));
  }
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : sanitize(item, depth + 1),
      ])
    );
  }
  return String(value);
}

export function writeLog(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {}
) {
  if (process.env.LOG_LEVEL === 'silent') return;

  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: 'oficina-api',
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'development',
    event,
    ...sanitize(fields) as Record<string, unknown>,
  };
  const line = JSON.stringify(entry);

  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.info(line);
}

export function getRequestId(req: VercelRequest): string {
  const incoming = req.headers['x-request-id'];
  const value = Array.isArray(incoming) ? incoming[0] : incoming;
  return value && REQUEST_ID_PATTERN.test(value) ? value : randomUUID();
}

export function getResponseRequestId(res: VercelResponse): string | undefined {
  const header = res.getHeader('X-Request-Id');
  return Array.isArray(header) ? String(header[0]) : header?.toString();
}

export function withObservability(handler: Handler, routeName: string): Handler {
  return async (req, res) => {
    const requestId = getRequestId(req);
    const startedAt = performance.now();
    res.setHeader('X-Request-Id', requestId);

    try {
      return await handler(req, res);
    } catch (error) {
      writeLog('error', 'request.unhandled_error', {
        requestId,
        route: routeName,
        method: req.method,
        error,
      });
      throw error;
    } finally {
      writeLog('info', 'request.completed', {
        requestId,
        route: routeName,
        method: req.method,
        statusCode: res.statusCode,
        durationMs: Number((performance.now() - startedAt).toFixed(2)),
      });
    }
  };
}

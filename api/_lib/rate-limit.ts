import { createHash } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { sendError } from './http.js';
import { getResponseRequestId, writeLog } from './observability.js';

interface RateLimitPolicy {
  name: 'login' | 'register';
  limit: number;
  duration: '15 m' | '1 h';
  windowMs: number;
}

interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
}

export const RATE_LIMIT_POLICIES = {
  login: {
    name: 'login',
    limit: 5,
    duration: '15 m',
    windowMs: 15 * 60 * 1000,
  },
  register: {
    name: 'register',
    limit: 3,
    duration: '1 h',
    windowMs: 60 * 60 * 1000,
  },
} as const satisfies Record<string, RateLimitPolicy>;

const memoryWindows = new Map<string, number[]>();
const distributedLimiters = new Map<string, Ratelimit>();

class RateLimitConfigurationError extends Error {}

function getClientAddress(req: VercelRequest): string {
  const vercelForwarded = req.headers['x-vercel-forwarded-for'];
  const vercelForwardedValue = Array.isArray(vercelForwarded)
    ? vercelForwarded[0]
    : vercelForwarded;
  const forwarded = req.headers['x-forwarded-for'];
  const forwardedValue = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const realIp = req.headers['x-real-ip'];
  const realIpValue = Array.isArray(realIp) ? realIp[0] : realIp;

  return (
    vercelForwardedValue?.split(',')[0]?.trim() ||
    forwardedValue?.split(',')[0]?.trim() ||
    realIpValue?.trim() ||
    req.socket?.remoteAddress ||
    'local'
  );
}

function getIdentifier(req: VercelRequest, policy: RateLimitPolicy): string {
  const salt =
    process.env.RATE_LIMIT_SALT ??
    process.env.JWT_SECRET ??
    'oficina-development-rate-limit';

  return createHash('sha256')
    .update(`${policy.name}:${getClientAddress(req)}:${salt}`)
    .digest('hex');
}

function canUseDistributedStore(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL &&
      process.env.UPSTASH_REDIS_REST_TOKEN
  );
}

function getDistributedLimiter(policy: RateLimitPolicy): Ratelimit {
  const existing = distributedLimiters.get(policy.name);
  if (existing) return existing;

  const redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL!,
    token: process.env.UPSTASH_REDIS_REST_TOKEN!,
  });
  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(policy.limit, policy.duration),
    prefix: `oficina:ratelimit:${policy.name}`,
    analytics: false,
    timeout: 1_000,
  });
  distributedLimiters.set(policy.name, limiter);
  return limiter;
}

function checkMemoryLimit(
  identifier: string,
  policy: RateLimitPolicy,
  now = Date.now()
): RateLimitResult {
  const key = `${policy.name}:${identifier}`;
  const windowStart = now - policy.windowMs;
  const active = (memoryWindows.get(key) ?? []).filter(
    (timestamp) => timestamp > windowStart
  );
  active.push(now);
  memoryWindows.set(key, active);

  return {
    success: active.length <= policy.limit,
    limit: policy.limit,
    remaining: Math.max(0, policy.limit - active.length),
    reset: active[0] + policy.windowMs,
  };
}

async function checkLimit(
  identifier: string,
  policy: RateLimitPolicy
): Promise<RateLimitResult> {
  if (canUseDistributedStore()) {
    const result = await getDistributedLimiter(policy).limit(identifier);
    return {
      success: result.success,
      limit: result.limit,
      remaining: result.remaining,
      reset: result.reset,
    };
  }

  const memoryAllowed =
    process.env.NODE_ENV !== 'production' ||
    process.env.RATE_LIMIT_ALLOW_MEMORY === '1';
  if (!memoryAllowed) {
    throw new RateLimitConfigurationError(
      'UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN são obrigatórios em produção'
    );
  }

  return checkMemoryLimit(identifier, policy);
}

function setRateLimitHeaders(res: VercelResponse, result: RateLimitResult) {
  const resetSeconds = Math.max(0, Math.ceil((result.reset - Date.now()) / 1000));
  res.setHeader('RateLimit-Limit', String(result.limit));
  res.setHeader('RateLimit-Remaining', String(result.remaining));
  res.setHeader('RateLimit-Reset', String(resetSeconds));
  return resetSeconds;
}

export async function enforceRateLimit(
  req: VercelRequest,
  res: VercelResponse,
  policy: RateLimitPolicy
): Promise<boolean> {
  const identifier = getIdentifier(req, policy);

  try {
    const result = await checkLimit(identifier, policy);
    const resetSeconds = setRateLimitHeaders(res, result);

    if (result.success) return true;

    res.setHeader('Retry-After', String(resetSeconds));
    writeLog('warn', 'rate_limit.exceeded', {
      requestId: getResponseRequestId(res),
      policy: policy.name,
      identifier: identifier.slice(0, 12),
      resetSeconds,
    });
    sendError(
      res,
      429,
      'RATE_LIMITED',
      'Muitas tentativas. Aguarde antes de tentar novamente.',
      { retryAfterSeconds: resetSeconds }
    );
    return false;
  } catch (error) {
    if (error instanceof RateLimitConfigurationError) {
      writeLog('error', 'rate_limit.configuration_error', {
        requestId: getResponseRequestId(res),
        policy: policy.name,
        error,
      });
      sendError(
        res,
        503,
        'SERVICE_UNAVAILABLE',
        'Proteção de acesso temporariamente indisponível'
      );
      return false;
    }

    // Falha de rede no Redis não deve derrubar a autenticação inteira.
    writeLog('error', 'rate_limit.provider_error', {
      requestId: getResponseRequestId(res),
      policy: policy.name,
      error,
    });
    return true;
  }
}

export function resetMemoryRateLimits() {
  memoryWindows.clear();
}

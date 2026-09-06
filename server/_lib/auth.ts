import type { VercelRequest, VercelResponse } from '@vercel/node';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { sendError } from './http.js';
import { prisma } from './prisma.js';

const JWT_EXPIRES_IN = '1h';
const SESSION_MAX_AGE_SECONDS = 60 * 60;
const JWT_ISSUER = 'oficina-api';
const JWT_AUDIENCE = 'oficina-web';
const DEV_JWT_SECRET = 'dev-secret-troque-em-producao';
const DEV_SESSION_COOKIE = 'oficina_session';
const DEV_CSRF_COOKIE = 'oficina_csrf';
const PROD_SESSION_COOKIE = '__Host-oficina_session';
const PROD_CSRF_COOKIE = '__Host-oficina_csrf';

export interface JwtPayload {
  userId: string;
  email: string;
  organizationId: string;
  csrfHash: string;
  sessionVersion?: number;
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;

  if (secret) return secret;
  if (process.env.NODE_ENV !== 'production') return DEV_JWT_SECRET;

  throw new Error('JWT_SECRET precisa estar configurado em produção');
}

export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: JWT_EXPIRES_IN,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    algorithm: 'HS256',
  });
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    const payload = jwt.verify(token, getJwtSecret(), {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithms: ['HS256'],
    }) as JwtPayload;
    if (!payload || typeof payload !== 'object' ||
        typeof payload.userId !== 'string' || !payload.userId ||
        typeof payload.email !== 'string' ||
        typeof payload.organizationId !== 'string' ||
        typeof payload.csrfHash !== 'string' ||
        !Number.isSafeInteger(payload.sessionVersion ?? 0) || (payload.sessionVersion ?? 0) < 0) return null;
    return payload;
  } catch {
    return null;
  }
}

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

function sessionCookieName(): string {
  return isProduction() ? PROD_SESSION_COOKIE : DEV_SESSION_COOKIE;
}

function csrfCookieName(): string {
  return isProduction() ? PROD_CSRF_COOKIE : DEV_CSRF_COOKIE;
}

function hashCsrfToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function serializeCookie(
  name: string,
  value: string,
  options: { httpOnly?: boolean; maxAge: number }
): string {
  const attributes = [
    `${name}=${value}`,
    'Path=/',
    `Max-Age=${options.maxAge}`,
    'SameSite=Lax',
  ];
  if (options.httpOnly) attributes.push('HttpOnly');
  if (isProduction()) attributes.push('Secure');
  return attributes.join('; ');
}

function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};

  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const separator = part.indexOf('=');
        return separator === -1
          ? [part, '']
          : [part.slice(0, separator), part.slice(separator + 1)];
      })
  );
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function createSession(payload: Omit<JwtPayload, 'csrfHash'>): {
  token: string;
  csrfToken: string;
} {
  const csrfToken = randomBytes(32).toString('hex');
  return {
    token: signToken({ ...payload, sessionVersion: payload.sessionVersion ?? 0, csrfHash: hashCsrfToken(csrfToken) }),
    csrfToken,
  };
}

export function setSessionCookies(
  res: VercelResponse,
  session: { token: string; csrfToken: string }
) {
  res.setHeader('Set-Cookie', [
    serializeCookie(sessionCookieName(), session.token, {
      httpOnly: true,
      maxAge: SESSION_MAX_AGE_SECONDS,
    }),
    serializeCookie(csrfCookieName(), session.csrfToken, {
      maxAge: SESSION_MAX_AGE_SECONDS,
    }),
  ]);
}

export function clearSessionCookies(res: VercelResponse) {
  res.setHeader('Set-Cookie', [
    serializeCookie(sessionCookieName(), '', { httpOnly: true, maxAge: 0 }),
    serializeCookie(csrfCookieName(), '', { maxAge: 0 }),
  ]);
}

/**
 * Valida a sessão HttpOnly e, em operações mutáveis, o token CSRF vinculado ao JWT.
 */
export async function authenticate(
  req: VercelRequest,
  res: VercelResponse
): Promise<JwtPayload | null> {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[sessionCookieName()];
  if (!token) {
    sendError(res, 401, 'UNAUTHORIZED', 'Sessão não fornecida');
    return null;
  }

  const payload = verifyToken(token);
  if (!payload) {
    sendError(res, 401, 'UNAUTHORIZED', 'Sessão inválida ou expirada');
    return null;
  }

  const method = req.method?.toUpperCase() ?? 'GET';
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrfHeader = req.headers['x-csrf-token'];
    const csrfToken = Array.isArray(csrfHeader) ? csrfHeader[0] : csrfHeader;
    const csrfCookie = cookies[csrfCookieName()];
    const validCsrf =
      csrfToken &&
      csrfCookie &&
      safeEqual(csrfToken, csrfCookie) &&
      safeEqual(hashCsrfToken(csrfToken), payload.csrfHash);

    if (!validCsrf) {
      sendError(res, 403, 'CSRF_INVALID', 'Token CSRF ausente ou inválido');
      return null;
    }
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: payload.userId }, select: { sessionVersion: true } });
    if (!user || user.sessionVersion !== (payload.sessionVersion ?? 0)) {
      sendError(res, 401, 'UNAUTHORIZED', 'Sessão revogada');
      return null;
    }
  } catch {
    sendError(res, 503, 'SERVICE_UNAVAILABLE', 'Validação de sessão temporariamente indisponível');
    return null;
  }
  return payload;
}

export async function revokeSessions(payload: JwtPayload): Promise<void> {
  // A stale/concurrent logout must not revoke a newer login generation.
  await prisma.user.updateMany({
    where: { id: payload.userId, sessionVersion: payload.sessionVersion ?? 0 },
    data: { sessionVersion: { increment: 1 } },
  });
}

export function setCors(req: VercelRequest, res: VercelResponse) {
  const origin = req.headers.origin || '';
  const configuredOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const allowed = new Set([
    'http://localhost:5173',
    'http://localhost:3000',
    'https://oficina-swart.vercel.app',
    ...configuredOrigins,
  ]);

  if (allowed.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }

  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, X-CSRF-Token, X-Request-Id'
  );
  res.setHeader(
    'Access-Control-Expose-Headers',
    'X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After'
  );
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

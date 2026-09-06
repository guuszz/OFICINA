import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authenticate,
  revokeSessions,
  clearSessionCookies,
  createSession,
  hashPassword,
  setCors,
  setSessionCookies,
  signToken,
  verifyPassword,
  verifyToken,
  type JwtPayload,
} from './auth';

vi.mock('./prisma.js', () => ({ prisma: { user: { findUnique: vi.fn(async () => ({ sessionVersion: 0 })), updateMany: vi.fn(async () => ({ count: 1 })) } } }));

import { prisma } from './prisma';
import jwt from 'jsonwebtoken';

const ORIGINAL_JWT_SECRET = process.env.JWT_SECRET;
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;

function mockResponse() {
  const state: {
    status: number;
    body?: unknown;
    headers: Record<string, string | readonly string[]>;
  } = { status: 200, headers: {} };
  const response = {
    status(code: number) {
      state.status = code;
      return this;
    },
    json(body: unknown) {
      state.body = body;
      return this;
    },
    setHeader(name: string, value: string | readonly string[]) {
      state.headers[name.toLowerCase()] = value;
      return this;
    },
    getHeader(name: string) {
      return state.headers[name.toLowerCase()];
    },
  };
  return { response: response as never, state };
}

function sessionRequestParts() {
  const session = createSession({
    userId: 'user-1',
    email: 'user@example.com',
    organizationId: 'org-1',
  });
  const { response, state } = mockResponse();
  setSessionCookies(response, session);
  const cookieLines = state.headers['set-cookie'] as readonly string[];
  const cookies = cookieLines.map((line) => line.split(';', 1)[0]);
  const csrfToken = cookies
    .find((cookie) => cookie.startsWith('oficina_csrf='))
    ?.split('=', 2)[1];
  return { cookie: cookies.join('; '), csrfToken };
}

describe('auth helpers', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'segredo-de-teste-com-tamanho-suficiente';
    process.env.NODE_ENV = 'test';
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ sessionVersion: 0 } as never);
  });

  afterEach(() => {
    if (ORIGINAL_JWT_SECRET === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = ORIGINAL_JWT_SECRET;

    if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  });

  it('limita novas sessões a uma hora e rejeita versão inválida', () => {
    const session = createSession({ userId: 'user-1', email: 'a@example.com', organizationId: 'org-1' });
    const claims = jwt.decode(session.token) as { exp: number; iat: number };
    expect(claims.exp - claims.iat).toBe(3600);
    expect(verifyToken(signToken({ userId: 'user-1', email: 'a@example.com', organizationId: 'org-1', csrfHash: 'hash', sessionVersion: -1 }))).toBeNull();
  });

  it('falha fechado para sessão revogada, usuário removido e banco indisponível', async () => {
    const { cookie } = sessionRequestParts();
    for (const user of [{ sessionVersion: 1 }, null]) {
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(user as never);
      const res = mockResponse();
      expect(await authenticate({ method: 'GET', headers: { cookie } } as never, res.response)).toBeNull();
      expect(res.state.status).toBe(401);
    }
    vi.mocked(prisma.user.findUnique).mockRejectedValueOnce(new Error('fixture outage'));
    const res = mockResponse();
    expect(await authenticate({ method: 'GET', headers: { cookie } } as never, res.response)).toBeNull();
    expect(res.state.status).toBe(503);
  });

  it('revoga somente a geração apresentada, inclusive sessões legadas de versão zero', async () => {
    await revokeSessions({ userId: 'user-1', email: 'a@example.com', organizationId: 'org-1', csrfHash: 'hash' });
    expect(prisma.user.updateMany).toHaveBeenLastCalledWith({ where: { id: 'user-1', sessionVersion: 0 }, data: { sessionVersion: { increment: 1 } } });
  });

  it('gera hash e valida a senha correta', async () => {
    const hash = await hashPassword('senha-segura-123');

    expect(hash).not.toBe('senha-segura-123');
    await expect(verifyPassword('senha-segura-123', hash)).resolves.toBe(true);
    await expect(verifyPassword('senha-incorreta', hash)).resolves.toBe(false);
  });

  it('assina e valida um token com issuer e audience esperados', () => {
    const payload: JwtPayload = {
      userId: 'user-1',
      email: 'user@example.com',
      organizationId: 'org-1',
      csrfHash: 'hash-csrf',
    };
    const token = signToken(payload);

    expect(verifyToken(token)).toMatchObject(payload);
  });

  it('rejeita token adulterado', () => {
    const token = signToken({
      userId: 'user-1',
      email: 'user@example.com',
      organizationId: 'org-1',
      csrfHash: 'hash-csrf',
    });
    const adulterado = `${token.slice(0, -1)}x`;

    expect(verifyToken(adulterado)).toBeNull();
  });

  it('não usa segredo padrão em produção', () => {
    delete process.env.JWT_SECRET;
    process.env.NODE_ENV = 'production';

    expect(() =>
      signToken({
        userId: 'user-1',
        email: 'user@example.com',
        organizationId: 'org-1',
        csrfHash: 'hash-csrf',
      })
    ).toThrow(
      'JWT_SECRET precisa estar configurado em produção'
    );
  });

  it('cria uma sessão com CSRF vinculado e cookie HttpOnly', () => {
    const session = createSession({
      userId: 'user-1',
      email: 'user@example.com',
      organizationId: 'org-1',
    });
    const headers: Record<string, string | readonly string[]> = {};
    const res = {
      setHeader(name: string, value: string | readonly string[]) {
        headers[name.toLowerCase()] = value;
      },
    };

    setSessionCookies(res as never, session);

    expect(session.csrfToken).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyToken(session.token)?.csrfHash).toMatch(/^[0-9a-f]{64}$/);
    expect(headers['set-cookie']).toEqual([
      expect.stringContaining('oficina_session='),
      expect.stringContaining('oficina_csrf='),
    ]);
    expect((headers['set-cookie'] as readonly string[])[0]).toContain('HttpOnly');
    expect((headers['set-cookie'] as readonly string[])[1]).not.toContain('HttpOnly');
  });

  it('autentica GET pela sessão e exige CSRF em operações mutáveis', async () => {
    const { cookie, csrfToken } = sessionRequestParts();
    const getResponse = mockResponse();
    const payload = await authenticate(
      { method: 'GET', headers: { cookie } } as never,
      getResponse.response
    );
    expect(payload).toMatchObject({ userId: 'user-1', email: 'user@example.com' });

    const rejectedResponse = mockResponse();
    expect(
      await authenticate(
        { method: 'POST', headers: { cookie } } as never,
        rejectedResponse.response
      )
    ).toBeNull();
    expect(rejectedResponse.state.status).toBe(403);

    const acceptedResponse = mockResponse();
    expect(
      await authenticate(
        {
          method: 'POST',
          headers: { cookie, 'x-csrf-token': csrfToken },
        } as never,
        acceptedResponse.response
      )
    ).toMatchObject({ userId: 'user-1' });
  });

  it('rejeita sessão ausente e sessão adulterada', async () => {
    const missingResponse = mockResponse();
    expect(
      await authenticate({ method: 'GET', headers: {} } as never, missingResponse.response)
    ).toBeNull();
    expect(missingResponse.state.status).toBe(401);

    const invalidResponse = mockResponse();
    expect(
      await authenticate(
        {
          method: 'GET',
          headers: { cookie: 'oficina_session=jwt-adulterado' },
        } as never,
        invalidResponse.response
      )
    ).toBeNull();
    expect(invalidResponse.state.status).toBe(401);
  });

  it('usa cookies __Host e Secure em produção e permite limpá-los', () => {
    process.env.NODE_ENV = 'production';
    const session = createSession({
      userId: 'user-1',
      email: 'user@example.com',
      organizationId: 'org-1',
    });
    const created = mockResponse();
    setSessionCookies(created.response, session);
    expect(created.state.headers['set-cookie']).toEqual([
      expect.stringContaining('__Host-oficina_session='),
      expect.stringContaining('__Host-oficina_csrf='),
    ]);
    for (const cookie of created.state.headers['set-cookie'] as readonly string[]) {
      expect(cookie).toContain('Secure');
    }

    const cleared = mockResponse();
    clearSessionCookies(cleared.response);
    expect(cleared.state.headers['set-cookie']).toEqual([
      expect.stringContaining('Max-Age=0'),
      expect.stringContaining('Max-Age=0'),
    ]);
  });

  it('aplica CORS apenas à origem permitida e anuncia o header CSRF', () => {
    const allowed = mockResponse();
    setCors(
      { headers: { origin: 'https://oficina-swart.vercel.app' } } as never,
      allowed.response
    );
    expect(allowed.state.headers['access-control-allow-origin']).toBe(
      'https://oficina-swart.vercel.app'
    );
    expect(allowed.state.headers['access-control-allow-headers']).toContain(
      'X-CSRF-Token'
    );

    const denied = mockResponse();
    setCors(
      { headers: { origin: 'https://site-malicioso.example' } } as never,
      denied.response
    );
    expect(denied.state.headers['access-control-allow-origin']).toBeUndefined();
  });
});

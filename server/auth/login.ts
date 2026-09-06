import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { prisma } from '../_lib/prisma.js';
import {
  createSession,
  setCors,
  setSessionCookies,
  verifyPassword,
} from '../_lib/auth.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
  sendError,
} from '../_lib/http.js';
import { withObservability } from '../_lib/observability.js';
import {
  enforceRateLimit,
  RATE_LIMIT_POLICIES,
} from '../_lib/rate-limit.js';
import { ensureDefaultMembership } from '../_lib/organization.js';

const schema = z.object({
  email: z.string().trim().toLowerCase().email('Email inválido'),
  password: z.string().min(1, 'Senha obrigatória'),
});

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  if (!(await enforceRateLimit(req, res, RATE_LIMIT_POLICIES.login))) return;

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Email ou senha inválidos');
  }

  const { email, password } = parsed.data;

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Não revela se o email existe (security)
      return sendError(res, 401, 'UNAUTHORIZED', 'Credenciais inválidas');
    }

    const valid = await verifyPassword(password, user.password);
    if (!valid) {
      return sendError(res, 401, 'UNAUTHORIZED', 'Credenciais inválidas');
    }

    const membership = await ensureDefaultMembership(user);
    const session = createSession({
      userId: user.id,
      sessionVersion: user.sessionVersion,
      email: user.email,
      organizationId: membership.organizationId,
    });
    setSessionCookies(res, session);

    return res.status(200).json({
      user: { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt },
      organization: membership.organization,
      membership: { id: membership.id, role: membership.role },
    });
  } catch (err) {
    return handleUnexpectedError(res, 'login', err, 'Erro ao fazer login');
  }
}

export default withObservability(handler, 'POST /api/auth/login');

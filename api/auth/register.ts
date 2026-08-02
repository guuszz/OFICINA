import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { prisma } from '../_lib/prisma.js';
import {
  createSession,
  hashPassword,
  setCors,
  setSessionCookies,
} from '../_lib/auth.js';
import {
  handleUnexpectedError,
  isPrismaError,
  methodNotAllowed,
  sendError,
  sendValidationError,
} from '../_lib/http.js';
import { withObservability } from '../_lib/observability.js';
import {
  enforceRateLimit,
  RATE_LIMIT_POLICIES,
} from '../_lib/rate-limit.js';
import { ensureDefaultMembership } from '../_lib/organization.js';

const schema = z.object({
  email: z.string().trim().toLowerCase().email('Email inválido'),
  password: z.string().min(8, 'Senha deve ter no mínimo 8 caracteres'),
  name: z.string().trim().min(1, 'Nome obrigatório').max(100, 'Nome muito longo').optional(),
});

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  if (!(await enforceRateLimit(req, res, RATE_LIMIT_POLICIES.register))) return;

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error);
  }

  const { email, password, name } = parsed.data;

  try {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return sendError(res, 409, 'CONFLICT', 'Email já cadastrado');
    }

    const user = await prisma.user.create({
      data: {
        email,
        password: await hashPassword(password),
        name: name || null,
      },
      select: { id: true, email: true, name: true, createdAt: true },
    });

    const membership = await ensureDefaultMembership(user);
    const session = createSession({
      userId: user.id,
      email: user.email,
      organizationId: membership.organizationId,
    });
    setSessionCookies(res, session);

    return res.status(201).json({
      user,
      organization: membership.organization,
      membership: { id: membership.id, role: membership.role },
    });
  } catch (err) {
    if (isPrismaError(err, 'P2002')) {
      return sendError(res, 409, 'CONFLICT', 'Email já cadastrado');
    }
    return handleUnexpectedError(res, 'register', err, 'Erro ao criar conta');
  }
}

export default withObservability(handler, 'POST /api/auth/register');

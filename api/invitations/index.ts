import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { authorize } from '../_lib/authorization.js';
import { setCors } from '../_lib/auth.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
  sendError,
  sendValidationError,
} from '../_lib/http.js';
import { withObservability } from '../_lib/observability.js';
import { prisma } from '../_lib/prisma.js';

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email('Email inválido'),
  role: z.enum(['MANAGER', 'MECHANIC']),
});

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'POST'].includes(req.method ?? '')) {
    return methodNotAllowed(res, ['GET', 'POST']);
  }
  const auth = await authorize(
    req,
    res,
    req.method === 'POST' ? 'TEAM_INVITE' : 'TEAM_READ'
  );
  if (!auth) return;

  try {
    if (req.method === 'GET') {
      const invitations = await prisma.organizationInvite.findMany({
        where: { organizationId: auth.organizationId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          role: true,
          expiresAt: true,
          acceptedAt: true,
          createdAt: true,
          invitedBy: { select: { id: true, name: true, email: true } },
        },
      });
      return res.status(200).json({ invitations });
    }

    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    if (auth.role === 'MANAGER' && parsed.data.role !== 'MECHANIC') {
      return sendError(
        res,
        403,
        'FORBIDDEN',
        'Gerentes podem convidar apenas mecânicos'
      );
    }

    const existingMember = await prisma.organizationMember.findFirst({
      where: {
        organizationId: auth.organizationId,
        user: { email: parsed.data.email },
      },
    });
    if (existingMember) {
      return sendError(res, 409, 'CONFLICT', 'Este usuário já pertence à oficina');
    }

    await prisma.organizationInvite.deleteMany({
      where: {
        organizationId: auth.organizationId,
        email: parsed.data.email,
        acceptedAt: null,
      },
    });

    const token = randomBytes(32).toString('hex');
    const invitation = await prisma.organizationInvite.create({
      data: {
        email: parsed.data.email,
        role: parsed.data.role,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        organizationId: auth.organizationId,
        invitedById: auth.userId,
      },
      select: {
        id: true,
        email: true,
        role: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    return res.status(201).json({
      message: 'Convite criado',
      invitation,
      inviteUrl: `/?invite=${token}`,
    });
  } catch (error) {
    return handleUnexpectedError(res, 'invitations', error);
  }
}

export default withObservability(handler, '/api/invitations');

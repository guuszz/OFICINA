import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  authenticate,
  createSession,
  setCors,
  setSessionCookies,
} from '../_lib/auth.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
  sendError,
  sendValidationError,
} from '../_lib/http.js';
import { withObservability } from '../_lib/observability.js';
import { prisma } from '../_lib/prisma.js';

const schema = z.object({ token: z.string().length(64) });

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const payload = await authenticate(req, res);
  if (!payload) return;

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  try {
    const tokenHash = createHash('sha256').update(parsed.data.token).digest('hex');
    const invitation = await prisma.organizationInvite.findUnique({
      where: { tokenHash },
      include: { organization: true },
    });
    if (
      !invitation ||
      invitation.acceptedAt ||
      invitation.expiresAt <= new Date() ||
      invitation.email !== payload.email.toLowerCase()
    ) {
      return sendError(res, 400, 'VALIDATION_ERROR', 'Convite inválido ou expirado');
    }

    const membership = await prisma.$transaction(async (tx) => {
      const claimed = await tx.organizationInvite.updateMany({
        where: { id: invitation.id, acceptedAt: null, expiresAt: { gt: new Date() } },
        data: { acceptedAt: new Date() },
      });
      if (claimed.count !== 1) return null;
      const member = await tx.organizationMember.upsert({
        where: {
          userId_organizationId: {
            userId: payload.userId,
            organizationId: invitation.organizationId,
          },
        },
        update: {},
        create: {
          userId: payload.userId,
          organizationId: invitation.organizationId,
          role: invitation.role,
        },
      });
      return member;
    });

    if (!membership) return sendError(res, 400, 'VALIDATION_ERROR', 'Convite inválido ou expirado');

    setSessionCookies(
      res,
      createSession({
        userId: payload.userId,
        sessionVersion: payload.sessionVersion ?? 0,
        email: payload.email,
        organizationId: invitation.organizationId,
      })
    );
    return res.status(200).json({
      message: 'Convite aceito',
      organization: invitation.organization,
      membership: { id: membership.id, role: membership.role },
    });
  } catch (error) {
    return handleUnexpectedError(res, 'invitations.accept', error);
  }
}

export default withObservability(handler, 'POST /api/invitations/accept');

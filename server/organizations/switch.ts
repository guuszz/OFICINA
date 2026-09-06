import type { VercelRequest, VercelResponse } from '@vercel/node';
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

const schema = z.object({ organizationId: z.string().min(1) });

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  const payload = await authenticate(req, res);
  if (!payload) return;

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return sendValidationError(res, parsed.error);

  try {
    const membership = await prisma.organizationMember.findUnique({
      where: {
        userId_organizationId: {
          userId: payload.userId,
          organizationId: parsed.data.organizationId,
        },
      },
      include: { organization: true },
    });
    if (!membership) {
      return sendError(res, 403, 'FORBIDDEN', 'Você não pertence a esta oficina');
    }

    setSessionCookies(
      res,
      createSession({
        userId: payload.userId,
        sessionVersion: payload.sessionVersion ?? 0,
        email: payload.email,
        organizationId: membership.organizationId,
      })
    );
    return res.status(200).json({
      organization: membership.organization,
      membership: { id: membership.id, role: membership.role },
    });
  } catch (error) {
    return handleUnexpectedError(res, 'organization.switch', error);
  }
}

export default withObservability(handler, 'POST /api/organizations/switch');

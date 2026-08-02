import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authorize } from '../_lib/authorization.js';
import { setCors } from '../_lib/auth.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
  sendError,
} from '../_lib/http.js';
import { withObservability } from '../_lib/observability.js';
import { prisma } from '../_lib/prisma.js';

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'DELETE') return methodNotAllowed(res, ['DELETE']);
  const auth = await authorize(req, res, 'TEAM_INVITE');
  if (!auth) return;

  try {
    const invitation = await prisma.organizationInvite.findFirst({
      where: {
        id: String(req.query.id ?? ''),
        organizationId: auth.organizationId,
        acceptedAt: null,
      },
    });
    if (!invitation) return sendError(res, 404, 'NOT_FOUND', 'Convite não encontrado');
    await prisma.organizationInvite.delete({ where: { id: invitation.id } });
    return res.status(204).end();
  } catch (error) {
    return handleUnexpectedError(res, 'invitations.revoke', error);
  }
}

export default withObservability(handler, 'DELETE /api/invitations/:id');

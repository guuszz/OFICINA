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
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);

  const auth = await authorize(req, res);
  if (!auth) return;

  try {
    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: {
        id: true,
        email: true,
        name: true,
        createdAt: true,
        memberships: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            role: true,
            organization: {
              select: { id: true, name: true, slug: true, createdAt: true },
            },
          },
        },
      },
    });
    if (!user) return sendError(res, 404, 'NOT_FOUND', 'Usuário não encontrado');

    const current = user.memberships.find(
      (membership) => membership.organization.id === auth.organizationId
    );
    if (!current) {
      return sendError(res, 403, 'FORBIDDEN', 'Oficina atual não encontrada');
    }

    const { memberships, ...profile } = user;
    return res.status(200).json({
      user: profile,
      organization: current.organization,
      membership: { id: current.id, role: current.role },
      organizations: memberships.map((item) => ({
        ...item.organization,
        membershipId: item.id,
        role: item.role,
      })),
    });
  } catch (err) {
    return handleUnexpectedError(res, 'me', err, 'Erro ao buscar usuário');
  }
}

export default withObservability(handler, 'GET /api/auth/me');

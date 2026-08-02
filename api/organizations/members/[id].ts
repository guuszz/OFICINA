import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { authorize } from '../../_lib/authorization.js';
import { setCors } from '../../_lib/auth.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
  sendError,
  sendValidationError,
} from '../../_lib/http.js';
import { withObservability } from '../../_lib/observability.js';
import { prisma } from '../../_lib/prisma.js';

const updateSchema = z.object({
  role: z.enum(['OWNER', 'MANAGER', 'MECHANIC']),
});

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['PATCH', 'DELETE'].includes(req.method ?? '')) {
    return methodNotAllowed(res, ['PATCH', 'DELETE']);
  }
  const auth = await authorize(req, res, 'TEAM_MANAGE');
  if (!auth) return;

  const membershipId = String(req.query.id ?? '');
  if (!membershipId) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Membro obrigatório');
  }

  try {
    const target = await prisma.organizationMember.findFirst({
      where: { id: membershipId, organizationId: auth.organizationId },
    });
    if (!target) return sendError(res, 404, 'NOT_FOUND', 'Membro não encontrado');

    if (target.role === 'OWNER') {
      const ownerCount = await prisma.organizationMember.count({
        where: { organizationId: auth.organizationId, role: 'OWNER' },
      });
      const removingLastOwner =
        ownerCount === 1 &&
        (req.method === 'DELETE' || req.body?.role !== 'OWNER');
      if (removingLastOwner) {
        return sendError(
          res,
          409,
          'CONFLICT',
          'A oficina precisa manter pelo menos um proprietário'
        );
      }
    }

    if (req.method === 'DELETE') {
      await prisma.organizationMember.delete({ where: { id: target.id } });
      return res.status(204).end();
    }

    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    const membership = await prisma.organizationMember.update({
      where: { id: target.id },
      data: { role: parsed.data.role },
      select: {
        id: true,
        role: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
    return res.status(200).json({ message: 'Papel atualizado', membership });
  } catch (error) {
    return handleUnexpectedError(res, 'organization.members.manage', error);
  }
}

export default withObservability(handler, '/api/organizations/members/:id');

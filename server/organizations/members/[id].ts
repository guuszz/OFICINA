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

  const parsed = req.method === 'PATCH' ? updateSchema.safeParse(req.body) : null;
  if (parsed && !parsed.success) return sendValidationError(res, parsed.error);
  const newRole = parsed?.success ? parsed.data.role : null;
  try {
    const result = await prisma.$transaction(async (tx) => {
      // Serialize membership management for this organization, including owner count.
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${auth.organizationId} FOR UPDATE`;
      const actor = await tx.organizationMember.findUnique({ where: { id: auth.membershipId } });
      if (!actor || actor.role !== 'OWNER') return { kind: 'forbidden' } as const;
      const target = await tx.organizationMember.findFirst({
        where: { id: membershipId, organizationId: auth.organizationId },
      });
      if (!target) return { kind: 'missing' } as const;
      if (target.role === 'OWNER' && newRole !== 'OWNER') {
        const count = await tx.organizationMember.count({ where: { organizationId: auth.organizationId, role: 'OWNER' } });
        if (count <= 1) return { kind: 'last-owner' } as const;
      }
      if (req.method === 'DELETE') {
        await tx.organizationMember.delete({ where: { id: target.id } });
        return { kind: 'deleted' } as const;
      }
      const membership = await tx.organizationMember.update({
        where: { id: target.id },
        data: { role: newRole! },
        select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
      });
      return { kind: 'updated', membership } as const;
    });
    if (result.kind === 'forbidden') return sendError(res, 403, 'FORBIDDEN', 'Seu papel não permite esta operação');
    if (result.kind === 'missing') return sendError(res, 404, 'NOT_FOUND', 'Membro não encontrado');
    if (result.kind === 'last-owner') return sendError(res, 409, 'CONFLICT', 'A oficina precisa manter pelo menos um proprietário');
    if (result.kind === 'deleted') return res.status(204).end();
    return res.status(200).json({ message: 'Papel atualizado', membership: result.membership });
  } catch (error) {
    return handleUnexpectedError(res, 'organization.members.manage', error);
  }
}

export default withObservability(handler, '/api/organizations/members/:id');

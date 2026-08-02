import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { authorize } from '../_lib/authorization.js';
import { setCors } from '../_lib/auth.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
  sendValidationError,
} from '../_lib/http.js';
import { withObservability } from '../_lib/observability.js';
import { prisma } from '../_lib/prisma.js';

const updateSchema = z.object({
  name: z.string().trim().min(2, 'Nome muito curto').max(100, 'Nome muito longo'),
});

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (!['GET', 'PUT'].includes(req.method ?? '')) {
    return methodNotAllowed(res, ['GET', 'PUT']);
  }

  const auth = await authorize(
    req,
    res,
    req.method === 'PUT' ? 'ORGANIZATION_MANAGE' : 'OPERATION_READ'
  );
  if (!auth) return;

  try {
    if (req.method === 'GET') {
      const organization = await prisma.organization.findUniqueOrThrow({
        where: { id: auth.organizationId },
        select: { id: true, name: true, slug: true, createdAt: true, updatedAt: true },
      });
      return res.status(200).json({
        organization,
        membership: { id: auth.membershipId, role: auth.role },
      });
    }

    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    const organization = await prisma.organization.update({
      where: { id: auth.organizationId },
      data: { name: parsed.data.name },
      select: { id: true, name: true, slug: true, createdAt: true, updatedAt: true },
    });
    return res.status(200).json({ message: 'Oficina atualizada', organization });
  } catch (error) {
    return handleUnexpectedError(res, 'organization.current', error);
  }
}

export default withObservability(handler, '/api/organizations/current');

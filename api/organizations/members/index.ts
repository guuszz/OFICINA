import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authorize } from '../../_lib/authorization.js';
import { setCors } from '../../_lib/auth.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
} from '../../_lib/http.js';
import { withObservability } from '../../_lib/observability.js';
import { prisma } from '../../_lib/prisma.js';

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
  const auth = await authorize(req, res, 'TEAM_READ');
  if (!auth) return;

  try {
    const members = await prisma.organizationMember.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        role: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });
    return res.status(200).json({ members });
  } catch (error) {
    return handleUnexpectedError(res, 'organization.members.list', error);
  }
}

export default withObservability(handler, 'GET /api/organizations/members');

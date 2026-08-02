import type { VercelRequest, VercelResponse } from '@vercel/node';
import { z } from 'zod';
import { prisma } from '../../_lib/prisma.js';
import { setCors } from '../../_lib/auth.js';
import { authorize } from '../../_lib/authorization.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
  sendError,
} from '../../_lib/http.js';
import { normalizeOrderStatus } from '../../_lib/order-status.js';
import { withObservability } from '../../_lib/observability.js';

const schema = z.object({
  status: z.enum(['Aberta', 'EmAndamento', 'Concluida', 'Cancelada']),
});

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'PUT') return methodNotAllowed(res, ['PUT']);

  const auth = await authorize(req, res, 'ORDER_WRITE');
  if (!auth) return;

  const ordemId = req.query.id as string;
  if (!ordemId) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'ID da ordem obrigatório');
  }

  const normalized = normalizeOrderStatus(req.body?.status);

  const parsed = schema.safeParse({ status: normalized });
  if (!parsed.success) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Status inválido', {
      fields: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    // Verifica que a ordem pertence a um veículo de um cliente do user
    const ordem = await prisma.ordem.findFirst({
      where: {
        id: ordemId,
        veiculo: { cliente: { organizationId: auth.organizationId } },
      },
    });
    if (!ordem) {
      return sendError(res, 404, 'NOT_FOUND', 'Ordem não encontrada');
    }

    const updated = await prisma.ordem.update({
      where: { id: ordemId },
      data: { status: parsed.data.status },
    });

    return res.status(200).json({ message: 'Status atualizado', ordem: updated });
  } catch (err) {
    return handleUnexpectedError(res, 'update-order-status', err, 'Erro ao atualizar status');
  }
}

export default withObservability(handler, 'PUT /api/ordens/:id/status');

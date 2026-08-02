import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../_lib/prisma.js';
import { setCors } from '../_lib/auth.js';
import { authorize } from '../_lib/authorization.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
  sendError,
  sendValidationError,
} from '../_lib/http.js';
import { normalizeOrderStatus } from '../_lib/order-status.js';
import {
  baseListQuerySchema,
  getPagination,
  listResponse,
  optionalQueryString,
} from '../_lib/pagination.js';
import { withObservability } from '../_lib/observability.js';

const createSchema = z.object({
  veiculoId: z.string().min(1, 'Veículo obrigatório'),
  descricao: z.string().trim().min(3, 'Descrição muito curta').max(1000, 'Descrição muito longa'),
  valor: z.number().finite('Valor inválido').nonnegative('Valor inválido'),
});

const listQuerySchema = baseListQuerySchema.extend({
  veiculoId: optionalQueryString(64),
  clienteId: optionalQueryString(64),
  status: z.preprocess(
    normalizeOrderStatus,
    z.enum(['Aberta', 'EmAndamento', 'Concluida', 'Cancelada']).optional()
  ),
});

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const auth = await authorize(
    req,
    res,
    req.method === 'POST' ? 'ORDER_WRITE' : 'OPERATION_READ'
  );
  if (!auth) return;

  try {
    if (req.method === 'GET') {
      const parsed = listQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return sendValidationError(
          res,
          parsed.error,
          'INVALID_QUERY',
          'Parâmetros de consulta inválidos'
        );
      }

      const pagination = getPagination(parsed.data);
      const where: Prisma.OrdemWhereInput = {
        veiculo: {
          cliente: {
            organizationId: auth.organizationId,
            ...(parsed.data.clienteId ? { id: parsed.data.clienteId } : {}),
          },
          ...(parsed.data.veiculoId ? { id: parsed.data.veiculoId } : {}),
        },
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.q
          ? {
              OR: [
                { descricao: { contains: parsed.data.q, mode: 'insensitive' } },
                { veiculo: { placa: { contains: parsed.data.q, mode: 'insensitive' } } },
                {
                  veiculo: {
                    cliente: {
                      nome: { contains: parsed.data.q, mode: 'insensitive' },
                    },
                  },
                },
              ],
            }
          : {}),
      };

      const [ordens, total] = await prisma.$transaction([
        prisma.ordem.findMany({
          where,
          include: {
            veiculo: {
              select: {
                id: true,
                placa: true,
                marca: true,
                modelo: true,
                cliente: { select: { id: true, nome: true } },
              },
            },
          },
          ...(pagination.enabled
            ? { skip: pagination.skip, take: pagination.limit }
            : {}),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        prisma.ordem.count({ where }),
      ]);

      // Achata cliente pra manter API compatível com frontend antigo
      const formatted = ordens.map((o) => ({
        ...o,
        valor: Number(o.valor),
        cliente: o.veiculo.cliente,
      }));
      return res.status(200).json(listResponse(formatted, total, pagination));
    }

    if (req.method === 'POST') {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendValidationError(res, parsed.error);
      }

      // Confirma que o veículo pertence ao user
      const veiculo = await prisma.veiculo.findFirst({
        where: {
          id: parsed.data.veiculoId,
          cliente: { organizationId: auth.organizationId },
        },
      });
      if (!veiculo) {
        return sendError(res, 404, 'NOT_FOUND', 'Veículo não encontrado');
      }

      const ordem = await prisma.ordem.create({
        data: {
          veiculoId: parsed.data.veiculoId,
          descricao: parsed.data.descricao,
          valor: parsed.data.valor,
        },
      });
      return res.status(201).json({ message: 'Ordem de serviço criada', ordem });
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (err) {
    return handleUnexpectedError(res, 'ordens', err, 'Erro ao processar requisição');
  }
}

export default withObservability(handler, '/api/ordens');

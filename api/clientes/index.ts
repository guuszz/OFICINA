import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../_lib/prisma.js';
import { setCors } from '../_lib/auth.js';
import { authorize } from '../_lib/authorization.js';
import {
  handleUnexpectedError,
  isPrismaError,
  methodNotAllowed,
  sendError,
  sendValidationError,
} from '../_lib/http.js';
import {
  baseListQuerySchema,
  getPagination,
  listResponse,
} from '../_lib/pagination.js';
import { withObservability } from '../_lib/observability.js';

const createSchema = z.object({
  nome: z.string().trim().min(2, 'Nome muito curto').max(120, 'Nome muito longo'),
  telefone: z.string().trim().min(8, 'Telefone inválido').max(20, 'Telefone inválido'),
  email: z.string().trim().toLowerCase().email('Email inválido'),
});

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const auth = await authorize(
    req,
    res,
    req.method === 'POST' ? 'CLIENT_WRITE' : 'OPERATION_READ'
  );
  if (!auth) return;

  try {
    if (req.method === 'GET') {
      const parsed = baseListQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return sendValidationError(res, parsed.error, 'INVALID_QUERY', 'Parâmetros de consulta inválidos');
      }

      const pagination = getPagination(parsed.data);
      const where: Prisma.ClienteWhereInput = {
        organizationId: auth.organizationId,
        ...(parsed.data.q
          ? {
              OR: [
                { nome: { contains: parsed.data.q, mode: 'insensitive' } },
                { email: { contains: parsed.data.q, mode: 'insensitive' } },
                { telefone: { contains: parsed.data.q } },
              ],
            }
          : {}),
      };

      const [clientes, total] = await prisma.$transaction([
        prisma.cliente.findMany({
          where,
          ...(pagination.enabled
            ? { skip: pagination.skip, take: pagination.limit }
            : {}),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        prisma.cliente.count({ where }),
      ]);

      return res.status(200).json(listResponse(clientes, total, pagination));
    }

    if (req.method === 'POST') {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendValidationError(res, parsed.error);
      }

      try {
        const cliente = await prisma.cliente.create({
          data: {
            ...parsed.data,
            userId: auth.userId,
            organizationId: auth.organizationId,
          },
        });
        return res.status(201).json({ message: 'Cliente cadastrado com sucesso', cliente });
      } catch (err: unknown) {
        if (isPrismaError(err, 'P2002')) {
          return sendError(res, 409, 'CONFLICT', 'Email já cadastrado para outro cliente seu');
        }
        throw err;
      }
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (err) {
    return handleUnexpectedError(res, 'clientes', err, 'Erro ao processar requisição');
  }
}

export default withObservability(handler, '/api/clientes');

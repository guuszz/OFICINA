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
  optionalQueryString,
} from '../_lib/pagination.js';
import { withObservability } from '../_lib/observability.js';

const TIPOS = ['Sedan', 'Hatch', 'SUV', 'Picape', 'Esportivo', 'Moto', 'Outro'] as const;

const createSchema = z.object({
  clienteId: z.string().min(1, 'Cliente obrigatório'),
  placa: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/, 'Placa inválida'),
  marca: z.string().trim().min(1, 'Marca obrigatória').max(60, 'Marca muito longa'),
  modelo: z.string().trim().min(1, 'Modelo obrigatório').max(80, 'Modelo muito longo'),
  cor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Cor deve ser hex #RRGGBB')
    .optional()
    .nullable(),
  tipo: z.enum(TIPOS).optional().default('Outro'),
});

const listQuerySchema = baseListQuerySchema.extend({
  clienteId: optionalQueryString(64),
  tipo: z.preprocess(
    (value) => (Array.isArray(value) ? value[0] : value),
    z.enum(TIPOS).optional()
  ),
});

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const auth = await authorize(
    req,
    res,
    req.method === 'POST' ? 'VEHICLE_WRITE' : 'OPERATION_READ'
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
      const where: Prisma.VeiculoWhereInput = {
        cliente: { organizationId: auth.organizationId },
        ...(parsed.data.clienteId ? { clienteId: parsed.data.clienteId } : {}),
        ...(parsed.data.tipo ? { tipo: parsed.data.tipo } : {}),
        ...(parsed.data.q
          ? {
              OR: [
                { placa: { contains: parsed.data.q, mode: 'insensitive' } },
                { marca: { contains: parsed.data.q, mode: 'insensitive' } },
                { modelo: { contains: parsed.data.q, mode: 'insensitive' } },
                { cliente: { nome: { contains: parsed.data.q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };

      const [veiculos, total] = await prisma.$transaction([
        prisma.veiculo.findMany({
          where,
          include: {
            cliente: { select: { id: true, nome: true, telefone: true } },
          },
          ...(pagination.enabled
            ? { skip: pagination.skip, take: pagination.limit }
            : {}),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        prisma.veiculo.count({ where }),
      ]);

      return res.status(200).json(listResponse(veiculos, total, pagination));
    }

    if (req.method === 'POST') {
      const parsed = createSchema.safeParse(req.body);
      if (!parsed.success) {
        return sendValidationError(res, parsed.error);
      }

      // Confirma que o cliente pertence ao user
      const cliente = await prisma.cliente.findFirst({
        where: {
          id: parsed.data.clienteId,
          organizationId: auth.organizationId,
        },
      });
      if (!cliente) {
        return sendError(res, 404, 'NOT_FOUND', 'Cliente não encontrado');
      }

      try {
        const veiculo = await prisma.veiculo.create({
          data: parsed.data,
          include: { cliente: { select: { id: true, nome: true, telefone: true } } },
        });
        return res.status(201).json({ message: 'Veículo cadastrado com sucesso', veiculo });
      } catch (err: unknown) {
        if (isPrismaError(err, 'P2002')) {
          return sendError(res, 409, 'CONFLICT', 'Placa já cadastrada para este cliente');
        }
        throw err;
      }
    }

    return methodNotAllowed(res, ['GET', 'POST']);
  } catch (err) {
    return handleUnexpectedError(res, 'veiculos', err, 'Erro ao processar requisição');
  }
}

export default withObservability(handler, '/api/veiculos');

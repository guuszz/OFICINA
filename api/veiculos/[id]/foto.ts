import type { VercelRequest, VercelResponse } from '@vercel/node';
import { put, del } from '@vercel/blob';
import { prisma } from '../../_lib/prisma.js';
import { setCors } from '../../_lib/auth.js';
import { authorize } from '../../_lib/authorization.js';
import {
  handleUnexpectedError,
  methodNotAllowed,
  sendError,
} from '../../_lib/http.js';
import { withObservability, writeLog } from '../../_lib/observability.js';

// Vercel functions têm corpo max 4.5MB no body padrão; configuro pra aceitar 5MB.
export const config = {
  api: {
    bodyParser: false, // Lidamos com binary direto
  },
};

const MAX_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const auth = await authorize(req, res, 'VEHICLE_WRITE');
  if (!auth) return;

  const veiculoId = req.query.id as string;
  if (!veiculoId) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'ID do veículo obrigatório');
  }

  // Verifica que o veículo pertence ao user
  const veiculo = await prisma.veiculo.findFirst({
    where: {
      id: veiculoId,
      cliente: { organizationId: auth.organizationId },
    },
  });
  if (!veiculo) {
    return sendError(res, 404, 'NOT_FOUND', 'Veículo não encontrado');
  }

  try {
    // ─── POST: upload nova foto ───────────────────────────────────────
    if (req.method === 'POST') {
      const contentType = req.headers['content-type']?.toLowerCase() || '';
      if (!ALLOWED_TYPES.includes(contentType)) {
        return sendError(
          res,
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          'Formato não suportado. Use JPEG, PNG, WebP ou HEIC.'
        );
      }

      const contentLength = parseInt(req.headers['content-length'] || '0', 10);
      if (contentLength > MAX_BYTES) {
        return sendError(
          res,
          413,
          'PAYLOAD_TOO_LARGE',
          `Foto muito grande (máximo ${MAX_BYTES / 1024 / 1024}MB).`
        );
      }

      // Lê o body como buffer
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(chunk as Buffer);
        if (chunks.reduce((acc, c) => acc + c.length, 0) > MAX_BYTES) {
          return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Foto muito grande');
        }
      }
      const buffer = Buffer.concat(chunks);
      if (buffer.length === 0) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Arquivo de imagem vazio');
      }

      // Apaga foto anterior se existir (evita órfãs no Blob)
      if (veiculo.fotoUrl) {
        try {
          await del(veiculo.fotoUrl);
        } catch (e) {
          writeLog('warn', 'vehicle_photo.previous_delete_failed', {
            vehicleId: veiculoId,
            error: e,
          });
        }
      }

      // Extensão a partir do content-type
      const ext = contentType.includes('png')
        ? 'png'
        : contentType.includes('webp')
        ? 'webp'
        : contentType.includes('heic')
        ? 'heic'
        : 'jpg';

      // Nome único: veiculoId-timestamp.ext
      const filename = `veiculos/${veiculoId}-${Date.now()}.${ext}`;

      const blob = await put(filename, buffer, {
        access: 'public',
        contentType,
        addRandomSuffix: false,
      });

      // Atualiza o veiculo com a nova URL
      const updated = await prisma.veiculo.update({
        where: { id: veiculoId },
        data: { fotoUrl: blob.url },
      });

      return res.status(200).json({
        message: 'Foto enviada com sucesso',
        fotoUrl: blob.url,
        veiculo: updated,
      });
    }

    // ─── DELETE: remove a foto atual ──────────────────────────────────
    if (req.method === 'DELETE') {
      if (veiculo.fotoUrl) {
        try {
          await del(veiculo.fotoUrl);
        } catch (e) {
          writeLog('warn', 'vehicle_photo.delete_failed', {
            vehicleId: veiculoId,
            error: e,
          });
        }
      }
      const updated = await prisma.veiculo.update({
        where: { id: veiculoId },
        data: { fotoUrl: null },
      });
      return res.status(200).json({ message: 'Foto removida', veiculo: updated });
    }

    return methodNotAllowed(res, ['POST', 'DELETE']);
  } catch (err) {
    return handleUnexpectedError(res, 'vehicle-photo', err, 'Erro ao processar foto');
  }
}

export default withObservability(handler, '/api/veiculos/:id/foto');

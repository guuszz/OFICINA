import type { VercelRequest, VercelResponse } from '@vercel/node';
import { setCors } from './_lib/auth.js';
import { methodNotAllowed, sendError } from './_lib/http.js';
import { withObservability, writeLog } from './_lib/observability.js';
import { prisma } from './_lib/prisma.js';

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);

  const startedAt = performance.now();

  try {
    await prisma.$queryRaw`SELECT 1`;
    const databaseLatencyMs = Number((performance.now() - startedAt).toFixed(2));

    return res.status(200).json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? 'local',
      checks: {
        database: {
          status: 'ok',
          latencyMs: databaseLatencyMs,
        },
      },
    });
  } catch (error) {
    writeLog('error', 'health.database_unavailable', { error });
    return sendError(
      res,
      503,
      'SERVICE_UNAVAILABLE',
      'Banco de dados temporariamente indisponível'
    );
  }
}

export default withObservability(handler, 'GET /api/health');

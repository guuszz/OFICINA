import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  authenticate,
  revokeSessions,
  clearSessionCookies,
  setCors,
} from '../_lib/auth.js';
import { handleUnexpectedError, methodNotAllowed } from '../_lib/http.js';
import { withObservability } from '../_lib/observability.js';

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);

  const payload = await authenticate(req, res);
  if (!payload) return;
  try {
    await revokeSessions(payload);
    clearSessionCookies(res);
    return res.status(204).end();
  } catch (error) {
    return handleUnexpectedError(res, 'logout', error, 'Erro ao revogar sessões');
  }
}

export default withObservability(handler, 'POST /api/auth/logout');

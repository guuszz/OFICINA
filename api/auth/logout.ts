import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  authenticate,
  clearSessionCookies,
  setCors,
} from '../_lib/auth.js';
import { methodNotAllowed } from '../_lib/http.js';
import { withObservability } from '../_lib/observability.js';

async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);

  if (!authenticate(req, res)) return;

  clearSessionCookies(res);
  return res.status(204).end();
}

export default withObservability(handler, 'POST /api/auth/logout');

import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { IncomingMessage, ServerResponse } from 'node:http';
import loginHandler from '../server/auth/login.js';
import registerHandler from '../server/auth/register.js';
import meHandler from '../server/auth/me.js';
import logoutHandler from '../server/auth/logout.js';
import clientesHandler from '../server/clientes/index.js';
import veiculosHandler from '../server/veiculos/index.js';
import fotoHandler from '../server/veiculos/[id]/foto.js';
import ordensHandler from '../server/ordens/index.js';
import statusHandler from '../server/ordens/[id]/status.js';
import healthHandler from '../server/health.js';
import currentOrganizationHandler from '../server/organizations/current.js';
import switchOrganizationHandler from '../server/organizations/switch.js';
import membersHandler from '../server/organizations/members/index.js';
import memberHandler from '../server/organizations/members/[id].js';
import invitationsHandler from '../server/invitations/index.js';
import invitationHandler from '../server/invitations/[id].js';
import acceptInvitationHandler from '../server/invitations/accept.js';

type Handler = (req: VercelRequest, res: VercelResponse) => unknown | Promise<unknown>;

const staticRoutes: Record<string, Handler> = {
  '/api/auth/login': loginHandler,
  '/api/auth/register': registerHandler,
  '/api/auth/me': meHandler,
  '/api/auth/logout': logoutHandler,
  '/api/clientes': clientesHandler,
  '/api/veiculos': veiculosHandler,
  '/api/ordens': ordensHandler,
  '/api/health': healthHandler,
  '/api/organizations/current': currentOrganizationHandler,
  '/api/organizations/switch': switchOrganizationHandler,
  '/api/organizations/members': membersHandler,
  '/api/invitations': invitationsHandler,
  '/api/invitations/accept': acceptInvitationHandler,
};

const dynamicRoutes: Array<{
  pattern: RegExp;
  handler: Handler;
}> = [
  { pattern: /^\/api\/veiculos\/([^/]+)\/foto$/, handler: fotoHandler },
  { pattern: /^\/api\/ordens\/([^/]+)\/status$/, handler: statusHandler },
  { pattern: /^\/api\/organizations\/members\/([^/]+)$/, handler: memberHandler },
  { pattern: /^\/api\/invitations\/([^/]+)$/, handler: invitationHandler },
];

export default async function router(req: VercelRequest, res: VercelResponse) {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname.replace(/\/$/, '');
  const staticHandler = staticRoutes[pathname];
  if (staticHandler) return staticHandler(req, res);

  for (const route of dynamicRoutes) {
    const match = pathname.match(route.pattern);
    if (!match) continue;
    req.query = { ...req.query, id: decodeURIComponent(match[1]) };
    return route.handler(req, res);
  }

  return res.status(404).json({
    message: 'Rota não encontrada',
    error: { code: 'NOT_FOUND', message: 'Rota não encontrada' },
  });
}

// Mantém compatibilidade de tipos com o adaptador Node usado localmente.
export type NodeRequest = IncomingMessage;
export type NodeResponse = ServerResponse;

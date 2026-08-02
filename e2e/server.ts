import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, resolve } from 'node:path';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import loginHandler from '../server/auth/login.js';
import registerHandler from '../server/auth/register.js';
import meHandler from '../server/auth/me.js';
import logoutHandler from '../server/auth/logout.js';
import clientesHandler from '../server/clientes/index.js';
import veiculosHandler from '../server/veiculos/index.js';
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

const port = Number(process.env.E2E_PORT ?? 4173);
const distDirectory = resolve(process.cwd(), 'dist');
const indexPath = resolve(distDirectory, 'index.html');

const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
};

function matchApi(pathname: string): { handler: Handler; query: Record<string, string> } | null {
  const staticRoutes: Record<string, Handler> = {
    '/api/auth/login': loginHandler,
    '/api/auth/register': registerHandler,
    '/api/auth/me': meHandler,
    '/api/auth/logout': logoutHandler,
    '/api/health': healthHandler,
    '/api/clientes': clientesHandler,
    '/api/veiculos': veiculosHandler,
    '/api/ordens': ordensHandler,
    '/api/organizations/current': currentOrganizationHandler,
    '/api/organizations/switch': switchOrganizationHandler,
    '/api/organizations/members': membersHandler,
    '/api/invitations': invitationsHandler,
    '/api/invitations/accept': acceptInvitationHandler,
  };

  if (staticRoutes[pathname]) {
    return { handler: staticRoutes[pathname], query: {} };
  }

  const statusMatch = pathname.match(/^\/api\/ordens\/([^/]+)\/status$/);
  if (statusMatch) {
    return {
      handler: statusHandler,
      query: { id: decodeURIComponent(statusMatch[1]) },
    };
  }

  const memberMatch = pathname.match(/^\/api\/organizations\/members\/([^/]+)$/);
  if (memberMatch) {
    return {
      handler: memberHandler,
      query: { id: decodeURIComponent(memberMatch[1]) },
    };
  }

  const invitationMatch = pathname.match(/^\/api\/invitations\/([^/]+)$/);
  if (invitationMatch) {
    return {
      handler: invitationHandler,
      query: { id: decodeURIComponent(invitationMatch[1]) },
    };
  }

  return null;
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return undefined;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  if (chunks.length === 0) return undefined;
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : undefined;
}

function asVercelResponse(res: ServerResponse): VercelResponse {
  const response = res as unknown as VercelResponse;

  response.status = (statusCode: number) => {
    res.statusCode = statusCode;
    return response;
  };
  response.json = (body: unknown) => {
    if (!res.headersSent) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
    return response;
  };

  return response;
}

async function serveStatic(pathname: string, res: ServerResponse) {
  const requested = pathname === '/' ? indexPath : resolve(distDirectory, `.${pathname}`);
  const safePath = requested.startsWith(distDirectory) && existsSync(requested) ? requested : indexPath;
  const fileStat = await stat(safePath);

  if (!fileStat.isFile()) {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', contentTypes[extname(safePath)] ?? 'application/octet-stream');
  createReadStream(safePath).pipe(res);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const route = matchApi(url.pathname);

    if (route) {
      const query = {
        ...Object.fromEntries(url.searchParams.entries()),
        ...route.query,
      };
      const body = await readJsonBody(req);
      const apiRequest = Object.assign(req, { body, query }) as VercelRequest;
      await route.handler(apiRequest, asVercelResponse(res));
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ message: 'Rota não encontrada' }));
      return;
    }

    await serveStatic(url.pathname, res);
  } catch (error) {
    console.error('[e2e-server]', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify({ message: 'Erro no servidor E2E' }));
  }
});

server.listen(port, '127.0.0.1', () => {
  console.info(`Servidor E2E disponível em http://127.0.0.1:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}

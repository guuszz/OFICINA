import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import registerHandler from './auth/register';
import loginHandler from './auth/login';
import meHandler from './auth/me';
import logoutHandler from './auth/logout';
import clientesHandler from './clientes/index';
import veiculosHandler from './veiculos/index';
import ordensHandler from './ordens/index';
import statusHandler from './ordens/[id]/status';
import healthHandler from './health';
import membersHandler from './organizations/members/index';
import memberHandler from './organizations/members/[id]';
import invitationsHandler from './invitations/index';
import acceptInvitationHandler from './invitations/accept';
import switchOrganizationHandler from './organizations/switch';
import { invoke, sessionHeaders } from './test/http';
import { disconnectDatabase, resetDatabase } from './test/database';
import { prisma } from './_lib/prisma';
import { seedDemoData } from '../prisma/seed';

interface AuthBody {
  user: { id: string; email: string; name: string | null };
  organization: { id: string; name: string; slug: string };
  membership: { id: string; role: 'OWNER' | 'MANAGER' | 'MECHANIC' };
}

interface ApiErrorBody {
  message: string;
  requestId?: string;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

interface PaginatedBody<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

async function register(
  email = 'gustavo@example.com',
  password = 'senha-segura-123',
  name = 'Gustavo'
) {
  return invoke<AuthBody>(registerHandler, {
    method: 'POST',
    body: { email, password, name },
  });
}

describe('API integration workflows', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  it('registra, autentica e recupera o usuário atual', async () => {
    const created = await register('  GUSTAVO@EXAMPLE.COM  ');

    expect(created.status).toBe(201);
    expect(created.body.user.email).toBe('gustavo@example.com');
    expect(created.headers['set-cookie']).toEqual([
      expect.stringContaining('oficina_session='),
      expect.stringContaining('oficina_csrf='),
    ]);
    expect(created.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(created.headers['set-cookie'][0]).toContain('SameSite=Lax');

    const login = await invoke<AuthBody>(loginHandler, {
      method: 'POST',
      body: { email: 'GUSTAVO@example.com', password: 'senha-segura-123' },
    });

    expect(login.status).toBe(200);

    const me = await invoke<{ user: AuthBody['user'] }>(meHandler, {
      headers: sessionHeaders(login),
    });

    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('gustavo@example.com');

    const logout = await invoke(logoutHandler, {
      method: 'POST',
      headers: sessionHeaders(login),
    });
    expect(logout.status).toBe(204);
    expect(logout.headers['set-cookie']).toEqual([
      expect.stringContaining('oficina_session=; Path=/; Max-Age=0'),
      expect.stringContaining('oficina_csrf=; Path=/; Max-Age=0'),
    ]);
  });

  it('rejeita senha fraca, login inválido e email duplicado', async () => {
    const weakPassword = await register('fraca@example.com', '123456');
    expect(weakPassword.status).toBe(400);

    await register();

    const duplicate = await register('GUSTAVO@EXAMPLE.COM');
    expect(duplicate.status).toBe(409);

    const invalidLogin = await invoke(loginHandler, {
      method: 'POST',
      body: { email: 'gustavo@example.com', password: 'senha-incorreta' },
    });
    expect(invalidLogin.status).toBe(401);
  });

  it('limita força bruta no login e abuso no cadastro', async () => {
    await register();
    const headers = { 'x-forwarded-for': '203.0.113.50' };

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const invalidLogin = await invoke(loginHandler, {
        method: 'POST',
        headers,
        body: { email: 'gustavo@example.com', password: 'senha-incorreta' },
      });
      expect(invalidLogin.status).toBe(401);
    }

    const blockedLogin = await invoke<ApiErrorBody>(loginHandler, {
      method: 'POST',
      headers,
      body: { email: 'gustavo@example.com', password: 'senha-incorreta' },
    });
    expect(blockedLogin.status).toBe(429);
    expect(blockedLogin.body.error.code).toBe('RATE_LIMITED');
    expect(blockedLogin.headers['ratelimit-limit']).toBe('5');
    expect(blockedLogin.headers['ratelimit-remaining']).toBe('0');
    expect(blockedLogin.headers['retry-after']).toBeTruthy();

    const registerHeaders = { 'x-forwarded-for': '203.0.113.51' };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const created = await invoke<AuthBody>(registerHandler, {
        method: 'POST',
        headers: registerHeaders,
        body: {
          email: `rate-${attempt}@example.com`,
          password: 'senha-segura-123',
        },
      });
      expect(created.status).toBe(201);
    }

    const blockedRegister = await invoke<ApiErrorBody>(registerHandler, {
      method: 'POST',
      headers: registerHeaders,
      body: {
        email: 'rate-blocked@example.com',
        password: 'senha-segura-123',
      },
    });
    expect(blockedRegister.status).toBe(429);
    expect(blockedRegister.body.error.code).toBe('RATE_LIMITED');
    expect(blockedRegister.headers['ratelimit-limit']).toBe('3');
  });

  it('exige autenticação e devolve cabeçalhos defensivos', async () => {
    const response = await invoke<ApiErrorBody>(clientesHandler, {
      headers: { origin: 'https://oficina-swart.vercel.app' },
    });

    expect(response.status).toBe(401);
    expect(response.body.error).toEqual({
      code: 'UNAUTHORIZED',
      message: 'Sessão não fornecida',
    });
    expect(response.headers['access-control-allow-origin']).toBe(
      'https://oficina-swart.vercel.app'
    );
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['access-control-expose-headers']).toContain('X-Request-Id');
    expect(response.headers['access-control-expose-headers']).toContain('RateLimit-Remaining');
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.body.requestId).toBe(response.headers['x-request-id']);
  });

  it('rejeita operações mutáveis sem um token CSRF válido', async () => {
    const auth = await register();
    const validHeaders = sessionHeaders(auth);
    const withoutCsrf = { cookie: validHeaders.cookie };

    const response = await invoke<ApiErrorBody>(clientesHandler, {
      method: 'POST',
      headers: withoutCsrf,
      body: {
        nome: 'Tentativa sem CSRF',
        telefone: '77999999999',
      },
    });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('CSRF_INVALID');
  });

  it('expõe health check do banco e preserva request ID válido', async () => {
    const requestId = 'integration-trace-1234';
    const health = await invoke<{
      status: string;
      version: string;
      checks: { database: { status: string; latencyMs: number } };
    }>(healthHandler, {
      headers: { 'x-request-id': requestId },
    });

    expect(health.status).toBe(200);
    expect(health.headers['x-request-id']).toBe(requestId);
    expect(health.body.status).toBe('ok');
    expect(health.body.checks.database.status).toBe('ok');
    expect(health.body.checks.database.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('executa o fluxo cliente → veículo → ordem → atualização de status', async () => {
    const auth = await register();
    const headers = sessionHeaders(auth);

    const cliente = await invoke<{ cliente: { id: string; email: string } }>(clientesHandler, {
      method: 'POST',
      headers,
      body: {
        nome: 'Maria da Silva',
        telefone: '77999999999',
        email: '  MARIA@EXAMPLE.COM ',
      },
    });

    expect(cliente.status).toBe(201);
    expect(cliente.body.cliente.email).toBe('maria@example.com');

    const veiculo = await invoke<{ veiculo: { id: string; placa: string } }>(veiculosHandler, {
      method: 'POST',
      headers,
      body: {
        clienteId: cliente.body.cliente.id,
        placa: 'abc1d23',
        marca: 'Toyota',
        modelo: 'Corolla',
        tipo: 'Sedan',
        cor: '#112233',
      },
    });

    expect(veiculo.status).toBe(201);
    expect(veiculo.body.veiculo.placa).toBe('ABC1D23');

    const ordem = await invoke<{ ordem: { id: string; status: string } }>(ordensHandler, {
      method: 'POST',
      headers,
      body: {
        veiculoId: veiculo.body.veiculo.id,
        descricao: 'Revisão completa',
        valor: 450.5,
      },
    });

    expect(ordem.status).toBe(201);

    const updated = await invoke<{ ordem: { status: string } }>(statusHandler, {
      method: 'PUT',
      headers,
      query: { id: ordem.body.ordem.id },
      body: { status: 'Em Andamento' },
    });

    expect(updated.status).toBe(200);
    expect(updated.body.ordem.status).toBe('EmAndamento');

    const list = await invoke<Array<{ id: string; valor: number; status: string }>>(
      ordensHandler,
      { headers }
    );

    expect(list.status).toBe(200);
    expect(list.body).toEqual([
      expect.objectContaining({
        id: ordem.body.ordem.id,
        valor: 450.5,
        status: 'EmAndamento',
      }),
    ]);
  });

  it('impede que um usuário acesse dados de outro usuário', async () => {
    const firstUser = await register('primeiro@example.com');
    const secondUser = await register('segundo@example.com');

    const firstHeaders = sessionHeaders(firstUser);
    const secondHeaders = sessionHeaders(secondUser);

    const cliente = await invoke<{ cliente: { id: string } }>(clientesHandler, {
      method: 'POST',
      headers: firstHeaders,
      body: {
        nome: 'Cliente Privado',
        telefone: '77999999999',
        email: 'privado@example.com',
      },
    });

    const invalidVehicle = await invoke(veiculosHandler, {
      method: 'POST',
      headers: secondHeaders,
      body: {
        clienteId: cliente.body.cliente.id,
        placa: 'ABC1D23',
        marca: 'Honda',
        modelo: 'Civic',
      },
    });

    expect(invalidVehicle.status).toBe(404);

    const secondUserClients = await invoke<unknown[]>(clientesHandler, {
      headers: secondHeaders,
    });

    expect(secondUserClients.status).toBe(200);
    expect(secondUserClients.body).toEqual([]);
  });

  it('aplica organizações, convites, papéis e troca de oficina sem vazamento', async () => {
    const owner = await register('owner@example.com', 'senha-segura-123', 'Owner');
    const ownerHeaders = sessionHeaders(owner);

    const cliente = await invoke<{ cliente: { id: string } }>(clientesHandler, {
      method: 'POST',
      headers: ownerHeaders,
      body: {
        nome: 'Cliente da Equipe',
        telefone: '77999999999',
        email: 'equipe@example.com',
      },
    });
    const vehicle = await invoke<{ veiculo: { id: string } }>(veiculosHandler, {
      method: 'POST',
      headers: ownerHeaders,
      body: {
        clienteId: cliente.body.cliente.id,
        placa: 'ORG1A23',
        marca: 'Ford',
        modelo: 'Ranger',
      },
    });

    const invitation = await invoke<{ inviteUrl: string }>(invitationsHandler, {
      method: 'POST',
      headers: ownerHeaders,
      body: { email: 'mecanico@example.com', role: 'MECHANIC' },
    });
    expect(invitation.status).toBe(201);
    const token = new URL(invitation.body.inviteUrl, 'http://localhost').searchParams.get(
      'invite'
    );
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    const mechanic = await register(
      'mecanico@example.com',
      'senha-segura-123',
      'Mecânico'
    );
    const personalOrganizationId = mechanic.body.organization.id;
    const accepted = await invoke<AuthBody>(acceptInvitationHandler, {
      method: 'POST',
      headers: sessionHeaders(mechanic),
      body: { token },
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body.membership.role).toBe('MECHANIC');
    const mechanicHeaders = sessionHeaders(accepted);

    const visibleClients = await invoke<unknown[]>(clientesHandler, {
      headers: mechanicHeaders,
    });
    expect(visibleClients.status).toBe(200);
    expect(visibleClients.body).toHaveLength(1);

    const forbiddenClient = await invoke<ApiErrorBody>(clientesHandler, {
      method: 'POST',
      headers: mechanicHeaders,
      body: {
        nome: 'Sem permissão',
        telefone: '77999999999',
        email: 'forbidden@example.com',
      },
    });
    expect(forbiddenClient.status).toBe(403);
    expect(forbiddenClient.body.error.code).toBe('FORBIDDEN');

    const mechanicOrder = await invoke(ordensHandler, {
      method: 'POST',
      headers: mechanicHeaders,
      body: {
        veiculoId: vehicle.body.veiculo.id,
        descricao: 'Diagnóstico do mecânico',
        valor: 120,
      },
    });
    expect(mechanicOrder.status).toBe(201);

    const forbiddenTeam = await invoke<ApiErrorBody>(membersHandler, {
      headers: mechanicHeaders,
    });
    expect(forbiddenTeam.status).toBe(403);

    const members = await invoke<{
      members: Array<{ id: string; role: string; user: { email: string } }>;
    }>(membersHandler, { headers: ownerHeaders });
    expect(members.body.members).toHaveLength(2);
    const mechanicMember = members.body.members.find(
      (item) => item.user.email === 'mecanico@example.com'
    )!;

    const promoted = await invoke(memberHandler, {
      method: 'PATCH',
      headers: ownerHeaders,
      query: { id: mechanicMember.id },
      body: { role: 'MANAGER' },
    });
    expect(promoted.status).toBe(200);

    const managerClient = await invoke(clientesHandler, {
      method: 'POST',
      headers: mechanicHeaders,
      body: {
        nome: 'Criado pelo gerente',
        telefone: '77988887777',
        email: 'manager@example.com',
      },
    });
    expect(managerClient.status).toBe(201);

    const managerCannotInviteManager = await invoke<ApiErrorBody>(invitationsHandler, {
      method: 'POST',
      headers: mechanicHeaders,
      body: { email: 'outro-gerente@example.com', role: 'MANAGER' },
    });
    expect(managerCannotInviteManager.status).toBe(403);

    const switched = await invoke(switchOrganizationHandler, {
      method: 'POST',
      headers: mechanicHeaders,
      body: { organizationId: personalOrganizationId },
    });
    expect(switched.status).toBe(200);
    const personalHeaders = sessionHeaders(switched);
    const personalClients = await invoke<unknown[]>(clientesHandler, {
      headers: personalHeaders,
    });
    expect(personalClients.body).toEqual([]);

    const lastOwnerRemoval = await invoke<ApiErrorBody>(memberHandler, {
      method: 'DELETE',
      headers: ownerHeaders,
      query: { id: owner.body.membership.id },
    });
    expect(lastOwnerRemoval.status).toBe(409);
  });

  it('rejeita placa inválida e recursos inexistentes', async () => {
    const auth = await register();
    const headers = sessionHeaders(auth);

    const invalidPlate = await invoke(veiculosHandler, {
      method: 'POST',
      headers,
      body: {
        clienteId: 'cliente-inexistente',
        placa: 'INVALIDA',
        marca: 'Ford',
        modelo: 'Ka',
      },
    });
    expect(invalidPlate.status).toBe(400);
    expect((invalidPlate.body as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');

    const missingOrder = await invoke(statusHandler, {
      method: 'PUT',
      headers,
      query: { id: 'ordem-inexistente' },
      body: { status: 'Concluída' },
    });
    expect(missingOrder.status).toBe(404);
    expect((missingOrder.body as ApiErrorBody).error.code).toBe('NOT_FOUND');
  });

  it('padroniza erros de query e método não permitido', async () => {
    const auth = await register();
    const headers = sessionHeaders(auth);

    const invalidQuery = await invoke<ApiErrorBody>(clientesHandler, {
      headers,
      query: { page: '0', limit: '101' },
    });

    expect(invalidQuery.status).toBe(400);
    expect(invalidQuery.body.error.code).toBe('INVALID_QUERY');
    expect(invalidQuery.body.error.details).toBeTruthy();

    const invalidMethod = await invoke<ApiErrorBody>(clientesHandler, {
      method: 'DELETE',
      headers,
    });

    expect(invalidMethod.status).toBe(405);
    expect(invalidMethod.body.error.code).toBe('METHOD_NOT_ALLOWED');
    expect(invalidMethod.headers.allow).toBe('GET, POST');
  });

  it('restaura o seed de forma idempotente e filtra listas paginadas', async () => {
    await seedDemoData(prisma);
    await seedDemoData(prisma);

    expect(await prisma.user.count({ where: { email: 'demo@oficina.local' } })).toBe(1);
    expect(await prisma.cliente.count()).toBe(2);
    expect(await prisma.veiculo.count()).toBe(3);
    expect(await prisma.ordem.count()).toBe(4);

    const login = await invoke<AuthBody>(loginHandler, {
      method: 'POST',
      body: {
        email: 'demo@oficina.local',
        password: 'OficinaDemo@2026',
      },
    });
    const headers = sessionHeaders(login);

    const clientes = await invoke<PaginatedBody<{ nome: string }>>(clientesHandler, {
      headers,
      query: { page: '1', limit: '1', q: 'ana' },
    });
    expect(clientes.status).toBe(200);
    expect(clientes.body.data).toHaveLength(1);
    expect(clientes.body.data[0].nome).toBe('Ana Souza');
    expect(clientes.body.pagination).toEqual({
      page: 1,
      limit: 1,
      total: 1,
      totalPages: 1,
    });

    const veiculos = await invoke<PaginatedBody<{ tipo: string }>>(veiculosHandler, {
      headers,
      query: { page: '1', limit: '10', tipo: 'Moto' },
    });
    expect(veiculos.status).toBe(200);
    expect(veiculos.body.data.map((vehicle) => vehicle.tipo)).toEqual(['Moto']);

    const ordens = await invoke<PaginatedBody<{ status: string }>>(ordensHandler, {
      headers,
      query: { page: '1', limit: '10', status: 'Em Andamento' },
    });
    expect(ordens.status).toBe(200);
    expect(ordens.body.data.map((order) => order.status)).toEqual(['EmAndamento']);
  });
});

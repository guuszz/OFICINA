import { readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import registerHandler from './auth/register';
import loginHandler from './auth/login';
import logoutHandler from './auth/logout';
import meHandler from './auth/me';
import memberHandler from './organizations/members/[id]';
import invitationsHandler from './invitations/index';
import acceptHandler from './invitations/accept';
import switchHandler from './organizations/switch';
import { invoke, sessionHeaders } from './test/http';
import { disconnectDatabase, resetDatabase } from './test/database';
import { prisma } from './_lib/prisma';

interface Registered {
  user: { id: string };
  organization: { id: string };
  membership: { id: string };
}
const register = (email: string) => invoke<Registered>(registerHandler, {
  method: 'POST', body: { email, password: 'fixture-password-123' },
});

describe('security regressions against isolated PostgreSQL', () => {
  beforeEach(resetDatabase);
  afterAll(disconnectDatabase);

  it('applies the additive deployment SQL twice without losing existing rows', async () => {
    const sql = readFileSync('docs/security/session-version.sql', 'utf8');
    await prisma.$transaction(async (tx) => {
      // A connection-local temporary users table shadows public.users only in this transaction.
      await tx.$executeRawUnsafe('CREATE TEMP TABLE users (id TEXT PRIMARY KEY) ON COMMIT DROP');
      await tx.$executeRawUnsafe("INSERT INTO users (id) VALUES ('migration-fixture')");
      await tx.$executeRawUnsafe(sql);
      await tx.$executeRawUnsafe(sql);
      const rows = await tx.$queryRaw<Array<{ id: string; sessionVersion: number }>>`SELECT id, "sessionVersion" FROM users`;
      expect(rows).toEqual([{ id: 'migration-fixture', sessionVersion: 0 }]);
    });
  });

  it('logout rejects replay from both existing sessions and permits a fresh login', async () => {
    const first = await register('replay@example.com');
    const second = await invoke(loginHandler, { method: 'POST', body: { email: 'replay@example.com', password: 'fixture-password-123' } });
    expect((await invoke(logoutHandler, { method: 'POST', headers: sessionHeaders(first) })).status).toBe(204);
    for (const session of [first, second]) {
      expect((await invoke(meHandler, { headers: sessionHeaders(session) })).status).toBe(401);
    }
    const fresh = await invoke(loginHandler, { method: 'POST', body: { email: 'replay@example.com', password: 'fixture-password-123' } });
    expect(fresh.status).toBe(200);
    expect((await invoke(meHandler, { headers: sessionHeaders(fresh) })).status).toBe(200);
  });

  it('accepts a single invitation only once under concurrent requests', async () => {
    const owner = await register('owner@example.com');
    const guest = await register('guest@example.com');
    const invitation = await invoke<{ inviteUrl: string }>(invitationsHandler, { method: 'POST', headers: sessionHeaders(owner), body: { email: 'guest@example.com', role: 'MECHANIC' } });
    const token = new URL(invitation.body.inviteUrl, 'http://localhost').searchParams.get('invite');
    const results = await Promise.all([1, 2].map(() => invoke(acceptHandler, { method: 'POST', headers: sessionHeaders(guest), body: { token } })));
    expect(results.map(r => r.status).sort()).toEqual([200, 400]);
    expect(await prisma.organizationMember.count({ where: { userId: guest.body.user.id, organizationId: owner.body.organization.id } })).toBe(1);
  });

  it('keeps an owner when two owners concurrently demote themselves', async () => {
    const first = await register('owner1@example.com');
    const second = await register('owner2@example.com');
    const member = await prisma.organizationMember.create({ data: { userId: second.body.user.id, organizationId: first.body.organization.id, role: 'OWNER' } });
    const switched = await invoke(switchHandler, { method: 'POST', headers: sessionHeaders(second), body: { organizationId: first.body.organization.id } });
    const results = await Promise.all([
      invoke(memberHandler, { method: 'PATCH', headers: sessionHeaders(first), query: { id: first.body.membership.id }, body: { role: 'MECHANIC' } }),
      invoke(memberHandler, { method: 'PATCH', headers: sessionHeaders(switched), query: { id: member.id }, body: { role: 'MECHANIC' } }),
    ]);
    expect(results.filter(r => r.status === 200)).toHaveLength(1);
    expect(await prisma.organizationMember.count({ where: { organizationId: first.body.organization.id, role: 'OWNER' } })).toBe(1);
  });

  it('blocks cross-organization member changes and manager privilege escalation', async () => {
    const first = await register('a@example.com');
    const second = await register('b@example.com');
    const foreign = await invoke(memberHandler, { method: 'PATCH', headers: sessionHeaders(first), query: { id: second.body.membership.id }, body: { role: 'MECHANIC' } });
    expect(foreign.status).toBe(404);
    await prisma.organizationMember.update({ where: { id: first.body.membership.id }, data: { role: 'MANAGER' } });
    const elevated = await invoke(memberHandler, { method: 'PATCH', headers: sessionHeaders(first), query: { id: first.body.membership.id }, body: { role: 'OWNER' } });
    expect(elevated.status).toBe(403);
    expect((await prisma.organizationMember.findUniqueOrThrow({ where: { id: second.body.membership.id } })).role).toBe('OWNER');
  });
});

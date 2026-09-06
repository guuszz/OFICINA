import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { OrganizationRole } from '@prisma/client';
import { authenticate } from './auth.js';
import { sendError } from './http.js';
import { prisma } from './prisma.js';

export type Permission =
  | 'OPERATION_READ'
  | 'CLIENT_WRITE'
  | 'VEHICLE_WRITE'
  | 'ORDER_WRITE'
  | 'TEAM_READ'
  | 'TEAM_INVITE'
  | 'TEAM_MANAGE'
  | 'ORGANIZATION_MANAGE';

const ROLE_PERMISSIONS: Record<OrganizationRole, ReadonlySet<Permission>> = {
  OWNER: new Set([
    'OPERATION_READ',
    'CLIENT_WRITE',
    'VEHICLE_WRITE',
    'ORDER_WRITE',
    'TEAM_READ',
    'TEAM_INVITE',
    'TEAM_MANAGE',
    'ORGANIZATION_MANAGE',
  ]),
  MANAGER: new Set([
    'OPERATION_READ',
    'CLIENT_WRITE',
    'VEHICLE_WRITE',
    'ORDER_WRITE',
    'TEAM_READ',
    'TEAM_INVITE',
  ]),
  MECHANIC: new Set(['OPERATION_READ', 'ORDER_WRITE']),
};

export interface AuthorizationContext {
  userId: string;
  email: string;
  organizationId: string;
  membershipId: string;
  role: OrganizationRole;
}

export async function authorize(
  req: VercelRequest,
  res: VercelResponse,
  permission: Permission = 'OPERATION_READ'
): Promise<AuthorizationContext | null> {
  const payload = await authenticate(req, res);
  if (!payload) return null;
  if (!payload.organizationId) {
    sendError(res, 401, 'UNAUTHORIZED', 'Sessão precisa ser renovada');
    return null;
  }

  const membership = await prisma.organizationMember.findUnique({
    where: {
      userId_organizationId: {
        userId: payload.userId,
        organizationId: payload.organizationId,
      },
    },
    select: { id: true, role: true },
  });
  if (!membership) {
    sendError(res, 403, 'FORBIDDEN', 'Você não pertence mais a esta oficina');
    return null;
  }
  if (!ROLE_PERMISSIONS[membership.role].has(permission)) {
    sendError(res, 403, 'FORBIDDEN', 'Seu papel não permite esta operação');
    return null;
  }

  return {
    userId: payload.userId,
    email: payload.email,
    organizationId: payload.organizationId,
    membershipId: membership.id,
    role: membership.role,
  };
}

export function hasPermission(role: OrganizationRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

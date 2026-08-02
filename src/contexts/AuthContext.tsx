import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  AuthContext,
  type Membership,
  type Organization,
  type OrganizationOption,
  type OrganizationRole,
  type UiPermission,
  type User,
} from './auth-context-value';

interface SessionResponse {
  user: User;
  organization: Organization;
  membership: Membership;
  organizations: OrganizationOption[];
}

const ROLE_PERMISSIONS: Record<OrganizationRole, ReadonlySet<UiPermission>> = {
  OWNER: new Set([
    'CLIENT_WRITE',
    'VEHICLE_WRITE',
    'ORDER_WRITE',
    'TEAM_READ',
    'TEAM_INVITE',
    'TEAM_MANAGE',
    'ORGANIZATION_MANAGE',
  ]),
  MANAGER: new Set([
    'CLIENT_WRITE',
    'VEHICLE_WRITE',
    'ORDER_WRITE',
    'TEAM_READ',
    'TEAM_INVITE',
  ]),
  MECHANIC: new Set(['ORDER_WRITE']),
};

function invitationToken(): string | null {
  return new URLSearchParams(window.location.search).get('invite');
}

function removeInvitationToken() {
  const url = new URL(window.location.href);
  url.searchParams.delete('invite');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationOption[]>([]);
  const [loading, setLoading] = useState(true);

  const clearSession = useCallback(() => {
    setUser(null);
    setOrganization(null);
    setMembership(null);
    setOrganizations([]);
  }, []);

  const refreshSession = useCallback(async () => {
    const token = invitationToken();
    if (token) {
      await apiFetch('/api/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      removeInvitationToken();
    }

    const session = await apiFetch<SessionResponse>('/api/auth/me');
    setUser(session.user);
    setOrganization(session.organization);
    setMembership(session.membership);
    setOrganizations(session.organizations);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        await refreshSession();
      } catch {
        if (!cancelled) clearSession();
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [clearSession, refreshSession]);

  useEffect(() => {
    const onUnauthorized = () => clearSession();
    window.addEventListener('auth:unauthorized', onUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', onUnauthorized);
  }, [clearSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await refreshSession();
    },
    [refreshSession]
  );

  const register = useCallback(
    async (email: string, password: string, name?: string) => {
      await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, name }),
      });
      await refreshSession();
    },
    [refreshSession]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const switchOrganization = useCallback(
    async (organizationId: string) => {
      await apiFetch('/api/organizations/switch', {
        method: 'POST',
        body: JSON.stringify({ organizationId }),
      });
      await refreshSession();
    },
    [refreshSession]
  );

  const can = useCallback(
    (permission: UiPermission) =>
      membership ? ROLE_PERMISSIONS[membership.role].has(permission) : false,
    [membership]
  );

  const value = useMemo(
    () => ({
      user,
      organization,
      membership,
      organizations,
      loading,
      login,
      register,
      logout,
      switchOrganization,
      refreshSession,
      can,
    }),
    [
      user,
      organization,
      membership,
      organizations,
      loading,
      login,
      register,
      logout,
      switchOrganization,
      refreshSession,
      can,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

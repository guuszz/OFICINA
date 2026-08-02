import { createContext } from 'react';

export type OrganizationRole = 'OWNER' | 'MANAGER' | 'MECHANIC';
export type UiPermission =
  | 'CLIENT_WRITE'
  | 'VEHICLE_WRITE'
  | 'ORDER_WRITE'
  | 'TEAM_READ'
  | 'TEAM_INVITE'
  | 'TEAM_MANAGE'
  | 'ORGANIZATION_MANAGE';

export interface User {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface Membership {
  id: string;
  role: OrganizationRole;
}

export interface OrganizationOption extends Organization {
  membershipId: string;
  role: OrganizationRole;
}

export interface AuthContextValue {
  user: User | null;
  organization: Organization | null;
  membership: Membership | null;
  organizations: OrganizationOption[];
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  logout: () => Promise<void>;
  switchOrganization: (organizationId: string) => Promise<void>;
  refreshSession: () => Promise<void>;
  can: (permission: UiPermission) => boolean;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

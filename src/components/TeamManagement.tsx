import { useCallback, useEffect, useState } from 'react';
import { Copy, Loader2, MailPlus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../lib/api';
import { useAuth } from '../contexts/useAuth';
import type { OrganizationRole } from '../contexts/auth-context-value';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';

interface Member {
  id: string;
  role: OrganizationRole;
  createdAt: string;
  user: { id: string; name: string | null; email: string };
}

interface Invitation {
  id: string;
  email: string;
  role: OrganizationRole;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

const ROLE_LABELS: Record<OrganizationRole, string> = {
  OWNER: 'Proprietário',
  MANAGER: 'Gerente',
  MECHANIC: 'Mecânico',
};

export default function TeamManagement() {
  const {
    user,
    organization,
    membership,
    can,
    refreshSession,
  } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Extract<OrganizationRole, 'MANAGER' | 'MECHANIC'>>(
    'MECHANIC'
  );
  const [inviteUrl, setInviteUrl] = useState('');
  const [organizationName, setOrganizationName] = useState(organization?.name ?? '');

  const load = useCallback(async () => {
    if (!can('TEAM_READ')) return;
    setLoading(true);
    try {
      const [membersResponse, invitationsResponse] = await Promise.all([
        apiFetch<{ members: Member[] }>('/api/organizations/members'),
        apiFetch<{ invitations: Invitation[] }>('/api/invitations'),
      ]);
      setMembers(membersResponse.members);
      setInvitations(invitationsResponse.invitations);
    } finally {
      setLoading(false);
    }
  }, [can]);

  useEffect(() => {
    setOrganizationName(organization?.name ?? '');
    void load();
  }, [load, organization]);

  if (!can('TEAM_READ')) {
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-center">
        <Users className="mx-auto mb-3 h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h2 className="font-semibold text-fg">Acesso restrito</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Seu papel não permite administrar a equipe.
        </p>
      </div>
    );
  }

  async function createInvitation(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const response = await apiFetch<{ inviteUrl: string }>('/api/invitations', {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      });
      const absoluteUrl = new URL(response.inviteUrl, window.location.origin).toString();
      setInviteUrl(absoluteUrl);
      setEmail('');
      toast.success('Convite criado. Compartilhe o link com segurança.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao criar convite');
    } finally {
      setSubmitting(false);
    }
  }

  async function copyInvite() {
    await navigator.clipboard.writeText(inviteUrl);
    toast.success('Link do convite copiado');
  }

  async function updateMember(memberId: string, nextRole: OrganizationRole) {
    try {
      await apiFetch(`/api/organizations/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      toast.success('Papel atualizado');
      await load();
      if (members.find((item) => item.id === memberId)?.user.id === user?.id) {
        await refreshSession();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao atualizar papel');
    }
  }

  async function removeMember(member: Member) {
    if (!window.confirm(`Remover ${member.user.name || member.user.email} da oficina?`)) return;
    try {
      await apiFetch(`/api/organizations/members/${member.id}`, { method: 'DELETE' });
      toast.success('Membro removido');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao remover membro');
    }
  }

  async function revokeInvitation(invitationId: string) {
    try {
      await apiFetch(`/api/invitations/${invitationId}`, { method: 'DELETE' });
      toast.success('Convite revogado');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao revogar convite');
    }
  }

  async function saveOrganization(event: React.FormEvent) {
    event.preventDefault();
    try {
      await apiFetch('/api/organizations/current', {
        method: 'PUT',
        body: JSON.stringify({ name: organizationName }),
      });
      await refreshSession();
      toast.success('Nome da oficina atualizado');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao atualizar oficina');
    }
  }

  const pendingInvitations = invitations.filter(
    (invitation) =>
      !invitation.acceptedAt && new Date(invitation.expiresAt).getTime() > Date.now()
  );

  return (
    <div className="space-y-6">
      {can('ORGANIZATION_MANAGE') && (
        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="font-semibold text-fg">Dados da oficina</h2>
          <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={saveOrganization}>
            <div className="flex-1">
              <Label htmlFor="organization-name">Nome da oficina</Label>
              <Input
                id="organization-name"
                className="mt-1.5"
                value={organizationName}
                onChange={(event) => setOrganizationName(event.target.value)}
                minLength={2}
                maxLength={100}
                required
              />
            </div>
            <Button type="submit" className="self-end">Salvar</Button>
          </form>
        </section>
      )}

      {can('TEAM_INVITE') && (
        <section className="rounded-lg border border-border bg-card p-5">
          <div className="flex items-center gap-2">
            <MailPlus className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2 className="font-semibold text-fg">Convidar funcionário</h2>
          </div>
          <form
            className="mt-4 grid gap-3 sm:grid-cols-[1fr_180px_auto]"
            onSubmit={createInvitation}
          >
            <div>
              <Label htmlFor="invite-email">Email</Label>
              <Input
                id="invite-email"
                type="email"
                className="mt-1.5"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
            <div>
              <Label htmlFor="invite-role">Papel</Label>
              <select
                id="invite-role"
                className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-fg"
                value={role}
                onChange={(event) => setRole(event.target.value as typeof role)}
              >
                {membership?.role === 'OWNER' && <option value="MANAGER">Gerente</option>}
                <option value="MECHANIC">Mecânico</option>
              </select>
            </div>
            <Button type="submit" className="self-end" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Criar convite
            </Button>
          </form>

          {inviteUrl && (
            <div className="mt-4 flex gap-2 rounded-md border border-accent/30 bg-accent/5 p-3">
              <Input value={inviteUrl} readOnly aria-label="Link do convite" />
              <Button type="button" variant="outline" onClick={copyInvite}>
                <Copy className="h-4 w-4" />
                Copiar
              </Button>
            </div>
          )}
        </section>
      )}

      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border p-5">
          <h2 className="font-semibold text-fg">Membros</h2>
          <p className="text-sm text-muted-foreground">
            {members.length} {members.length === 1 ? 'pessoa' : 'pessoas'} nesta oficina
          </p>
        </div>
        {loading ? (
          <div className="flex justify-center p-8">
            <Loader2 className="h-5 w-5 animate-spin text-accent" />
          </div>
        ) : (
          <div className="divide-y divide-border">
            {members.map((member) => (
              <div key={member.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-fg">
                    {member.user.name || member.user.email}
                    {member.user.id === user?.id && (
                      <span className="ml-2 text-xs text-muted-foreground">(você)</span>
                    )}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">{member.user.email}</p>
                </div>
                {can('TEAM_MANAGE') ? (
                  <select
                    aria-label={`Papel de ${member.user.name || member.user.email}`}
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm text-fg"
                    value={member.role}
                    onChange={(event) =>
                      void updateMember(member.id, event.target.value as OrganizationRole)
                    }
                  >
                    <option value="OWNER">Proprietário</option>
                    <option value="MANAGER">Gerente</option>
                    <option value="MECHANIC">Mecânico</option>
                  </select>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {ROLE_LABELS[member.role]}
                  </span>
                )}
                {can('TEAM_MANAGE') && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remover ${member.user.name || member.user.email}`}
                    onClick={() => void removeMember(member)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {pendingInvitations.length > 0 && (
        <section className="rounded-lg border border-border bg-card">
          <div className="border-b border-border p-5">
            <h2 className="font-semibold text-fg">Convites pendentes</h2>
          </div>
          <div className="divide-y divide-border">
            {pendingInvitations.map((invitation) => (
              <div key={invitation.id} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-fg">{invitation.email}</p>
                  <p className="text-sm text-muted-foreground">
                    {ROLE_LABELS[invitation.role]} · expira em{' '}
                    {new Date(invitation.expiresAt).toLocaleDateString('pt-BR')}
                  </p>
                </div>
                {can('TEAM_INVITE') && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void revokeInvitation(invitation.id)}
                  >
                    Revogar
                  </Button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

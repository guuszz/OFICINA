import React from 'react';
import {
  Wrench,
  Users,
  Car,
  ClipboardList,
  Activity,
  LogOut,
  Sun,
  Moon,
  Monitor,
  Download,
  UserCog,
  Building2,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useTheme, type Theme } from '../lib/useTheme';
import { usePwaInstall } from '../lib/usePwaInstall';
import { useAuth } from '../contexts/useAuth';

export type ActiveTab = 'dashboard' | 'clientes' | 'veiculos' | 'ordens' | 'equipe';

interface SidebarProps {
  active: ActiveTab;
  onChange: (tab: ActiveTab) => void;
  onLogout: () => void;
  userEmail?: string;
  userName?: string;
}

interface NavItem {
  id: ActiveTab;
  label: string;
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Activity },
  { id: 'clientes', label: 'Clientes', icon: Users },
  { id: 'veiculos', label: 'Veículos', icon: Car },
  { id: 'ordens', label: 'Ordens de Serviço', icon: ClipboardList },
  { id: 'equipe', label: 'Equipe', icon: UserCog },
];

const Sidebar: React.FC<SidebarProps> = ({ active, onChange, onLogout, userEmail, userName }) => {
  const initials = (userName || userEmail || '?').slice(0, 2).toUpperCase();
  const displayName = userName || userEmail?.split('@')[0] || 'Conta';
  const { theme, setTheme } = useTheme();
  const { canInstall, install } = usePwaInstall();
  const {
    organization,
    membership,
    organizations,
    switchOrganization,
    can,
  } = useAuth();
  const visibleItems = NAV_ITEMS.filter((item) => item.id !== 'equipe' || can('TEAM_READ'));

  return (
    <aside
      className="fixed left-0 top-0 z-30 hidden h-screen w-60 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-fg md:flex"
      aria-label="Navegação principal"
    >
      {/* Brand */}
      <div className="flex h-16 items-center gap-3 border-b border-sidebar-border px-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Wrench className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-sidebar-fg-active">OFICINA</p>
          <p className="truncate text-[11px] text-sidebar-fg-muted">Gestão completa</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto p-3" aria-label="Seções">
        <ul className="space-y-1">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onChange(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'group relative flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-all duration-150',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar',
                    isActive
                      ? 'bg-sidebar-hover text-sidebar-fg-active'
                      : 'text-sidebar-fg hover:bg-sidebar-hover hover:text-sidebar-fg-active'
                  )}
                >
                  {/* Indicador vertical à esquerda quando ativo */}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-accent"
                    />
                  )}
                  <Icon className="h-[18px] w-[18px] flex-shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Footer com theme switcher + user + logout */}
      <div className="border-t border-sidebar-border p-3">
        <div className="mb-3 rounded-md bg-sidebar-hover p-2">
          <div className="flex items-center gap-2 px-1 pb-1.5">
            <Building2 className="h-4 w-4 text-sidebar-fg-muted" aria-hidden="true" />
            <span className="truncate text-xs font-medium text-sidebar-fg-active">
              {organization?.name}
            </span>
          </div>
          {organizations.length > 1 && (
            <select
              aria-label="Oficina ativa"
              className="h-8 w-full rounded border border-sidebar-border bg-sidebar px-2 text-xs text-sidebar-fg-active"
              value={organization?.id}
              onChange={(event) => void switchOrganization(event.target.value)}
            >
              {organizations.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          )}
          <p className="px-1 pt-1 text-[10px] uppercase tracking-wide text-sidebar-fg-muted">
            {membership?.role === 'OWNER'
              ? 'Proprietário'
              : membership?.role === 'MANAGER'
              ? 'Gerente'
              : 'Mecânico'}
          </p>
        </div>

        {canInstall && (
          <button
            type="button"
            onClick={() => void install()}
            className={cn(
              'mb-2 flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150',
              'bg-accent text-accent-foreground hover:brightness-110',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar'
            )}
          >
            <Download className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>Instalar aplicativo</span>
          </button>
        )}

        {/* Theme switcher segmented */}
        <div
          role="radiogroup"
          aria-label="Tema da interface"
          className="mb-3 flex gap-1 rounded-md bg-sidebar-hover p-1"
        >
          {(
            [
              { id: 'light', label: 'Claro', icon: Sun },
              { id: 'system', label: 'Sistema', icon: Monitor },
              { id: 'dark', label: 'Escuro', icon: Moon },
            ] as Array<{ id: Theme; label: string; icon: LucideIcon }>
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={theme === id}
              onClick={() => setTheme(id)}
              title={label}
              className={cn(
                'flex flex-1 items-center justify-center rounded p-1.5 transition-all duration-150',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar',
                theme === id
                  ? 'bg-sidebar text-sidebar-fg-active shadow-sm'
                  : 'text-sidebar-fg-muted hover:text-sidebar-fg-active'
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">{label}</span>
            </button>
          ))}
        </div>

        <div className="mb-2 flex items-center gap-3 rounded-md px-3 py-2">
          <div
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-sidebar-hover text-xs font-semibold text-sidebar-fg-active"
            aria-hidden="true"
          >
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-sidebar-fg-active">{displayName}</p>
            {userEmail && (
              <p className="truncate text-[11px] text-sidebar-fg-muted">{userEmail}</p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className={cn(
            'flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150',
            'text-sidebar-fg hover:bg-sidebar-hover hover:text-sidebar-fg-active',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar'
          )}
        >
          <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
          <span>Sair</span>
        </button>
      </div>
    </aside>
  );
};

// Versão mobile: barra inferior fixa (touch-friendly, 44px+ targets)
export const MobileBottomNav: React.FC<Pick<SidebarProps, 'active' | 'onChange'>> = ({
  active,
  onChange,
}) => {
  const { can } = useAuth();
  const visibleItems = NAV_ITEMS.filter((item) => item.id !== 'equipe' || can('TEAM_READ'));
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-30 flex border-t border-border bg-card shadow-lg md:hidden"
      aria-label="Navegação principal mobile"
    >
    {visibleItems.map((item) => {
      const Icon = item.icon;
      const isActive = active === item.id;
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onChange(item.id)}
          aria-current={isActive ? 'page' : undefined}
          className={cn(
            'flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1 px-2 py-2 text-[11px] font-medium transition-colors duration-150',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            isActive ? 'text-accent' : 'text-muted-foreground hover:text-fg'
          )}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
          <span className="truncate">{item.label.split(' ')[0]}</span>
        </button>
      );
    })}
    </nav>
  );
};

export default Sidebar;

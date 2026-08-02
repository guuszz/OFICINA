import type { OrdemStatus } from '@prisma/client';

const statusMap: Record<string, OrdemStatus> = {
  Aberta: 'Aberta',
  'Em Andamento': 'EmAndamento',
  EmAndamento: 'EmAndamento',
  Concluída: 'Concluida',
  Concluida: 'Concluida',
  Cancelada: 'Cancelada',
};

export function normalizeOrderStatus(value: unknown): OrdemStatus | undefined {
  const scalar = Array.isArray(value) ? value[0] : value;
  return typeof scalar === 'string' ? statusMap[scalar] : undefined;
}

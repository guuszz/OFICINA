export type OrdemStatus = 'Aberta' | 'Em Andamento' | 'Concluída' | 'Cancelada';

const DISPLAY_STATUS: Record<string, OrdemStatus> = {
  Aberta: 'Aberta',
  EmAndamento: 'Em Andamento',
  'Em Andamento': 'Em Andamento',
  Concluida: 'Concluída',
  Concluída: 'Concluída',
  Cancelada: 'Cancelada',
};

export function toDisplayOrderStatus(status: string): OrdemStatus {
  return DISPLAY_STATUS[status] ?? 'Cancelada';
}

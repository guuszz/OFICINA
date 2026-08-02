import { describe, expect, it } from 'vitest';
import { toDisplayOrderStatus } from '../orderStatus';

describe('toDisplayOrderStatus', () => {
  it.each([
    ['Aberta', 'Aberta'],
    ['EmAndamento', 'Em Andamento'],
    ['Em Andamento', 'Em Andamento'],
    ['Concluida', 'Concluída'],
    ['Concluída', 'Concluída'],
    ['Cancelada', 'Cancelada'],
  ])('converte %s para %s', (input, expected) => {
    expect(toDisplayOrderStatus(input)).toBe(expected);
  });

  it('usa Cancelada como fallback defensivo', () => {
    expect(toDisplayOrderStatus('StatusDesconhecido')).toBe('Cancelada');
  });
});

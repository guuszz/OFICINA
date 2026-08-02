import { z } from 'zod';

const firstQueryValue = (value: unknown) => (Array.isArray(value) ? value[0] : value);

const optionalString = (maxLength = 120) =>
  z.preprocess(
    firstQueryValue,
    z.string().trim().min(1).max(maxLength).optional()
  );

const optionalPositiveInteger = (maximum: number) =>
  z.preprocess(
    (value) => {
      const scalar = firstQueryValue(value);
      if (scalar === undefined || scalar === '') return undefined;
      return Number(scalar);
    },
    z.number().int().positive().max(maximum).optional()
  );

export const baseListQuerySchema = z.object({
  page: optionalPositiveInteger(100_000),
  limit: optionalPositiveInteger(100),
  q: optionalString(100),
});

export const optionalQueryString = optionalString;

export interface Pagination {
  enabled: boolean;
  page: number;
  limit: number;
  skip: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function getPagination(query: {
  page?: number;
  limit?: number;
}): Pagination {
  const enabled = query.page !== undefined || query.limit !== undefined;
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;

  return {
    enabled,
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

export function listResponse<T>(data: T[], total: number, pagination: Pagination) {
  if (!pagination.enabled) return data;

  return {
    data,
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages: Math.ceil(total / pagination.limit),
    } satisfies PaginationMeta,
  };
}

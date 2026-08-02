import type { VercelResponse } from '@vercel/node';
import type { ZodError } from 'zod';
import { getResponseRequestId, writeLog } from './observability.js';

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_QUERY'
  | 'UNAUTHORIZED'
  | 'CSRF_INVALID'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'METHOD_NOT_ALLOWED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

interface ApiErrorBody {
  message: string;
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
  requestId?: string;
}

export function sendError(
  res: VercelResponse,
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: unknown
) {
  const body: ApiErrorBody = {
    message,
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
    },
    ...(getResponseRequestId(res) ? { requestId: getResponseRequestId(res) } : {}),
  };

  return res.status(status).json(body);
}

export function sendValidationError(
  res: VercelResponse,
  error: ZodError,
  code: Extract<ApiErrorCode, 'VALIDATION_ERROR' | 'INVALID_QUERY'> = 'VALIDATION_ERROR',
  message = 'Dados inválidos'
) {
  return sendError(res, 400, code, message, {
    fields: error.flatten().fieldErrors,
  });
}

export function methodNotAllowed(res: VercelResponse, allowedMethods: string[]) {
  res.setHeader('Allow', allowedMethods.join(', '));
  return sendError(
    res,
    405,
    'METHOD_NOT_ALLOWED',
    `Método não permitido. Use ${allowedMethods.join(' ou ')}.`
  );
}

export function handleUnexpectedError(
  res: VercelResponse,
  context: string,
  error: unknown,
  message = 'Erro interno do servidor'
) {
  writeLog('error', 'request.handler_error', {
    requestId: getResponseRequestId(res),
    context,
    error,
  });
  return sendError(res, 500, 'INTERNAL_ERROR', message);
}

export function isPrismaError(error: unknown, code: string): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === code
  );
}

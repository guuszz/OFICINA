import type { VercelRequest, VercelResponse } from '@vercel/node';

type Handler = (req: VercelRequest, res: VercelResponse) => unknown | Promise<unknown>;

interface InvokeOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  query?: Record<string, string>;
}

export interface InvokeResult<T = unknown> {
  status: number;
  body: T;
  headers: Record<string, string | string[]>;
}

export async function invoke<T = unknown>(
  handler: Handler,
  options: InvokeOptions = {}
): Promise<InvokeResult<T>> {
  const req = {
    method: options.method ?? 'GET',
    body: options.body,
    headers: options.headers ?? {},
    query: options.query ?? {},
  } as unknown as VercelRequest;

  let statusCode = 200;
  let responseBody: unknown;
  const responseHeaders: Record<string, string | string[]> = {};

  const res = {
    statusCode,
    status(code: number) {
      statusCode = code;
      (this as { statusCode: number }).statusCode = code;
      return this;
    },
    json(value: unknown) {
      responseBody = value;
      return this;
    },
    end(value?: unknown) {
      responseBody = value;
      return this;
    },
    setHeader(name: string, value: string | readonly string[]) {
      responseHeaders[name.toLowerCase()] =
        typeof value === 'string' ? value : Array.from(value);
      return this;
    },
    getHeader(name: string) {
      return responseHeaders[name.toLowerCase()];
    },
  } as unknown as VercelResponse;

  await handler(req, res);

  return {
    status: statusCode,
    body: responseBody as T,
    headers: responseHeaders,
  };
}

export function sessionHeaders(
  result: Pick<InvokeResult, 'headers'>
): Record<string, string> {
  const setCookie = result.headers['set-cookie'];
  const cookieLines = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const cookies = cookieLines.map((line) => line.split(';', 1)[0]);
  const csrfCookie = cookies.find((cookie) => cookie.startsWith('oficina_csrf='));
  const csrfToken = csrfCookie?.slice(csrfCookie.indexOf('=') + 1);

  return {
    cookie: cookies.join('; '),
    ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
  };
}

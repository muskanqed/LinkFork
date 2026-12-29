const RAW_API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '/api';
export const API_BASE_URL = RAW_API_BASE_URL.replace(/\/+$/, '');

function parseErrorMessage(message: unknown): string {
  if (typeof message !== 'string') {
    if (message && typeof message === 'object' && 'message' in message) {
      return String((message as { message?: unknown }).message);
    }
    return 'An error occurred';
  }

  try {
    const parsed = JSON.parse(message);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const messages = parsed
        .map((item: unknown) =>
          item && typeof item === 'object' && 'message' in item
            ? String((item as { message?: unknown }).message)
            : null
        )
        .filter(Boolean);
      if (messages.length > 0) {
        return messages.join('. ');
      }
    }
  } catch {
    // Not JSON, return original string
  }

  return message;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    if (data && typeof data === 'object' && 'code' in data && typeof (data as { code?: unknown }).code === 'string') {
      this.code = (data as { code: string }).code;
    }
  }
}

export async function apiRequest<T = unknown>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${normalizedEndpoint}`;

  const hasBody = options.body !== undefined && options.body !== null;
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers: HeadersInit = {
    ...(hasBody && !isFormData ? { 'Content-Type': 'application/json' } : {}),
    ...options.headers,
  };

  const response = await fetch(url, {
    ...options,
    credentials: options.credentials ?? 'include',
    headers,
  });

  if (response.status === 204) {
    return null as T;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const rawMessage = data?.message || response.statusText || 'An error occurred';
    const formattedMessage = parseErrorMessage(rawMessage);
    throw new ApiError(formattedMessage, response.status, data);
  }

  return data as T;
}

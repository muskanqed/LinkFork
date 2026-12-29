import { apiRequest } from "./api";

export interface UrlItem {
  id: string;
  userId?: string;
  originalUrl: string;
  shortCode: string;
  createdAt: string;
  updatedAt?: string;
}

export interface UrlWithClicks extends UrlItem {
  _count?: {
    clicks: number;
  };
}

export interface CreateUrlPayload {
  originalUrl: string;
}

export interface UpdateUrlPayload {
  originalUrl: string;
}

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface PaginatedUrlsData {
  urls: UrlItem[];
  pagination: PaginationMeta;
}

export interface GetUrlsPaginatedParams {
  page?: number;
  limit?: number;
}

export interface DeleteUrlResponseData {
  id: string;
  originalUrl: string;
  shortCode: string;
}

export const SHORT_URL_BASE = (
  process.env.NEXT_PUBLIC_SHORT_URL_BASE ||
  process.env.NEXT_PUBLIC_API_URL ||
  "https://linkfork.onrender.com"
).replace(/\/+$/, "");

export function formatShortUrl(shortCode: string): string {
  const base = SHORT_URL_BASE.replace(/\/+$/, "");
  return `${base}/${shortCode}`;
}

export function createClicksMap(clicksData?: UrlWithClicks[]): Map<string, number> {
  const map = new Map<string, number>();
  if (Array.isArray(clicksData)) {
    for (const item of clicksData) {
      if (item.id && item._count) {
        map.set(item.id, item._count.clicks || 0);
      }
    }
  }
  return map;
}

export const urlsApi = {
  getUrls: async (): Promise<UrlItem[]> => {
    const response = await apiRequest<ApiResponse<UrlItem[]>>("/urls", {
      method: "GET",
    });
    return response.data;
  },

  getUrlsPaginated: async (
    params: GetUrlsPaginatedParams = {}
  ): Promise<PaginatedUrlsData> => {
    const page = params.page ?? 1;
    const limit = params.limit ?? 10;
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    const response = await apiRequest<ApiResponse<PaginatedUrlsData>>(
      `/urls/paginated?${query.toString()}`,
      {
        method: "GET",
      }
    );
    return response.data;
  },

  getUrlById: async (id: string): Promise<UrlItem> => {
    const response = await apiRequest<ApiResponse<UrlItem>>(`/urls/${id}`, {
      method: "GET",
    });
    return response.data;
  },

  createUrl: async (payload: CreateUrlPayload): Promise<UrlItem> => {
    const response = await apiRequest<ApiResponse<UrlItem>>("/urls/createUrl", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return response.data;
  },

  updateUrl: async (id: string, payload: UpdateUrlPayload): Promise<UrlItem> => {
    const response = await apiRequest<ApiResponse<UrlItem>>(`/urls/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    return response.data;
  },

  deleteUrl: async (id: string): Promise<DeleteUrlResponseData> => {
    const response = await apiRequest<ApiResponse<DeleteUrlResponseData>>(`/urls/${id}`, {
      method: "DELETE",
    });
    return response.data;
  },

  getClicksByUrlId: async (urlId: string = "all"): Promise<UrlWithClicks[]> => {
    const endpoint = urlId && urlId !== "all" ? `/clicks/${urlId}` : "/clicks";
    const response = await apiRequest<ApiResponse<UrlWithClicks[]>>(endpoint, {
      method: "GET",
    });
    return response.data;
  },
};

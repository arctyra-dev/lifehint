import type { ApiResponse } from "@/contracts";
export class RequestError extends Error { constructor(message: string, public code: string, public status: number) { super(message); this.name = "RequestError"; } }
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const isForm = init?.body instanceof FormData;
  const response = await fetch(`/api/${path.replace(/^\//, "")}`, { ...init, cache: "no-store", headers: { ...(!isForm && init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers } });
  const result = await response.json() as ApiResponse<T>;
  if (!response.ok || result.error) throw new RequestError(result.error?.message ?? "Forespørselen kunne ikke fullføres.", result.error?.code ?? "request_failed", response.status);
  return result.data as T;
}

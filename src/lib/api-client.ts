import type { ApiResponse } from "@/contracts";
export class RequestError extends Error { constructor(message: string, public code: string, public status: number) { super(message); this.name = "RequestError"; } }
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const isForm = init?.body instanceof FormData;
  const isRead = !init?.method || ["GET", "HEAD"].includes(init.method.toUpperCase());
  const deadline = isRead ? new AbortController() : null;
  const timeout = deadline ? setTimeout(() => deadline.abort(new RequestError("Det tok for lang tid å hente opplysningene. Prøv igjen.", "READ_TIMEOUT", 408)), 30000) : null;
  const signal = deadline ? (init?.signal ? AbortSignal.any([init.signal, deadline.signal]) : deadline.signal) : init?.signal;
  try {
  const response = await fetch(`/api/${path.replace(/^\//, "")}`, { ...init, signal, cache: "no-store", headers: { ...(!isForm && init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers } });
  const result = await response.json() as ApiResponse<T>;
  if (!response.ok || result.error) throw new RequestError(result.error?.message ?? "Forespørselen kunne ikke fullføres.", result.error?.code ?? "request_failed", response.status);
  return result.data as T;
  } catch (error) {
    if (deadline?.signal.aborted && !init?.signal?.aborted) throw deadline.signal.reason;
    throw error;
  } finally { if (timeout !== null) clearTimeout(timeout); }
}

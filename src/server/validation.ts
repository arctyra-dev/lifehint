import { z } from "zod";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export const uuid = z.string().uuid();
export function assertCalendarDate(date: string) {
  const parsed=new Date(`${date}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new HttpError(400, "INVALID_DATE", "Ugyldig dato.");
}
export function assertLocalDate(date: string, timeZone: string, now = new Date()) {
  assertCalendarDate(date);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (date > today) throw new HttpError(400, "FUTURE_DATE", "En fullført dag eller natt kan ikke ligge frem i tid.");
}
export function assertTimeZone(timeZone: string) {
  try { new Intl.DateTimeFormat("nb-NO", { timeZone }).format(); } catch { throw new HttpError(400, "INVALID_TIME_ZONE", "Ugyldig tidssone."); }
}
export function assertSameOrigin(request: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) throw new HttpError(403, "ORIGIN_REJECTED", "Forespørselen ble avvist.");
}

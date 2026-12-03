"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";

/** Sensitive response data stays in memory and is never written to browser storage. */
export function useResource<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path: null });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const sequence = useRef(0);
  useEffect(() => {
    const current = ++sequence.current;
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal }).then(
      (data) => { if (sequence.current === current) setState({ path, data }); },
      (error: unknown) => { if (!controller.signal.aborted && sequence.current === current) setState({ path, error: error instanceof Error ? error.message : "Kunne ikke hente data." }); },
    );
    return () => controller.abort();
  }, [path, version]);
  return { data: state.path === path ? state.data : undefined, error: state.path === path ? state.error : undefined, loading: !!path && (state.path !== path || (!state.data && !state.error)), reload };
}

export function localDate(timeZone = "Europe/Oslo", date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
export function shiftDate(date: string, amount: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}
export function isValidLocalDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}
export function calendarDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function formatDate(date: string, long = true) {
  return new Intl.DateTimeFormat("nb-NO", { weekday: long ? "long" : undefined, day: "numeric", month: "long", year: long ? "numeric" : undefined, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

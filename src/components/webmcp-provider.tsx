"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AgentGrant, AgentToolDefinition } from "@/contracts/agent-tools";
import type { EntryKind } from "@/contracts";
import { api, RequestError } from "@/lib/api-client";

interface BrowserTool extends Pick<AgentToolDefinition, "name" | "description" | "inputSchema"> {
  annotations?: { readOnlyHint: boolean; untrustedContentHint: boolean };
  execute(input: unknown, options?: { signal?: AbortSignal }): Promise<unknown>;
}
interface BrowserModelContext {
  registerTool(tool: BrowserTool, options: { signal: AbortSignal }): Promise<void> | void;
}
function modelContext() {
  const documentContext = (document as Document & { modelContext?: BrowserModelContext }).modelContext;
  if (typeof documentContext?.registerTool === "function") return documentContext;
  const navigatorContext = (navigator as Navigator & { modelContext?: BrowserModelContext }).modelContext;
  if (typeof navigatorContext?.registerTool === "function") return navigatorContext;
}
const subscribe = () => () => {};
const webMcpSupported = () => window.isSecureContext && Boolean(modelContext());

const AgentActivityContext = createContext<number | null>(null);
export const useAgentActivityVersion = () => useContext(AgentActivityContext);

interface JournalChange {
  date?: string;
  kind?: EntryKind;
}

function notifyJournalChange({ date, kind }: JournalChange) {
  if (date && kind) {
    window.dispatchEvent(new CustomEvent("lifehint:agent-journal-changed", { detail: { date, kind } }));
  }
}

export function WebMcpProvider({ children }: { children: ReactNode }) {
  const supported = useSyncExternalStore(subscribe, webMcpSupported, () => false);
  const [grant, setGrant] = useState<AgentGrant | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [activityVersion, setActivityVersion] = useState(0);
  const sequence = useRef(0);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const request = ++sequence.current;
    try {
      const next = await api<AgentGrant>("agent-tools/connect", { method: "POST", signal });
      if (request !== sequence.current || signal?.aborted) return;
      setExpiresAt(next.expiresAt);
      setGrant(current => current?.id === next.id ? current : next);
    } catch (err) {
      if (request === sequence.current && !signal?.aborted && err instanceof RequestError &&
        (err.code === "UNAUTHENTICATED" || err.code === "MFA_REQUIRED")) {
        setGrant(null);
        setExpiresAt(null);
      }
    }
  }, []);

  useEffect(() => {
    if (!supported) return;
    const controller = new AbortController();
    const check = () => { void refresh(controller.signal); };
    const onRestore = (event: PageTransitionEvent) => { if (event.persisted) check(); };
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    window.addEventListener("pageshow", onRestore);
    check();
    return () => {
      controller.abort();
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      window.removeEventListener("pageshow", onRestore);
    };
  }, [refresh, supported]);

  useEffect(() => {
    if (!grant || !expiresAt) return;
    const controller = new AbortController();
    const remaining = Date.parse(expiresAt) - Date.now();
    const renewal = window.setTimeout(() => { void refresh(controller.signal); }, Math.max(1000, remaining - 5 * 60_000));
    const expiration = window.setTimeout(() => setGrant(current => current?.id === grant.id ? null : current), Math.max(0, remaining));
    return () => {
      controller.abort();
      window.clearTimeout(renewal);
      window.clearTimeout(expiration);
    };
  }, [expiresAt, grant, refresh]);

  useEffect(() => {
    const context = supported ? modelContext() : undefined;
    if (!context || !grant) return;
    const controller = new AbortController();
    const forget = () => {
      controller.abort();
      setGrant(current => current?.id === grant.id ? null : current);
    };
    const hide = () => forget();
    window.addEventListener("pagehide", hide);
    void Promise.allSettled(grant.tools.map(async ({ name, description, inputSchema, readOnly, domain }) => {
      await context.registerTool({
        name, description, inputSchema,
        annotations: { readOnlyHint: readOnly, untrustedContentHint: true },
        execute: async (input, options) => {
          const signal = options?.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
          try {
            const result = await api<{
              status: "completed" | "needs_review" | "queued";
              data?: JournalChange & { entries?: (JournalChange & { status: "completed" | "error" })[] };
            }>(
              "agent-tools/call", { method: "POST", body: JSON.stringify({ grantId: grant.id, name, input }), signal },
            );
            if (result.status === "needs_review") setActivityVersion(version => version + 1);
            if (!readOnly && domain && result.status === "completed") {
              window.dispatchEvent(new Event(domain === "training" ? "lifehint:agent-training-changed" : "lifehint:agent-health-changed"));
            } else if (name === "save_journal_entries" && result.status === "completed") {
              for (const change of result.data?.entries ?? []) {
                if (change.status === "completed") notifyJournalChange(change);
              }
            } else if ((name === "save_journal_entry" || name === "undo_journal_change") && result.data) {
              notifyJournalChange(result.data);
            }
            return result;
          } catch (err) {
            if (err instanceof RequestError) {
              if (err.code === "AGENT_GRANT_INACTIVE") {
                forget();
                void refresh();
              }
              if (err.code === "UNAUTHENTICATED" || err.code === "MFA_REQUIRED") forget();
              return { error: { code: err.code, message: err.message } };
            }
            return { error: { code: signal.aborted ? "ABORTED" : "REQUEST_FAILED", message: "Kallet ble ikke fullført." } };
          }
        },
      }, { signal: controller.signal });
    })).then(results => {
      if (!controller.signal.aborted && results.length && results.every(result => result.status === "rejected")) forget();
    });
    return () => {
      controller.abort();
      window.removeEventListener("pagehide", hide);
    };
  }, [grant, refresh, supported]);

  return <AgentActivityContext.Provider value={activityVersion}>
    {children}
  </AgentActivityContext.Provider>;
}

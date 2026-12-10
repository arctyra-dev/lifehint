"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PwaRegistration } from "@/components/pwa-registration";
import { useResource } from "@/hooks/use-resource";
import type { SessionView } from "@/contracts";

const SessionContext = createContext<{ session?: SessionView; loading: boolean; error?: string; refresh: () => void }>({ loading: true, refresh: () => {} });
export const useSession = () => useContext(SessionContext);

export function SessionProvider({ children, initialSession }: { children: ReactNode; initialSession?: SessionView }) {
  const [refreshRequested, setRefreshRequested] = useState(false);
  const { data, loading, error, reload } = useResource<SessionView>(initialSession && !refreshRequested ? null : "session");
  const refresh = useCallback(() => {
    setRefreshRequested(true);
    reload();
  }, [reload]);

  return <SessionContext.Provider value={{ session: data ?? initialSession, loading: !initialSession && loading, error, refresh }}>
    {children}
  </SessionContext.Provider>;
}

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    const keyboard = () => { document.documentElement.dataset.keyboard = "true"; };
    const pointer = () => {
      // Keep the motion mode of an open overlay until it closes. Removing the
      // keyboard rule during pointerdown can restart its entrance animation and
      // move the clicked control away before pointerup (notably mobile drawers).
      const openOverlay = document.querySelector([
        'dialog-content', 'sheet-content', 'select-content', 'popover-content',
        'dropdown-menu-content', 'context-menu-content', 'alert-dialog-content',
      ].map(slot => `[data-slot="${slot}"][data-state="open"]`).join(','));
      if (!openOverlay) delete document.documentElement.dataset.keyboard;
    };
    document.addEventListener("keydown", keyboard, true);
    document.addEventListener("pointerdown", pointer, true);
    return () => { document.removeEventListener("keydown", keyboard, true); document.removeEventListener("pointerdown", pointer, true); };
  }, []);
  return <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange><TooltipProvider><PwaRegistration/>{children}<Toaster richColors /></TooltipProvider></ThemeProvider>;
}

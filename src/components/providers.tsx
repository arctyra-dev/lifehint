"use client";

import { createContext, useContext, type ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PwaRegistration } from "@/components/pwa-registration";
import { useResource } from "@/hooks/use-resource";
import type { SessionView } from "@/contracts";

const SessionContext = createContext<{ session?: SessionView; loading: boolean; error?: string; refresh: () => void }>({ loading: true, refresh: () => {} });
export const useSession = () => useContext(SessionContext);
export function Providers({ children }: { children: ReactNode }) {
  const resource = useResource<SessionView>("session");
  return <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange><TooltipProvider><SessionContext.Provider value={{ session: resource.data, loading: resource.loading, error: resource.error, refresh: resource.reload }}><PwaRegistration/>{children}<Toaster richColors /></SessionContext.Provider></TooltipProvider></ThemeProvider>;
}

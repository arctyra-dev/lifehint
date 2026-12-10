import { AppShell } from "@/components/app-shell";
import type { SessionView } from "@/contracts";
import { isLocalSupabase } from "@/lib/auth-environment";
import { getAuthenticatedSession, sessionView } from "@/server/auth";
import { HttpError } from "@/server/validation";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export default async function PrivateLayout({ children }: { children: React.ReactNode }) {
  let initialSession: SessionView | undefined;
  if (!isLocalSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    try {
      const session = await getAuthenticatedSession({ allowMfaPending: true, readOnly: true });
      if (!session || (session.profile.mfaEnabled && session.claims.aal !== "aal2")) redirect("/login");
      const hostname = (await headers()).get("host")?.replace(/:\d+$/, "");
      // Keep the client fetch as a fallback if only the session view fails to load.
      initialSession = await sessionView(session, hostname).catch(() => undefined);
    } catch (error) {
      if (error instanceof HttpError && error.code === "NOT_ALLOWED") redirect("/login");
      throw error;
    }
  }
  return <AppShell initialSession={initialSession}>{children}</AppShell>;
}

import { AppShell } from "@/components/app-shell";
import { isLocalSupabase } from "@/lib/auth-environment";
import { getAuthenticatedSession } from "@/server/auth";
import { HttpError } from "@/server/validation";
import { redirect } from "next/navigation";

export default async function PrivateLayout({ children }: { children: React.ReactNode }) {
  if (!isLocalSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    try {
      const session = await getAuthenticatedSession({ allowMfaPending: true, readOnly: true });
      if (!session || (session.profile.mfaEnabled && session.claims.aal !== "aal2")) redirect("/login");
    } catch (error) {
      if (error instanceof HttpError && error.code === "NOT_ALLOWED") redirect("/login");
      throw error;
    }
  }
  return <AppShell>{children}</AppShell>;
}

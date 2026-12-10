import type { ReactNode } from "react";
import { SessionProvider } from "@/components/providers";

export default function LoginLayout({ children }: { children: ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}

import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = { title: { default: "LifeHint", template: "%s · LifeHint" }, description: "Din private oversikt over søvn, energi og hverdagen.", applicationName: "LifeHint", manifest: "/manifest.webmanifest", appleWebApp: { capable: true, title: "LifeHint", statusBarStyle: "default" }, robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#266e6a" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="nb" suppressHydrationWarning><body><Providers>{children}</Providers></body></html>; }

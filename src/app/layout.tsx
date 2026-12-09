import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
const atkinson = localFont({ src: "../../public/fonts/AtkinsonHyperlegibleNext.ttf", variable: "--font-atkinson", display: "swap", weight: "200 800" });
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = { title: { default: "LifeHint", template: "%s · LifeHint" }, description: "Din private oversikt over søvn, energi og hverdagen.", applicationName: "LifeHint", manifest: "/manifest.webmanifest", icons: { icon: { url: "/icons/lifehint-fold.svg", type: "image/svg+xml", sizes: "any" }, apple: { url: "/icons/lifehint-fold-192.png", type: "image/png", sizes: "192x192" } }, appleWebApp: { capable: true, title: "LifeHint", statusBarStyle: "default" }, robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content", themeColor: "#6C3B83" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="nb" data-scroll-behavior="smooth" suppressHydrationWarning><body className={atkinson.variable}><Providers>{children}</Providers></body></html>; }

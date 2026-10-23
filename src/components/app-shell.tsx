"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Activity, CalendarDays, ChartNoAxesCombined, House, Plus, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { useSession } from "@/components/providers";
import { ErrorState, Loading } from "@/components/common";
import { cn } from "@/lib/utils";

const navigation = [{ href: "/today", label: "I dag", icon: House }, { href: "/history", label: "Historikk", icon: CalendarDays }, { href: "/insights", label: "Innsikt", icon: ChartNoAxesCombined }, { href: "/me", label: "Meg", icon: UserRound }];
export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname(); const router = useRouter(); const { session, loading, error, refresh } = useSession();
  useEffect(() => { if (!loading && !error && (!session?.user || session.mfa?.required)) router.replace("/login"); }, [loading, error, session, router]);
  if (loading) return <main className="auth-loading"><Loading/></main>;
  if (error) return <main className="auth-loading"><ErrorState message={error} retry={refresh}/></main>;
  if (!session?.user || session.mfa?.required) return <main className="auth-loading"><Loading/></main>;
  return <div className="app-shell"><a href="#main" className="skip-link">Hopp til innhold</a><aside className="sidebar"><Link href="/today" className="brand"><span className="brand-mark"><Activity aria-hidden="true"/></span>LifeHint</Link><nav aria-label="Hovedmeny" className="desktop-nav">{navigation.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={cn("nav-link", path === href && "nav-active")}><Icon aria-hidden="true"/>{label}</Link>)}</nav><Button asChild><Link href="/register"><Plus data-icon="inline-start"/>Registrer</Link></Button><div className="sidebar-profile"><Avatar><AvatarFallback>{(session.profile?.displayName || "LH").slice(0, 2).toUpperCase()}</AvatarFallback></Avatar><div><strong>{session.profile?.displayName || "Din oversikt"}</strong><p>Privat helsejournal</p></div></div></aside><div className="workspace"><header className="mobile-header"><Link href="/today" className="brand"><span className="brand-mark"><Activity aria-hidden="true"/></span>LifeHint</Link><Button asChild size="sm"><Link href="/register"><Plus data-icon="inline-start"/>Registrer</Link></Button></header>{session.profile?.isDemo && <div className="demo-banner"><Badge variant="secondary">Demo</Badge>Du ser isolerte, syntetiske eksempeldata.</div>}<main id="main" className="main-content">{children}</main></div><nav className="mobile-nav" aria-label="Mobilmeny">{navigation.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={cn(path === href && "nav-active")}><Icon aria-hidden="true"/><span>{label}</span></Link>)}</nav></div>;
}

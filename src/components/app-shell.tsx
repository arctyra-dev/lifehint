"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";
import { CalendarDays, ChartNoAxesCombined, House, HeartPulse, Dumbbell, Settings, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { SessionProvider, useSession } from "@/components/providers";
import type { SessionView } from "@/contracts";
import { ErrorState, Loading } from "@/components/common";
import { NavigationGuard } from "@/components/navigation-guard";
import { HealthSubnavigation } from "@/components/health-subnavigation";
import { SettingsSubnavigation } from "@/components/settings-subnavigation";
import {TrainingSubnavigation,TrainingMobileMenu} from "@/components/training-subnavigation";
import {useResource} from "@/hooks/use-resource";
import type {WorkoutProgram,WorkoutTemplateSummary} from "@/domain/workouts";
import { cn } from "@/lib/utils";
import { WebMcpProvider } from "@/components/webmcp-provider";
import { BrandLogo } from "@/components/brand-logo";

const navigation = [{ href: "/today", label: "I dag", icon: House }, { href: "/history", label: "Dagbok", icon: CalendarDays }, { href: "/insights", label: "Innsikt", icon: ChartNoAxesCombined }, { href: "/training", label: "Trening", icon: Dumbbell }, { href: "/health", label: "Helse", icon: HeartPulse }];
function NavigationPending({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return pending ? <span role="status" className="absolute right-1 top-1"><LoaderCircle aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none"/><span className="sr-only">Åpner {label} …</span></span> : null;
}
export function AppShell({ children, initialSession }: { children: ReactNode; initialSession?: SessionView }) {
  return <SessionProvider key={initialSession?.user?.id} initialSession={initialSession}>
    <NavigationGuard/>
    <AuthenticatedShell>{children}</AuthenticatedShell>
  </SessionProvider>;
}
function AuthenticatedShell({ children }: { children: ReactNode }) {
  const path = usePathname(); const { session, loading, error, refresh } = useSession();
  const trainingEnabled=(path==='/training'||path.startsWith('/training/'))&&!!session?.user&&!session.mfa?.required;
  const trainingPrograms=useResource<{programs:WorkoutProgram[]}>(trainingEnabled?'workout-programs':null);
  const trainingTemplates=useResource<{templates:WorkoutTemplateSummary[]}>(trainingEnabled?'workout-templates':null);
  const reloadPrograms=trainingPrograms.reload,reloadTemplates=trainingTemplates.reload;
  useEffect(()=>{
    if(!trainingEnabled)return;
    const refreshTraining=()=>{reloadPrograms();reloadTemplates();};
    refreshTraining();window.addEventListener('lifehint:training-changed',refreshTraining);
    window.addEventListener('lifehint:agent-training-changed',refreshTraining);
    return ()=>{window.removeEventListener('lifehint:training-changed',refreshTraining);window.removeEventListener('lifehint:agent-training-changed',refreshTraining);};
  },[path,trainingEnabled,reloadPrograms,reloadTemplates]);
  const trainingMenu={path,programs:trainingPrograms.data?.programs??[],templates:trainingTemplates.data?.templates??[],loading:trainingPrograms.loading||trainingTemplates.loading,error:trainingPrograms.error??trainingTemplates.error,retry:()=>{reloadPrograms();reloadTemplates();}};
  useEffect(() => {
    // Discard the private layout and its server-provided data on session loss.
    if (!loading && !error && (!session?.user || session.mfa?.required)) window.location.replace("/login");
  }, [loading, error, session]);
  if (loading) return <main className="auth-loading"><Loading/></main>;
  if (error) return <main className="auth-loading"><ErrorState message={error} retry={refresh}/></main>;
  if (!session?.user || session.mfa?.required) return <main className="auth-loading"><Loading/></main>;
  const settingsActive = path === "/settings";
  const isCurrent = (href: string) => path === href || path.startsWith(`${href}/`);
  const shell = <div className="app-shell">
    <a href="#main" className="skip-link">Hopp til innhold</a>
    <aside className="sidebar">
      <Link href="/today" className="brand"><BrandLogo/></Link>
      <nav aria-label="Hovedmeny" className="desktop-nav">
        {navigation.map(({ href, label, icon: Icon }) => <div key={href}>
          <Link href={href} aria-current={isCurrent(href) ? "page" : undefined} className={cn("nav-link relative", isCurrent(href) && "nav-active")}><Icon aria-hidden="true"/>{label}<NavigationPending label={label}/></Link>
          {href === "/training" && trainingEnabled && <TrainingSubnavigation {...trainingMenu}/>}
          {href === "/health" && isCurrent(href) && <Suspense fallback={null}><HealthSubnavigation/></Suspense>}
        </div>)}
        <div className="mt-5">
          <Link href="/settings" className={cn("nav-link relative", settingsActive && "nav-active")} aria-current={settingsActive ? "page" : undefined}><Settings aria-hidden="true"/>Innstillinger<NavigationPending label="Innstillinger"/></Link>
          {settingsActive && <SettingsSubnavigation/>}
        </div>
      </nav>
      <div className="sidebar-profile">
        <Avatar aria-hidden="true"><AvatarFallback>{(session.profile?.displayName || "LH").slice(0, 2).toUpperCase()}</AvatarFallback></Avatar>
        <strong>{session.profile?.displayName || "Din profil"}</strong>
      </div>
    </aside>
    <div className="workspace">
      <header className="mobile-header">
        <Link href="/today" className="brand"><BrandLogo/></Link>
        <div className="wrap">
          {trainingEnabled && <TrainingMobileMenu {...trainingMenu}/>}
          <Button asChild variant="ghost" size="icon" className="size-11" aria-label="Innstillinger">
            <Link href="/settings" aria-current={settingsActive ? "page" : undefined} className={cn("relative text-muted-foreground", settingsActive && "nav-active")}><Settings aria-hidden="true"/><NavigationPending label="Innstillinger"/></Link>
          </Button>
        </div>
      </header>
      {session.profile?.isDemo && <div className="demo-banner"><Badge variant="secondary">Demo</Badge>Du ser fiktive eksempeldata.</div>}
      <main id="main" className="main-content" data-page={path} tabIndex={-1}>{children}</main>
    </div>
    <nav className="mobile-nav" aria-label="Mobilmeny">
      {navigation.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={isCurrent(href) ? "page" : undefined} className={cn("relative", isCurrent(href) && "nav-active")}><Icon aria-hidden="true"/><span>{label}</span><NavigationPending label={label}/></Link>)}
    </nav>
  </div>;
  return session.capabilities.webmcp ? <WebMcpProvider key={session.user.id}>{shell}</WebMcpProvider> : shell;
}

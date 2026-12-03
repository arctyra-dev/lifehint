"use client";
import { Suspense, useEffect, useRef } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useRouter, useSearchParams } from "next/navigation";
import { ProfileRecords } from "@/components/profile-records";
import { HealthEvents } from "@/components/health-events";
import { ErrorState, Loading, PageHeading } from "@/components/common";
import { useResource } from "@/hooks/use-resource";
import type { ProfileView } from "@/contracts";
import { getHealthSection, healthSectionHref } from "@/lib/health-navigation";
import { confirmDiscardDrafts } from "@/components/navigation-guard";

export default function Health() {
  return <Suspense fallback={<Loading/>}><HealthContent/></Suspense>;
}

function HealthContent() {
  const params = useSearchParams();
  const router = useRouter();
  const section = getHealthSection(params.get("section"));
  const resource = useResource<ProfileView>("profile");
  const lastFocused = useRef<string | null>(null);
  useEffect(() => {
    if (!params.has("section") || !resource.data || lastFocused.current === section.id) return;
    // Radix Presence mounts the newly selected tab panel after this commit.
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(`health-${section.id}`);
      if (!target) return;
      lastFocused.current = section.id;
      // Preserve tab focus for arrow-key navigation; links focus the heading.
      if (document.activeElement?.getAttribute("role") !== "tab") {
        const heading = target.querySelector<HTMLElement>("h2,h3");
        heading?.focus({ preventScroll: true });
        target.scrollIntoView({ block: "start" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [params, section.id, resource.data]);
  function selectSection(id: string) {
    if (id === section.id || !confirmDiscardDrafts()) return;
    router.push(healthSectionHref(id), { scroll: false });
  }
  return <><PageHeading title="Helseprofil" description="Tilstander, medisiner, prøvesvar, mål og preferanser samlet på ett sted." action={<Button asChild variant="outline"><Link href="/health/training">Treningsøkter</Link></Button>}/><div className="health-content">{resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>} {resource.data && <ProfileRecords profile={resource.data} onSaved={resource.reload} section={section.id} onSectionChange={selectSection}/>}<section id="health-events" className="health-section" aria-label="Sykdom, skade og hendelser"><HealthEvents/></section></div></>;
}

"use client";
import { Suspense, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ProfileRecords } from "@/components/profile-records";
import { HealthEvents } from "@/components/health-events";
import { HealthAgentProposals } from "@/components/health-agent-proposals";
import { ErrorState, Loading, PageHeading } from "@/components/common";
import { useResource } from "@/hooks/use-resource";
import type { ProfileView } from "@/contracts";
import { canonicalHealthHref, getHealthSection, healthSectionAnchor, healthSectionHref } from "@/lib/health-navigation";
import { confirmDiscardDrafts } from "@/components/navigation-guard";
import { revealSection } from "@/components/section-disclosure";

export default function Health() {
  return <Suspense fallback={<Loading/>}><HealthContent/></Suspense>;
}

function HealthContent() {
  const params = useSearchParams();
  const router = useRouter();
  const section = getHealthSection(params.get("section"));
  const resource = useResource<ProfileView>("profile");
  const { reload } = resource;
  useEffect(() => {
    window.addEventListener("lifehint:agent-health-changed", reload);
    return () => window.removeEventListener("lifehint:agent-health-changed", reload);
  }, [reload]);
  const lastFocused = useRef<string | null>(null);
  useEffect(() => {
    const canonical = canonicalHealthHref(new URL(window.location.href));
    if (canonical) window.history.replaceState(null, "", canonical);
  }, [params]);
  useEffect(() => {
    if (!params.has("section") || !resource.data || lastFocused.current === section.id) return;
    // Radix Presence mounts the newly selected tab panel after this commit.
    let active=true;
    const frame = requestAnimationFrame(async () => {
      const anchor = window.location.hash.slice(1);
      const sectionTarget = document.getElementById(healthSectionAnchor(section.id));
      const anchorTarget = anchor ? document.getElementById(anchor) : null;
      const target = anchorTarget && sectionTarget?.contains(anchorTarget) ? anchorTarget : sectionTarget;
      if (!target) return;
      lastFocused.current = section.id;
      await revealSection(target);
      if(!active||!target.isConnected)return;
      // Preserve tab focus for arrow-key navigation; links focus the heading.
      if (document.activeElement?.getAttribute("role") !== "tab") {
        const heading = target.matches("h2,h3,h4") ? target : target.querySelector<HTMLElement>("h2,h3,h4");
        heading?.focus({ preventScroll: true });
        target.scrollIntoView({ block: "start" });
      }
    });
    return () => {active=false;cancelAnimationFrame(frame);};
  }, [params, section.id, resource.data]);
  function selectSection(id: string) {
    if (id === section.id || !confirmDiscardDrafts()) return;
    router.push(healthSectionHref(id), { scroll: false });
  }
  return <><PageHeading title="Helseprofil" description="Tilstander, hendelser, medisiner, prøvesvar, mål og preferanser samlet på ett sted."/><HealthAgentProposals onSaved={() => window.dispatchEvent(new Event("lifehint:agent-health-changed"))}/><div className="health-content">{resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>} {resource.data && <ProfileRecords profile={resource.data} onSaved={resource.reload} section={section.id} onSectionChange={selectSection} events={<HealthEvents/>}/>}</div></>;
}

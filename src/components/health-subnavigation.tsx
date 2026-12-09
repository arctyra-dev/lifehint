"use client";

import Link from "next/link";
import { useSearchParams,usePathname } from "next/navigation";
import { getHealthSection, healthSectionAnchor, healthSectionHref, healthSections } from "@/lib/health-navigation";
import { revealSection } from "@/components/section-disclosure";

/** Nested link list following shadcn's SidebarMenuSub composition. */
export function HealthSubnavigation() {
  const params = useSearchParams();
  const path=usePathname();
  const selected = getHealthSection(params.get("section"));
  return <ul className="health-subnav" data-slot="sidebar-menu-sub" aria-label="Helseprofilens seksjoner">
    {healthSections.map(section => <li key={section.id} data-slot="sidebar-menu-sub-item">
      <Link href={healthSectionHref(section.id)} scroll={false} data-slot="sidebar-menu-sub-button" aria-current={path==='/health'&&selected.tab === section.tab ? "location" : undefined} onClick={event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || selected.id !== section.id) return;
        // Re-selecting the current destination still works as a shortcut.
        const target = document.getElementById(healthSectionAnchor(section.id));
        void revealSection(target).then(()=>{
          if(!target?.isConnected)return;
          target.querySelector<HTMLElement>("h2,h3")?.focus({ preventScroll: true });
          target.scrollIntoView({ block: "start" });
        });
        if (params.get("section") === section.id && !window.location.hash) event.preventDefault();
      }}>{section.label}</Link>
    </li>)}
  </ul>;
}

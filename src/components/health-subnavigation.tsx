"use client";

import Link from "next/link";
import { useSearchParams,usePathname } from "next/navigation";
import { getHealthSection, healthSectionHref, healthSections } from "@/lib/health-navigation";

/** Nested link list following shadcn's SidebarMenuSub composition. */
export function HealthSubnavigation() {
  const params = useSearchParams();
  const path=usePathname();
  const selected = getHealthSection(params.get("section"));
  return <ul className="health-subnav" data-slot="sidebar-menu-sub" aria-label="Helseprofilens seksjoner">
    {healthSections.map(section => <li key={section.id} data-slot="sidebar-menu-sub-item">
      <Link href={healthSectionHref(section.id)} scroll={false} data-slot="sidebar-menu-sub-button" aria-current={path==='/health'&&selected.id === section.id ? "location" : undefined} onClick={event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || selected.id !== section.id) return;
        // Re-selecting the current destination still works as a shortcut.
        const target = document.getElementById(`health-${section.id}`);
        target?.querySelector<HTMLElement>("h2,h3")?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: "start" });
        if (params.get("section") === section.id) event.preventDefault();
      }}>{section.label}</Link>
    </li>)}
  </ul>;
}

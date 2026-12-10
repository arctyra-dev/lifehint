"use client";

import { useSyncExternalStore, type MouseEvent } from "react";
import { revealSection } from "@/components/section-disclosure";
import { settingsSections } from "@/lib/settings-navigation";

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

function openSection(event: MouseEvent<HTMLAnchorElement>, id: string) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = document.getElementById(id);
  void revealSection(target).then(() => {
    if (!target?.isConnected) return;
    target.querySelector("h2")?.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  });
}

export function SettingsSubnavigation() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");

  return <ul className="sidebar-subnav" aria-label="Innstillingsseksjoner">
    {Object.values(settingsSections).map(({ id, title }) => <li key={id}>
      <a href={`#${id}`} aria-current={hash === `#${id}` ? "location" : undefined} onClick={(event) => openSection(event, id)}>
        {title}
      </a>
    </li>)}
  </ul>;
}

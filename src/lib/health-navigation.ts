type HealthSection = {
  id: string;
  label: string;
  title: string;
  actionKind: "condition" | "regimen" | "lab" | "goal" | "preference";
  subtype?: "medication" | "supplement" | "food" | "training";
};

export const healthTabs: { code: string; label: string; sections: HealthSection[] }[] = [
  { code: "conditions", label: "Tilstander", sections: [{ id: "conditions", label: "Tilstander", title: "Tilstander, allergier og begrensninger", actionKind: "condition" }] },
  { code: "events", label: "Hendelser", sections: [] },
  { code: "regimens", label: "Medisiner og tilskudd", sections: [
    { id: "medications", label: "Medisiner", title: "Medisiner", actionKind: "regimen", subtype: "medication" },
    { id: "supplements", label: "Kosttilskudd", title: "Kosttilskudd", actionKind: "regimen", subtype: "supplement" },
  ] },
  { code: "labResults", label: "Prøvesvar", sections: [{ id: "labs", label: "Prøvesvar", title: "Prøvesvar og undersøkelser", actionKind: "lab" }] },
  { code: "goals", label: "Mål", sections: [{ id: "goals", label: "Mål", title: "Mål", actionKind: "goal" }] },
  { code: "preferences", label: "Preferanser", sections: [
    { id: "food", label: "Matpreferanser", title: "Matpreferanser", actionKind: "preference", subtype: "food" },
    { id: "training", label: "Treningspreferanser", title: "Treningspreferanser", actionKind: "preference", subtype: "training" },
  ] },
];

export const healthSections = [
  ...healthTabs.map(tab => ({id:tab.code === "preferences" ? "preferences" : tab.sections[0]?.id ?? tab.code,label:tab.label,tab:tab.code})),
];

export function getHealthSection(id: string | null | undefined) {
  // A tab URL takes priority over an identically named subsection.
  const mainSection = healthSections.find(section => section.id === id);
  if (mainSection) return mainSection;
  for(const tab of healthTabs){const subsection=tab.sections.find(section=>section.id===id);if(subsection)return {id:subsection.id,label:subsection.label,tab:tab.code};}
  return healthSections[0];
}

export function healthSectionAnchor(id: string) {
  return id === "medications" ? "health-regimens" : `health-${id}`;
}

export function healthSectionHref(id: string) {
  return `/health?section=${encodeURIComponent(id)}`;
}

export function canonicalHealthHref(url: URL) {
  const section = url.searchParams.get("section");
  if (section !== "food" && section !== "training") return null;
  const canonical = new URL(url);
  canonical.searchParams.set("section", "preferences");
  if (!canonical.hash) canonical.hash = `health-${section}`;
  return canonical.pathname + canonical.search + canonical.hash;
}

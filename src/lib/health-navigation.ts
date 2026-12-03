type HealthSection = {
  id: string;
  label: string;
  title: string;
  actionKind: "condition" | "regimen" | "lab" | "goal" | "preference";
  subtype?: "medication" | "supplement" | "food" | "training";
};

export const healthTabs: { code: string; label: string; sections: HealthSection[] }[] = [
  { code: "conditions", label: "Tilstander", sections: [{ id: "conditions", label: "Tilstander", title: "Tilstander, allergier og begrensninger", actionKind: "condition" }] },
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
  ...healthTabs.flatMap(tab => tab.sections.map(section => ({ id: section.id, label: section.label, tab: tab.code }))),
  { id: "events", label: "Hendelser", tab: "conditions" },
];

export function getHealthSection(id: string | null | undefined) {
  return healthSections.find(section => section.id === id) ?? healthSections[0];
}

export function healthSectionHref(id: string) {
  return `/health?section=${encodeURIComponent(id)}`;
}

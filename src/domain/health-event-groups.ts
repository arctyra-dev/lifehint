import type { HealthEvent } from "@/contracts";

/** Calendar dates belong to the event; today must use the profile's timezone. */
export function groupHealthEvents(events: readonly HealthEvent[], today: string) {
  const sorted = [...events].sort((a, b) => b.startDate.localeCompare(a.startDate) || b.id.localeCompare(a.id));
  const latest = sorted.shift() ?? null;
  const groups = new Map<string, { key: string; label: string; events: HealthEvent[] }>();
  const currentYear = today.slice(0, 4);
  for (const event of sorted) {
    const current = event.startDate.slice(0, 4) === currentYear;
    const key = event.startDate.slice(0, current ? 7 : 4);
    let group = groups.get(key);
    if (!group) {
      const month = new Intl.DateTimeFormat("nb-NO", { month: "long", timeZone: "UTC" }).format(new Date(`${event.startDate}T12:00:00Z`));
      group = { key, label: current ? month[0].toLocaleUpperCase("nb-NO") + month.slice(1) : key, events: [] };
      groups.set(key, group);
    }
    group.events.push(event);
  }
  return { latest, groups: [...groups.values()] };
}

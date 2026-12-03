export interface StayTimeOption {
  instant: string;
  offset: string;
}

/** Convert a wall clock in the chosen place, never in the browser's time zone. */
export function getStayTimeOptions(value: string, timeZone: string): StayTimeOption[] {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return [];
  const target = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(target) || new Date(target).toISOString().slice(0, 16) !== value) return [];
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  } catch {
    return [];
  }
  const wallClock = (timestamp: number) => {
    const parts = formatter.formatToParts(timestamp);
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)!.value;
    return Date.parse(`${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}Z`);
  };
  // Sampling both sides finds offsets through daylight-saving and date-line shifts.
  // Matching the full wall clock rejects spring gaps and preserves both autumn occurrences.
  const offsets = new Set<number>();
  for (let hours = -48; hours <= 48; hours += 6) {
    const timestamp = target + hours * 3_600_000;
    offsets.add(wallClock(timestamp) - timestamp);
  }
  return [...offsets]
    .map((offset) => ({ timestamp: target - offset, offset }))
    .filter(({ timestamp }) => wallClock(timestamp) === target)
    .sort((a, b) => a.timestamp - b.timestamp)
    .map(({ timestamp, offset }) => {
      const minutes = Math.abs(Math.round(offset / 60_000));
      return { instant: new Date(timestamp).toISOString(), offset: `UTC${offset < 0 ? "−" : "+"}${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}` };
    });
}

export function resolveStayTime(value: string, timeZone: string, selectedInstant = ""): string {
  const options = getStayTimeOptions(value, timeZone);
  if (!options.length) throw new Error("Klokkeslettet finnes ikke i stedets tidssone. Kontroller dato og tid, særlig ved overgang til sommertid.");
  if (options.length === 1) return options[0].instant;
  const selected = options.find((option) => option.instant === selectedInstant);
  if (!selected) throw new Error("Klokkeslettet forekommer to ganger ved overgang til vintertid. Velg første eller andre gang under feltet.");
  return selected.instant;
}

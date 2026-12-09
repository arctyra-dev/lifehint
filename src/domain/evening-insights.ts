import { dateOffset } from "../worker/policy";

export const eveningInsightDays = 90;
export const minimumPairedNights = 21;
export const minimumNightsPerGroup = 7;

export interface EveningNight {
  /** The night-to date, also the date of the following day's energy. */
  date: string;
  sleepStartMinute: number | null;
  sleepSeconds: number | null;
  hrv: number | null;
  energy: number | null;
  quality: number | null;
  /** Explicit answer on the preceding calendar date. */
  alcohol: boolean | null;
}

type Sample = { date: string; value: number };
type Group = { count: number; median: number; dates: string[] };
export type EveningComparison = {
  earlier: Group;
  later: Group;
  pattern: boolean;
};

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function weekday(date: string) {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

function week(date: string) {
  return dateOffset(date, -((weekday(date) + 6) % 7));
}

function group(samples: Sample[]): Group {
  return { count: samples.length, median: median(samples.map(row => row.value)), dates: samples.map(row => row.date) };
}

function comparison(earlier: Sample[], later: Sample[], minimumDifference: number): EveningComparison | null {
  if (earlier.length + later.length < minimumPairedNights || earlier.length < minimumNightsPerGroup || later.length < minimumNightsPerGroup) return null;
  const first = group(earlier);
  const second = group(later);
  const difference = second.median - first.median;
  const firstWeeks = earlier.map(row => week(row.date));
  const secondWeeks = later.map(row => week(row.date));
  const weeks = new Set([...firstWeeks, ...secondWeeks]);
  const sameDirection = (before: Sample[], after: Sample[]) => {
    const remaining = median(after.map(row => row.value)) - median(before.map(row => row.value));
    return Math.sign(remaining) === Math.sign(difference) && Math.abs(remaining) >= minimumDifference;
  };
  const weekend = (row: Sample) => [0, 6].includes(weekday(row.date));
  const comparableDays = [false, true].map(isWeekend => ({
    first: earlier.filter(row => weekend(row) === isWeekend),
    second: later.filter(row => weekend(row) === isWeekend),
  })).filter(pair => pair.first.length >= 3 && pair.second.length >= 3);
  const pattern = Math.abs(difference) >= minimumDifference && comparableDays.length > 0 &&
    comparableDays.every(pair => sameDirection(pair.first, pair.second)) &&
    new Set(firstWeeks).size >= 3 && new Set(secondWeeks).size >= 3 && [...weeks].every(excluded => {
    const before = earlier.filter((_, index) => firstWeeks[index] !== excluded);
    const after = later.filter((_, index) => secondWeeks[index] !== excluded);
    return before.length >= 5 && after.length >= 5 && sameDirection(before, after);
  });
  return { earlier: first, later: second, pattern };
}

function measured(rows: EveningNight[], key: "sleepSeconds" | "hrv" | "energy"): Sample[] {
  return rows.flatMap(row => row[key] === null ? [] : [{ date: row.date, value: row[key] }]);
}

function fromNoon(minute: number) {
  return (minute + 720) % 1440;
}

export function explicitAlcohol(factors: unknown): boolean | null {
  if (!Array.isArray(factors)) return null;
  const answers = new Set(factors.flatMap(factor => factor?.code === "alcohol" && typeof factor.value === "boolean" ? [factor.value as boolean] : []));
  return answers.size === 1 ? [...answers][0] : null;
}

export function buildEveningInsights(nights: readonly EveningNight[], through: string) {
  const from = dateOffset(through, 1 - eveningInsightDays);
  const rows = nights.filter(row => row.date >= from && row.date <= through).sort((a, b) => b.date.localeCompare(a.date));
  const timedNights = rows.flatMap(row => row.sleepStartMinute === null ? [] : [{ ...row, minute: fromNoon(row.sleepStartMinute) }]);
  const reference = timedNights.length >= minimumPairedNights ? median(timedNights.map(row => row.minute)) : null;
  const early = reference === null ? [] : timedNights.filter(row => row.minute <= reference - 30);
  const late = reference === null ? [] : timedNights.filter(row => row.minute >= reference + 30);
  const energyDays = rows.filter(row => row.energy !== null);
  const sleepAndEnergy = energyDays.filter(row => row.sleepSeconds !== null);
  const sleepReference = sleepAndEnergy.length >= minimumPairedNights ? median(sleepAndEnergy.map(row => row.sleepSeconds!)) : null;
  const short = sleepReference === null ? [] : sleepAndEnergy.filter(row => row.sleepSeconds! <= sleepReference - 1800);
  const long = sleepReference === null ? [] : sleepAndEnergy.filter(row => row.sleepSeconds! >= sleepReference + 1800);
  const noAlcohol = rows.filter(row => row.alcohol === false);
  const alcohol = rows.filter(row => row.alcohol === true);
  const noAlcoholFull = noAlcohol.filter(row => row.hrv !== null && row.energy !== null);
  const alcoholFull = alcohol.filter(row => row.hrv !== null && row.energy !== null);
  const noAlcoholHrv = measured(noAlcohol, "hrv");
  const alcoholHrv = measured(alcohol, "hrv");

  return {
    version: 1,
    from,
    through,
    minimumPairs: minimumPairedNights,
    minimumPerGroup: minimumNightsPerGroup,
    bedtime: {
      referenceMinute: reference === null ? null : fromNoon(Math.round(reference)),
      timedNights: timedNights.length,
      sleep: comparison(measured(early, "sleepSeconds"), measured(late, "sleepSeconds"), 1200),
      hrv: comparison(measured(early, "hrv"), measured(late, "hrv"), 5),
    },
    form: {
      energyDays: energyDays.length,
      sleepPairs: sleepAndEnergy.length,
      hrvPairs: energyDays.filter(row => row.hrv !== null).length,
      qualityPairs: energyDays.filter(row => row.quality !== null).length,
      recentDates: sleepAndEnergy.slice(0, 5).map(row => row.date),
      sleepReference,
      sleep: comparison(measured(short, "energy"), measured(long, "energy"), 1),
    },
    alcohol: {
      withHrv: alcoholHrv.length,
      withoutHrv: noAlcoholHrv.length,
      withFullChain: alcoholFull.length,
      withoutFullChain: noAlcoholFull.length,
      hrv: comparison(noAlcoholHrv, alcoholHrv, 5),
      energy: comparison(measured(noAlcoholFull, "energy"), measured(alcoholFull, "energy"), 1),
    },
  };
}

export type EveningInsights = ReturnType<typeof buildEveningInsights>;

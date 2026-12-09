import "server-only";
import { buildEveningInsights, eveningInsightDays, explicitAlcohol } from "../domain/evening-insights";
import { dateOffset } from "../worker/policy";
import { getDb } from "./db";

export async function getEveningInsights(userId: string, through: string, asOf = new Date().toISOString()) {
  const from = dateOffset(through, 1 - eveningInsightDays);
  const rows = await getDb()`
    with days as (
      select ${from}::date + day_index as date
      from generate_series(0, ${eveningInsightDays - 1}::int) as series(day_index)
    ), sleep as (
      select distinct on (night_date) night_date, duration_seconds,
        extract(epoch from (start_at at time zone local_time_zone)::time)::float8 / 60 as start_minute
      from public.sleep_sessions
      where user_id=${userId} and night_date between ${from} and ${through}
        and source_provider='garmin' and known_at<=${asOf}
        and start_at<=end_at and end_at<=${asOf} and duration_seconds>0
      order by night_date, known_at desc, id
    ), hrv as (
      select distinct on (date) date, value from public.daily_metrics
      where user_id=${userId} and date between ${from} and ${through}
        and source_provider='garmin' and code='hrv_overnight' and unit='ms'
        and value>0 and value<'Infinity'::float8 and known_at<=${asOf}
        and (observed_at is null or observed_at<=${asOf})
      order by date, known_at desc, id
    ), journal as (
      select date, kind, energy, quality, factors from public.daily_entries
      where user_id=${userId} and date between ${dateOffset(from, -1)} and ${through}
        and updated_at<=${asOf}
    )
    select days.date::text, sleep.duration_seconds, sleep.start_minute, hrv.value as hrv,
      daytime.energy, nighttime.quality, evening.factors as previous_day_factors
    from days
    left join sleep on sleep.night_date=days.date
    left join hrv on hrv.date=days.date
    left join journal daytime on daytime.date=days.date and daytime.kind='day'
    left join journal nighttime on nighttime.date=days.date and nighttime.kind='night'
    left join journal evening on evening.date=days.date-1 and evening.kind='day'`;
  return buildEveningInsights(rows.map(row => ({
    date: row.date,
    sleepStartMinute: row.start_minute,
    sleepSeconds: row.duration_seconds,
    hrv: row.hrv,
    energy: row.energy >= 1 && row.energy <= 5 ? row.energy : null,
    quality: row.quality >= 1 && row.quality <= 5 ? row.quality : null,
    alcohol: explicitAlcohol(row.previous_day_factors),
  })), through);
}

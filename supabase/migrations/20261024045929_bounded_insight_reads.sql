-- Bounded current pages and date version history; preserve every snapshot.
create index insight_snapshots_current_page_idx on public.insight_snapshots(user_id,date desc,version desc,id desc) where not superseded;
create index insight_snapshots_history_page_idx on public.insight_snapshots(user_id,date desc,version desc,id desc);

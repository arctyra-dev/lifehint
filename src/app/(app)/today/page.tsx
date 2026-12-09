"use client";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { PageHeading } from "@/components/common";
import { Button } from "@/components/ui/button";
import { confirmDiscardDrafts, useHasUnsavedDrafts } from "@/components/navigation-guard";
import { DailyDetail } from "@/components/daily-detail";
import { isValidLocalDate, localDate, formatDate, shiftDate } from "@/hooks/use-resource";
import { useSession } from "@/components/providers";

const swipeExcluded = "a, button, input, select, textarea, label, summary, [contenteditable], [role=dialog], [role=slider], [role=combobox]";
const swipeEdge = 24;
const swipeDistance = 72;

export default function Today() {
  const { session } = useSession();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(timer); }, []);
  const today = localDate(session?.profile?.timeZone, now);
  const dirty = useHasUnsavedDrafts();
  const [selection, setSelection] = useState({ today, date: today });
  const { date } = selection;
  const swipe = useRef<{ pointerId: number; x: number; y: number; date: string } | null>(null);

  if (selection.today !== today && !dirty) {
    const followToday = date === selection.today || date > today;
    setSelection({ today, date: followToday ? today : date });
  }

  const previous = shiftDate(date, -1);
  const next = shiftDate(date, 1);
  const isToday = date === today;

  function selectDate(nextDate: string) {
    if (nextDate === date || nextDate > today || !confirmDiscardDrafts()) return false;
    setSelection({ today, date: nextDate });
    return true;
  }

  function startSwipe(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "touch") return;
    swipe.current = null;
    if (!event.isPrimary || event.clientX < swipeEdge || event.clientX > window.innerWidth - swipeEdge) return;
    if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target) || event.target.closest(swipeExcluded)) return;
    swipe.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, date };
  }

  function finishSwipe(event: PointerEvent<HTMLDivElement>) {
    const start = swipe.current;
    if (!start || start.pointerId !== event.pointerId) return;
    swipe.current = null;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (start.date !== date || Math.abs(dx) < swipeDistance || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    if (selectDate(dx > 0 ? previous : next)) window.scrollTo({ top: 0, behavior: "instant" });
  }

  return <div className="today-page" onPointerDown={startSwipe} onPointerUp={finishSwipe} onPointerCancel={() => { swipe.current = null; }}>
    <PageHeading
      title={formatDate(date, date.slice(0, 4) !== today.slice(0, 4))}
      description={isToday ? "I dag" : selection.today !== today ? "Registreringen gjelder fortsatt denne datoen" : undefined}
      action={!isToday && <Button type="button" variant="outline" onClick={() => selectDate(today)}>Bytt til i dag</Button>}
    />
    <DailyDetail
      date={date}
      today={isToday}
      dateNavigation={{ previous: () => selectDate(previous), next: next <= today ? () => selectDate(next) : undefined, maxDate: today, onSelectDate: value => { if (isValidLocalDate(value)) selectDate(value); } }}
    />
  </div>;
}

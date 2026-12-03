"use client";

import { useState } from "react";
import { BedDouble, BedSingle, Users } from "lucide-react";
import type { SleepingArrangement } from "@/contracts";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import styles from "./registration-place-control.module.css";

const choices: { value: SleepingArrangement; label: string; short: string }[] = [
  { value: "alone", label: "Alene", short: "Alene" },
  { value: "shared_room", label: "Sammen – delt rom, egen seng", short: "Delt rom" },
  { value: "shared_bed", label: "Sammen – delt seng", short: "Delt seng" },
];

export function RegistrationSleepControl({ value, onChange }: { value: SleepingArrangement | null; onChange: (value: SleepingArrangement | null) => void }) {
  const [open, setOpen] = useState(false);
  const choice = choices.find(item => item.value === value);
  const label = choice?.label ?? "Soveforhold ikke oppgitt";
  const Icon = value === "shared_bed" ? BedDouble : value === "shared_room" ? Users : BedSingle;

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button" size="sm" variant={value === null ? "outline" : "secondary"} className="journal-place-badge journal-sleep-badge" title={label} aria-label={`${label} · endre soveforhold for natten`}><Icon data-icon="inline-start" aria-hidden="true"/><span className="truncate">{choice?.short ?? "Ikke oppgitt"}</span></Button></DialogTrigger>
    <DialogContent><DialogHeader><DialogTitle>Hvordan sov du?</DialogTitle><DialogDescription>Velg soveforholdene som gjelder denne natten.</DialogDescription></DialogHeader>
      <Select value={value ?? "unknown"} onValueChange={next => { onChange(next === "unknown" ? null : next as SleepingArrangement); setOpen(false); }}>
        <SelectTrigger className={styles.select} aria-label="Soveforhold"><SelectValue/></SelectTrigger>
        <SelectContent className={styles.options} position="popper"><SelectGroup><SelectItem value="unknown">Ikke oppgitt</SelectItem>{choices.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectGroup></SelectContent>
      </Select>
    </DialogContent>
  </Dialog>;
}

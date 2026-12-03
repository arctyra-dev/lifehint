"use client";

import { useId, useRef } from "react";
import { Activity, Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import { Slider } from "@/components/ui/slider";
import styles from "./clinical-choice-slider.module.css";

interface Choice { value: string; label: string }

/** Ordered choices only. Unknown and non-ordinal schedules remain explicit alternatives. */
export function ClinicalChoiceSlider({ label, value, options, alternatives = [], onChange, disabled = false, invalid = false, legacyValue, severity = false }: {
  label: string; value: string; options: readonly Choice[]; alternatives?: readonly Choice[];
  onChange: (value: string) => void; disabled?: boolean; invalid?: boolean; legacyValue?: string; severity?: boolean;
}) {
  const id = useId();
  const activePointer = useRef<number | null>(null);
  const index = options.findIndex(option => option.value === value);
  const selected = index >= 0;
  const current = [...options, ...alternatives].find(option => option.value === value);
  const Icon = severity ? Gauge : Activity;
  const chooseIndex = (next: number) => { const choice = options[next]; if (choice) onChange(choice.value); };
  return <FieldSet data-invalid={invalid} className={styles.field}>
    <FieldLegend variant="label" className={styles.heading}><span id={`${id}-label`}>{label}</span><span className={styles.value} data-selected={selected} data-severity={severity} data-level={selected ? index : undefined}><Icon aria-hidden="true"/>{current?.label ?? "Ikke oppgitt"}</span></FieldLegend>
    <div className={styles.scale} data-selected={selected} data-severity={severity}>
      <Slider min={1} max={options.length} step={1} value={[selected ? index + 1 : 1]} disabled={disabled}
        thumbProps={{ "aria-labelledby": `${id}-label`, "aria-valuetext": current?.label ?? "Ikke oppgitt", "aria-describedby": legacyValue ? `${id}-legacy` : undefined, "aria-invalid": invalid }}
        onValueChange={([next]) => { if (!disabled) chooseIndex(next - 1); }}
        onPointerDown={event => {
          if (disabled || !event.isPrimary || event.button !== 0) { activePointer.current = null; event.preventDefault(); return; }
          activePointer.current = event.pointerId;
        }}
        onPointerUp={event => {
          const startedHere = activePointer.current === event.pointerId;
          activePointer.current = null;
          if (!disabled && startedHere && event.isPrimary && event.button === 0 && !selected) chooseIndex(0);
        }}
        onPointerCancel={() => { activePointer.current = null; }}
        onLostPointerCapture={() => { activePointer.current = null; }}
        onKeyDown={event => {
          if (disabled) { event.preventDefault(); return; }
          // Radix does not emit onValueChange when a key selects the already displayed
          // first step. Confirm only deliberate input, never focus or opening.
          if (!selected && ["Home", "ArrowLeft", "ArrowDown", "Enter", " "].includes(event.key)) { event.preventDefault(); chooseIndex(0); }
        }}/>
      <div className={styles.ticks} aria-hidden="true">{options.map(option => <span key={option.value}/>)}</div>
      <div className={styles.endpoints} aria-hidden="true"><span>{options[0]?.label}</span><span>{options.at(-1)?.label}</span></div>
    </div>
    <div className={styles.alternatives}>{alternatives.map(option => <Button key={option.value} type="button" variant={value === option.value ? "secondary" : "outline"} size="sm" aria-pressed={value === option.value} disabled={disabled} onClick={() => onChange(option.value)}>{option.label}</Button>)}<Button type="button" variant={!value && !legacyValue ? "secondary" : "outline"} size="sm" aria-pressed={!value && !legacyValue} disabled={disabled} onClick={() => onChange("")}>Ikke oppgitt</Button></div>
    {legacyValue && <FieldDescription id={`${id}-legacy`}>Eldre opplysning, ikke bekreftet: {legacyValue}. Flytt glidebryteren for å bekrefte, eller velg «Ikke oppgitt».</FieldDescription>}
  </FieldSet>;
}

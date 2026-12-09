import { useId } from "react";
import { BatteryMedium, Moon } from "lucide-react";
import { Field, FieldLabel } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { EntryKind } from "@/contracts";
import styles from "./journal-rating.module.css";

const ratings = {
  day: {
    question: "Hvordan var energien?",
    labels: ["Svært lav", "Lav", "Middels", "Høy", "Svært høy"],
    Icon: BatteryMedium,
  },
  night: {
    question: "Hvordan opplevde du søvnen?",
    labels: ["Svært dårlig", "Dårlig", "Middels", "God", "Svært god"],
    Icon: Moon,
  },
};

export function JournalRating({ kind, value, onChange }: {
  kind: EntryKind;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const id = useId();
  const { question, labels, Icon } = ratings[kind];

  return <Field>
    <FieldLabel id={id} className={styles.question}>
      <Icon aria-hidden="true"/>
      {question}
    </FieldLabel>
    <ToggleGroup
      type="single"
      value={value?.toString() ?? ""}
      onValueChange={selected => onChange(selected ? Number(selected) : null)}
      aria-labelledby={id}
      spacing={1}
      className={styles.options}
    >
      {labels.map((label, index) => (
        <ToggleGroupItem key={label} value={String(index + 1)} className={styles.option}>
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  </Field>;
}

/** Explicit choices only. Historical free text is never mapped or confirmed automatically. */
export const severityOptions = [
  { value: "Mild", label: "Mild" },
  { value: "Moderat", label: "Moderat" },
  { value: "Alvorlig", label: "Alvorlig" },
] as const;

export const conditionFrequencyOptions = [
  { value: "Sjelden", label: "Sjelden" },
  { value: "Av og til", label: "Av og til" },
  { value: "Ofte", label: "Ofte" },
  { value: "Daglig", label: "Daglig" },
  { value: "Hele tiden", label: "Hele tiden" },
] as const;

export const regimenFrequencyOptions = [
  { value: "Ved behov", label: "Ved behov" },
  { value: "Daglig", label: "Daglig" },
  { value: "Flere ganger daglig", label: "Flere ganger daglig" },
  { value: "Ukentlig", label: "Ukentlig" },
  { value: "Annen hyppighet", label: "Annen hyppighet" },
] as const;

export function clinicalChoiceOptions(kind: string, key: "severity" | "frequency") {
  return key === "severity" ? severityOptions : kind === "regimen" ? regimenFrequencyOptions : conditionFrequencyOptions;
}

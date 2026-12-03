import { DEFAULT_FACTORS, type EntryKind, type FactorDefinition, type FactorLog } from "../contracts";

/** Suggestion periods never restrict which historical factors can be saved. */
export function factorSuggestions(kind: EntryKind): FactorDefinition[] {
  return DEFAULT_FACTORS.filter((factor) => factor.periods.includes(kind));
}

const normalizedLabel = (label: string) => label.trim().toLocaleLowerCase("nb");

export function withFactorDetails(factor: FactorLog, details: string): FactorLog {
  return { ...factor, value: details.trim() ? details : true };
}

export function addFactorToDraft(selected: readonly FactorLog[], code: string, label: string): FactorLog[] {
  if (selected.some(item => item.code === code || normalizedLabel(item.label) === normalizedLabel(label))) return [...selected];
  return [...selected, { code, label: label.trim(), value: true }];
}

/** An explicit search can find unusual factors without creating a second code. */
export function factorPickerChoices(kind: EntryKind, selected: readonly FactorLog[], search: string): FactorDefinition[] {
  const query = normalizedLabel(search);
  const choices = query ? DEFAULT_FACTORS : factorSuggestions(kind);
  return choices.filter((factor) => !selected.some((item) => item.code === factor.code || normalizedLabel(item.label) === normalizedLabel(factor.label)) && normalizedLabel(factor.label).includes(query));
}

export function canCreateCustomFactor(label: string, selected: readonly FactorLog[]): boolean {
  const query = normalizedLabel(label);
  return query.length > 0 && !DEFAULT_FACTORS.some((factor) => normalizedLabel(factor.label) === query) && !selected.some((factor) => normalizedLabel(factor.label) === query);
}

/** Cross-period text may yield a proposal; validation still requires date/kind review. */
export function captureFactorSuggestions(kind: EntryKind, text: string): FactorDefinition[] {
  const suggestions = factorSuggestions(kind);
  if (kind !== "night" || !/\b(?:i går|igår)\s+kveld\b/iu.test(text)) return suggestions;
  return [...suggestions, ...factorSuggestions("day").filter((factor) => !suggestions.some((item) => item.code === factor.code))];
}

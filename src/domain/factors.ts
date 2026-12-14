import { DEFAULT_FACTORS, type EntryKind, type FactorDefinition, type FactorLog } from "../contracts";

/** Suggestion periods never restrict which historical factors can be saved. */
export function factorSuggestions(kind: EntryKind): FactorDefinition[] {
  return DEFAULT_FACTORS.filter((factor) => factor.periods.includes(kind));
}

const normalizedLabel = (label: string) => label.trim().toLocaleLowerCase("nb");

export function personalFactorDefinitions(rows: Pick<FactorLog, "code" | "label">[], kind: EntryKind): FactorDefinition[] {
  const labels = new Set(DEFAULT_FACTORS.map(item => normalizedLabel(item.label)));
  const codes = new Set<string>();
  const definitions: FactorDefinition[] = [];
  for (const { code, label } of rows) {
    const key = normalizedLabel(label);
    if (!key || labels.has(key) || codes.has(code)) continue;
    labels.add(key);
    codes.add(code);
    definitions.push({ code, label: label.trim(), group: "Egne", periods: [kind] });
  }
  return definitions;
}

export function withFactorDetails(factor: FactorLog, details: string): FactorLog {
  return { ...factor, value: details.trim() ? details : true };
}

export function addFactorToDraft(selected: readonly FactorLog[], code: string, label: string): FactorLog[] {
  if (selected.some(item => item.code === code || normalizedLabel(item.label) === normalizedLabel(label))) return [...selected];
  return [...selected, { code, label: label.trim(), value: true }];
}

/** An explicit search can find unusual factors without creating a second code. */
export function factorPickerChoices(kind: EntryKind, selected: readonly FactorLog[], search: string, personal: FactorDefinition[] = []): FactorDefinition[] {
  const query = normalizedLabel(search);
  const choices = [...personal, ...(query ? DEFAULT_FACTORS : factorSuggestions(kind))];
  return choices.filter((factor) => !selected.some((item) => item.code === factor.code || normalizedLabel(item.label) === normalizedLabel(factor.label)) && normalizedLabel(factor.label).includes(query));
}

export function canCreateCustomFactor(label: string, selected: readonly FactorLog[], personal: FactorDefinition[] = []): boolean {
  const query = normalizedLabel(label);
  return query.length > 0 && ![...personal, ...DEFAULT_FACTORS].some((factor) => normalizedLabel(factor.label) === query) && !selected.some((factor) => normalizedLabel(factor.label) === query);
}

/** Cross-period text may yield a proposal; validation still requires date/kind review. */
export function captureFactorSuggestions(kind: EntryKind, text: string): FactorDefinition[] {
  const suggestions = factorSuggestions(kind);
  if (kind !== "night" || !/\b(?:i går|igår)\s+kveld\b/iu.test(text)) return suggestions;
  return [...suggestions, ...factorSuggestions("day").filter((factor) => !suggestions.some((item) => item.code === factor.code))];
}

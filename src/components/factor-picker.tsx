"use client";

import { useId, useRef, useState } from "react";
import { Check, ChevronDown, CircleHelp, Minus, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { type EntryKind, type FactorDefinition, type FactorLog } from "@/contracts";
import { withFactorDetails, addFactorToDraft, canCreateCustomFactor, factorPickerChoices } from "@/domain/factors";
import { useDraftGuard } from "@/components/navigation-guard";
import { jsonEqual } from "@/lib/json-equal";
import styles from "./factor-picker.module.css";

export function FactorPicker({ factors, onChange, kind = "day", definitions, personal = [], onDraftChange }: {
  factors: FactorLog[]; onChange: (factors: FactorLog[], commit?: boolean) => void; kind?: EntryKind;
  definitions?: FactorDefinition[]; personal?: FactorDefinition[]; onDraftChange?: (dirty: boolean) => void;
}) {
  const id = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<FactorLog[]>([]);
  const [draft, setDraft] = useState<FactorLog[]>([]);
  const dirty = open && !jsonEqual(draft, baseline);
  const conflict = open && !jsonEqual(factors, baseline);
  useDraftGuard(dirty);

  function change(next: FactorLog[]) { setDraft(next); onDraftChange?.(!jsonEqual(next, baseline)); }
  function changeOpen(value: boolean, discard = false) {
    if (!value && dirty && !discard && !window.confirm("Vil du forkaste faktorendringene?")) return;
    if (value) { setBaseline(factors); setDraft(factors); setSearch(""); setExpanded(null); }
    setOpen(value); onDraftChange?.(false);
  }
  function edit(code: string) { changeOpen(true); setExpanded(code); }
  function add(code: string, label: string) { change(addFactorToDraft(draft, code, label)); setExpanded(code); }
  function update(code: string, value: FactorLog["value"]) { change(draft.map(factor => factor.code === code ? { ...factor, value } : factor)); }
  function save() {
    if (conflict) return;
    if (dirty) onChange(draft, true);
    setOpen(false); onDraftChange?.(false);
  }
  const query = search.trim().toLocaleLowerCase("nb");
  const choices = definitions ? definitions.filter(item => !draft.some(selected => selected.code === item.code || selected.label.trim().toLocaleLowerCase("nb") === item.label.trim().toLocaleLowerCase("nb")) && item.label.toLocaleLowerCase("nb").includes(query)) : factorPickerChoices(kind, draft, search, personal);
  const custom = search.trim().length <= 120 && (definitions ? !!query && ![...definitions, ...draft].some(item => item.label.trim().toLocaleLowerCase("nb") === query) : canCreateCustomFactor(search, draft, personal));
  return <Field><div className={`factor-list ${styles.list}`}>
    {factors.map(factor => <Button key={factor.code} type="button" variant="secondary" size="sm" className={styles.badge} aria-label={`${factor.label}${factor.value === false ? " · nei" : factor.value === null ? " · ukjent" : typeof factor.value !== "boolean" ? ` · ${factor.value}` : ""}`} onClick={() => edit(factor.code)}>
      {factor.value === false ? <Minus/> : factor.value === null ? <CircleHelp/> : <Check/>}<span className={styles.badgeText}><span className={styles.badgeLabel}>{factor.label}</span>{typeof factor.value === "string" || typeof factor.value === "number" ? <span data-slot="factor-detail" className={styles.badgeDetail}>{factor.value}</span> : factor.value !== true && <span className={styles.badgeDetail}>{factor.value === false ? "Nei" : "Husker ikke"}</span>}</span>
    </Button>)}
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild><Button variant="outline" type="button" size="sm"><Plus/>Faktor</Button></DialogTrigger>
      <DialogContent className={styles.picker} onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus(); }}>
        <DialogHeader><DialogTitle ref={title} tabIndex={-1}>Mulige påvirkningsfaktorer</DialogTitle><DialogDescription>Velg flere faktorer og legg til detaljer. Bekreft med «Lagre faktorer».</DialogDescription></DialogHeader>
        <div className="flex min-w-0 items-center gap-2"><Search className="size-4 shrink-0" aria-hidden="true"/><Input aria-label="Søk etter faktor" maxLength={120} placeholder={kind === "night" ? "Oppvåkninger, toalettbesøk, soverom …" : "Søk etter faktor …"} value={search} onChange={event => setSearch(event.target.value)}/></div>
        <div className={styles.scroll}>
          {draft.length > 0 && <section aria-label="Valgte faktorer" className="flex min-w-0 flex-col gap-2"><h3 className="text-sm font-medium">Valgte faktorer</h3>{draft.map((factor, index) => <div key={factor.code} className={styles.selected}>
            <Button type="button" variant="ghost" className={styles.row} aria-expanded={expanded === factor.code} aria-controls={`${id}-${index}`} onClick={() => setExpanded(expanded === factor.code ? null : factor.code)}>{factor.value === false ? <Minus className="shrink-0"/> : factor.value === null ? <CircleHelp className="shrink-0"/> : <Check className="shrink-0"/>}<span>{factor.label}</span><ChevronDown className="ml-auto shrink-0"/></Button>
            {expanded === factor.code && <div id={`${id}-${index}`} className={styles.details}>
              {(factor.value === false || factor.value === null) && <p className="subtle">Tidligere registrert: {factor.value === false ? "Nei" : "Husker ikke"}. Beholdes til du endrer valget.</p>}
              <Input aria-label={`Detaljer for ${factor.label}`} maxLength={500} value={typeof factor.value === "string" || typeof factor.value === "number" ? String(factor.value) : ""} onChange={event => change(draft.map(item => item.code === factor.code ? withFactorDetails(item, event.target.value) : item))} placeholder="Valgfrie detaljer"/>
              {(factor.value === false || factor.value === null) && <Button type="button" variant="outline" size="sm" onClick={() => update(factor.code,true)}>Registrer faktor</Button>}
              <Button type="button" variant="ghost" size="sm" onClick={() => { change(draft.filter(item => item.code !== factor.code)); setExpanded(null); }}>Fjern faktor</Button>
            </div>}
          </div>)}</section>}
          <div className={`flex min-w-0 flex-col gap-1 ${styles.choices}`}>{choices.map(factor => <Button className={styles.row} key={factor.code} type="button" variant="ghost" onClick={() => add(factor.code, factor.label)}><Plus/><span>{factor.label}</span><span className="ml-auto text-xs text-muted-foreground">{factor.group}</span></Button>)}
            {custom && <Button variant="secondary" className={styles.row} type="button" onClick={() => add(`custom_${crypto.randomUUID()}`, search.trim())}><Plus/><span>Legg til «{search.trim()}»</span></Button>}
            {!choices.length && !custom && <p className="subtle">Ingen flere treff.</p>}
          </div>
        </div>
        {conflict && <div role="alert" className="stack"><p>Faktorene er endret mens menyen var åpen. Utkastet ditt er beholdt.</p><Button variant="outline" type="button" onClick={() => { setDraft(factors); setBaseline(factors); onDraftChange?.(false); }}>Hent lagrede faktorer</Button><Button variant="outline" type="button" onClick={() => { setBaseline(factors); onDraftChange?.(!jsonEqual(draft, factors)); }}>Jeg har sammenlignet – behold mitt utvalg</Button></div>}
        <div className="flex flex-wrap gap-2"><Button type="button" onClick={save} disabled={conflict}>Lagre faktorer</Button><Button variant="ghost" type="button" onClick={() => changeOpen(false,true)}>Avbryt</Button></div>
      </DialogContent>
    </Dialog>
  </div></Field>;
}

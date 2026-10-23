"use client";

import { useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEFAULT_FACTORS, type FactorLog } from "@/contracts";

export function FactorPicker({ factors, onChange }: { factors: FactorLog[]; onChange: (factors: FactorLog[]) => void }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  function update(code: string, value: FactorLog["value"]) {
    onChange(factors.map((factor) => factor.code === code ? { ...factor, value } : factor));
  }
  function add(code: string, label: string) {
    if (!factors.some((factor) => factor.code === code)) onChange([...factors, { code, label, value: true }]);
    setSearch("");
    setOpen(false);
  }
  const filtered = DEFAULT_FACTORS.filter((factor) => !factors.some((selected) => selected.code === factor.code) && factor.label.toLocaleLowerCase("nb").includes(search.toLocaleLowerCase("nb")));
  return <Field>
    <FieldLabel>Mulige påvirkningsfaktorer</FieldLabel>
    <div className="factor-list">
      {factors.map((factor) => <Popover key={factor.code}>
        <PopoverTrigger asChild><Button type="button" variant="secondary" size="sm"><Check data-icon="inline-start"/>{factor.label}{factor.value === false ? " · nei" : factor.value === null ? " · ukjent" : typeof factor.value !== "boolean" ? ` · ${factor.value}` : ""}</Button></PopoverTrigger>
        <PopoverContent className="stack" align="start">
          <strong className="text-sm">{factor.label}</strong>
          <Select value={typeof factor.value === "boolean" ? String(factor.value) : factor.value === null ? "unknown" : "specific"} onValueChange={(value) => update(factor.code, value === "true" ? true : value === "false" ? false : value === "unknown" ? null : "")}>
            <SelectTrigger aria-label={`Verdi for ${factor.label}`}><SelectValue/></SelectTrigger>
            <SelectContent><SelectGroup><SelectItem value="true">Ja</SelectItem><SelectItem value="false">Nei</SelectItem><SelectItem value="unknown">Husker ikke</SelectItem><SelectItem value="specific">Skriv mengde eller detaljer</SelectItem></SelectGroup></SelectContent>
          </Select>
          {typeof factor.value !== "boolean" && factor.value !== null && <Input aria-label={`Detaljer for ${factor.label}`} value={String(factor.value)} onChange={(e) => update(factor.code, e.target.value)} placeholder="Mengde eller annen detalj"/>}
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(factors.filter((item) => item.code !== factor.code))}>Fjern faktor</Button>
        </PopoverContent>
      </Popover>)}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button variant="outline" type="button" size="sm"><Plus data-icon="inline-start"/>Legg til faktor</Button></DialogTrigger>
        <DialogContent><DialogHeader><DialogTitle>Mulige påvirkningsfaktorer</DialogTitle></DialogHeader><div className="wrap"><Search className="size-4" aria-hidden="true"/><Input className="flex-1" aria-label="Søk etter faktor" placeholder="Mat, koffein, trening, hvile …" value={search} onChange={(e) => setSearch(e.target.value)}/></div>
          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">{filtered.map((factor) => <Button className="justify-start" key={factor.code} type="button" variant="ghost" onClick={() => add(factor.code, factor.label)}><Plus data-icon="inline-start"/>{factor.label}<span className="ml-auto text-xs text-muted-foreground">{factor.group}</span></Button>)}
            {search.trim() && !DEFAULT_FACTORS.some((factor) => factor.label.toLocaleLowerCase("nb") === search.trim().toLocaleLowerCase("nb")) && <Button variant="secondary" type="button" onClick={() => add(`custom_${crypto.randomUUID()}`, search.trim())}><Plus data-icon="inline-start"/>Legg til «{search.trim()}»</Button>}
          </div>
        </DialogContent>
      </Dialog>
    </div>
    <FieldDescription>Legg til det som kan ha påvirket deg. Nye faktorer settes til «Ja». Trykk på en faktor for å endre svaret eller legge til detaljer.</FieldDescription>
  </Field>;
}

"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { UserProfile, SleepingArrangement } from "@/contracts";
import { ageOnDate, birthDateSchema, profileLocalDate, type BiologicalSex } from "@/domain/profile-demographics";
import { api } from "@/lib/api-client";
import { useSession } from "@/components/providers";
import { ErrorState } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function ProfileForm({ profile }: { profile: UserProfile }) {
  const { refresh, session } = useSession();
  const [name, setName] = useState(profile.displayName);
  const [birthDate, setBirthDate] = useState(profile.birthDate ?? "");
  const [biologicalSex, setBiologicalSex] = useState<BiologicalSex | null>(profile.biologicalSex ?? null);
  const [defaultSleepingArrangement,setDefaultSleepingArrangement]=useState<SleepingArrangement|null>(profile.defaultSleepingArrangement??null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const timeZone = session?.profile?.userId === profile.userId ? session.profile.timeZone : profile.timeZone;
  const today = profileLocalDate(timeZone);
  const age = ageOnDate(birthDate, today);

  async function save(event: FormEvent) {
    event.preventDefault(); setError("");
    if (birthDate && (!birthDateSchema.safeParse(birthDate).success || birthDate > today)) {
      setError("Oppgi en gyldig fødselsdato som ikke ligger frem i tid."); return;
    }
    setPending(true);
    try {
      await api("profile", { method: "PATCH", body: JSON.stringify({ displayName: name, birthDate: birthDate || null, biologicalSex,defaultSleepingArrangement }) });
      toast.success("Profilen er oppdatert."); refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Profilen kunne ikke lagres."); }
    finally { setPending(false); }
  }

  return <form onSubmit={save}><FieldGroup>
    <Field><FieldLabel htmlFor="display-name">Navn</FieldLabel><Input id="display-name" autoComplete="name" value={name} maxLength={100} disabled={pending} onChange={event => setName(event.target.value)}/></Field>
    <Field><FieldLabel htmlFor="birth-date">Fødselsdato <span className="subtle">(valgfritt)</span></FieldLabel>
      <Input id="birth-date" type="date" min="0001-01-01" max={today} value={birthDate} disabled={pending} aria-describedby="birth-date-description" onChange={event => { setBirthDate(event.target.value); setError(""); }}/>
      <FieldDescription id="birth-date-description">{age === null ? "Alder: Ikke oppgitt" : `Alder: ${age} år`}</FieldDescription>
      {birthDate && <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => { setBirthDate(""); setError(""); }}>Fjern fødselsdato</Button>}
    </Field>
    <Field><FieldLabel htmlFor="biological-sex">Biologisk kjønn <span className="subtle">(valgfritt)</span></FieldLabel>
      <Select value={biologicalSex ?? "unanswered"} disabled={pending} onValueChange={value => setBiologicalSex(value === "unanswered" ? null : value as BiologicalSex)}>
        <SelectTrigger id="biological-sex" className="w-full"><SelectValue placeholder="Ikke oppgitt"/></SelectTrigger>
        <SelectContent><SelectItem value="unanswered">Ikke oppgitt</SelectItem><SelectItem value="female">Kvinne</SelectItem><SelectItem value="male">Mann</SelectItem></SelectContent>
      </Select>
    </Field>
    <Field><FieldLabel htmlFor="default-sleeping-arrangement">Standard soveforhold <span className="subtle">(valgfritt)</span></FieldLabel>
      <Select value={defaultSleepingArrangement??'unanswered'} disabled={pending} onValueChange={value=>setDefaultSleepingArrangement(value==='unanswered'?null:value as SleepingArrangement)}>
        <SelectTrigger id="default-sleeping-arrangement" className="w-full"><SelectValue/></SelectTrigger>
        <SelectContent><SelectItem value="unanswered">Ikke oppgitt</SelectItem><SelectItem value="alone">Alene</SelectItem><SelectItem value="shared_room">Sammen – delt rom, egen seng</SelectItem><SelectItem value="shared_bed">Sammen – delt seng</SelectItem></SelectContent>
      </Select>
      <FieldDescription>Foreslås for nye nattregistreringer fra i dag. Du kan endre valget for hver natt.</FieldDescription>
    </Field>
    {error && <ErrorState message={error}/>}
    <Button type="submit" disabled={pending}>Lagre profil</Button>
  </FieldGroup></form>;
}

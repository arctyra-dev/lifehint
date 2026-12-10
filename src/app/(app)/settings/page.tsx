"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Database, Download, Link2, LogOut, ShieldCheck, Smartphone, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel, FieldDescription } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ErrorState, Loading, PageHeading, Panel } from "@/components/common";
import { PwaSettings } from "@/components/pwa-settings";
import { PlaceSettings } from "@/components/place-settings";
import { useSession } from "@/components/providers";
import { useResource } from "@/hooks/use-resource";
import { api, RequestError } from "@/lib/api-client";
import type { ProfileView } from "@/contracts";
import { ProfileForm } from "@/components/profile-settings-form";
import { SectionDisclosure } from "@/components/section-disclosure";
import { GarminSettings } from "@/components/garmin-settings";
import { settingsSections } from "@/lib/settings-navigation";

function ThemeControl() { const { theme, setTheme } = useTheme(); const [mounted, setMounted] = useState(false); useEffect(() => { const timer = setTimeout(() => setMounted(true), 0); return () => clearTimeout(timer); }, []); return <ToggleGroup type="single" variant="outline" value={mounted ? theme : "system"} onValueChange={(value) => value && setTheme(value)} aria-label="Utseende"><ToggleGroupItem value="system">System</ToggleGroupItem><ToggleGroupItem value="light">Lyst</ToggleGroupItem><ToggleGroupItem value="dark">Mørkt</ToggleGroupItem></ToggleGroup>; }
function AiSettings() {
  const { session, refresh } = useSession();
  const [pending, setPending] = useState(false);

  async function change(value: boolean) {
    setPending(true);
    try {
      await api("profile", { method: "PATCH", body: JSON.stringify({ aiConsent: value }) });
      refresh();
      toast.success("Innstillingen er lagret.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Endringen kunne ikke lagres.");
    } finally {
      setPending(false);
    }
  }

  return <Panel headingLevel={3} title="KI og innsikt" description="Velg om OpenAI kan forklare utvalgte observasjoner fra målingene dine.">
    <div className="stack">
      <Field orientation="horizontal">
        <Switch id="ai-consent" checked={session?.profile?.aiConsent ?? false} disabled={pending} onCheckedChange={(value) => void change(value)}/>
        <div>
          <FieldLabel htmlFor="ai-consent">Tillat KI-forklaringer</FieldLabel>
          <FieldDescription>Utvalgte observasjoner kan behandles av OpenAI. OpenAIs datavilkår gjelder.</FieldDescription>
        </div>
      </Field>
      <Badge variant="outline">{session?.capabilities.openai ? "OpenAI tilgjengelig" : "OpenAI er ikke koblet til"}</Badge>
    </div>
  </Panel>;
}

function DataControls() { const { refresh } = useSession(); const [confirmation, setConfirmation] = useState(""); const [pending, setPending] = useState(false); const [error, setError] = useState(""); const [open, setOpen] = useState(false); async function download() { setPending(true); setError(""); try { const response = await fetch("/api/export", { cache: "no-store" }); if (!response.ok) { const result = await response.json() as { error?: { message?: string } }; throw new Error(result.error?.message ?? "Eksport krever en nylig innlogging. Logg inn igjen og prøv på nytt."); } const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = "lifehint-eksport.json"; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast.success("Eksporten er lastet ned."); } catch (e) { setError(e instanceof Error ? e.message : "Eksport feilet."); } finally { setPending(false); } } async function remove() { setPending(true); setError(""); try { await api("account", { method: "DELETE", body: JSON.stringify({ confirmation }) }); setOpen(false); refresh(); } catch (e) { setError(e instanceof RequestError && e.status === 403 ? `${e.message} Logg inn igjen før du prøver på nytt.` : e instanceof Error ? e.message : "Sletting feilet."); } finally { setPending(false); } } async function logout() { try { await api("auth/logout", { method: "POST" }); refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Kunne ikke logge ut."); } } return <Panel headingLevel={3} title="Administrer opplysningene dine"><div className="stack"><p className="prose-note">Last ned en kopi av opplysningene dine. Du kan også slette kontoen og all tilhørende historikk. Av sikkerhetshensyn må du nylig ha logget inn for å gjøre dette.</p><div className="wrap"><Button variant="outline" disabled={pending} onClick={download}><Download data-icon="inline-start"/>Eksporter mine data</Button><Button variant="outline" onClick={logout}><LogOut data-icon="inline-start"/>Logg ut</Button><Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button variant="destructive"><Trash2 data-icon="inline-start"/>Slett konto</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Slett konto og alle opplysninger?</DialogTitle><DialogDescription>Dette kan ikke angres. Alle registreringer, importerte målinger, tidligere endringer og KI-historikk slettes.</DialogDescription></DialogHeader><Field><FieldLabel htmlFor="delete-confirmation">Skriv DELETE for å bekrefte</FieldLabel><Input id="delete-confirmation" autoComplete="off" value={confirmation} onChange={(e) => setConfirmation(e.target.value)}/></Field>{error && <ErrorState message={error}/>}<Button variant="destructive" disabled={pending || confirmation !== "DELETE"} onClick={remove}>Slett kontoen permanent</Button></DialogContent></Dialog></div>{error && !open && <ErrorState message={error}/>}</div></Panel>; }
export default function Me() {
  const resource = useResource<ProfileView>("profile");
  return <>
    <PageHeading title="Innstillinger"/>
    <div className="settings-sections grid divide-y divide-border border-y border-border">
      <SectionDisclosure {...settingsSections.profile} headingLevel={2} description="Profil, tema og steder." icon={<UserRound aria-hidden="true"/>}>
        <div className="settings-grid">
          <Panel title="Min profil" headingLevel={3}>
            {resource.loading && <Loading/>}
            {resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}
            {resource.data && <ProfileForm profile={resource.data.profile}/>}
          </Panel>
          <div className="grid min-w-0 gap-[inherit]">
            <Panel title="Utseende" headingLevel={3}><ThemeControl/></Panel>
            <PlaceSettings/>
          </div>
        </div>
      </SectionDisclosure>
      <SectionDisclosure {...settingsSections.garmin} headingLevel={2} description="Tilkobling og synkronisering." icon={<Link2 aria-hidden="true"/>}>
        <GarminSettings/>
      </SectionDisclosure>
      <SectionDisclosure {...settingsSections.privacy} headingLevel={2} description="Velg om du vil bruke KI-forklaringer." icon={<ShieldCheck aria-hidden="true"/>}>
        <AiSettings/>
      </SectionDisclosure>
      <SectionDisclosure {...settingsSections.app} headingLevel={2} description="Installering og oppdateringer." icon={<Smartphone aria-hidden="true"/>}>
        <PwaSettings/>
      </SectionDisclosure>
      <SectionDisclosure {...settingsSections.data} headingLevel={2} description="Eksport, utlogging og sletting." icon={<Database aria-hidden="true"/>}>
        <DataControls/>
      </SectionDisclosure>
    </div>
  </>;
}

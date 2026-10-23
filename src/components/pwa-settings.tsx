"use client";

import { useState } from "react";
import { Check, Download, RefreshCw, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { activatePwaUpdate, checkPwaUpdate, installPwa, reloadPwa, usePwaLifecycle } from "@/components/pwa-registration";

export function PwaSettings() {
  const pwa = usePwaLifecycle();
  const [confirmReload, setConfirmReload] = useState(false);
  return <Card><CardHeader><CardTitle className="flex items-center gap-2"><Smartphone aria-hidden="true" className="size-5"/>LifeHint som app</CardTitle><CardDescription>Installer på enheten og velg selv når oppdateringer tas i bruk.</CardDescription></CardHeader><CardContent><div className="stack">
    <section aria-label="Installering av LifeHint" className="stack">
      {pwa.install === "checking" ? <p className="subtle">Kontrollerer appstøtte …</p> : pwa.install === "installed" ? <p className="wrap text-sm"><Check aria-hidden="true" className="size-4"/>{pwa.standalone ? "LifeHint kjører som installert app." : "LifeHint er installert på enheten."}</p> : pwa.install === "available" ? <Button onClick={() => void installPwa()} disabled={pwa.installing}><Download data-icon="inline-start"/>{pwa.installing ? "Åpner installasjon …" : "Installer LifeHint"}</Button> : pwa.ios ? <p className="subtle">På iPhone eller iPad: åpne LifeHint i Safari, trykk Del, velg «Legg til på Hjem-skjermen», og bekreft.</p> : <p className="subtle">Hvis nettleseren støtter installasjon, finner du «Installer LifeHint» eller «Installer app» i nettlesermenyen. Du kan også fortsette å bruke LifeHint her.</p>}
      {pwa.installMessage && <p className="subtle" role="status">{pwa.installMessage}</p>}
    </section>
    <section aria-label="Oppdateringer av LifeHint" className="stack"><h3 className="section-label">Oppdateringer</h3><p className="subtle">Du velger selv når en oppdatering aktiveres. Skjemaene beholdes, og ingen side lastes automatisk på nytt.</p>
      {pwa.updateMessage && <p className="text-sm" role="status">{pwa.updateMessage}</p>}
      <div className="wrap">{pwa.worker !== "unavailable" && pwa.worker !== "error" && <Button variant="outline" disabled={pwa.worker === "checking" || pwa.checkingUpdate || pwa.update === "activating"} onClick={() => void checkPwaUpdate()}><RefreshCw data-icon="inline-start"/>{pwa.checkingUpdate ? "Kontrollerer …" : "Se etter oppdateringer"}</Button>}{pwa.update === "waiting" && <Button onClick={activatePwaUpdate}>Aktiver oppdatering</Button>}{pwa.update === "ready" && <Button onClick={() => setConfirmReload(true)}>Last siden på nytt</Button>}</div>
    </section>
    <p className="subtle">Installasjon gir en egen appåpning. Du trenger fortsatt nett for å hente og lagre private opplysninger; helsedata lagres ikke for frakoblet bruk.</p>
  </div></CardContent><Dialog open={confirmReload} onOpenChange={setConfirmReload}><DialogContent><DialogHeader><DialogTitle>Last siden på nytt?</DialogTitle><DialogDescription>Lagre journal og utkast først. En ny innlasting fjerner ulagrede skjemaendringer i dette vinduet og avbryter pågående opptak.</DialogDescription></DialogHeader><Button onClick={reloadPwa}>Ja, last siden på nytt</Button><Button variant="outline" onClick={() => setConfirmReload(false)}>Vent, jeg vil lagre først</Button></DialogContent></Dialog></Card>;
}

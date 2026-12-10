"use client";

import { useState } from "react";
import { Check, Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { activatePwaUpdate, checkPwaUpdate, installPwa, reloadPwa, usePwaLifecycle } from "@/components/pwa-registration";

export function PwaSettings() {
  const pwa = usePwaLifecycle();
  const [confirmReload, setConfirmReload] = useState(false);
  return <Card><CardHeader>
    <CardTitle><h3>Installering</h3></CardTitle>
    <CardDescription>Installer LifeHint for å åpne appen rett fra enheten. LifeHint trenger nettforbindelse.</CardDescription>
  </CardHeader><CardContent><div className="stack">
    <div className="stack">
      {pwa.install === "checking" && <p className="subtle">Sjekker om LifeHint kan installeres …</p>}
      {pwa.install === "installed" && <p className="wrap text-sm"><Check aria-hidden="true" className="size-4"/>LifeHint er installert.</p>}
      {pwa.install === "available" && <Button onClick={() => void installPwa()} disabled={pwa.installing}><Download data-icon="inline-start"/>{pwa.installing ? "Åpner installasjon …" : "Installer LifeHint"}</Button>}
      {(pwa.install === "unavailable" || pwa.install === "dismissed") && <p className="subtle">
        {pwa.ios ? "På iPhone eller iPad åpner du LifeHint i Safari. Trykk på Del og velg «Legg til på Hjem-skjerm»." : "Se etter «Installer LifeHint» i nettlesermenyen."}
      </p>}
      {pwa.installMessage && <p className="subtle" role="status">{pwa.installMessage}</p>}
    </div>
    <section aria-label="Oppdateringer av LifeHint" className="stack"><h3 className="section-label">Oppdateringer</h3>
      {pwa.updateMessage && <p className="text-sm" role="status">{pwa.updateMessage}</p>}
      <div className="wrap">{pwa.worker !== "unavailable" && pwa.worker !== "error" && <Button variant="outline" disabled={pwa.worker === "checking" || pwa.checkingUpdate || pwa.update === "activating"} onClick={() => void checkPwaUpdate()}><RefreshCw data-icon="inline-start"/>{pwa.checkingUpdate ? "Kontrollerer …" : "Se etter oppdateringer"}</Button>}{pwa.update === "waiting" && <Button onClick={activatePwaUpdate}>Aktiver oppdatering</Button>}{pwa.update === "ready" && <Button onClick={() => setConfirmReload(true)}>Last siden på nytt</Button>}</div>
    </section>
  </div></CardContent><Dialog open={confirmReload} onOpenChange={setConfirmReload}><DialogContent><DialogHeader><DialogTitle>Last siden på nytt?</DialogTitle><DialogDescription>Lagre journal og utkast først.</DialogDescription></DialogHeader><Button onClick={reloadPwa}>Ja, last siden på nytt</Button><Button variant="outline" onClick={() => setConfirmReload(false)}>Vent, jeg vil lagre først</Button></DialogContent></Dialog></Card>;
}

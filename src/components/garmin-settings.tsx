"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ErrorState, Loading, Panel, timeLabel } from "@/components/common";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ConnectionView, JobView } from "@/contracts";
import { useResource } from "@/hooks/use-resource";
import { api } from "@/lib/api-client";

const statusLabels = {
  connected: "Tilkoblet",
  disconnected: "Ikke tilkoblet",
  expired: "Nøkkelen har utløpt",
  error: "Feil med tilkoblingen",
} satisfies Record<ConnectionView["status"], string>;

export function GarminSettings() {
  const resource = useResource<{ connections: ConnectionView[] }>("connections");
  const [key, setKey] = useState("");
  const [connectError, setConnectError] = useState("");
  const [pending, setPending] = useState<"connect" | "sync" | "disconnect" | null>(null);
  const [removeData, setRemoveData] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const connection = resource.data?.connections.find((item) => item.provider === "garmin");
  const status = connection?.status ?? "disconnected";
  const connected = status === "connected";

  async function connect(event: FormEvent) {
    event.preventDefault();
    setPending("connect");
    setConnectError("");
    try {
      await api("connections/garmin", { method: "PUT", body: JSON.stringify({ apiKey: key.trim() }) });
      setKey("");
      toast.success("Garmin er tilkoblet.");
      resource.reload();
    } catch (error) {
      setConnectError(error instanceof Error ? error.message : "Kunne ikke koble til Garmin. Prøv igjen.");
    } finally {
      setPending(null);
    }
  }

  async function sync() {
    setPending("sync");
    try {
      const job = await api<JobView>("sync", { method: "POST", body: JSON.stringify({ provider: "garmin" }) });
      toast.success(job.message ?? "Synkronisering er satt i kø.");
      resource.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Kunne ikke starte synkronisering.");
    } finally {
      setPending(null);
    }
  }

  async function disconnect() {
    setPending("disconnect");
    try {
      await api("connections/garmin", { method: "DELETE", body: JSON.stringify({ deleteData: removeData }) });
      toast.success("Garmin er koblet fra.");
      setKey("");
      setConnectError("");
      setDisconnectOpen(false);
      resource.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Kunne ikke koble fra.");
    } finally {
      setPending(null);
    }
  }

  return <Panel headingLevel={3} title="Garmin">
    {resource.loading && <Loading/>}
    {resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}
    {resource.data && <div className="stack">
      <Badge variant="outline">{statusLabels[status]}</Badge>
      {connected && <p className="subtle">{connection?.lastSyncedAt ? `Sist synkronisert ${timeLabel(connection.lastSyncedAt)}` : "Venter på første synkronisering."}</p>}
      {status !== "disconnected" && connection?.error && <p className="subtle">{connection.error}</p>}
      {!connected && <form onSubmit={connect}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="garmin-key">Personlig API-nøkkel</FieldLabel>
            <Input id="garmin-key" type="password" autoComplete="off" value={key} onChange={(event) => { setKey(event.target.value); setConnectError(""); }} placeholder="Lim inn nøkkelen" required/>
            <FieldDescription>Lim inn den personlige API-nøkkelen fra Garmin Connect.</FieldDescription>
          </Field>
          {connectError && <ErrorState message={connectError}/>}
          <Button type="submit" disabled={!!pending || !key.trim()}>{pending === "connect" ? "Kontrollerer nøkkelen …" : "Koble til Garmin"}</Button>
        </FieldGroup>
      </form>}
      {status !== "disconnected" && <div className="wrap">
        {connected && <Button variant="outline" disabled={!!pending} onClick={sync}>{pending === "sync" ? "Starter synkronisering …" : "Synkroniser nå"}</Button>}
        <Dialog open={disconnectOpen} onOpenChange={(open) => { if (open) setRemoveData(false); setDisconnectOpen(open); }}>
          <DialogTrigger asChild><Button variant="ghost" disabled={!!pending}>Koble fra</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Koble fra Garmin?</DialogTitle>
              <DialogDescription>Importen stoppes. Du kan velge om du vil slette målingene du allerede har hentet.</DialogDescription>
            </DialogHeader>
            <Field orientation="horizontal">
              <Checkbox id="remove-garmin" checked={removeData} onCheckedChange={(value) => setRemoveData(value === true)}/>
              <FieldLabel htmlFor="remove-garmin">Slett importerte Garmin-data</FieldLabel>
            </Field>
            <Button variant="destructive" disabled={!!pending} onClick={disconnect}>Koble fra Garmin</Button>
          </DialogContent>
        </Dialog>
      </div>}
    </div>}
  </Panel>;
}

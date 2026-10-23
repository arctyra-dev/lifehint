"use client";

import type { ReactNode } from "react";
import { AlertCircle, Database, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Badge } from "@/components/ui/badge";
import type { SourceRef } from "@/contracts";

export function PageHeading({ title, description, action }: { title: string; description?: string; action?: ReactNode }) { return <header className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action}</header>; }
export function Panel({ title, description, children, className }: { title: string; description?: string; children: ReactNode; className?: string }) { return <Card className={className}><CardHeader><CardTitle>{title}</CardTitle>{description && <CardDescription>{description}</CardDescription>}</CardHeader><CardContent>{children}</CardContent></Card>; }
export function Loading() { return <div aria-label="Laster inn" role="status" className="grid gap-4"><Skeleton className="h-24 w-full"/><Skeleton className="h-48 w-full"/></div>; }
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) { return <Alert variant="destructive"><AlertCircle/><AlertTitle>Vi fikk ikke fullført handlingen</AlertTitle><AlertDescription>{message}{retry && <Button variant="outline" size="sm" onClick={retry}><RefreshCw data-icon="inline-start"/>Prøv igjen</Button>}</AlertDescription></Alert>; }
export function EmptyState({ title = "Ingen opplysninger ennå", children }: { title?: string; children?: ReactNode }) { return <Empty><EmptyHeader><EmptyMedia variant="icon"><Database/></EmptyMedia><EmptyTitle>{title}</EmptyTitle><EmptyDescription>{children ?? "Her vises opplysninger du registrerer selv eller henter fra en datakilde."}</EmptyDescription></EmptyHeader></Empty>; }
export function Source({ source }: { source: SourceRef }) { return <Badge variant="outline">{source.label ?? ({ garmin: "Garmin", manual: "Egenregistrert", sheet: "Søvnhistorikk", prototype: "Importert", demo: "Syntetisk demo", met: "MET", frost: "Frost" }[source.provider])}</Badge>; }
export function timeLabel(value: string | null) { return value ? new Date(value).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" }) : "Ikke synkronisert"; }
export function duration(seconds: number | null) { if (seconds === null) return "Ikke tilgjengelig"; return `${Math.floor(seconds / 3600)} t ${Math.round(seconds % 3600 / 60)} m`; }

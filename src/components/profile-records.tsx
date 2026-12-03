"use client";

import { useId, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, Panel } from "@/components/common";
import { formatDate } from "@/hooks/use-resource";
import { HealthRecordEditor } from "@/components/health-record-editor";
import type { ClinicalRecord, ProfileView,LabResultGroup } from "@/contracts";
import {LabGroupEditor} from './lab-group-editor';
import {LabGroupSort} from './lab-group-sort';
import { getHealthSection, healthTabs } from "@/lib/health-navigation";
import { HealthMetadataSummary,PreferenceMetadataBadges,explicitGoalCategory } from "@/components/health-metadata";
import { healthRecordFacts } from "@/domain/health-record-facts";
import styles from "./health-profile.module.css";
import { cn } from "@/lib/utils";

function needsReview(record: ClinicalRecord) {
  return record.needsReview === true || record.kind === "archive" || !["condition", "regimen", "lab", "goal", "preference"].includes(record.kind)
    || record.kind === "regimen" && !["medication", "supplement"].includes(record.subtype ?? "")
    || record.kind === "preference" && !["food", "training"].includes(record.subtype ?? "");
}
function ClinicalRow({ record, onSaved,labGroups }: { record: ClinicalRecord; onSaved?: () => void;labGroups?:LabResultGroup[] }) {
  const titleId = useId();
  const [metadataBusy,setMetadataBusy]=useState(false);
  const kind = ["condition", "regimen", "lab", "goal", "preference", "archive"].includes(record.kind) ? record.kind as "condition" | "regimen" | "lab" | "goal" | "preference" | "archive" : "archive";
  const facts=healthRecordFacts(record);
  return <article className={cn("clinical-card",styles.card)} aria-labelledby={titleId}><header className="clinical-card-heading"><div><h4 id={titleId}>{record.name}</h4>{record.kind!=="condition"&&record.kind!=="regimen"&&record.date && <p className="clinical-date"><CalendarDays aria-hidden="true"/><time dateTime={record.date.slice(0, 10)}>{formatDate(record.date.slice(0, 10))}</time></p>}{needsReview(record)&&<p className="subtle">Til gjennomgang</p>}</div><HealthRecordEditor record={record} kind={kind} onSaved={onSaved} disabled={metadataBusy} labGroups={labGroups}/></header>
    {facts.length>0&&<dl className={cn("clinical-facts",styles.facts)}>{facts.map(fact=><div key={fact.key}><dt>{fact.label}</dt><dd>{fact.value}{fact.unconfirmed&&<span className={styles.unconfirmed}>Ikke bekreftet</span>}</dd></div>)}</dl>}
    {record.kind==="goal"&&<HealthMetadataSummary record={record}/>}
    {record.kind==="preference"&&<PreferenceMetadataBadges record={record} onSaved={onSaved} onDraftChange={setMetadataBusy}/>}
    {record.notes && <div className="clinical-note"><p>{record.notes}</p></div>}
  </article>;
}

function LabGroups({records,groups,onSaved}:{records:ClinicalRecord[];groups:LabResultGroup[];onSaved?:()=>void}){
  const known=new Set(groups.map(group=>group.id)),ungrouped=records.filter(record=>!record.labGroupId||!known.has(record.labGroupId));
  const renderRecords=(rows:ClinicalRecord[])=>rows.length?<div className="clinical-list">{rows.map(record=><ClinicalRow key={record.id} record={record} labGroups={groups} onSaved={onSaved}/>)}</div>:<p className="subtle">Ingen prøvesvar i denne gruppen ennå.</p>;
  return <div className="flex min-w-0 flex-col gap-7"><div className="flex flex-wrap items-center gap-3"><LabGroupEditor onSaved={onSaved}/><p className="subtle">Velg grupper og rekkefølge selv.</p></div><LabGroupSort groups={groups} onSaved={()=>onSaved?.()} renderGroup={(group,handle)=><section aria-label={`Prøvesvargruppe ${group.name}`} className="flex min-w-0 flex-col gap-4"><div className="flex min-w-0 flex-wrap items-center gap-2">{handle}<h4 className="min-w-0 flex-1 break-words text-base font-semibold [overflow-wrap:anywhere]">{group.name}</h4><LabGroupEditor group={group} onSaved={onSaved}/><HealthRecordEditor kind="lab" labGroups={groups} initialGroupId={group.id} onSaved={onSaved}/></div>{renderRecords(records.filter(record=>record.labGroupId===group.id))}</section>}/><section aria-label="Prøvesvar uten gruppe" className="flex min-w-0 flex-col gap-4"><h4 className="text-base font-semibold">Uten gruppe</h4>{renderRecords(ungrouped)}</section></div>;
}

function GoalGroups({records,onSaved}:{records:ClinicalRecord[];onSaved?:()=>void}){
  const groups=[{category:"training",title:"Treningsmål"},{category:"nutrition",title:"Kostholdsmål"},{category:"weight",title:"Vektmål"},{category:"other",title:"Andre eller ikke kategorisert"}] as const;
  return <div className={styles.goalGroups}>{groups.map(group=>{
    const selected=records.filter(record=>{const category=explicitGoalCategory(record);return group.category==="other"?category==="other"||category===null:category===group.category;});
    return <section key={group.category} aria-label={group.title} className={styles.goalGroup}><h4 className={styles.goalHeading}>{group.title}</h4><div className="clinical-list">{selected.length?selected.map(record=><ClinicalRow key={record.id} record={record} onSaved={onSaved}/>):<p className="subtle">Ingen mål i denne gruppen ennå.</p>}</div></section>;
  })}</div>;
}

export function ProfileRecords({ profile, onSaved, section, onSectionChange }: { profile: ProfileView; onSaved?: () => void; section?: string; onSectionChange?: (id: string) => void }) {
  const all = [...profile.conditions, ...profile.regimens, ...profile.labResults, ...profile.goals, ...profile.preferences].filter(record=>!record.reviewedMapping);
  return <Panel title="Opplysninger om deg" description="Legg til og rett opplysninger om helsen din.">
    <Tabs {...(section ? { value: getHealthSection(section).tab } : { defaultValue: "conditions" })} onValueChange={value => { const tab = healthTabs.find(item => item.code === value); if (tab) onSectionChange?.(tab.sections[0].id); }}><TabsList className="health-tabs" aria-label="Helseopplysninger">{healthTabs.map(tab => <TabsTrigger value={tab.code} key={tab.code}>{tab.label}</TabsTrigger>)}</TabsList>
      {healthTabs.map(tab => <TabsContent value={tab.code} key={tab.code}><div className="flex flex-col gap-7">{tab.sections.map(section => {
        const records = all.filter(item => item.kind === section.actionKind && (!section.subtype || item.subtype === section.subtype));
        return <section key={section.id} id={`health-${section.id}`} className={cn("health-section",styles.section)} aria-label={section.title}><div className={cn("health-section-heading",styles.sectionHeading)}><h3 tabIndex={-1}>{section.title}</h3><HealthRecordEditor kind={section.actionKind} subtype={section.subtype} onSaved={onSaved} labGroups={profile.labGroups}/></div>{section.actionKind==='lab'?<LabGroups records={records} groups={profile.labGroups??[]} onSaved={onSaved}/>:section.actionKind==="goal"?<GoalGroups records={records} onSaved={onSaved}/>:<div className="clinical-list">{records.length ? records.map(item => <ClinicalRow key={item.id} record={item} onSaved={onSaved}/>) : <EmptyState title="Ingen opplysninger ennå">Du kan legge til opplysninger når du ønsker.</EmptyState>}</div>}</section>;
      })}</div></TabsContent>)}
    </Tabs>
  </Panel>;
}

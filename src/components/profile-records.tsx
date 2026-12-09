"use client";

import { useId, useState, type ReactNode } from "react";
import { CalendarDays,FlaskConical,HeartPulse,Pill,SlidersHorizontal,Target,type LucideIcon } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/common";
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
import { SectionDisclosure } from "@/components/section-disclosure";

const tabIcons:Record<string,LucideIcon>={conditions:HeartPulse,events:CalendarDays,regimens:Pill,labResults:FlaskConical,goals:Target,preferences:SlidersHorizontal};
const countSummary=(count:number,noun:'opplysning'|'prøvesvar'|'mål'='opplysning')=>`${count} ${noun==='opplysning'&&count!==1?'opplysninger':noun}`;

function ClinicalRow({ record, onSaved,labGroups }: { record: ClinicalRecord; onSaved?: () => void;labGroups?:LabResultGroup[] }) {
  const titleId = useId();
  const [metadataBusy,setMetadataBusy]=useState(false);
  const kind = ["condition", "regimen", "lab", "goal", "preference", "archive"].includes(record.kind) ? record.kind as "condition" | "regimen" | "lab" | "goal" | "preference" | "archive" : "archive";
  const facts=healthRecordFacts(record);
  const Heading = kind === "condition" ? "h3" : "h4";
  return <article className={cn("clinical-card",styles.card)} aria-labelledby={titleId}><header className="clinical-card-heading"><div><Heading id={titleId} className={styles.cardHeading}>{record.name}</Heading>{record.kind!=="condition"&&record.kind!=="regimen"&&record.date && <p className="clinical-date"><CalendarDays aria-hidden="true"/><time dateTime={record.date.slice(0, 10)}>{formatDate(record.date.slice(0, 10))}</time></p>}</div><HealthRecordEditor record={record} kind={kind} onSaved={onSaved} disabled={metadataBusy} labGroups={labGroups}/></header>
    {facts.length>0&&<dl className={cn("clinical-facts",styles.facts)}>{facts.map(fact=><div key={fact.key}><dt>{fact.label}</dt><dd>{fact.value}{fact.unconfirmed&&<span className={styles.unconfirmed}>Ikke bekreftet</span>}</dd></div>)}</dl>}
    {record.kind==="goal"&&<HealthMetadataSummary record={record}/>}
    {record.kind==="preference"&&<PreferenceMetadataBadges record={record} onSaved={onSaved} onDraftChange={setMetadataBusy}/>}
    {record.notes && <div className="clinical-note"><p>{record.notes}</p></div>}
  </article>;
}

function LabGroups({records,groups,onSaved}:{records:ClinicalRecord[];groups:LabResultGroup[];onSaved?:()=>void}){
  const known=new Set(groups.map(group=>group.id)),ungrouped=records.filter(record=>!record.labGroupId||!known.has(record.labGroupId));
  const visibleIds=groups.filter(group=>records.some(record=>record.labGroupId===group.id)).map(group=>group.id);
  const renderRecords=(rows:ClinicalRecord[])=><div className="clinical-list">{rows.map(record=><ClinicalRow key={record.id} record={record} labGroups={groups} onSaved={onSaved}/>)}</div>;
  return <div className="flex min-w-0 flex-col gap-7"><div className="flex flex-wrap items-center gap-3"><LabGroupEditor onSaved={onSaved}/><p className="subtle">Velg grupper og rekkefølge selv.</p></div><LabGroupSort groups={groups} visibleIds={visibleIds} onSaved={()=>onSaved?.()} renderGroup={(group,handle)=><div className="flex min-w-0 items-start gap-2">{handle}<SectionDisclosure title={group.name} summary={countSummary(records.filter(record=>record.labGroupId===group.id).length,'prøvesvar')} ariaLabel={`Prøvesvargruppe ${group.name}`} className="min-w-0 flex-1" actions={<><LabGroupEditor group={group} onSaved={onSaved}/><HealthRecordEditor kind="lab" labGroups={groups} initialGroupId={group.id} onSaved={onSaved}/></>}>{renderRecords(records.filter(record=>record.labGroupId===group.id))}</SectionDisclosure></div>}/>{ungrouped.length>0&&<SectionDisclosure title="Uten gruppe" summary={countSummary(ungrouped.length,'prøvesvar')} ariaLabel="Prøvesvar uten gruppe">{renderRecords(ungrouped)}</SectionDisclosure>}</div>;
}

function GoalGroups({records,onSaved}:{records:ClinicalRecord[];onSaved?:()=>void}){
  const groups=[{category:"training",title:"Treningsmål"},{category:"nutrition",title:"Kostholdsmål"},{category:"weight",title:"Vektmål"},{category:"other",title:"Andre eller ikke kategorisert"}] as const;
  return <div className={styles.goalGroups}>{groups.map(group=>{
    const selected=records.filter(record=>{const category=explicitGoalCategory(record);return group.category==="other"?category==="other"||category===null:category===group.category;});
    return <SectionDisclosure key={group.category} title={group.title} summary={countSummary(selected.length,'mål')} className={styles.goalGroup}><div className="clinical-list">{selected.length?selected.map(record=><ClinicalRow key={record.id} record={record} onSaved={onSaved}/>):<p className="subtle">Ingen mål i denne gruppen ennå.</p>}</div></SectionDisclosure>;
  })}</div>;
}

function HealthSection({ id, title, actions, children }: { id: string; title: string; actions?: ReactNode; children: ReactNode }) {
  const headingId = `health-${id}-heading`;
  return <section id={`health-${id}`} className="health-section" aria-labelledby={headingId}>
    <header className={styles.staticSectionHeader}><h2 id={headingId} tabIndex={-1}>{title}</h2>{actions}</header>
    {children}
  </section>;
}

export function ProfileRecords({ profile, onSaved, section, onSectionChange, events }: { profile: ProfileView; onSaved?: () => void; section?: string; onSectionChange?: (id: string) => void; events?: ReactNode }) {
  const all = [...profile.conditions, ...profile.regimens, ...profile.labResults, ...profile.goals, ...profile.preferences].filter(record=>!record.reviewedMapping);
  return <Tabs className={styles.profile} {...(section ? { value: getHealthSection(section).tab } : { defaultValue: "conditions" })} onValueChange={value => { const tab = healthTabs.find(item => item.code === value); if (tab) onSectionChange?.(tab.code === "preferences" ? "preferences" : tab.sections[0]?.id ?? tab.code); }}><TabsList className={styles.tabsList} aria-label="Helseopplysninger">{healthTabs.map(tab => {const Icon=tabIcons[tab.code];return <TabsTrigger className={styles.tab} value={tab.code} key={tab.code}><Icon aria-hidden="true"/><span>{tab.label}</span></TabsTrigger>;})}</TabsList>
    {healthTabs.map(tab => {
      const grouped = tab.sections.length > 1;
      const sections = tab.sections.map(section => {
        const records = all.filter(item => item.kind === section.actionKind && (!section.subtype || item.subtype === section.subtype));
        const actions = <HealthRecordEditor kind={section.actionKind} subtype={section.subtype} onSaved={onSaved} labGroups={profile.labGroups}/>;
        const content = section.actionKind === "goal" ? <GoalGroups records={records} onSaved={onSaved}/>
          : section.actionKind === "lab" ? <LabGroups records={records} groups={profile.labGroups ?? []} onSaved={onSaved}/>
            : <div className="clinical-list">{records.length ? records.map(item => <ClinicalRow key={item.id} record={item} onSaved={onSaved}/>) : <EmptyState title="Ingen opplysninger ennå">Du kan legge til opplysninger når du ønsker.</EmptyState>}</div>;

        return grouped
          ? <SectionDisclosure key={section.id} id={`health-${section.id}`} title={section.title} summary={countSummary(records.length)} className="health-section" actions={actions}>{content}</SectionDisclosure>
          : <HealthSection key={section.id} id={section.id} title={section.title} actions={actions}>{content}</HealthSection>;
      });

      return <TabsContent className={styles.tabContent} value={tab.code} key={tab.code}>
        {tab.code === "events" && <section id="health-events" className="health-section" aria-label="Sykdom, skade og hendelser">{events}</section>}
        {grouped ? <HealthSection id={tab.code} title={tab.label}><div className="flex flex-col gap-7">{sections}</div></HealthSection> : sections}
      </TabsContent>;
    })}
    </Tabs>;
}

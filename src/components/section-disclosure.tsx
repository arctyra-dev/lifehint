"use client";

import {useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {ChevronDown} from 'lucide-react';
import {cn} from '@/lib/utils';
import styles from './section-disclosure.module.css';

const revealEvent='lifehint:reveal-section';

/** Reveal nested sections before a caller moves focus or scrolls to an anchor. */
export async function revealSection(target:HTMLElement|null):Promise<void>{
  if(!target)return;
  let section:HTMLElement|null=target.closest('[data-section-disclosure]');
  while(section){
    section.dispatchEvent(new Event(revealEvent));
    section=section.parentElement?.closest<HTMLElement>('[data-section-disclosure]')??null;
  }
  await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
}

export interface SectionDisclosureProps {
  id?:string;
  title:string;
  ariaLabel?:string;
  headingLevel?:2|3|4;
  description?:string;
  summary?:string;
  icon?:ReactNode;
  actions?:ReactNode;
  defaultOpen?:boolean;
  className?:string;
  children?:ReactNode;
}

export function SectionDisclosure({id,title,ariaLabel,headingLevel=3,description,summary,icon,actions,defaultOpen=false,className,children}:SectionDisclosureProps){
  const generated=useId(),headingId=`${generated}-heading`,contentId=`${generated}-content`,descriptionId=`${generated}-description`,summaryId=`${generated}-summary`;
  const Heading=headingLevel===2?'h2':headingLevel===4?'h4':'h3';
  const [open,setOpen]=useState(defaultOpen);
  const root=useRef<HTMLElement>(null),content=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    const node=root.current;
    if(!node)return;
    const reveal=()=>setOpen(true);
    const hash=()=>{
      let anchor:string;
      try{anchor=decodeURIComponent(window.location.hash.slice(1));}catch{return;}
      const target=anchor?document.getElementById(anchor):null;
      if(!target||!node.contains(target))return;
      setOpen(true);
      requestAnimationFrame(()=>{if(target.isConnected)target.scrollIntoView({block:'start'});});
    };
    node.addEventListener(revealEvent,reveal);window.addEventListener('hashchange',hash);hash();
    return()=>{node.removeEventListener(revealEvent,reveal);window.removeEventListener('hashchange',hash);};
  },[]);
  function toggle(){
    if(open&&content.current?.contains(document.activeElement))trigger.current?.focus({preventScroll:true});
    setOpen(value=>!value);
  }
  const describedBy=[description?descriptionId:null,summary&&!open?summaryId:null].filter(Boolean).join(' ')||undefined;
  return <section ref={root} id={id} aria-label={ariaLabel} aria-labelledby={ariaLabel?undefined:headingId} data-section-disclosure data-state={open?'open':'closed'} className={cn(styles.section,className)}>
    <header className={styles.header}>
      <Heading id={headingId} tabIndex={-1} className={styles.heading}><button ref={trigger} type="button" aria-expanded={open} aria-controls={contentId} aria-describedby={describedBy} onClick={toggle} className={styles.trigger}><ChevronDown aria-hidden="true" className={styles.chevron}/>{icon&&<span aria-hidden="true" className={styles.icon}>{icon}</span>}<span>{title}</span></button>{summary&&<span id={summaryId} hidden={open} aria-hidden="true" className={styles.summary}>{summary}</span>}</Heading>
      {actions&&<div className={styles.actions}>{actions}</div>}
    </header>
    {description&&<p id={descriptionId} className={styles.description}>{description}</p>}
    <div ref={content} id={contentId} hidden={!open}>{children}</div>
  </section>;
}

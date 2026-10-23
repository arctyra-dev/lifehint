import {Body,Illumination,MoonPhase} from 'astronomy-engine';
import type {MoonPhase as Phase,MoonView} from '../contracts';
import {getStayTimeOptions} from '../lib/stay-time';

/** Geocentric illuminated fraction, at local noon; independent of weather measurements. */
export function calculateMoon(date:string,timeZone:string):MoonView|null{
 const options=getStayTimeOptions(`${date}T12:00`,timeZone);
 if(options.length!==1)return null;
 const referenceAt=options[0].instant,at=new Date(referenceAt);
 const angle=MoonPhase(at),illuminationPercent=Illumination(Body.Moon,at).phase_fraction*100;
 if(!Number.isFinite(angle)||!Number.isFinite(illuminationPercent)||illuminationPercent<0||illuminationPercent>100)return null;
 // Primary phase names cover a narrow neighborhood; the percentage retains precision.
 const phase:Phase=illuminationPercent<1?'new':illuminationPercent>99?'full':angle<85?'waxing_crescent':angle<=95?'first_quarter':angle<180?'waxing_gibbous':angle<265?'waning_gibbous':angle<=275?'last_quarter':'waning_crescent';
 return {phase,illuminationPercent,referenceAt,timeZone,calculation:'astronomy-engine-2.1.19'};
}

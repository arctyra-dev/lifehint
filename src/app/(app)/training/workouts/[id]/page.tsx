import {notFound} from 'next/navigation';
import {z} from 'zod';
import {WorkoutDetailPage} from '@/components/workout-detail';

export default async function WorkoutPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{version?:string|string[]}>}) {
  const {id}=await params;
  if(!z.string().uuid().safeParse(id).success)notFound();
  const {version}=await searchParams;
  if(version!==undefined&&(typeof version!=='string'||version!=='original'&&!z.string().uuid().safeParse(version).success))notFound();
  return <WorkoutDetailPage key={`${id}:${version??'current'}`} id={id} version={version as string|undefined}/>;
}

import {notFound} from 'next/navigation';
import {z} from 'zod';
import {Workouts} from '@/components/workouts';

export default async function TrainingProgramPage({params}:{params:Promise<{id:string}>}) {
  const {id}=await params;
  if(!z.string().uuid().safeParse(id).success)notFound();
  return <Workouts key={id} programId={id}/>;
}

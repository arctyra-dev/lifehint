import Link from 'next/link';
import {Breadcrumb,BreadcrumbList,BreadcrumbItem,BreadcrumbLink,BreadcrumbPage,BreadcrumbSeparator} from '@/components/ui/breadcrumb';

export function TrainingBreadcrumbs({program,current}:{program?:{id:string;name:string};current?:string}) {
  return <Breadcrumb className="mb-5"><BreadcrumbList>
    <BreadcrumbItem><BreadcrumbLink asChild><Link href="/training">Trening</Link></BreadcrumbLink></BreadcrumbItem>
    {program&&<><BreadcrumbSeparator/><BreadcrumbItem>{current?<BreadcrumbLink asChild><Link href={`/training/programs/${program.id}`}>{program.name}</Link></BreadcrumbLink>:<BreadcrumbPage>{program.name}</BreadcrumbPage>}</BreadcrumbItem></>}
    {current&&<><BreadcrumbSeparator/><BreadcrumbItem><BreadcrumbPage>{current}</BreadcrumbPage></BreadcrumbItem></>}
  </BreadcrumbList></Breadcrumb>;
}

import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';

function Breadcrumb(props: React.ComponentProps<'nav'>) {
  return <nav aria-label="Brødsmuler" data-slot="breadcrumb" {...props}/>;
}
function BreadcrumbList({className,...props}:React.ComponentProps<'ol'>) {
  return <ol data-slot="breadcrumb-list" className={cn('flex min-w-0 flex-wrap items-center gap-1.5 text-sm text-muted-foreground sm:gap-2.5',className)} {...props}/>;
}
function BreadcrumbItem({className,...props}:React.ComponentProps<'li'>) {
  return <li data-slot="breadcrumb-item" className={cn('inline-flex min-w-0 items-center gap-1.5 break-words',className)} {...props}/>;
}
function BreadcrumbLink({asChild,className,...props}:React.ComponentProps<'a'>&{asChild?:boolean}) {
  const Comp=asChild?Slot.Root:'a';
  return <Comp data-slot="breadcrumb-link" className={cn('break-words transition-colors hover:text-foreground focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring',className)} {...props}/>;
}
function BreadcrumbPage({className,...props}:React.ComponentProps<'span'>) {
  return <span data-slot="breadcrumb-page" role="link" aria-disabled="true" aria-current="page" className={cn('break-words font-normal text-foreground',className)} {...props}/>;
}
function BreadcrumbSeparator({children,className,...props}:React.ComponentProps<'li'>) {
  return <li data-slot="breadcrumb-separator" role="presentation" aria-hidden="true" className={cn('[&>svg]:size-3.5',className)} {...props}>{children??<ChevronRight/>}</li>;
}
export {Breadcrumb,BreadcrumbList,BreadcrumbItem,BreadcrumbLink,BreadcrumbPage,BreadcrumbSeparator};

import type { WorkoutProgram, WorkoutTemplateSummary } from './workouts';

export interface WorkoutTemplateGroup {
  program: WorkoutProgram | null;
  templates: WorkoutTemplateSummary[];
}

/** Program archive state hides its sessions without changing their own state. */
export function groupWorkoutTemplates(templates: WorkoutTemplateSummary[], programs: WorkoutProgram[], archived: boolean): WorkoutTemplateGroup[] {
  const groups: WorkoutTemplateGroup[] = [];
  for (const program of programs) {
    if (!archived && program.archived) continue;
    const members = templates.filter(template => template.programId === program.id && (archived && program.archived || template.archived === archived));
    if (!archived || program.archived || members.length > 0) groups.push({ program, templates: members });
  }
  const ungrouped = templates.filter(template => template.programId == null && template.archived === archived);
  if (ungrouped.length > 0) groups.push({ program: null, templates: ungrouped });
  return groups;
}

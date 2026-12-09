import "server-only";
import { trainingAgentTools } from "@/contracts/agent-training-tools";
import type { WorkoutTemplate } from "@/domain/workouts";
import type { WorkoutExecution } from "@/domain/workout-executions";
import { withUser, type Transaction } from "./db";
import { createExerciseTx, listExercises } from "./exercises";
import { assertCalendarDate, HttpError } from "./validation";
import {
  archiveWorkoutTemplateTx, createWorkoutProgramTx, createWorkoutTemplateTx, getWorkoutTemplate,
  listWorkoutPrograms, listWorkoutTemplates, renameWorkoutTemplateTx, setActivityWorkoutTx,
  setWorkoutExerciseOrderTx, setWorkoutTemplateProgramTx, updateWorkoutProgramTx,
} from "./workouts";
import {
  createWorkoutExecutionTx, getWorkoutExecution, getWorkoutExecutionTx, listWorkoutExecutions, updateWorkoutExecutionTx,
} from "./workout-executions";

import { createWorkoutVersionTx, listWorkoutVersions, workoutVersion } from "./workout-versions";

type TrainingToolName = keyof typeof trainingAgentTools;
const defaultLimit = 20;

function page<T>(rows: T[], limit = defaultLimit, offset = 0) {
  return {
    items: rows.slice(offset, offset + limit),
    nextOffset: offset + limit < rows.length ? offset + limit : null,
  };
}

export async function readTrainingAgentTool(userId: string, name: TrainingToolName, input: unknown) {
  switch (name) {
    case "list_workout_versions": {
      const { workoutId, limit, cursor } = trainingAgentTools[name].schema.parse(input);
      return listWorkoutVersions(userId, workoutId, { limit, cursor });
    }
    case "compare_workout_versions": {
      const { workoutId, fromVersionId, toVersionId } = trainingAgentTools[name].schema.parse(input);
      return withUser(userId, async tx => {
        const rows = await tx`select * from public.workout_versions where user_id=${userId} and template_id=${workoutId} and id in (${fromVersionId},${toVersionId})`;
        const from = rows.find(row => row.id === fromVersionId), to = rows.find(row => row.id === toVersionId);
        if (!from || !to) throw new HttpError(404, "NOT_FOUND", "Øktversjonen finnes ikke.");
        const [comparison] = await tx`select name is distinct from ${to.name}::text as name_changed,
          exercises is distinct from ${tx.json(to.exercises)}::jsonb as exercises_changed,
          format is distinct from ${to.format ? tx.json(to.format) : null}::jsonb as format_changed,
          exercise_order is distinct from ${to.exercise_order}::integer[] as order_changed
          from public.workout_versions where user_id=${userId} and template_id=${workoutId} and id=${fromVersionId}`;
        return { from: workoutVersion(from), to: workoutVersion(to), changed: {
          name: Boolean(comparison.name_changed), exercises: Boolean(comparison.exercises_changed),
          format: Boolean(comparison.format_changed), exerciseOrder: Boolean(comparison.order_changed),
        } };
      });
    }
    case "list_training_programs": {
      const { archived = false, limit, offset } = trainingAgentTools[name].schema.parse(input);
      const result = page((await listWorkoutPrograms(userId)).filter(program => program.archived === archived), limit, offset);
      return { programs: result.items, nextOffset: result.nextOffset };
    }
    case "list_workouts": {
      const { programId, archived = false, limit, offset } = trainingAgentTools[name].schema.parse(input);
      const matching = (await listWorkoutTemplates(userId)).filter(workout =>
        (workout.archived || !!workout.programArchived) === archived && (programId === undefined || (workout.programId ?? null) === programId),
      );
      const result = page(matching, limit, offset);
      return { workouts: result.items, nextOffset: result.nextOffset };
    }
    case "get_workout": {
      const { workoutId, versionId, cursor, limit } = trainingAgentTools[name].schema.parse(input);
      return getWorkoutTemplate(userId, workoutId, { version: versionId, cursor, limit });
    }
    case "list_workout_executions": {
      const { workoutId, versionId, cursor, limit } = trainingAgentTools[name].schema.parse(input);
      return listWorkoutExecutions(userId, workoutId, { versionId, cursor, limit });
    }
    case "get_workout_execution": {
      const { executionId } = trainingAgentTools[name].schema.parse(input);
      return { execution: await getWorkoutExecution(userId, executionId) };
    }
    case "search_exercises": {
      const query = trainingAgentTools[name].schema.parse(input);
      const { exercises, nextOffset } = await listExercises(userId, query);
      return {
        exercises: exercises.map(({ id, name, category, equipment, primaryMuscles }) => ({ id, name, category, equipment, primaryMuscles })),
        nextOffset,
      };
    }
    case "list_garmin_activities": {
      const { from, to, limit = defaultLimit, offset = 0 } = trainingAgentTools[name].schema.parse(input);
      assertCalendarDate(from);
      assertCalendarDate(to);
      if (to < from || Date.parse(to) - Date.parse(from) > 29 * 86_400_000) {
        throw new HttpError(400, "INVALID_RANGE", "Velg opptil 30 datoer.");
      }
      const rows = await withUser(userId, tx => tx`
        select a.id,a.name,a.start_at,a.duration_seconds,a.local_time_zone,
          (a.start_at at time zone a.local_time_zone)::date::text as local_date,
          l.template_id,l.version_id,coalesce(l.revision,0) as link_revision
        from public.activities a
        left join public.activity_workout_links l on l.user_id=a.user_id and l.activity_id=a.id
        where a.user_id=${userId} and a.source_provider='garmin'
          and (a.start_at at time zone a.local_time_zone)::date between ${from} and ${to}
        order by a.start_at desc,a.id desc limit ${limit + 1} offset ${offset}`);
      return {
        activities: rows.slice(0, limit).map(row => ({
          activityId: String(row.id), name: String(row.name), startAt: new Date(row.start_at).toISOString(),
          durationSeconds: Number(row.duration_seconds), date: String(row.local_date), timeZone: String(row.local_time_zone),
          workoutId: row.template_id ? String(row.template_id) : null, versionId: row.version_id ? String(row.version_id) : null,
          linkRevision: Number(row.link_revision),
        })),
        nextOffset: rows.length > limit ? offset + limit : null,
      };
    }
    default: throw new HttpError(400, "INVALID_INPUT", "Ugyldig leseverktøy for trening.");
  }
}

const completed = <T extends Record<string, unknown>>(data: T) => ({ status: "completed" as const, data });
function workoutResult(workout: WorkoutTemplate) {
  return completed({ workoutId: workout.id, versionId: workout.versionId, revision: workout.revision, programId: workout.programId, archived: workout.archived });
}
function executionResult(execution: WorkoutExecution) {
  return completed({ executionId: execution.id, workoutId: execution.templateId, versionId: execution.versionId, revision: execution.revision });
}

export async function writeTrainingAgentTool(tx: Transaction, userId: string, name: TrainingToolName, input: unknown) {
  switch (name) {
    case "create_exercise": {
      const exercise = await createExerciseTx(tx, userId, trainingAgentTools[name].schema.parse(input));
      return completed({ exerciseId: exercise.id, name: exercise.name, shared: true });
    }
    case "create_workout_version": {
      const { workoutId, ...content } = trainingAgentTools[name].schema.parse(input);
      const result = await createWorkoutVersionTx(tx, userId, workoutId, content);
      return completed({ workoutId, ...result });
    }
    case "create_training_program": {
      const program = await createWorkoutProgramTx(tx, userId, trainingAgentTools[name].schema.parse(input));
      return completed({ programId: program.id, revision: program.revision });
    }
    case "update_training_program": {
      const { programId, ...change } = trainingAgentTools[name].schema.parse(input);
      const program = await updateWorkoutProgramTx(tx, userId, programId, change);
      return completed({ programId: program.id, revision: program.revision, archived: program.archived });
    }
    case "create_workout":
      return workoutResult(await createWorkoutTemplateTx(tx, userId, trainingAgentTools[name].schema.parse(input)));
    case "update_workout": {
      const { workoutId, ...change } = trainingAgentTools[name].schema.parse(input);
      return workoutResult(await renameWorkoutTemplateTx(tx, userId, workoutId, change));
    }
    case "move_workout": {
      const { workoutId, ...change } = trainingAgentTools[name].schema.parse(input);
      return workoutResult(await setWorkoutTemplateProgramTx(tx, userId, workoutId, change));
    }
    case "set_workout_exercise_order": {
      const { workoutId, ...change } = trainingAgentTools[name].schema.parse(input);
      return workoutResult(await setWorkoutExerciseOrderTx(tx, userId, workoutId, change));
    }
    case "archive_workout": {
      const { workoutId, ...change } = trainingAgentTools[name].schema.parse(input);
      return workoutResult(await archiveWorkoutTemplateTx(tx, userId, workoutId, change));
    }
    case "create_workout_execution": {
      const { workoutId, ...execution } = trainingAgentTools[name].schema.parse(input);
      return executionResult(await createWorkoutExecutionTx(tx, userId, workoutId, execution));
    }
    case "update_workout_execution": {
      const { executionId, expectedRevision, requestId, observedAt, timeZone, notes, exercises } = trainingAgentTools[name].schema.parse(input);
      const current = await getWorkoutExecutionTx(tx, userId, executionId);
      return executionResult(await updateWorkoutExecutionTx(tx, userId, executionId, {
        expectedRevision, requestId, observedAt: observedAt ?? current.observedAt, timeZone: timeZone ?? current.timeZone,
        notes: notes ?? current.notes, exercises: exercises ?? current.exercises, activityId: current.activityId,
      }));
    }
    case "link_activity_to_workout": {
      const { activityId, ...change } = trainingAgentTools[name].schema.parse(input);
      const link = await setActivityWorkoutTx(tx, userId, activityId, change);
      return completed({ activityId, workoutId: link.templateId, versionId: link.versionId ?? null, revision: link.revision });
    }
    default: throw new HttpError(400, "INVALID_INPUT", "Ugyldig skriveverktøy for trening.");
  }
}

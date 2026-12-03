-- Session-wide prescriptions are immutable content. Absence is deliberately
-- nullable: existing workouts retain their original exercises and meaning.
alter table public.workout_templates add column format jsonb;

create or replace function private.audit_workout_change() returns trigger language plpgsql set search_path='' as $$
begin
  if new.user_id<>old.user_id or new.id<>old.id or new.created_at<>old.created_at then
    raise exception 'workout identity is immutable' using errcode='42501';
  end if;
  if tg_table_name='workout_templates' then
    if new.name<>old.name or new.exercises<>old.exercises or new.format is distinct from old.format then
      raise exception 'workout template content is immutable' using errcode='42501';
    end if;
    if new.archived_at is not distinct from old.archived_at and new.program_id is not distinct from old.program_id then return old; end if;
  elsif tg_table_name='workout_programs' then
    if new.name is not distinct from old.name and new.archived_at is not distinct from old.archived_at then return old; end if;
  else
    if new.activity_id<>old.activity_id then raise exception 'workout activity is immutable' using errcode='42501'; end if;
    if new.template_id is not distinct from old.template_id then return old; end if;
  end if;
  new.revision:=old.revision+1;
  new.known_at:=clock_timestamp(); new.updated_at:=new.known_at;
  insert into public.source_revisions(user_id,record_table,record_id,before_record,after_record,before_known_at,known_at)
    values(old.user_id,tg_table_name,old.id,to_jsonb(old),to_jsonb(new),old.known_at,new.known_at);
  return new;
end;
$$;
revoke all on function private.audit_workout_change() from public,anon,authenticated;

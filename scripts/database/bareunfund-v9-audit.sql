begin;
create table public.bareunfund_v9_events(
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 report_id uuid not null references public.bareunfund_reports(id) on delete cascade,
 kind text not null check(kind in ('outcome_recorded','reminder_created','reminder_read')),
 actor uuid,
 occurred_at timestamptz not null default now()
);
create index bf_v9_events_owner on public.bareunfund_v9_events(user_id,occurred_at);
alter table public.bareunfund_v9_events enable row level security;
revoke all on public.bareunfund_v9_events from public,anon,authenticated;
grant select on public.bareunfund_v9_events to authenticated;
create policy bf_v9_event_owner on public.bareunfund_v9_events for select to authenticated using(user_id=(select auth.uid()));
create function public.bareunfund_v9_event_capture() returns trigger
language plpgsql security definer set search_path='' as $$
declare event_kind text;
begin
 if TG_TABLE_NAME='bareunfund_outcomes' then event_kind='outcome_recorded';
 elsif TG_OP='INSERT' then event_kind='reminder_created';
 elsif new.read_at is distinct from old.read_at then event_kind='reminder_read';
 else return new;
 end if;
 insert into public.bareunfund_v9_events(user_id,report_id,kind,actor)
 values(new.user_id,new.report_id,event_kind,(select auth.uid()));
 return new;
end $$;
revoke all on function public.bareunfund_v9_event_capture() from public,anon,authenticated;
create trigger bf_outcome_event after insert on public.bareunfund_outcomes for each row execute function public.bareunfund_v9_event_capture();
create trigger bf_reminder_event after insert or update on public.bareunfund_reminders for each row execute function public.bareunfund_v9_event_capture();
commit;

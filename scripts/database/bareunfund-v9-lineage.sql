begin;
alter table public.bareunfund_outcomes add column outcome_key uuid not null default gen_random_uuid();
alter table public.bareunfund_reminders add column context_key uuid not null default gen_random_uuid();
create unique index bf_reminder_context on public.bareunfund_reminders(user_id,context_key,template);
create index bf_outcome_context on public.bareunfund_outcomes(user_id,outcome_key,created_at desc);
create or replace function public.bareunfund_v9_saved_report() returns trigger
language plpgsql security definer set search_path='' as $$
declare o jsonb; day date; family uuid; outcome_id uuid;
begin
 day=(new.created_at at time zone 'Asia/Seoul')::date;
 family=case when new.report->>'lineageId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then (new.report->>'lineageId')::uuid else new.id end;
 insert into public.bareunfund_reminders(report_id,user_id,context_key,template,due_on)
 values(new.id,new.user_id,family,'progress_21',day+21),(new.id,new.user_id,family,'result_45',day+45),(new.id,new.user_id,family,'recheck_90',day+90)
 on conflict(user_id,context_key,template) do update set report_id=excluded.report_id;
 o=new.report->'outcome';
 if o is not null and o<>'null'::jsonb then
   outcome_id=case when o->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then (o->>'id')::uuid else new.id end;
   insert into public.bareunfund_outcomes(report_id,user_id,outcome_key,state,institution,target,approved,reason,satisfaction)
   values(new.id,new.user_id,outcome_id,o->>'state',o->>'institution',(o->>'target')::numeric,(o->>'approved')::numeric,coalesce(o->>'reason',''),o->>'satisfaction');
   if o->>'state'='부결' or o->>'satisfaction'='불만' then
     insert into public.bareunfund_reminders(report_id,user_id,context_key,template,due_on) values(new.id,new.user_id,outcome_id,'review_now',day)
     on conflict(user_id,context_key,template) do update set report_id=excluded.report_id;
   end if;
 end if;
 return new;
end $$;
create or replace function public.bareunfund_v9_statistics() returns jsonb
language plpgsql security definer set search_path='' as $$
declare results jsonb; satisfaction_results jsonb;
begin
 if not exists(select 1 from public.bareunfund_operators where user_id=(select auth.uid())) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 with latest as(select distinct on(user_id,outcome_key) * from public.bareunfund_outcomes order by user_id,outcome_key,created_at desc,report_id)
 select coalesce(jsonb_agg(x),'[]'::jsonb) into results from (select state,count(*) as count from latest group by state order by state) x;
 with latest as(select distinct on(user_id,outcome_key) * from public.bareunfund_outcomes order by user_id,outcome_key,created_at desc,report_id)
 select coalesce(jsonb_agg(x),'[]'::jsonb) into satisfaction_results from (select satisfaction,count(*) as count from latest group by satisfaction order by satisfaction) x;
 return jsonb_build_object('basis','이용자 입력 결과 · 같은 결과의 보고서 사본은 중복 제외 · 기관 증빙 미검증',
 'outcomes',results,'satisfaction',satisfaction_results,
 'dueReminders',(select count(*) from public.bareunfund_reminders where read_at is null and due_on<=(now() at time zone 'Asia/Seoul')::date));
end $$;
commit;

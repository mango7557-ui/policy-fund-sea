begin;
create table public.bareunfund_outcomes (
 report_id uuid primary key references public.bareunfund_reports(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 state text not null check(state in ('미신청','신청/심사중','추가서류','일부승인','승인','부결','예산소진','철회')),
 institution text not null check(length(institution) between 1 and 100),
 target numeric not null check(target between 0 and 1000000000),
 approved numeric not null check(approved between 0 and 1000000000),
 reason text not null check(length(reason)<=1000),
 satisfaction text not null check(satisfaction in ('미응답','만족','보통','불만')),
 created_at timestamptz not null default now()
);
create index bf_outcomes_owner on public.bareunfund_outcomes(user_id,created_at);
alter table public.bareunfund_outcomes enable row level security;
revoke all on public.bareunfund_outcomes from public,anon,authenticated;
grant select on public.bareunfund_outcomes to authenticated;
create policy bf_outcome_owner on public.bareunfund_outcomes for select to authenticated using(user_id=(select auth.uid()));

create table public.bareunfund_reminders (
 id uuid primary key default gen_random_uuid(),
 report_id uuid not null references public.bareunfund_reports(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 template text not null check(template in ('progress_21','result_45','review_now','recheck_90')),
 due_on date not null,
 read_at timestamptz,
 unique(report_id,template)
);
create index bf_reminders_owner_due on public.bareunfund_reminders(user_id,due_on);
alter table public.bareunfund_reminders enable row level security;
revoke all on public.bareunfund_reminders from public,anon,authenticated;
grant select,update(read_at) on public.bareunfund_reminders to authenticated;
create policy bf_reminder_owner on public.bareunfund_reminders for select to authenticated using(user_id=(select auth.uid()));
create policy bf_reminder_read on public.bareunfund_reminders for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create function public.bareunfund_v9_saved_report() returns trigger
language plpgsql security definer set search_path='' as $$
declare o jsonb; day date;
begin
 day=(new.created_at at time zone 'Asia/Seoul')::date;
 insert into public.bareunfund_reminders(report_id,user_id,template,due_on)
 values(new.id,new.user_id,'progress_21',day+21),(new.id,new.user_id,'result_45',day+45),(new.id,new.user_id,'recheck_90',day+90);
 o=new.report->'outcome';
 if o is not null and o<>'null'::jsonb then
   insert into public.bareunfund_outcomes(report_id,user_id,state,institution,target,approved,reason,satisfaction)
   values(new.id,new.user_id,o->>'state',o->>'institution',(o->>'target')::numeric,(o->>'approved')::numeric,coalesce(o->>'reason',''),o->>'satisfaction');
   if o->>'state'='부결' or o->>'satisfaction'='불만' then
     insert into public.bareunfund_reminders(report_id,user_id,template,due_on) values(new.id,new.user_id,'review_now',day);
   end if;
 end if;
 return new;
end $$;
revoke all on function public.bareunfund_v9_saved_report() from public,anon,authenticated;
create trigger bf_v9_saved_report after insert on public.bareunfund_reports
for each row execute function public.bareunfund_v9_saved_report();

create function public.bareunfund_v9_statistics() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.bareunfund_operators where user_id=(select auth.uid())) then
  raise exception 'Operator access required' using errcode='42501';
 end if;
 return jsonb_build_object(
   'basis','보고서에 이용자가 입력한 결과 · 기관 증빙 미검증',
   'outcomes',(select coalesce(jsonb_agg(x),'[]'::jsonb) from (select state,count(*) as count from public.bareunfund_outcomes group by state order by state) x),
   'satisfaction',(select coalesce(jsonb_agg(x),'[]'::jsonb) from (select satisfaction,count(*) as count from public.bareunfund_outcomes group by satisfaction order by satisfaction) x),
   'dueReminders',(select count(*) from public.bareunfund_reminders where read_at is null and due_on<=(now() at time zone 'Asia/Seoul')::date)
 );
end $$;
revoke all on function public.bareunfund_v9_statistics() from public,anon;
grant execute on function public.bareunfund_v9_statistics() to authenticated;
commit;

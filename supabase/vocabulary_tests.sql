-- 이든학원 단어시험관리. 기존 schema.sql의 students, learning_records, current_app_role() 사용.
begin;

create table if not exists public.vocabulary_books (
  id text primary key,
  title text not null check (length(btrim(title)) between 1 and 60),
  level text not null default '',
  textbook text not null default '',
  unit text not null default '',
  teacher text not null default '',
  class_name text not null default '',
  words jsonb not null default '[]' check (jsonb_typeof(words) = 'array' and jsonb_array_length(words) <= 500),
  created_at date not null default current_date
);

create table if not exists public.vocabulary_assignments (
  id text primary key,
  book_id text not null references public.vocabulary_books(id),
  student_id bigint references public.students(id),
  class_name text,
  assigned_at date not null default current_date,
  check ((student_id is not null and class_name is null) or
         (student_id is null and btrim(coalesce(class_name,'')) <> '' and class_name <> '반 미배정')),
  unique (book_id, student_id),
  unique (book_id, class_name)
);

create table if not exists public.vocabulary_results (
  id text primary key,
  book_id text not null references public.vocabulary_books(id),
  student_id bigint not null references public.students(id),
  exam_date date not null,
  scope text not null check (length(btrim(scope)) between 1 and 100),
  kind text not null,
  total integer check (total between 1 and 5000),
  wrong_words text[] not null,
  pending text[] not null,
  score integer not null check (score between 0 and 100),
  action text not null default '',
  note text not null default '',
  review_date date,
  source_id text unique references public.vocabulary_results(id),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  check (pending <@ wrong_words),
  check (review_date is null or review_date > exam_date),
  check (cardinality(pending) = 0 or review_date is not null),
  check (total is null or (cardinality(wrong_words) <= total and
    score = round(100.0 * (total - cardinality(wrong_words)) / total)))
);
create index if not exists vocabulary_student_dates on public.vocabulary_results(student_id, exam_date desc);

do $$
declare table_name text;
begin
  foreach table_name in array array['vocabulary_books','vocabulary_assignments','vocabulary_results'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select, insert, update on public.%I to authenticated', table_name);
    execute format('drop policy if exists vocabulary_admin on public.%I', table_name);
    execute format('create policy vocabulary_admin on public.%I for all to authenticated
      using ((select public.current_app_role()) = ''admin'')
      with check ((select public.current_app_role()) = ''admin'')', table_name);
  end loop;
end $$;

-- 반 이름 변경이나 삭제 시 배정만 정리하고 시험 이력은 보존한다.
create or replace function public.vocabulary_class_change()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from public.vocabulary_assignments where class_name = old.name;
    update public.vocabulary_books set class_name = '' where class_name = old.name;
    return old;
  end if;
  if old.name is distinct from new.name then
    update public.vocabulary_assignments set class_name = new.name where class_name = old.name;
    update public.vocabulary_books set class_name = new.name where class_name = old.name;
  end if;
  return new;
end $$;
revoke all on function public.vocabulary_class_change() from public, anon, authenticated;
grant delete on public.vocabulary_assignments to authenticated;
drop trigger if exists vocabulary_class_change on public.academy_classes;
create trigger vocabulary_class_change after update of name or delete on public.academy_classes
for each row execute function public.vocabulary_class_change();

-- 한 번의 요청에서 교재, 배정, 시험, 학습기록을 함께 저장한다.
create or replace function public.save_vocabulary(batch jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  exam public.vocabulary_results%rowtype;
  previous public.vocabulary_results%rowtype;
  importing boolean := coalesce((batch->>'importing')::boolean,false);
begin
  if public.current_app_role() is distinct from 'admin' then
    raise exception 'Administrator required' using errcode = '42501';
  end if;
  for item in select * from jsonb_array_elements(batch->'books') loop
    insert into public.vocabulary_books(id,title,level,textbook,unit,teacher,class_name,words,created_at)
    values (item->>'id', item->>'title', coalesce(item->>'level',''), coalesce(item->>'textbook',''),
      coalesce(item->>'unit',''), coalesce(item->>'teacher',''), coalesce(item->>'className',''),
      item->'words', (item->>'createdAt')::date) on conflict (id) do nothing;
  end loop;
  for item in select * from jsonb_array_elements(batch->'assignments') loop
    insert into public.vocabulary_assignments(id,book_id,student_id,class_name,assigned_at)
    values (item->>'id',item->>'bookId',(item->>'studentId')::bigint,
      case when item->>'targetType' = '반' then item->>'targetValue' end,
      (item->>'assignedAt')::date) on conflict do nothing;
  end loop;
  for item in select * from jsonb_array_elements(batch->'results') loop
    if exists (select 1 from public.vocabulary_results where id = item->>'id') then continue; end if;
    if not importing and item->>'total' is null then raise exception 'Missing total'; end if;
    if item->>'sourceId' is not null and not importing then
      select * into strict previous from public.vocabulary_results where id = item->>'sourceId' for update;
      if previous.revision is distinct from (item->>'sourceRevision')::integer
        or previous.student_id <> (item->>'studentId')::bigint or previous.book_id <> item->>'bookId'
        or previous.exam_date > (item->>'date')::date or cardinality(previous.pending) = 0
        or cardinality(previous.pending) <> (item->>'total')::integer
        or not (array(select jsonb_array_elements_text(item->'wrongWords')) <@ previous.pending) then
        raise exception 'Review changed' using errcode = '40001';
      end if;
      update public.vocabulary_results set pending = '{}', revision = revision + 1 where id = previous.id;
      update public.learning_records set homework = '재시험 완료'
        where id = previous.id and student_id = previous.student_id;
    end if;
    insert into public.vocabulary_results(id,book_id,student_id,exam_date,scope,kind,total,
      wrong_words,pending,score,action,note,review_date,source_id)
    values (item->>'id',item->>'bookId',(item->>'studentId')::bigint,(item->>'date')::date,
      item->>'scope',item->>'kind',(item->>'total')::integer,
      array(select jsonb_array_elements_text(item->'wrongWords')),
      array(select jsonb_array_elements_text(item->'pending')),
      (item->>'score')::integer,coalesce(item->>'action',''),coalesce(item->>'note',''),
      nullif(item->>'reviewDate','')::date,item->>'sourceId')
    on conflict (id) do nothing returning * into exam;
    if not found then continue; end if;
    insert into public.learning_records(id,student_id,record_date,progress,homework,level,memo)
    select exam.id, exam.student_id, exam.exam_date, '단어시험 · ' || title || ' · ' || exam.scope,
      case when cardinality(exam.wrong_words) = 0 then '오답 없음'
        when cardinality(exam.pending) = 0 then '복습 완료'
        else coalesce(nullif(exam.action,''),'오답 복습') || ' · ' || exam.review_date end,
      case when exam.score >= 90 then '매우 좋음' when exam.score >= 80 then '좋음'
        when exam.score >= 70 then '보통' else '보완 필요' end,
      exam.score || '점 · 오답 ' || cardinality(exam.wrong_words) || '개'
    from public.vocabulary_books where id = exam.book_id
    on conflict (id) do nothing;
  end loop;
  if batch ? 'review' then
    item := batch->'review';
    update public.vocabulary_results set
      pending = array(select jsonb_array_elements_text(item->'pending')),
      review_date = (item->>'reviewDate')::date, revision = revision + 1
    where id = item->>'id' and revision = (item->>'revision')::integer
      and array(select jsonb_array_elements_text(item->'pending')) <@ pending
    returning * into exam;
    if not found then raise exception 'Review changed' using errcode = '40001'; end if;
    update public.learning_records set homework =
      case when cardinality(exam.pending) = 0 then '복습 완료'
        else coalesce(nullif(exam.action,''),'오답 복습') || ' · ' || exam.review_date end
    where id = exam.id and student_id = exam.student_id;
  end if;
  return true;
end $$;
revoke all on function public.save_vocabulary(jsonb) from public, anon;
grant execute on function public.save_vocabulary(jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;

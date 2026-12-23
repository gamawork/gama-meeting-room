-- 建表前後的核對（W-1223-db-tables）。唯讀，還沒建表也能跑。執行前、執行後各跑一次，用 diff 比：
--   ssh -i ~/.ssh/id_ed25519_gama_vm gama@10.10.2.96 'docker exec -i supabase-db psql -U postgres -X -At -v ON_ERROR_STOP=1' \
--     < docs/ideas/vm-migration/scripts/check-tables.sql > /tmp/before.txt      # 執行後存成 /tmp/after.txt
-- 怎麼看：
--   1.「bookings」那段前後要完全一樣（trigger 那行除外）。期間剛好有同事預約，筆數與雜湊會變：看「最晚建立」是不是剛剛，再跑一次確認。
--   2.「判定」那段建完要全部是 OK；「還沒建」代表那份 SQL 還沒跑；出現「不對」就停下來處理，先不要部署。
set default_transaction_read_only = on;
set timezone = 'UTC';
set datestyle = 'ISO, MDY';

\echo '## bookings'
select '筆數 ' || count(*) from public.bookings;
select '雜湊 ' || md5(coalesce(string_agg(b::text, E'\n' order by b.id), '')) from public.bookings b;
select '最晚建立 ' || coalesce(max(created_at)::text, '（無）') from public.bookings;
select '約束 ' || conname || ' ' || pg_get_constraintdef(oid) from pg_constraint
 where conrelid = 'public.bookings'::regclass and contype <> 'n' order by conname;
select 'RLS 政策數 ' || count(*) from pg_policies where schemaname = 'public' and tablename = 'bookings';
select '即時同步 ' || count(*) from pg_publication_tables
 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bookings';
select 'trigger ' || coalesce(string_agg(tgname, ',' order by tgname), '（無）') from pg_trigger
 where tgrelid = 'public.bookings'::regclass and not tgisinternal;

\echo '## 新表筆數'
select to_regclass('public.booking_changes') is not null as has_booking_changes,
       to_regclass('public.members') is not null as has_members,
       to_regclass('public.member_teams') is not null as has_member_teams,
       to_regclass('public.rooms') is not null as has_rooms
\gset
\if :has_booking_changes
select 'booking_changes ' || count(*) from public.booking_changes;
\endif
\if :has_members
select 'members ' || count(*) || '（在職 ' || count(*) filter (where active) || '、有信箱帳號 ' || count(email_account) || '）' from public.members;
\endif
\if :has_member_teams
select 'member_teams ' || count(*) from public.member_teams;
\endif
\if :has_rooms
select 'rooms ' || count(*) || '（啟用 ' || count(*) filter (where active) || '）' from public.rooms;
\endif

\echo '## 權限（表｜角色｜權限；欄位權限寫成 表.欄位）'
select format('%s｜%s｜%s', c.relname, coalesce(r.rolname, 'public'), string_agg(a.privilege_type, ',' order by a.privilege_type))
  from pg_class c cross join lateral aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee
 where c.relnamespace = 'public'::regnamespace
   and c.relname in ('bookings', 'booking_changes', 'booking_changes_id_seq', 'members', 'member_teams', 'rooms')
   and a.grantee <> c.relowner
 group by c.relname, r.rolname order by 1;
select format('%s.%s｜%s｜%s', c.relname, t.attname, coalesce(r.rolname, 'public'), string_agg(a.privilege_type, ',' order by a.privilege_type))
  from pg_class c join pg_attribute t on t.attrelid = c.oid cross join lateral aclexplode(t.attacl) a left join pg_roles r on r.oid = a.grantee
 where c.relnamespace = 'public'::regnamespace and c.relname in ('members', 'booking_changes')
 group by c.relname, t.attname, r.rolname order by 1;

\echo '## 判定'
with web as (select unnest(array['anon', 'authenticated']) as role),
all_privs as (select 'select, insert, update, delete, truncate, references, trigger'::text as p),
t as (select to_regclass('public.booking_changes') as changes, to_regclass('public.booking_changes_id_seq') as seq,
             to_regprocedure('public.log_booking_change()') as fn, to_regclass('public.members') as members,
             to_regclass('public.member_teams') as teams, to_regclass('public.rooms') as rooms),
checks(ord, name, built, ok) as (
  select 1, '網頁金鑰碰不到異動紀錄（表、流水號、函式）', changes is not null,
         (select not bool_or(has_table_privilege(role, changes, p) or has_any_column_privilege(role, changes, 'select, insert, update, references')
                             or has_sequence_privilege(role, seq, 'usage, select, update') or has_function_privilege(role, fn, 'execute'))
            from web, all_privs)
    from t
  union all
  select 2, '改、刪預約會留紀錄（trigger 在而且啟用）', changes is not null,
         exists (select 1 from pg_trigger where tgrelid = 'public.bookings'::regclass and tgfoid = fn and tgenabled = 'O')
    from t
  union all
  select 3, '網頁金鑰讀得到名單、分組、會議室', members is not null,
         (select bool_and(has_column_privilege(role, members, 'name', 'select') and has_column_privilege(role, members, 'active', 'select')
                          and has_table_privilege(role, teams, 'select') and has_table_privilege(role, rooms, 'select')) from web)
    from t
  union all
  select 4, '網頁金鑰不能改名單、分組、會議室', members is not null,
         (select not bool_or(has_table_privilege(role, x, 'insert, update, delete, truncate, references, trigger')
                             or has_any_column_privilege(role, x, 'insert, update, references'))
            from web, unnest(array[members, teams, rooms]) x)
    from t
  union all
  select 5, '網頁金鑰讀不到信箱帳號', members is not null,
         (select not bool_or(has_column_privilege(role, members, 'email_account', 'select')) from web)
    from t
  union all
  select 6, '新表都開著 RLS', changes is not null or members is not null,
         (select bool_and(relrowsecurity) from pg_class where oid in (changes, members, teams, rooms))
    from t
  union all
  select 7, '新表沒有進即時同步', changes is not null or members is not null,
         not exists (select 1 from pg_publication_tables where schemaname = 'public'
                      and tablename in ('booking_changes', 'members', 'member_teams', 'rooms'))
    from t
)
select name || '：' || case when not built then '還沒建' when ok then 'OK' else '不對' end from checks order by ord;

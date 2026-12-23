-- bookings 資料核對值（W-1106-vm-migration 驗收 4；正式切換時重用）
-- 雲端與地端各跑一次，輸出用 diff 比對。唯讀。
-- 執行時要給隨機樣本 id：psql -v sample_id=<uuid> ...
-- 備份與還原演練另外加 -v with_tables=1，多核對異動紀錄與名單的表（W-1223-db-tables）。還沒建的表整段不印，
-- 所以舊格式的備份（只有 bookings）拿來演練時，輸出仍跟當時的 verify.txt 相同；不給這個參數就只核對 bookings（雲端比對用）。
-- 時區與日期格式寫死，避免兩邊 session 設定不同造成文字不一致。
set default_transaction_read_only = on;
set timezone = 'UTC';
set datestyle = 'ISO, MDY';

\echo '## 總筆數'
select count(*) from public.bookings;

\echo '## 日期範圍'
select coalesce(min(date)::text, '') || ' ~ ' || coalesce(max(date)::text, '') from public.bookings;

\echo '## 全表雜湊（依 id 排序、每列文字串起來的 md5）'
select md5(coalesce(string_agg(b::text, E'\n' order by b.id), '')) from public.bookings b;

\echo '## 頭：最早建立的一筆'
select b::text from public.bookings b order by b.created_at nulls first, b.id limit 1;

\echo '## 尾：最晚建立的一筆'
select b::text from public.bookings b order by b.created_at desc nulls last, b.id desc limit 1;

\echo '## 隨機樣本'
select b::text from public.bookings b where b.id = :'sample_id';

\if :{?with_tables}
select to_regclass('public.booking_changes') is not null as has_booking_changes,
       to_regclass('public.members') is not null as has_members,
       to_regclass('public.member_teams') is not null as has_member_teams,
       to_regclass('public.rooms') is not null as has_rooms
\gset
\if :has_booking_changes
\echo '## booking_changes 筆數與雜湊'
select count(*) || ' ' || md5(coalesce(string_agg(t::text, E'\n' order by t.id), '')) from public.booking_changes t;
\endif
\if :has_members
\echo '## members 筆數與雜湊'
select count(*) || ' ' || md5(coalesce(string_agg(t::text, E'\n' order by t.id), '')) from public.members t;
\endif
\if :has_member_teams
\echo '## member_teams 筆數與雜湊'
select count(*) || ' ' || md5(coalesce(string_agg(t::text, E'\n' order by t.name collate "C"), '')) from public.member_teams t;
\endif
\if :has_rooms
\echo '## rooms 筆數與雜湊'
select count(*) || ' ' || md5(coalesce(string_agg(t::text, E'\n' order by t.id collate "C"), '')) from public.rooms t;
\endif
\endif

-- 預約異動紀錄（MTG-10，W-1223-db-tables；規則正本 docs/預約異動紀錄.md）
-- 作用：bookings 每一筆被改、被刪，資料庫自動記一列到 booking_changes（改前、改後整列）。
--
-- 【怎麼執行】只新增，不動 bookings 的欄位、資料與約束。整份包在一個交易，任何一步失敗就全部還原；重複執行會停在第一步。
--   1. 先跑一次備份：VM 上 bash ~/ops/backup-db.sh
--   2. 在本機 repo 根目錄用 Git Bash（不要用 PowerShell 的管線，中文會壞）：
--      ssh -i ~/.ssh/id_ed25519_gama_vm gama@10.10.2.96 'docker exec -i supabase-db psql -U postgres -X -v ON_ERROR_STOP=1' \
--        < docs/ideas/vm-migration/scripts/booking-changes.sql
--   3. 執行前後各跑一次 check-tables.sql 核對（用法見該檔檔頭）。
--   建 trigger 要等進行中的預約寫入結束，等超過 5 秒會放棄並還原，再跑一次即可。
--
-- 【怎麼用】在資料庫後台（Studio）的 SQL Editor，或 VM 上的 psql 執行。
--
-- ▼ 查某場會議何時被改、被刪（換掉「關鍵字」；也可以改用 old_row->>'date' = '2026-12-25' 之類的條件）
--   select id as 編號,
--          to_char(changed_at at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24:MI:SS') as 台灣時間,
--          case action when 'DELETE' then '刪除' else '修改' end as 動作,
--          old_row->>'date' as 原日期, old_row->>'room' as 原會議室,
--          left(old_row->>'start_time', 5) || '-' || left(old_row->>'end_time', 5) as 原時段,
--          old_row->>'title' as 原標題, old_row->>'organizer' as 原主辦人,
--          (select string_agg(k || '：' || coalesce(old_row->>k, '（空）') || ' → ' || coalesce(new_row->>k, '（空）'), '；')
--             from jsonb_object_keys(old_row) k
--            where new_row is not null and old_row->k is distinct from new_row->k) as 改了什麼
--     from public.booking_changes
--    where old_row->>'title' ilike '%關鍵字%'
--    order by id desc limit 50;
-- ▲
--
-- ▼ 救回被刪掉的一筆（123 換成上面查到的編號；整串週期預約可改成 c.id between 甲 and 乙）
--   insert into public.bookings
--   select r.* from public.booking_changes c, jsonb_populate_record(null::public.bookings, c.old_row) r
--    where c.id = 123 and c.action = 'DELETE'
--   returning id, date, room, start_time, end_time, title;
-- ▲
--   時段已被別人訂走時會出現 bookings_no_overlap 錯誤（23P01），一筆都不會寫入：跟對方協調，不硬塞。
--
-- ▼ 把被改過的一筆改回改之前的樣子（123 換成上面查到的編號）
--   update public.bookings b
--      set date = r.date, room = r.room, start_time = r.start_time, end_time = r.end_time,
--          title = r.title, organizer = r.organizer, attendees = r.attendees
--     from public.booking_changes c, jsonb_populate_record(null::public.bookings, c.old_row) r
--    where c.id = 123 and c.action = 'UPDATE' and b.id = c.booking_id
--   returning b.id, b.date, b.room, b.start_time, b.end_time, b.title;
-- ▲
--   結果要看到 1 列；0 列代表編號不對，或那筆後來被刪了（改用上一段，編號用刪除那列的）。
--
-- ▼ 停用紀錄（懷疑它造成問題時；已記的資料留著，預約不受影響）
--   alter table public.bookings disable trigger booking_changes_log;
-- ▲
--   恢復：把 disable 換成 enable。

begin;

set local client_encoding = 'UTF8';
set local lock_timeout = '5s';   -- 等不到 bookings 的鎖就放棄，不讓同事的預約排在後面一直等

do $$
begin
    if to_regclass('public.booking_changes') is not null then
        raise exception '停止：booking_changes 已經建過，這次什麼都沒改';
    end if;
end
$$;

create table public.booking_changes (
    id bigint generated always as identity primary key,
    changed_at timestamptz not null default now(),
    action text not null check (action in ('UPDATE', 'DELETE')),
    booking_id uuid not null,
    old_row jsonb not null,
    new_row jsonb,
    check ((action = 'DELETE') = (new_row is null))
);
alter table public.booking_changes owner to postgres;
comment on table public.booking_changes is '預約異動紀錄：每次修改、刪除自動記一列。查詢與救回的寫法見 repo docs/ideas/vm-migration/scripts/booking-changes.sql 檔頭';
comment on column public.booking_changes.old_row is '改之前（或刪除前）的整列';
comment on column public.booking_changes.new_row is '改之後的整列；刪除時是空的';

-- 網頁的公開金鑰完全碰不到這張表。地端有預設權限，新表與序列一建好就全開給網頁金鑰，所以一定要先收回；
-- RLS 開著、不寫任何政策是第二道：之後有人誤把權限給回去，網頁還是讀不到資料。
alter table public.booking_changes enable row level security;
revoke all on table public.booking_changes from public, anon, authenticated, service_role;
revoke all on sequence public.booking_changes_id_seq from public, anon, authenticated, service_role;
grant select on table public.booking_changes to service_role;   -- 後端金鑰只給讀，紀錄不能從 API 改

-- security definer：同事用網頁金鑰改預約時，這支函式以擁有者身分寫紀錄。search_path 清空，表名都寫全名。
-- 記不進去就放行：例外全部接住，只在資料庫紀錄檔留警告。
-- lock_timeout：紀錄表被鎖住時最多等 0.2 秒就放棄這列紀錄，不讓同事的修改卡到逾時失敗。
create function public.log_booking_change() returns trigger
language plpgsql
security definer
set search_path = ''
set lock_timeout = '200ms'
as $fn$
declare
    v_old jsonb;
    v_new jsonb;
begin
    begin
        v_old := to_jsonb(old);
        if tg_op = 'UPDATE' then
            v_new := to_jsonb(new);
            if v_new = v_old then
                return null;   -- 內容沒變，不記
            end if;
        end if;
        insert into public.booking_changes (action, booking_id, old_row, new_row)
        values (tg_op, old.id, v_old, v_new);
    exception when others then
        raise warning 'booking_changes 沒記到（預約 %，%）：% %', old.id, tg_op, sqlstate, sqlerrm;
    end;
    return null;
end
$fn$;
alter function public.log_booking_change() owner to postgres;
revoke all on function public.log_booking_change() from public, anon, authenticated, service_role;

create trigger booking_changes_log
after update or delete on public.bookings
for each row execute function public.log_booking_change();

commit;

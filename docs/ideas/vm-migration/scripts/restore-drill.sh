#!/usr/bin/env bash
# 還原演練（W-1106-vm-migration 驗收 10）：把一份備份還原到暫存資料庫 restore_drill，
# 跟備份當下的核對值比對，並確認防撞約束與 RLS 政策都有回來；最後刪掉暫存資料庫。
# 不碰正式的 postgres 資料庫。
# 備份裡有異動紀錄、名單的表就一起比對，並實際刪一筆確認還原後仍會留紀錄；只有 bookings 的舊備份照樣能演練。
# 用法：bash restore-drill.sh [備份資料夾]（不給就用最新一份）
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
B="${1:-$(find "$HOME/backups" -mindepth 1 -maxdepth 1 -type d -name '2*' | sort | tail -1)}"
[ -f "$B/bookings.dump" ] || { echo "停止：$B 裡沒有 bookings.dump"; exit 1; }
DRILL=restore_drill
dbx() { docker exec -i supabase-db "$@"; }

echo "還原演練用備份：$B"
dbx psql -U postgres -X -q -v ON_ERROR_STOP=1 -c "drop database if exists $DRILL" -c "create database $DRILL"
OUT=$(mktemp)   # 裡面有預約內容，用完一定刪
trap 'rm -f "$OUT"; dbx psql -U postgres -X -q -c "drop database if exists $DRILL"; echo "暫存資料庫已刪除"' EXIT

# 防撞約束要用 btree_gist；位置照正式庫放 public
dbx psql -U postgres -d "$DRILL" -X -q -v ON_ERROR_STOP=1 -c "create extension btree_gist schema public"

# bookings 的 trigger 要呼叫的函式不在 bookings.dump 裡，要先建好，否則還原會停在建 trigger 那一步
TOC=$(dbx pg_restore -l < "$B/bookings.dump")
LOGGING=無
if [ -f "$B/functions.sql" ]; then
  dbx psql -U postgres -d "$DRILL" -X -q -v ON_ERROR_STOP=1 < "$B/functions.sql"
  LOGGING=有
elif grep -q ' TRIGGER public bookings ' <<< "$TOC"; then
  echo "注意：這份備份有異動紀錄的 trigger、沒有它的函式（建表後還沒換新版 backup-db.sh 時備的），先放一個空函式再還原"
  dbx psql -U postgres -d "$DRILL" -X -q -v ON_ERROR_STOP=1 -c "create function public.log_booking_change() returns trigger language plpgsql as 'begin return null; end'"
fi
dbx pg_restore -U postgres -d "$DRILL" --exit-on-error < "$B/bookings.dump"

dbx psql -U postgres -d "$DRILL" -X -At -v ON_ERROR_STOP=1 -v sample_id="$(cat "$B/sample-id.txt")" -v with_tables=1 \
  < "$HERE/verify-data.sql" > "$OUT"

echo "比對 備份當下 vs 還原後："
if diff "$B/verify.txt" "$OUT"; then echo "資料一致"; else echo "資料不一致（見上方 diff）"; exit 1; fi

echo "還原後的約束與政策："
dbx psql -U postgres -d "$DRILL" -X -At -v ON_ERROR_STOP=1 -c "
  select 'bookings_no_overlap 約束：' || count(*) from pg_constraint where conname = 'bookings_no_overlap';
  select 'RLS 啟用：' || relrowsecurity from pg_class where oid = 'public.bookings'::regclass;
  select 'RLS 政策數：' || count(*) from pg_policies where schemaname = 'public' and tablename = 'bookings';
  select 'anon 權限：' || string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'bookings' and grantee = 'anon';
  select '網頁金鑰碰得到異動紀錄（應為 false）：' || has_table_privilege('anon', oid, 'select, insert, update, delete')
    from pg_class where oid = to_regclass('public.booking_changes');
  select '網頁金鑰讀得到信箱帳號（應為 false）：' || has_column_privilege('anon', oid, 'email_account', 'select')
    from pg_class where oid = to_regclass('public.members');"

echo "備份裡的表：$(sed -n 's/.* TABLE DATA public \([^ ]*\) .*/\1/p' <<< "$TOC" | sort | paste -sd' ')"

# 還原後刪一筆（暫存庫），紀錄要多 1 列：證明 trigger、函式、流水號都有回來
q() { dbx psql -U postgres -d "$DRILL" -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }
if [ "$LOGGING" = 有 ] && [ "$(q "select count(*) from public.bookings")" != 0 ]; then
  BEFORE=$(q "select count(*) from public.booking_changes")
  q "delete from public.bookings where id = (select id from public.bookings limit 1)"
  AFTER=$(q "select count(*) from public.booking_changes")
  if [ "$AFTER" = $((BEFORE + 1)) ]; then echo "還原後刪一筆會留紀錄：是（$BEFORE → $AFTER）"
  else echo "還原後刪一筆會留紀錄：否（$BEFORE → $AFTER）：還原後的異動紀錄是壞的，或備份當時 trigger 被停用"; exit 1; fi
fi

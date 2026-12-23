// 建表前後的核對查詢（check-tables.sql）：正常時全部 OK，權限被弄壞時真的會說「不對」
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, book, readSql } from './support/db.mjs';
import { runPsql } from './support/psql-lite.mjs';

const check = async db => {
  const out = await runPsql(db, readSql('check-tables.sql'));
  await db.exec('discard all');
  const from = title => { const i = out.indexOf(`## ${title}`); const n = out.findIndex((l, k) => k > i && l.startsWith('## ')); return out.slice(i + 1, n < 0 ? undefined : n); };
  return { bookings: from('bookings'), counts: from('新表筆數'), verdict: from('判定') };
};
const verdicts = r => r.verdict.map(l => l.split('：').at(-1));

test('建表前：bookings 核對值印得出來，新表都是「還沒建」', async t => {
  const db = await createDb(t);
  await book(db);
  const r = await check(db);
  assert.equal(r.bookings[0], '筆數 1');
  assert.ok(r.bookings.includes('即時同步 1') && r.bookings.includes('trigger （無）') && r.bookings.some(l => l.startsWith('約束 bookings_no_overlap EXCLUDE')));
  assert.deepEqual(r.counts, []);
  assert.deepEqual(verdicts(r), Array(7).fill('還沒建'));
});

test('只建異動紀錄、再建名單：判定逐步變成全部 OK；bookings 前後只差 trigger 那行', async t => {
  const db = await createDb(t);
  await book(db);
  const before = (await check(db)).bookings;
  await runPsql(db, readSql('booking-changes.sql'));
  assert.deepEqual(verdicts(await check(db)), ['OK', 'OK', '還沒建', '還沒建', '還沒建', 'OK', 'OK']);
  await runPsql(db, readSql('member-directory.sql'));
  const after = await check(db);
  assert.deepEqual(verdicts(after), Array(7).fill('OK'));
  assert.deepEqual(after.counts, ['booking_changes 0', 'members 0（在職 0、有信箱帳號 0）', 'member_teams 0', 'rooms 0（啟用 0）']);
  assert.deepEqual(after.bookings.filter((l, i) => l !== before[i]), ['trigger booking_changes_log']);
});

for (const [row, label, sql] of [
  [0, '異動紀錄開給網頁讀', 'grant select on public.booking_changes to anon'],
  [0, '異動紀錄開給所有人', 'grant select on public.booking_changes to public'],
  [0, '流水號沒收回', 'grant usage on sequence public.booking_changes_id_seq to authenticated'],
  [0, '函式沒收回', 'grant execute on function public.log_booking_change() to public'],
  [1, 'trigger 被停用', 'alter table public.bookings disable trigger booking_changes_log'],
  [2, '名單讀不到', 'revoke select on public.rooms from anon'],
  [3, '名單可以改', 'grant update on public.members to anon'],
  [3, '名單單一欄位可以改', 'grant update (active) on public.members to anon'],
  [4, '信箱讀得到', 'grant select on public.members to authenticated'],
  [5, 'RLS 關掉', 'alter table public.members disable row level security'],
  [6, '名單進了即時同步', 'alter publication supabase_realtime add table public.members'],
]) {
  test(`核對查詢抓得到：${label}`, async t => {
    const db = await createDb(t, ['booking-changes.sql', 'member-directory.sql']);
    await db.exec(sql);
    assert.deepEqual(verdicts(await check(db)), Array(7).fill('OK').with(row, '不對'));
  });
}

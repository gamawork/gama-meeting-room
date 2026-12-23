// 預約異動紀錄：規則 1～6 的編號對應 docs/預約異動紀錄.md；跑的是正式要執行的 booking-changes.sql
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, anon, as, book, one, rejects, runFails, headerExample, readSql, DEFAULT_PRIVILEGES_SQL } from './support/db.mjs';
import { runPsql } from './support/psql-lite.mjs';

const SQL = 'booking-changes.sql';
const setup = t => createDb(t, [SQL]);
const changes = async db => (await db.query('select * from public.booking_changes order by id')).rows;

test('規則 1：修改記改前與改後整列、刪除記改前整列；新增不記', async t => {
  const db = await setup(t);
  const id = await book(db);
  assert.deepEqual(await changes(db), []);

  await anon(db, "update public.bookings set room = '301', title = '週會改' where id = $1", [id]);
  await anon(db, 'delete from public.bookings where id = $1', [id]);
  const [upd, del, ...rest] = await changes(db);
  assert.equal(rest.length, 0);

  assert.equal(upd.action, 'UPDATE');
  assert.equal(upd.booking_id, id);
  assert.ok(Math.abs(Date.now() - upd.changed_at) < 60_000, '時間是現在');
  assert.deepEqual(Object.keys(upd.old_row).sort(),
    ['attendees', 'created_at', 'date', 'end_time', 'id', 'organizer', 'room', 'start_time', 'title']);
  assert.deepEqual([upd.old_row.room, upd.old_row.title, upd.old_row.date, upd.old_row.start_time, upd.old_row.attendees],
    ['302', '週會', '2026-10-14', '10:00:00', '小華, 小美']);
  assert.deepEqual(upd.new_row, { ...upd.old_row, room: '301', title: '週會改' });

  assert.equal(del.action, 'DELETE');
  assert.deepEqual(del.old_row, upd.new_row);
  assert.equal(del.new_row, null);
});

test('規則 1：一次改、刪多筆，每一筆各記一列', async t => {
  const db = await setup(t);
  for (const date of ['2026-10-14', '2026-10-21', '2026-10-28']) await book(db, { date });
  await anon(db, "update public.bookings set organizer = '小華' where date >= '2026-10-21'");
  await anon(db, 'delete from public.bookings');
  assert.deepEqual((await changes(db)).map(c => `${c.action} ${c.old_row.date}`),
    ['UPDATE 2026-10-21', 'UPDATE 2026-10-28', 'DELETE 2026-10-14', 'DELETE 2026-10-21', 'DELETE 2026-10-28']);
});

test('規則 2：內容沒變的修改不記；與會者從有改成空也算有變', async t => {
  const db = await setup(t);
  const id = await book(db);
  await anon(db, "update public.bookings set title = '週會', room = '302', attendees = '小華, 小美' where id = $1", [id]);
  assert.equal((await changes(db)).length, 0);
  await anon(db, 'update public.bookings set attendees = null where id = $1', [id]);
  assert.equal((await changes(db)).length, 1);
});

for (const [label, breakIt] of [
  ['紀錄表不見了', 'alter table public.booking_changes rename to booking_changes_gone'],
  ['紀錄寫不進去（流水號撞號）', `insert into public.booking_changes (id, action, booking_id, old_row) overriding system value
     select g, 'DELETE', gen_random_uuid(), '{}' from generate_series(1, 5) g`],
]) {
  test(`規則 3：${label}時，改、刪預約仍成功，只留警告`, async t => {
    const db = await setup(t);
    const id = await book(db);
    await db.exec(breakIt);
    const warnings = [];
    const onNotice = n => warnings.push(`${n.severity} ${n.message}`);
    await anon(db, "update public.bookings set title = '改了' where id = $1", [id], { onNotice });
    assert.equal(await one(db, 'select title from public.bookings where id = $1', [id]), '改了');
    await anon(db, 'delete from public.bookings where id = $1', [id], { onNotice });
    assert.equal(await one(db, 'select count(*)::int from public.bookings'), 0);
    assert.equal(warnings.length, 2);
    for (const w of warnings) assert.match(w, new RegExp(`^WARNING booking_changes 沒記到（預約 ${id}`));
  });
}

test('規則 3：紀錄表被鎖住時只等 0.2 秒就放行', async t => {
  // PGlite 只有一條連線，排不出真的鎖等待；這裡只確認設定有掛在函式上，而且遠小於 Supabase 給 anon 的 3 秒逾時
  const db = await setup(t);
  assert.deepEqual(await one(db, "select proconfig from pg_proc where proname = 'log_booking_change'"),
    ['search_path=""', 'lock_timeout=200ms']);
});

test('規則 4：網頁角色讀不到、改不了紀錄，也不能動流水號或直接呼叫函式造假', async t => {
  const db = await setup(t);
  await anon(db, 'delete from public.bookings where id = $1', [await book(db)]);
  for (const role of ['anon', 'authenticated']) {
    for (const sql of [
      'select * from public.booking_changes',
      'select id from public.booking_changes',
      "insert into public.booking_changes (action, booking_id, old_row) values ('DELETE', gen_random_uuid(), '{}')",
      "update public.booking_changes set old_row = '{}'",
      'delete from public.booking_changes',
      'truncate public.booking_changes',
      'select last_value from public.booking_changes_id_seq',
      "select nextval('public.booking_changes_id_seq')",
      "select setval('public.booking_changes_id_seq', 1)",
      'select public.log_booking_change()',
    ]) await rejects(as(db, role, sql), '42501', `${role}：${sql}`);
  }
  // 就算之後有人誤把整張表的權限給回去，RLS 這一道還在：讀不到、寫不進
  await db.exec('grant all on public.booking_changes to anon');
  assert.equal((await anon(db, 'select * from public.booking_changes')).rows.length, 0);
  await rejects(anon(db, "insert into public.booking_changes (action, booking_id, old_row) values ('DELETE', gen_random_uuid(), '{}')"), '42501');
  assert.equal((await changes(db)).length, 1);
});

test('規則 4：後端金鑰（service_role）只能讀', async t => {
  const db = await setup(t);
  await anon(db, 'delete from public.bookings where id = $1', [await book(db)]);
  assert.equal((await as(db, 'service_role', 'select * from public.booking_changes')).rows.length, 1);
  await rejects(as(db, 'service_role', 'delete from public.booking_changes'), '42501');
});

test('規則 5：欄位只有時間、動作、哪一筆、改前、改後，沒有「是誰」', async t => {
  const db = await setup(t);
  const { rows } = await db.query("select attname from pg_attribute where attrelid = 'public.booking_changes'::regclass and attnum > 0 order by attnum");
  assert.deepEqual(rows.map(r => r.attname), ['id', 'changed_at', 'action', 'booking_id', 'old_row', 'new_row']);
});

test('規則 6：預約刪掉、時段被別人訂走之後，舊紀錄都還在', async t => {
  const db = await setup(t);
  const id = await book(db);
  await anon(db, "update public.bookings set title = '改一次' where id = $1", [id]);
  await anon(db, 'delete from public.bookings where id = $1', [id]);
  await book(db, { title: '別人的' });
  assert.deepEqual((await changes(db)).map(c => c.booking_id), [id, id]);
});

test('檔頭範例：查得到、救得回刪掉的一筆；時段被訂走時救回會被防撞約束擋下', async t => {
  const db = await setup(t);
  const id = await book(db, { title: '客戶簡報' });
  const before = await one(db, 'select b::text from public.bookings b');
  await anon(db, 'delete from public.bookings where id = $1', [id]);

  const found = (await db.query(headerExample(SQL, '查某場會議何時被改').replace('關鍵字', '簡報'))).rows;
  assert.equal(found.length, 1);
  assert.deepEqual([found[0].動作, found[0].原日期, found[0].原會議室, found[0].原時段, found[0].原標題, found[0].原主辦人],
    ['刪除', '2026-10-14', '302', '10:00-11:00', '客戶簡報', '小明']);

  const restore = headerExample(SQL, '救回被刪掉的一筆').replace('123', found[0].編號);
  const taken = await book(db, { start_time: '10:30', end_time: '11:30', title: '別人訂走了' });
  await rejects(db.query(restore), '23P01');
  assert.equal(await one(db, 'select count(*)::int from public.bookings'), 1);
  await anon(db, 'delete from public.bookings where id = $1', [taken]);
  assert.equal((await db.query(restore)).rows.length, 1);
  assert.equal(await one(db, 'select b::text from public.bookings b'), before, '救回的跟刪除前完全相同');
});

test('檔頭範例：查得到改了什麼、改得回原樣；停用後不再記、預約照常', async t => {
  const db = await setup(t);
  const id = await book(db);
  const before = await one(db, 'select b::text from public.bookings b');
  await anon(db, "update public.bookings set room = '301', attendees = null where id = $1", [id]);

  const [row] = (await db.query(headerExample(SQL, '查某場會議何時被改').replace('關鍵字', '週會'))).rows;
  assert.equal(row.動作, '修改');
  assert.deepEqual(row.改了什麼.split('；').sort(), ['attendees：小華, 小美 → （空）', 'room：302 → 301']);
  assert.equal((await db.query(headerExample(SQL, '把被改過的一筆改回').replace('123', row.編號))).rows.length, 1);
  assert.equal(await one(db, 'select b::text from public.bookings b'), before);

  const n = (await changes(db)).length;
  await db.exec(headerExample(SQL, '停用紀錄'));
  await anon(db, 'delete from public.bookings where id = $1', [id]);
  assert.equal((await changes(db)).length, n);
});

test('執行時不動 bookings 的資料；重複執行明確失敗，已記的紀錄留著', async t => {
  const db = await createDb(t);
  await book(db);
  await book(db, { room: '301', attendees: null });
  const snapshot = () => one(db, `select (select string_agg(b::text, '|' order by id) from public.bookings b)
    || (select string_agg(pg_get_constraintdef(oid), '|' order by conname) from pg_constraint where conrelid = 'public.bookings'::regclass)`);
  const before = await snapshot();
  await runPsql(db, readSql(SQL));
  assert.equal(await snapshot(), before);

  await anon(db, "delete from public.bookings where room = '301'");
  await runFails(db, readSql(SQL), /booking_changes 已經建過，這次什麼都沒改/);
  assert.equal((await changes(db)).length, 1);
});

test('中途失敗就整份還原，不留半套', async t => {
  const db = await createDb(t);
  await db.exec("create function public.log_booking_change() returns trigger language plpgsql as 'begin return null; end'");
  await runFails(db, readSql(SQL), /already exists/);
  assert.equal(await one(db, "select to_regclass('public.booking_changes')::text"), null);
  assert.equal(await one(db, "select count(*)::int from pg_trigger where tgrelid = 'public.bookings'::regclass and not tgisinternal"), 0);
});

test('擁有者不是超級使用者時也跑得過（Supabase 的 postgres 角色通常不是）', async t => {
  const db = await createDb(t);
  await db.exec(`create role db_owner nosuperuser bypassrls;
    grant all on schema public to db_owner;
    alter table public.bookings owner to db_owner;
    set role db_owner;
    ${DEFAULT_PRIVILEGES_SQL}`);
  await runPsql(db, readSql(SQL).replaceAll('owner to postgres', 'owner to db_owner'));
  await runPsql(db, readSql('member-directory.sql').replaceAll('owner to postgres', 'owner to db_owner'));
  await db.exec('reset role');
  await anon(db, 'delete from public.bookings where id = $1', [await book(db)]);
  assert.equal((await changes(db)).length, 1);
  await rejects(anon(db, 'select * from public.booking_changes'), '42501');
  await rejects(anon(db, 'select email_account from public.members'), '42501');
});

// 名單與會議室三張表：權限、格式、檔頭範例，以及「搬移前後逐項相同」的比對
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createDb, anon, as, book, one, rejects, runFails, headerExample, readSql, REPO } from './support/db.mjs';
import { runPsql } from './support/psql-lite.mjs';
import { extractDirectory, buildRows, buildSql, hasHardcodedDirectory, readHardcodedHtml } from '../../docs/ideas/vm-migration/scripts/make-directory-data.mjs';

const SQL = 'member-directory.sql';
const WEB_MEMBER_COLUMNS = 'id, name, aliases, teams, color_group, sort_order, active';
const addMember = (db, name, over = {}) => {
  const m = { name, aliases: [], teams: [], color_group: 1, sort_order: 10, ...over };
  const cols = Object.keys(m);
  return db.query(`insert into public.members (${cols}) values (${cols.map((_, i) => `$${i + 1}`)})`, Object.values(m));
};
const addRoom = (db, over = {}) => {
  const r = { id: '401', name_zh: '401', name_en: '401', color_bar: '#3b82f6', color_soft: '#dbeafe', color_text: '#1e3a8a', sort_order: 10, ...over };
  const cols = Object.keys(r);
  return db.query(`insert into public.rooms (${cols}) values (${cols.map((_, i) => `$${i + 1}`)})`, Object.values(r));
};
const setup = async t => {
  const db = await createDb(t, [SQL]);
  await addMember(db, '小明', { aliases: ['王小明'], teams: ['QA'], email_account: 'ming.wang' });
  await db.exec("insert into public.member_teams (name, sort_order) values ('QA', 10), ('Web', 20), ('Book Club', 30)");
  await addRoom(db);
  return db;
};

test('網頁角色讀得到三張表，讀不到信箱帳號，select * 也被拒', async t => {
  const db = await setup(t);
  for (const role of ['anon', 'authenticated']) {
    const { rows: [m] } = await as(db, role, `select ${WEB_MEMBER_COLUMNS} from public.members where active`);
    assert.deepEqual([m.name, m.aliases, m.teams, m.color_group, m.active], ['小明', ['王小明'], ['QA'], 1, true]);
    assert.equal((await as(db, role, 'select * from public.member_teams')).rows.length, 3);
    assert.equal((await as(db, role, 'select * from public.rooms')).rows.length, 1);
    for (const sql of [
      'select * from public.members',
      'select email_account from public.members',
      'select name from public.members where email_account is not null',
      'select m::text from public.members m',
    ]) await rejects(as(db, role, sql), '42501', `${role}：${sql}`);
  }
});

test('網頁角色不能新增、修改、刪除、清空三張表', async t => {
  const db = await setup(t);
  for (const role of ['anon', 'authenticated']) {
    for (const sql of [
      "insert into public.members (name, color_group, sort_order) values ('小華', 1, 20)",
      'update public.members set active = false',
      "update public.members set email_account = 'x'",
      'delete from public.members',
      'truncate public.members',
      "insert into public.member_teams (name, sort_order) values ('IT', 40)",
      "update public.member_teams set name = 'x'",
      'delete from public.member_teams',
      "insert into public.rooms select '402', name_zh, name_en, color_bar, color_soft, color_text, 20 from public.rooms",
      'update public.rooms set active = false',
      'delete from public.rooms',
    ]) await rejects(as(db, role, sql), '42501', `${role}：${sql}`);
  }
  assert.equal(await one(db, 'select count(*)::int from public.members where active'), 1);
});

test('後端金鑰（service_role）讀得到信箱帳號，給之後寄會議邀請用', async t => {
  const db = await setup(t);
  assert.equal((await as(db, 'service_role', 'select email_account from public.members')).rows[0].email_account, 'ming.wang');
});

test('姓名含逗號、頓號、換行、Tab，前後空白，空字串都拒收；重複拒收', async t => {
  const db = await setup(t);
  for (const bad of ['王,小明', '王，小明', '王、小明', '王\n小明', '王\r小明', '王\t小明', ' 小華', '小華 ', '']) {
    await rejects(addMember(db, bad), '23514', JSON.stringify(bad));
  }
  await rejects(addMember(db, '小明'), '23505');
  for (const good of ['小華', 'Ann Lee', "O'Neil", 'n']) await addMember(db, good);
  await rejects(db.query("update public.members set name = '王、小明' where name = '小明'"), '23514');
});

test('顏色不是 # 加 6 碼拒收；大小寫都收', async t => {
  const db = await setup(t);
  for (const bad of ['3b82f6', '#fff', '#3b82f', '#3b82f6a', '#3b82fg', 'red', '#3b82f6;', '#3b82f6\n', '']) {
    for (const col of ['color_bar', 'color_soft', 'color_text']) {
      await rejects(addRoom(db, { id: 'x', [col]: bad }), '23514', `${col} ${JSON.stringify(bad)}`);
    }
  }
  await addRoom(db, { id: '402', color_bar: '#3B82F6' });
});

test('顏色組只收 1～7；信箱只收 @ 前面那段', async t => {
  const db = await setup(t);
  await rejects(addMember(db, '小華', { color_group: 0 }), '23514');
  await rejects(addMember(db, '小華', { color_group: 8 }), '23514');
  await rejects(addMember(db, '小華', { email_account: 'hua@example.com' }), '23514');
  await addMember(db, '小華', { color_group: 7, email_account: 'hua.lin-1' });
});

test('檔頭範例：加人、換組、查打錯的組名、停用同事與會議室', async t => {
  const db = await createDb(t, [SQL]);
  await db.exec("insert into public.member_teams (name, sort_order) values ('QA', 10), ('Web', 20), ('Book Club', 30)");
  await addMember(db, '小華', { color_group: 5, sort_order: 5020 });
  await addMember(db, '小美', { color_group: 6, sort_order: 6010 });
  await addRoom(db, { id: '會客區' });

  assert.deepEqual((await db.query(headerExample(SQL, '加人'))).rows,
    [{ name: '小明', aliases: ['王小明'], teams: ['QA'], color_group: 5, sort_order: 5030 }]);
  assert.deepEqual((await anon(db, "select name from public.members where 'QA' = any(teams) and active")).rows, [{ name: '小明' }]);

  assert.deepEqual((await db.query(headerExample(SQL, '換組'))).rows,
    [{ name: '小明', teams: ['Web', 'Book Club'], color_group: 4, sort_order: 4010 }]);
  const typo = headerExample(SQL, '改完檢查組名');
  assert.deepEqual((await db.query(typo)).rows, []);
  await db.query("update public.members set teams = array['Web', 'QQ'] where name = '小明'");
  assert.deepEqual((await db.query(typo)).rows, [{ 姓名: '小明', 找不到的組名: 'QQ' }]);

  // 停用會議室不影響已經訂好的預約
  const id = await book(db, { room: '會客區' });
  assert.deepEqual((await db.query(headerExample(SQL, '停用（離職'))).rows, [{ name: '小明', active: false }]);
  assert.deepEqual((await db.query(headerExample(SQL, '停用會議室'))).rows, [{ id: '會客區', active: false }]);
  assert.deepEqual((await anon(db, 'select room, organizer from public.bookings where id = $1', [id])).rows, [{ room: '會客區', organizer: '小明' }]);
});

test('重複執行明確失敗，名單留著；中途失敗整份還原', async t => {
  const db = await setup(t);
  await runFails(db, readSql(SQL), /名單的表已經建過，這次什麼都沒改/);
  assert.equal(await one(db, 'select count(*)::int from public.members'), 1);

  const db2 = await createDb(t);
  await runFails(db2, readSql(SQL).replace('create policy "read rooms"', 'create policy "read rooms" on public.nothing for select using (true); --'), /nothing/);
  assert.equal(await one(db2, "select concat(to_regclass('public.members'), to_regclass('public.member_teams'), to_regclass('public.rooms'))"), '');
});

// ── 初始名單 ──────────────────────────────────────────────────────────────
// 來源是 git 歷史裡還有寫死名單的那版 index.html，現在的網頁已經改讀資料表
const html = readHardcodedHtml();

test('初始名單：匯入後以網頁角色讀出、還原成舊版 index.html 的寫法，逐項相同', async t => {
  const want = extractDirectory(html);
  const db = await createDb(t, [SQL]);
  await runPsql(db, buildSql(buildRows(want)));
  const read = async sql => (await anon(db, sql)).rows;
  const members = await read(`select ${WEB_MEMBER_COLUMNS} from public.members order by sort_order`);
  const teams = await read('select * from public.member_teams order by sort_order');
  const rooms = await read('select * from public.rooms order by sort_order');
  const open = rooms.filter(r => r.active);

  const groups = [];
  for (const m of members) (groups[m.color_group - 1] ??= []).push(m.name);
  assert.deepEqual(groups, want.groups, '姓名、順序、顏色組');
  assert.deepEqual(Object.fromEntries(members.filter(m => m.aliases.length).map(m => [m.name, m.aliases])), want.aliases, '別名');

  const expanded = teams.map(({ name, aliases }) => ({ name, aliases, members: members.filter(m => m.active && m.teams.includes(name)).map(m => m.name) }));
  // 唯一的例外：BD 展開的先後會變成名單順序，成員相同（規格已接受）
  const wantTeams = want.teams.map(x => x.name === 'BD' ? { ...x, members: want.groups.flat().filter(n => x.members.includes(n)) } : x);
  assert.deepEqual(expanded, wantTeams, '分組、別名、展開後的成員與順序');

  assert.deepEqual(open.map(r => r.id), want.roomOptions, '下拉選單的會議室');
  assert.deepEqual(open.map(r => ({ id: r.id, bar: r.color_bar, soft: r.color_soft, text: r.color_text })), want.roomColors, '會議室顏色');
  assert.deepEqual(Object.fromEntries(rooms.map(r => [r.id, r.name_zh])), want.roomNames.zh, '會議室中文名（含舊代號）');
  assert.deepEqual(Object.fromEntries(rooms.map(r => [r.id, r.name_en])), want.roomNames.en, '會議室英文名（含舊代號）');
  assert.deepEqual(rooms.filter(r => !r.active).map(r => r.id).sort(), ['大會議室', '小會議室'].sort(), '舊代號是停用列');

  assert.equal(await one(db, 'select count(email_account)::int from public.members'), 0, '信箱一律留空');
  assert.ok(members.length > 0 && members.every(m => m.active));
});

test('初始名單：重複匯入會停，不會變兩份；姓名有單引號也不會壞', async t => {
  const db = await createDb(t, [SQL]);
  const sql = buildSql({
    members: [{ name: "O'Neil", aliases: ["it's"], teams: ['QA'], color_group: 1, sort_order: 1010 }],
    member_teams: [{ name: 'QA', aliases: [], sort_order: 10 }],
    rooms: [{ id: '401', name_zh: '401', name_en: '401', color_bar: '#000000', color_soft: '#000000', color_text: '#000000', sort_order: 10, active: true }],
  });
  await runPsql(db, sql);
  await runFails(db, sql, /已經有資料，不重複匯入/);
  assert.deepEqual((await db.query('select name, aliases from public.members')).rows, [{ name: "O'Neil", aliases: ["it's"] }]);
});

test('初始名單產生器：沒給舊版就清楚報錯、不產生檔案；用 --html 指到舊版可以產生', t => {
  assert.equal(hasHardcodedDirectory(fs.readFileSync(path.join(REPO, 'index.html'), 'utf8')), false, '現在的網頁沒有寫死的名單');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmr-directory-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'data.sql');
  const old = path.join(dir, 'old.html');
  const make = (...args) => spawnSync(process.execPath, [path.join(REPO, 'docs/ideas/vm-migration/scripts/make-directory-data.mjs'), '--out', out, ...args], { encoding: 'utf8' });

  const refused = make();
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /沒有寫死的名單[\s\S]*git show b15069b:index\.html[\s\S]*--html/);
  assert.equal(fs.existsSync(out), false);

  fs.writeFileSync(old, html);
  const made = make('--html', old);
  assert.equal(made.status, 0, made.stderr);
  assert.equal(fs.readFileSync(out, 'utf8'), buildSql(buildRows(extractDirectory(html))));
});

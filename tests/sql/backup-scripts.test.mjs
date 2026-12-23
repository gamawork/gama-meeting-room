// 備份、還原演練、正式還原步驟：用假的 docker 指令把腳本照原樣跑完（假的部分與限制見 support/fake-docker.mjs 檔頭）
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDb, anon, book, one, readSql, REPO, SCRIPTS } from './support/db.mjs';
import { startFakeDocker, BASH } from './support/fake-docker.mjs';
import { runPsql } from './support/psql-lite.mjs';

const NEW_TABLES = ['booking-changes.sql', 'member-directory.sql'];
const opts = { skip: !BASH && '找不到 Git Bash（可用環境變數 GIT_BASH 指定），備份腳本沒有驗到' };
const script = name => path.join(SCRIPTS, name).replaceAll('\\', '/');

async function buildNewTables(db) {
  for (const f of NEW_TABLES) await runPsql(db, readSql(f));
  await db.exec(`insert into public.member_teams (name, sort_order) values ('QA', 10);
    insert into public.members (name, aliases, teams, color_group, sort_order, email_account) values ('小明', '{王小明}', '{QA}', 1, 1010, 'ming');
    insert into public.rooms values ('302', '302', '302', '#3b82f6', '#dbeafe', '#1e3a8a', 10)`);
}
async function seedBookings(db) {
  await book(db, { attendees: '小華,\t小美', title: '特殊字 \\ 反斜線\n換行' });
  await book(db, { room: '301', attendees: null });
  return book(db, { date: '2026-10-15' });
}
const snapshot = db => one(db, `select concat_ws(E'\\n', (select string_agg(b::text, '|' order by id) from public.bookings b),
  (select string_agg(m::text, '|' order by id) from public.members m), (select string_agg(c::text, '|' order by id) from public.booking_changes c))`);

async function backup(docker) {
  const r = await docker.bash('bash "$1"', script('backup-db.sh'));
  assert.equal(r.code, 0, r.out + r.err);
  const root = path.join(docker.home, 'backups');
  const dir = path.join(root, fs.readdirSync(root).filter(d => d.startsWith('2')).sort().at(-1));
  return { ...r, dir, files: fs.readdirSync(dir).sort(), verify: fs.readFileSync(path.join(dir, 'verify.txt'), 'utf8') };
}
const drill = (docker, dir) => docker.bash('bash "$1" "$2"', script('restore-drill.sh'), dir.replaceAll('\\', '/'));
function assertDrillOk(docker, r) {
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /資料一致/);
  assert.match(r.out, /bookings_no_overlap 約束：1\nRLS 啟用：true\nRLS 政策數：4\n/);
  assert.match(r.out, /暫存資料庫已刪除/);
  assert.deepEqual([...docker.cluster.keys()], ['postgres'], '暫存資料庫有刪掉');
}

// 同時跑：Git Bash 在連不到公司網域時，偶爾有一次啟動要等 20 幾秒，排隊跑會超過一分鐘
describe('備份與還原腳本', { concurrency: true, ...opts }, () => {
  test('還沒建新表：新腳本照舊只備 bookings，演練通過；之後建了表，這份舊格式備份仍能演練', async t => {
    const db = await createDb(t);
    await seedBookings(db);
    const docker = await startFakeDocker(t, db);
    const b = await backup(docker);
    assert.deepEqual(b.files, ['bookings.dump', 'sample-id.txt', 'verify.txt']);
    assert.match(b.out, /成功：.*（3 筆，.*；含 bookings）/);
    assert.doesNotMatch(b.verify, /members|rooms|booking_changes/);
    assertDrillOk(docker, await drill(docker, b.dir));

    await buildNewTables(db);
    const r = await drill(docker, b.dir);
    assertDrillOk(docker, r);
    assert.match(r.out, /備份裡的表：bookings\n/);
  });

  test('建了新表：四張表都進備份，演練還原後資料一致、權限正確、會留紀錄；正式資料不動', async t => {
    const db = await createDb(t);
    await buildNewTables(db);
    await anon(db, 'delete from public.bookings where id = $1', [await seedBookings(db)]);
    const docker = await startFakeDocker(t, db);
    const before = await snapshot(db);
    const b = await backup(docker);
    assert.deepEqual(b.files, ['bookings.dump', 'functions.sql', 'sample-id.txt', 'verify.txt']);
    assert.match(b.out, /（2 筆，.*；含 bookings booking_changes member_teams members rooms）/);
    for (const name of ['booking_changes', 'members', 'member_teams', 'rooms']) assert.match(b.verify, new RegExp(`## ${name} 筆數與雜湊\n1 [0-9a-f]{32}\n`));

    const r = await drill(docker, b.dir);
    assertDrillOk(docker, r);
    assert.match(r.out, /網頁金鑰碰得到異動紀錄（應為 false）：false\n網頁金鑰讀得到信箱帳號（應為 false）：false\n/);
    assert.match(r.out, /還原後刪一筆會留紀錄：是（1 → 2）/);
    assert.equal(await snapshot(db), before, '備份與演練都沒動到正式資料');
  });

  test('先建表、還沒換腳本時留下的備份（有 trigger、沒有函式與新表），新的演練腳本也能還原', async t => {
    const db = await createDb(t);
    await buildNewTables(db);
    await seedBookings(db);
    const docker = await startFakeDocker(t, db);
    const b = await backup(docker);
    // 換成舊版 backup-db.sh 會備出來的內容：只有 bookings、核對值也只有 bookings
    const r1 = await docker.bash('docker exec -i supabase-db pg_dump -U postgres -Fc --table=public.bookings postgres > "$1/bookings.dump"', b.dir.replaceAll('\\', '/'));
    assert.equal(r1.code, 0, r1.err);
    fs.rmSync(path.join(b.dir, 'functions.sql'));
    const sampleId = fs.readFileSync(path.join(b.dir, 'sample-id.txt'), 'utf8').trim();
    fs.writeFileSync(path.join(b.dir, 'verify.txt'), (await runPsql(db, readSql('verify-data.sql'), { sample_id: sampleId })).join('\n') + '\n');
    await db.exec('discard all');

    const r = await drill(docker, b.dir);
    assertDrillOk(docker, r);
    assert.match(r.out, /先放一個空函式再還原/);
    assert.doesNotMatch(r.out, /還原後刪一筆/);
  });

  test('備份檔少了一張表就算失敗，舊備份保留；演練時資料對不上會失敗，暫存庫照樣刪掉', async t => {
    const db = await createDb(t);
    await buildNewTables(db);
    await seedBookings(db);
    const docker = await startFakeDocker(t, db);
    const good = await backup(docker);
    docker.omitFromDump = 'members';
    const bad = await docker.bash('bash "$1"', script('backup-db.sh'));
    assert.equal(bad.code, 1);
    assert.match(bad.out, /失敗：備份檔讀不出 members 資料，舊備份保留/);
    assert.deepEqual(fs.readdirSync(path.join(docker.home, 'backups')), [path.basename(good.dir)], '沒有留下壞的或半套的備份');

    fs.writeFileSync(path.join(good.dir, 'verify.txt'), good.verify.replace(/(## members 筆數與雜湊\n)1/, '$12'));
    const r = await drill(docker, good.dir);
    assert.equal(r.code, 1);
    assert.match(r.out, /資料不一致/);
    assert.deepEqual([...docker.cluster.keys()], ['postgres']);
  });

  test('CLAUDE.md 寫的正式還原步驟：預約回到備份當時，不多記異動、名單不重複', async t => {
    const md = fs.readFileSync(path.join(REPO, 'CLAUDE.md'), 'utf8').replaceAll('\r\n', '\n');
    const block = md.match(/真的要還原正式資料[\s\S]*?```bash\n([\s\S]*?)```/)[1];
    const db = await createDb(t);
    await buildNewTables(db);
    await seedBookings(db);
    const docker = await startFakeDocker(t, db);
    const b = await backup(docker);
    const bookings = () => one(db, "select string_agg(b::text, '|' order by id) from public.bookings b");
    const before = await bookings();

    // 備份之後出事：大家的預約被改掉、刪掉
    await anon(db, "update public.bookings set organizer = '亂改' where room = '302'");
    await anon(db, "delete from public.bookings where room = '301'");
    const changes = await one(db, 'select count(*)::int from public.booking_changes');
    assert.equal(changes, 3);

    const steps = block.replace('YYYYMMDD-HHMMSS', path.basename(b.dir)).replace('~/ops/', `${script('')}/`);
    const r = await docker.bash(`set -e; ${steps}`);
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(await bookings(), before);
    assert.equal(await one(db, 'select count(*)::int from public.booking_changes'), changes);
    assert.equal(await one(db, 'select count(*)::int from public.members'), 1);
  });

  test('CLAUDE.md 寫的「整台重來」：先用三份 SQL 建結構再倒整份資料，之後的異動接著記', async t => {
    const db = await createDb(t);
    await buildNewTables(db);
    await anon(db, 'delete from public.bookings where id = $1', [await seedBookings(db)]);
    const docker = await startFakeDocker(t, db);
    const b = await backup(docker);
    const fresh = await createDb(t, NEW_TABLES);
    docker.cluster.set('fresh', fresh);
    const r = await docker.bash('docker exec -i supabase-db pg_restore -U postgres -d fresh --data-only --single-transaction --exit-on-error < "$1/bookings.dump"', b.dir.replaceAll('\\', '/'));
    assert.equal(r.code, 0, r.out + r.err);
    docker.cluster.delete('fresh');   // 由 createDb 收掉
    assert.equal(await snapshot(fresh), await snapshot(db));
    await anon(fresh, 'delete from public.bookings');
    assert.equal(await one(fresh, 'select count(*)::int from public.booking_changes'), 3, '流水號有接上，沒有撞號');
  });
});

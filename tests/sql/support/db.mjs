// 本機的真 Postgres（PGlite，主版本跟 VM 相同：17）。每個測試拿一份獨立的記憶體資料庫，不連任何外部資料庫。
// PGlite 沒有 Supabase 的角色、即時同步 publication 與預設權限，這裡先建替身，再跑 repo 的正式 SQL 檔。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { runPsql } from './psql-lite.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const SCRIPTS = path.join(REPO, 'docs/ideas/vm-migration/scripts');
export const readSql = name => fs.readFileSync(path.join(SCRIPTS, name), 'utf8');

export const ROLES_SQL = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;`;

// 地端 Supabase 的預設：在 public 新建的東西，一律全開給網頁金鑰
export const DEFAULT_PRIVILEGES_SQL = ['tables', 'sequences', 'functions']
  .map(kind => `alter default privileges in schema public grant all on ${kind} to anon, authenticated, service_role;`).join('\n');

export const newInstance = () => PGlite.create({ extensions: { btree_gist } });

let base; // 同一個測試檔共用一份建好的底，每個測試再各自複製
after(async () => (await base)?.close());
/** 建一份跟正式機同結構的資料庫，依序跑 files 裡的 SQL 檔 */
export async function createDb(t, files = []) {
  base ??= (async () => {
    const db = await newInstance();
    await db.exec(`${ROLES_SQL}\n${DEFAULT_PRIVILEGES_SQL}\ncreate publication supabase_realtime;`);
    await runPsql(db, readSql('rebuild-schema.sql'));
    return db;
  })();
  const db = await (await base).clone();
  t.after(() => db.close());
  for (const file of files) await runPsql(db, readSql(file));
  return db;
}

/** 用某個角色執行一句，結束後換回來 */
export async function as(db, role, sql, params, options) {
  await db.exec(`set role ${role}`);
  try { return await db.query(sql, params, options); }
  finally { await db.exec('reset role'); }
}
/** 網頁的公開金鑰 */
export const anon = (db, sql, params, options) => as(db, 'anon', sql, params, options);

/** 斷言被資料庫擋下，而且錯誤代碼正確 */
export const rejects = (promise, code, label = '') => assert.rejects(promise, e => {
  assert.equal(e.code, code, `${label} 預期 ${code}，實際 ${e.code}：${e.message}`);
  return true;
}, `${label} 應該被擋下（${code}），卻成功了`);

/** 整份 SQL 檔應該失敗；失敗後把還開著的交易收掉（psql 停下、斷線時也是這樣） */
export async function runFails(db, sql, pattern) {
  await assert.rejects(runPsql(db, sql), pattern);
  await db.exec('rollback');
}

export const one = async (db, sql, params) => Object.values((await db.query(sql, params)).rows[0])[0];

/** 取出 SQL 檔頭「▼ 標題 … ▲」之間的範例，讓測試跑的就是文件上寫的那一段 */
export function headerExample(file, title) {
  const lines = readSql(file).split(/\r?\n/);
  const from = lines.findIndex(l => l.startsWith(`-- ▼ ${title}`));
  assert.notEqual(from, -1, `${file} 檔頭找不到「${title}」`);
  const to = lines.indexOf('-- ▲', from);
  return lines.slice(from + 1, to).map(l => l.replace(/^-- {0,3}/, '')).join('\n');
}

/** 以網頁金鑰新增一筆預約，回傳 id */
export async function book(db, over = {}) {
  const b = {
    date: '2026-10-14', room: '302', start_time: '10:00', end_time: '11:00',
    title: '週會', organizer: '小明', attendees: '小華, 小美', ...over,
  };
  const cols = Object.keys(b);
  const { rows } = await anon(db,
    `insert into public.bookings (${cols}) values (${cols.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(b));
  return rows[0].id;
}

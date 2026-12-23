// 假後端的名單部分：members、member_teams、rooms 三張表（規則 docs/名單與會議室.md），由 mock-supabase.mjs 接上。
// 預設名單從還有寫死名單的那版 index.html（git 歷史）推導，跟正式的初始名單同一支產生器，不手抄姓名。
import fs from 'node:fs';
import { readHardcodedHtml, extractDirectory, buildRows } from '../../../docs/ideas/vm-migration/scripts/make-directory-data.mjs';

const DEFAULT_ROWS = buildRows(extractDirectory(readHardcodedHtml()));
// 初始名單不寫 active，靠建表時的預設值（在職）
DEFAULT_ROWS.members = DEFAULT_ROWS.members.map(m => ({ ...m, active: true }));

// 網頁角色讀得到的 members 欄位，從建表 SQL 的 grant 取；多讀一欄（信箱、select *）正式資料庫會整個拒絕
const TABLES_SQL = fs.readFileSync(new URL('../../../docs/ideas/vm-migration/scripts/member-directory.sql', import.meta.url), 'utf8');
const COLUMNS = {
  members: TABLES_SQL.match(/^grant select \(([^)]+)\) on public\.members/m)[1].split(',').map(c => c.trim()),
  member_teams: Object.keys(DEFAULT_ROWS.member_teams[0]),
  rooms: Object.keys(DEFAULT_ROWS.rooms[0]),
};

/** deps：mock-supabase.mjs 提供的 violations、query(rows, url)（PostgREST 參數處理）、playFault(route, verdict) */
export function createDirectoryMock({ violations, query, playFault }) {
  let fault = null;
  let gate = null;

  return {
    /** 三張表的內容 { members, member_teams, rooms }，測試直接改這裡；重新整理網頁才會讀到 */
    rows: structuredClone(DEFAULT_ROWS),
    /** 依序記下讀了哪張表 */
    requests: [],
    member(name) { return this.rows.members.find(m => m.name === name); },
    room(id) { return this.rows.rooms.find(r => r.id === id); },
    /** 讓讀取失敗：{ offline: true }／{ serverError: true }／{ hang: true }。only 指定只有哪張表失敗。傳 null 取消 */
    fail(verdict, only) { fault = verdict && { verdict, only }; },
    /** 之後的讀取先扣住（名單晚到），呼叫回傳的函式才放行 */
    hold() {
      let release;
      gate = new Promise(res => { release = () => { gate = null; res(); }; });
      return release;
    },
    /** 是名單的讀取就處理完並回 true；其他（含對這三張表的寫入）回 false，交回去照未預期請求擋下 */
    async handle(route, url) {
      const table = url.pathname.replace('/rest/v1/', '');
      if (!Object.hasOwn(COLUMNS, table) || route.request().method() !== 'GET') return false;
      this.requests.push(table);
      const denied = (url.searchParams.get('select') || '*').split(',').filter(c => !COLUMNS[table].includes(c));
      if (denied.length) {
        violations.push(`${table} 讀了不存在或網頁不能讀的欄位（正式資料庫會拒絕）：${denied.join(', ')}`);
        await route.abort();
        return true;
      }
      if (gate) await gate;
      if (fault && (!fault.only || fault.only === table) && await playFault(route, fault.verdict)) return true;
      let rows;
      try {
        rows = query(this.rows[table], url);
      } catch (e) {
        violations.push(`${table} 查詢參數處理失敗：${e.message}（${url.search}）`);
        await route.abort();
        return true;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
      return true;
    },
  };
}

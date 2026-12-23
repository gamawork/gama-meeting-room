// 從舊版 index.html 寫死的名單產生「初始名單」SQL（MTG-18，W-1223-db-tables），匯入 member-directory.sql 建的三張表。
// 產出含真人姓名，不進 repo：預設寫到 docs/ideas/vm-migration/private/（已 gitignore），寫到 repo 內沒被忽略的位置會停。
// 信箱一律不寫（email_account 留空）。
//
// 1. 產生（現在的 index.html 已經改讀資料表、沒有寫死的名單，要用 --html 指到舊版）：
//    git show b15069b:index.html > 某個暫存檔.html
//    node docs/ideas/vm-migration/scripts/make-directory-data.mjs --html 某個暫存檔.html [--out 檔案]
// 2. 匯入（先跑過 member-directory.sql；本機 repo 根目錄、Git Bash）：
//    ssh -i ~/.ssh/id_ed25519_gama_vm gama@10.10.2.96 'docker exec -i supabase-db psql -U postgres -X -v ON_ERROR_STOP=1' \
//      < docs/ideas/vm-migration/private/directory-data.sql
//    三張表只要有一張不是空的就停，不會重複匯入。
// 產生的資料還原後跟舊版 index.html 逐項相同，由 tests/sql/member-directory.test.mjs 比對。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const DEFAULT_OUT = path.join(REPO, 'docs/ideas/vm-migration/private/directory-data.sql');

// 最後幾版還有寫死名單的 index.html 之一（名單內容都相同）。測試與假後端的預設名單也從這版推導，不手抄姓名
export const HARDCODED_COMMIT = 'b15069b';
export function readHardcodedHtml() {
  try { return execFileSync('git', ['show', `${HARDCODED_COMMIT}:index.html`], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }); }
  catch (e) { throw new Error(`讀不到舊版 index.html（git show ${HARDCODED_COMMIT}:index.html），需要完整的 git 歷史：${e.message}`); }
}

// index.html 沒有這兩個舊代號的顏色，現在畫面用灰色；照灰色建，舊預約的樣子才不會變
const RETIRED_ROOM_COLORS = { bar: '#cccccc', soft: '#eeeeee', text: '#333333' };

// 取出 `const 名稱 = 字面值;` 的值。只接受純資料：放進空的環境執行，用到別的變數就會出錯
function readConst(html, name) {
  const found = [...html.matchAll(new RegExp(`^([ \\t]*)const ${name} = ([\\[{])`, 'gm'))];
  if (found.length !== 1) throw new Error(`index.html 裡「const ${name} =」有 ${found.length} 處，應該剛好 1 處`);
  const start = found[0].index + found[0][0].length - 1;
  const close = found[0][2] === '[' ? ']' : '}';
  const end = html.slice(start).match(new RegExp(`\\r?\\n[ \\t]*\\${close};`));   // 第一個自成一行的結尾
  if (!end) throw new Error(`找不到 ${name} 的結尾`);
  return vm.runInNewContext(`(${html.slice(start, start + end.index)}\n${close})`, {}, { timeout: 1000 });
}

export function hasHardcodedDirectory(html) {
  return /^[ \t]*const attendeeGroups = \[\s*\[/m.test(html);
}

export function extractDirectory(html) {
  const i18n = readConst(html, 'I18N');
  const select = html.match(/<select id="meetingRoom">([\s\S]*?)<\/select>/)?.[1] ?? '';
  return JSON.parse(JSON.stringify({   // 換成一般物件，跟 vm 環境脫鉤
    groups: readConst(html, 'attendeeGroups'),
    aliases: readConst(html, 'MEMBER_ALIASES'),
    teams: readConst(html, 'ATTENDEE_TEAMS'),
    roomColors: readConst(html, 'MYCAL_ROOMS'),
    roomOptions: [...select.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]),
    roomNames: Object.fromEntries(['en', 'zh'].map(lang => [lang, Object.fromEntries(
      Object.entries(i18n[lang]).filter(([k]) => k.startsWith('room.')).map(([k, v]) => [k.slice(5), v]))])),
  }));
}

export function buildRows(dir) {
  const names = dir.groups.flat();
  const stop = msg => { throw new Error(`停止：${msg}`); };
  if (new Set(names).size !== names.length) stop('名單有重複的姓名');
  if (dir.groups.length > 7) stop('顏色組超過 7 組，資料表只收 1～7');
  for (const key of Object.keys(dir.aliases)) if (!names.includes(key)) stop('別名表有名單外的人');
  for (const team of dir.teams) if (team.members.some(m => !names.includes(m))) stop(`分組 ${team.name} 有名單外的人`);
  if (JSON.stringify(dir.roomOptions) !== JSON.stringify(dir.roomColors.map(r => r.id))) stop('下拉選單與行事曆的會議室不一致');

  const members = dir.groups.flatMap((group, g) => group.map((name, i) => ({
    name,
    aliases: dir.aliases[name] ?? [],
    teams: dir.teams.filter(t => t.members.includes(name)).map(t => t.name),
    color_group: g + 1,
    sort_order: (g + 1) * 1000 + (i + 1) * 10,   // 各組分開編號，加人排在組尾也不會撞到下一組
  })));
  const memberTeams = dir.teams.map((t, i) => ({ name: t.name, aliases: t.aliases, sort_order: (i + 1) * 10 }));

  const retired = Object.keys(dir.roomNames.zh).filter(id => !dir.roomOptions.includes(id));
  const rooms = [...dir.roomColors, ...retired.map(id => ({ id, ...RETIRED_ROOM_COLORS }))].map((r, i) => ({
    id: r.id,
    name_zh: dir.roomNames.zh[r.id] ?? stop(`會議室 ${r.id} 沒有中文名`),
    name_en: dir.roomNames.en[r.id] ?? stop(`會議室 ${r.id} 沒有英文名`),
    color_bar: r.bar, color_soft: r.soft, color_text: r.text,
    sort_order: (i + 1) * 10,
    active: !retired.includes(r.id),
  }));
  return { members, member_teams: memberTeams, rooms };
}

const lit = v => Array.isArray(v) ? (v.length ? `array[${v.map(lit).join(', ')}]` : `'{}'`)
  : typeof v === 'string' ? `'${v.replaceAll("'", "''")}'` : String(v);

export function buildSql(rows) {
  const tables = Object.entries(rows);
  const insert = ([table, list]) => `insert into public.${table} (${Object.keys(list[0]).join(', ')}) values\n`
    + list.map(r => `    (${Object.values(r).map(lit).join(', ')})`).join(',\n') + ';\n';
  return `-- 初始名單（由 make-directory-data.mjs 產生）。含真人姓名，不要放進 repo。
begin;
set local client_encoding = 'UTF8';
do $$
begin
    if ${tables.map(([t]) => `exists (select 1 from public.${t})`).join(' or ')} then
        raise exception '停止：名單的表已經有資料，不重複匯入';
    end if;
end
$$;
${tables.map(insert).join('')}do $$
begin
    if ${tables.map(([t, list]) => `(select count(*) from public.${t}) <> ${list.length}`).join(' or ')} then
        raise exception '停止：匯入後筆數不對';
    end if;
end
$$;
commit;
`;
}

function assertPrivatePath(out) {
  if (path.relative(REPO, out).startsWith('..') || path.isAbsolute(path.relative(REPO, out))) return;
  try { execFileSync('git', ['check-ignore', '-q', out], { cwd: REPO }); }
  catch { throw new Error(`停止：${out} 在 repo 裡、又沒被 gitignore，名單不能放這裡`); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = flag => { const i = process.argv.indexOf(flag); return i < 0 ? null : path.resolve(process.argv[i + 1]); };
  try {
    const out = arg('--out') ?? DEFAULT_OUT;
    assertPrivatePath(out);
    const source = arg('--html') ?? path.join(REPO, 'index.html');
    const html = fs.readFileSync(source, 'utf8');
    if (!hasHardcodedDirectory(html)) {
      throw new Error(`停止：${source} 裡沒有寫死的名單（已經改讀資料表），沒有產生任何檔案。請用 --html 指到舊版：\n`
        + `  git show ${HARDCODED_COMMIT}:index.html > 某個暫存檔.html\n`
        + '  node docs/ideas/vm-migration/scripts/make-directory-data.mjs --html 某個暫存檔.html');
    }
    const rows = buildRows(extractDirectory(html));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buildSql(rows));
    console.log(`已產生 ${out}`);
    console.log(`同事 ${rows.members.length} 位（沒有別名 ${rows.members.filter(m => !m.aliases.length).length}、不屬於任何分組 ${rows.members.filter(m => !m.teams.length).length}）、`
      + `分組 ${rows.member_teams.length} 個、會議室 ${rows.rooms.length} 間（停用 ${rows.rooms.filter(r => !r.active).length}）`);
  } catch (e) { console.error(e.message); process.exit(1); }
}

// 假的 docker 指令：讓備份、還原腳本照原樣在本機跑完，`docker exec -i supabase-db psql／pg_dump／pg_restore …` 都落在 PGlite。
// SQL 是真的 Postgres 在跑；pg_dump／pg_restore 是仿的，照官方文件的行為做，跟這些腳本有關的是：
//   - 用 --table 指定表時，帶表、限制、索引、trigger、政策、權限、流水號，不帶 trigger 呼叫的函式，也不帶 publication 成員；
//   - 指定的表不存在時略過，全部都不存在才報錯；
//   - 還原時先建表、再倒資料、最後才建 trigger；pg_restore -t 要連流水號的名字一起給才會還原它的目前值。
// 真的 pg_dump 要到 VM 上才驗得到：換腳本後手動跑一次 backup-db.sh 與 restore-drill.sh。
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { newInstance, ROLES_SQL } from './db.mjs';
import { runPsql } from './psql-lite.mjs';

const CLIENT = fileURLToPath(import.meta.url).replace('fake-docker.mjs', 'fake-docker-client.mjs');
// Windows 上直接叫 bash 會叫到 WSL，要指定 Git Bash
export const BASH = process.platform === 'win32'
  ? [process.env.GIT_BASH, 'C:\\Program Files\\Git\\bin\\bash.exe'].find(p => p && fs.existsSync(p))
  : 'bash';

const rows = async (db, sql) => (await db.query(sql)).rows;

async function pgDump(db, tables, omit) {
  const entries = [];
  const add = (section, desc, tag, sql, name) => entries.push({ section, desc, tag, sql, name });
  for (const table of tables) {
    const [rel] = await rows(db, `select oid::int, relrowsecurity as rls from pg_class where oid = to_regclass('public.${table}')`);
    if (!rel || omit === table) continue;
    const cols = await rows(db, `select quote_ident(attname) as name, format_type(atttypid, atttypmod) as type, attnotnull as nn, attidentity::text as ident,
      pg_get_expr(d.adbin, d.adrelid) as def from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where attrelid = ${rel.oid} and attnum > 0 and not attisdropped order by attnum`);
    const cons = await rows(db, `select quote_ident(conname) as name, contype::text as type, pg_get_constraintdef(oid) as def from pg_constraint
      where conrelid = ${rel.oid} order by contype <> 'p', conname`);
    const colList = cols.map(c => c.name).join(', ');
    add('pre', 'TABLE', table, `create table public.${table} (${[
      ...cols.map(c => `${c.name} ${c.type}${c.ident ? ' generated always as identity' : ''}${c.def ? ` default ${c.def}` : ''}${c.nn ? ' not null' : ''}`),
      ...cons.filter(c => c.type === 'c').map(c => `constraint ${c.name} ${c.def}`)].join(', ')});`, table);
    const { blob } = await db.query(`copy public.${table} (${colList}) to '/dev/blob'`);
    add('data', 'TABLE DATA', table, `COPY public.${table} (${colList}) FROM stdin;\n${blob ? await blob.text() : ''}\\.`, table);
    for (const c of cols.filter(x => x.ident)) {
      const seq = `${table}_${c.name}_seq`;
      const [s] = await rows(db, `select last_value::int as v, is_called as called from public.${seq}`);
      add('data', 'SEQUENCE SET', seq, `select pg_catalog.setval('public.${seq}', ${s.v}, ${s.called});`, seq);
    }
    for (const c of cons.filter(x => 'pux'.includes(x.type))) add('post', 'CONSTRAINT', `${table} ${c.name}`, `alter table only public.${table} add constraint ${c.name} ${c.def};`, table);
    for (const x of await rows(db, `select indexrelid::regclass::text as name, pg_get_indexdef(indexrelid) as def from pg_index
      where indrelid = ${rel.oid} and not exists (select 1 from pg_constraint where conindid = indexrelid)`)) add('post', 'INDEX', x.name, `${x.def};`, table);
    for (const x of await rows(db, `select tgname as name, pg_get_triggerdef(oid) as def from pg_trigger where tgrelid = ${rel.oid} and not tgisinternal`))
      add('post', 'TRIGGER', `${table} ${x.name}`, `${x.def};`, table);
    if (rel.rls) add('post', 'ROW SECURITY', table, `alter table public.${table} enable row level security;`, table);
    for (const p of await rows(db, `select policyname as name, cmd, qual, with_check as chk from pg_policies where schemaname = 'public' and tablename = '${table}'`))
      add('post', 'POLICY', `${table} ${p.name}`, `create policy "${p.name}" on public.${table} for ${p.cmd}${p.qual ? ` using (${p.qual})` : ''}${p.chk ? ` with check (${p.chk})` : ''};`, table);
    const grants = await rows(db, `
      select a.privilege_type as p, coalesce(r.rolname, 'public') as who, c.relkind::text as kind, c.relname as rel, '' as col
        from pg_class c cross join lateral aclexplode(c.relacl) a left join pg_roles r on r.oid = a.grantee
       where a.grantee <> c.relowner and (c.oid = ${rel.oid} or c.oid in (select objid from pg_depend where refobjid = ${rel.oid} and deptype = 'i' and classid = 'pg_class'::regclass))
      union all
      select a.privilege_type, r.rolname, 'r', '${table}', format(' (%I)', t.attname)
        from pg_attribute t cross join lateral aclexplode(t.attacl) a join pg_roles r on r.oid = a.grantee where t.attrelid = ${rel.oid}`);
    if (grants.length) add('post', 'ACL', `TABLE ${table}`, grants.map(g => `grant ${g.p}${g.col} on ${g.kind === 'S' ? 'sequence' : 'table'} public.${g.rel} to ${g.who};`).join('\n'), table);
  }
  return entries;
}

const toc = entries => entries.map((e, i) => `${i + 1}; ${e.section === 'data' ? 0 : 1259} ${20000 + i} ${e.desc} public ${e.tag} postgres`).join('\n') + '\n';

function restoreScript(entries, { dataOnly, only }) {
  const order = ['pre', 'data', 'post'];
  return entries
    .filter(e => (!dataOnly || e.section === 'data') && (!only.length || only.includes(e.name)))
    .sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section))
    .map(e => e.sql).join('\n') + '\n';
}

export async function startFakeDocker(t, postgres) {
  const cluster = new Map([['postgres', postgres]]);
  const state = { cluster, omitFromDump: null };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gama-fake-docker-'));

  async function psql(args, stdin) {
    let name = 'postgres', single = false;
    const vars = {}, inputs = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-d') name = args[++i];
      else if (a === '-U') i++;
      else if (a === '-v') { const [k, ...rest] = args[++i].split('='); vars[k] = rest.join('='); }
      else if (a === '-c') inputs.push(args[++i]);
      else if (a === '-f') { if (args[++i] !== '-') throw new Error('假 docker 只支援 -f -'); inputs.push(stdin.toString('utf8')); }
      else if (a === '-1') single = true;
      else if (!['-X', '-q', '-At'].includes(a)) throw new Error(`假 docker 不認得 psql ${a}`);
    }
    if (!inputs.length) inputs.push(stdin.toString('utf8'));
    const out = [];
    for (const input of inputs) {
      const dbCmd = input.trim().match(/^(create|drop) database (?:if exists )?(\w+)$/);
      if (dbCmd) {
        await cluster.get(dbCmd[2])?.close();
        cluster.delete(dbCmd[2]);
        if (dbCmd[1] === 'create') {
          const db = await newInstance();
          await db.exec(ROLES_SQL);   // 角色是整個叢集共用的；預設權限是各資料庫自己的，新庫沒有
          cluster.set(dbCmd[2], db);
        }
        continue;
      }
      const db = cluster.get(name);
      if (!db) throw new Error(`database "${name}" does not exist`);
      if (single && input === inputs[0]) await db.exec('begin');
      try { out.push(...await runPsql(db, input, vars)); }
      catch (e) { await db.exec('rollback'); await db.exec('discard all'); throw e; }
    }
    const db = cluster.get(name);
    if (single) await db.exec('commit');
    await db.exec('discard all');     // 每次 psql 都是新連線，設定不留到下一次
    return out.length ? out.join('\n') + '\n' : '';
  }

  async function run([exec, dashI, container, cmd, ...args], stdin) {
    if (exec !== 'exec' || dashI !== '-i' || container !== 'supabase-db') throw new Error(`假 docker 只支援 exec -i supabase-db，收到 ${exec} ${dashI} ${container}`);
    if (cmd === 'psql') return psql(args, stdin);
    if (cmd === 'pg_dump') {
      const entries = await pgDump(postgres, args.filter(a => a.startsWith('--table=public.')).map(a => a.slice(15)), state.omitFromDump);
      if (!entries.length) throw new Error('pg_dump: error: no matching tables were found');
      return 'PGDMP' + JSON.stringify(entries);
    }
    if (cmd === 'pg_restore') {
      const s = stdin.toString('utf8');
      if (!s.startsWith('PGDMP')) throw new Error('pg_restore: error: input file does not appear to be a valid archive');
      const entries = JSON.parse(s.slice(5));
      if (args.includes('-l')) return toc(entries);
      const script = restoreScript(entries, { dataOnly: args.includes('--data-only'), only: args.flatMap((a, i) => a === '-t' ? [args[i + 1]] : []) });
      if (args.includes('-f')) return script;
      await runPsql(cluster.get(args[args.indexOf('-d') + 1]), script);
      return '';
    }
    throw new Error(`假 docker 不認得 ${cmd}`);
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c)).on('end', async () => {
      const { args, stdin } = JSON.parse(Buffer.concat(chunks));
      let reply;
      try { reply = { code: 0, out: await run(args, Buffer.from(stdin, 'base64')) }; }
      catch (e) { reply = { code: 1, err: `${e.message}\n` }; }
      res.end(JSON.stringify(reply));
    });
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));

  for (const d of ['bin', 'home']) fs.mkdirSync(path.join(dir, d));
  fs.writeFileSync(path.join(dir, 'bin/docker'), '#!/usr/bin/env bash\nMSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*" exec "$FAKE_NODE" "$FAKE_CLIENT" "$@"\n', { mode: 0o755 });
  t.after(async () => {
    server.close();
    for (const [name, db] of cluster) if (name !== 'postgres') await db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** 用 Git Bash 跑一段指令，PATH 最前面是假的 docker，HOME 是暫存資料夾 */
  state.bash = (command, ...args) => new Promise((done, fail) => {
    const child = spawn(BASH, ['-c', `export PATH="$(cd "$FAKE_BIN" && pwd):$PATH" HOME="$(cd "$FAKE_HOME" && pwd)"; ${command}`, 'bash', ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000, // 平常約 10 秒；同時跑別的測試時會慢好幾倍，太短會把跑到一半的腳本中斷成失敗
      env: { ...process.env, FAKE_BIN: path.join(dir, 'bin'), FAKE_HOME: path.join(dir, 'home'), FAKE_NODE: process.execPath, FAKE_CLIENT: CLIENT, FAKE_PORT: String(server.address().port) },
    });
    let out = '', err = '';
    child.stdout.setEncoding('utf8').on('data', d => { out += d; });
    child.stderr.setEncoding('utf8').on('data', d => { err += d; });
    child.on('error', fail).on('close', code => done({ code, out, err }));
  });
  state.home = path.join(dir, 'home');
  return state;
}

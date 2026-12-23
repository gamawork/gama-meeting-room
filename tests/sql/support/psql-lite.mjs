// 在 PGlite 上跑給 psql 用的 SQL 檔：只支援本 repo 用到的 psql 語法（\echo、\gset、\if／\endif、:{?變數}、:'變數'、COPY … FROM stdin）。
// 遇到不認得的 \ 指令就丟錯，不猜。輸出格式比照 psql -At。
// 跟 psql 一樣一句一句送：整份一次送的話，資料庫會自動當成一個交易，測不出檔案裡少了 begin
const text = v => v == null ? '' : v === true ? 't' : v === false ? 'f' : String(v);

function splitStatements(sql) {
  const parts = [''];
  for (const [token] of sql.matchAll(/--[^\n]*|'(?:[^']|'')*'|"[^"]*"|(\$\w*\$)[\s\S]*?\1|[^;'"$-]+|[\s\S]/g)) {
    if (token === ';') parts.push('');
    else if (!token.startsWith('--')) parts[parts.length - 1] += token;
  }
  return parts.filter(s => s.trim());
}

export async function runPsql(db, script, vars = {}) {
  const v = { ...vars };
  const out = [];
  const branches = [];          // 每層 \if 的條件
  let buffer = [];
  const active = () => branches.every(Boolean);
  const run = async () => {
    const sql = buffer.join('\n').replace(/(?<!:):'(\w+)'/g, (_, name) => {
      if (!(name in v)) throw new Error(`psql 變數 ${name} 沒有給`);
      return `'${v[name].replaceAll("'", "''")}'`;
    });
    buffer = [];
    const results = [];
    for (const statement of splitStatements(sql)) results.push(...await db.exec(statement, { rowMode: 'array' }));
    return results;
  };
  const flush = async () => {
    for (const r of await run()) if (r.fields.length) for (const row of r.rows) out.push(row.map(text).join('|'));
  };

  const lines = script.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const copy = active() && /^COPY .* FROM stdin;$/.test(line);
    if (copy) {
      await flush();
      const end = lines.indexOf('\\.', i);
      const data = lines.slice(i + 1, end).map(l => l + '\n').join('');
      await db.query(line.replace('FROM stdin;', "FROM '/dev/blob'"), [], { blob: new Blob([data]) });
      i = end;
      continue;
    }
    const meta = line.match(/^\\(\S+)\s*(.*?)\s*$/);
    if (!meta) { if (active()) buffer.push(line); continue; }
    const [, cmd, arg] = meta;
    if (cmd === 'endif') { if (active()) await flush(); branches.pop(); continue; }
    if (cmd === 'if') {
      if (active()) await flush();
      const defined = arg.match(/^:\{\?(\w+)\}$/);
      const value = defined ? defined[1] in v : v[arg.replace(/^:/, '')] === 't';
      branches.push(active() && value);
      continue;
    }
    if (!active()) continue;
    if (cmd === 'echo') { await flush(); out.push(arg.replace(/^'(.*)'$/, '$1')); continue; }
    if (cmd === 'gset') {
      const result = (await run()).at(-1);
      result.fields.forEach((f, n) => { v[f.name] = text(result.rows[0][n]); });
      continue;
    }
    throw new Error(`psql-lite 不認得 \\${cmd}`);
  }
  await flush();
  if (branches.length) throw new Error('\\if 沒有對應的 \\endif');
  return out;
}

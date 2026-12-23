// 假 docker 指令的本體：把參數與標準輸入轉給 fake-docker.mjs 開的本機伺服器，再照回覆輸出與結束
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const res = await fetch(`http://127.0.0.1:${process.env.FAKE_PORT}/`, {
  method: 'POST',
  body: JSON.stringify({ args: process.argv.slice(2), stdin: Buffer.concat(chunks).toString('base64') }),
});
const { code, out = '', err = '' } = await res.json();
process.stderr.write(err);
process.stdout.write(out);
process.exitCode = code;

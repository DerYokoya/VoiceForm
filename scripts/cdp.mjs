// usage: node scripts/cdp.mjs <webSocketUrl> <jsExpression>
const ws = new WebSocket(process.argv[2]);
let id = 0;
const pending = new Map();
ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, (d) => d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result)); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onopen = async () => {
  await send('Runtime.enable');
  const r = await send('Runtime.evaluate', { expression: process.argv[3], returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(r.result.value ?? r, null, 1));
  ws.close();
};

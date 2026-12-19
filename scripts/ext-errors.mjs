const list = await (await fetch('http://localhost:9222/json')).json();
const ext = list.find(t => t.url.startsWith('chrome://extensions'));
const ws = new WebSocket(ext.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (e) => {
  const d = JSON.parse(e.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); }
  else if (d.method) events.push(d.method + ' ' + JSON.stringify(d.params).slice(0, 300));
};
const send = (m, p = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
ws.onopen = async () => {
  await send('Runtime.enable');
  await send('Log.enable');
  const r = await send('Runtime.evaluate', { expression: `
  (async()=>{
    const mgr=document.querySelector("extensions-manager").shadowRoot;
    const list=mgr.querySelector("extensions-item-list").shadowRoot;
    const ours=[...list.querySelectorAll("extensions-item")].find(i=>i.id==="jplnacmnkhnhkbamoagopcfmgmcfdcmi");
    const sr=ours.shadowRoot;
    // check for error indicators
    const all=[...sr.querySelectorAll("*")].filter(e=>/error|warning/i.test(e.id+" "+e.className)).map(e=>e.id+"."+e.className);
    const badge=sr.querySelector(".error-count, #errors-button, .errors-button");
    return {flags:all.slice(0,5), badge: badge && badge.textContent.trim(), itemHTML: sr.innerHTML.length};
  })()`, returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(r.result.value ?? r, null, 1));
  console.log('EVENTS:', events.slice(0, 20).join('\n'));
  ws.close();
};

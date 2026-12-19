const list = await (await fetch('http://localhost:9222/json')).json();
const ext = list.find(t => t.url.startsWith('chrome://extensions'));
const { default: WebSocket } = await import('ws').catch(() => ({ default: null }));
// use built-in WebSocket
const ws = new WebSocket(ext.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
ws.onopen = async () => {
  const expr = `
  (async()=>{
    const mgr=document.querySelector("extensions-manager").shadowRoot;
    const list=mgr.querySelector("extensions-item-list").shadowRoot;
    const ours=[...list.querySelectorAll("extensions-item")].find(i=>i.id==="jplnacmnkhnhkbamoagopcfmgmcfdcmi");
    const sr=ours.shadowRoot;
    const reload=[...sr.querySelectorAll("cr-icon-button, cr-button, #dev-reload")].find(b=>/reload/i.test(b.id+b.getAttribute("title")+b.getAttribute("aria-label")));
    return {btns:[...sr.querySelectorAll("cr-icon-button, cr-button")].map(b=>b.id+"|"+b.getAttribute("title")), reloadId: reload && reload.id};
  })()`;
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(r.result.value ?? r, null, 1));
  ws.close();
};

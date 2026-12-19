const list = await (await fetch('http://localhost:9222/json')).json();
const sw = list.find(t => t.type === 'service_worker' && t.url.includes('jplnacmn'));
const ws = new WebSocket(sw.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
ws.onopen = async () => {
  await send('Runtime.enable');
  const expr = `(async()=>{
    const tabs=await chrome.tabs.query({url:"http://localhost:8123/form.html"});
    const t=tabs[tabs.length-1];
    try{
      const res=await chrome.tabs.sendMessage(t.id,{type:"GET_FORMS"});
      return {ok:true, res: JSON.parse(JSON.stringify(res,(k,v)=>k==="element"?"[el]":v))};
    }catch(e){return {ok:false, err:String(e)}}
  })()`;
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(r.result.value ?? r, null, 1));
  ws.close();
};

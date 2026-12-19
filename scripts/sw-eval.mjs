const list = await (await fetch('http://localhost:9222/json')).json();
const sw = list.find(t => t.type === 'service_worker' && t.url.includes('jplnacmn'));
if (!sw) { console.log('no service worker target'); process.exit(1); }
const ws = new WebSocket(sw.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
ws.onopen = async () => {
  await send('Runtime.enable');
  const expr = `chrome.tabs.query({url:"http://localhost:8123/*"}).then(async tabs=>{
    const out={tabs:tabs.map(t=>({id:t.id,url:t.url}))};
    if(tabs[0]){
      try{
        const res=await chrome.scripting.executeScript({target:{tabId:tabs[0].id},func:()=>({hasRuntime:!!(window.chrome&&chrome.runtime&&chrome.runtime.id),world:"main"})});
        out.main=res[0].result;
      }catch(e){out.mainErr=String(e)}
      try{
        const res2=await chrome.scripting.executeScript({target:{tabId:tabs[0].id},world:"ISOLATED",func:()=>({hasRuntime:!!(window.chrome&&chrome.runtime&&chrome.runtime.id)})});
        out.isolated=res2[0].result;
      }catch(e){out.isoErr=String(e)}
    }
    return out;
  })`;
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(r.result.value ?? r, null, 1));
  ws.close();
};

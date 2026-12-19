// Sends FILL_FIELD messages to the demo form tab for each field kind, then reads back DOM state.
const list = await (await fetch('http://localhost:9222/json')).json();
const sw = list.find(t => t.type === 'service_worker' && t.url.includes('jplnacmn'));
const page = list.filter(t => t.type === 'page' && t.url.includes('localhost:8123/form.html')).pop();
const ws = new WebSocket(sw.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = (expression) => send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).then(r => r.result.value);

ws.onopen = async () => {
  await send('Runtime.enable');
  const tabId = page ? await ev(`(async()=>{const t=await chrome.tabs.query({url:"http://localhost:8123/form.html"});return t[t.length-1].id})()`) : null;
  const fill = (fieldKey, value) => ev(`(async()=>{try{return await chrome.tabs.sendMessage(${tabId},{type:"FILL_FIELD",formId:"demo-form",fieldKey:${JSON.stringify(fieldKey)},value:${JSON.stringify(value)}})}catch(e){return {ok:false,error:String(e)}}})()`);

  const cases = [
    ['demo-form:full-name', 'Ada Lovelace'],
    ['demo-form:email', 'ada@example.com'],
    ['demo-form:phone', '+1 514 555 0100'],
    ['demo-form:dob', '1990-12-10'],
    ['demo-form:country', 'Canada'],
    ['demo-form:province', 'QC'],
    ['demo-form:employment', 'unemployed'],
    ['demo-form:interests', ['technology', 'music']],
    ['demo-form:comments', 'Line one.\nLine two.'],
    ['demo-form:nickname', 'Ada'],
    ['demo-form:member_id', 'M-12345'],
    ['demo-form:hear-about', 'friend'],
  ];
  for (const [k, v] of cases) {
    const r = await fill(k, v);
    console.log(k.padEnd(28), JSON.stringify(v).padEnd(30), '=>', JSON.stringify(r));
  }
  const dom = await ev(`Object.fromEntries([...document.querySelectorAll('#demo-form [name]')].map(e=>[e.name, e.type==='checkbox'||e.type==='radio' ? (e.checked?e.value:null) : e.value]).filter(([,v])=>v!==null))`);
  console.log('DOM STATE:', JSON.stringify(dom, null, 1));
  ws.close();
};

// Drives the panel through the guided loop via the __vffa debug hook.
const wsUrl = process.argv[2];
const ws = new WebSocket(wsUrl);
let id = 0; const pending = new Map();
ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = (expression) => send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).then(r => r.result.value);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

ws.onopen = async () => {
  const say = async (text, waitMs = 14000) => {
    await ev(`window.__vffa.submitTranscript(${JSON.stringify(text)})`);
    console.log('>> said:', text);
    await sleep(waitMs);
    const st = await ev('window.__vffa.getState()');
    console.log('   state:', st);
  };
  const state = async () => console.log('   state:', await ev('window.__vffa.getState()'));

  await say('not-an-email', 16000);   // validation should fail -> re-announce
  await say('ada@example.com');       // valid email
  await say('skip', 12000);           // skip optional phone
  await say('banana', 14000);         // invalid date -> re-ask
  await say('1990-12-10');            // valid dob
  await say('go back', 14000);        // re-ask dob
  await say('cancel', 8000);          // cancel session
  await state();
  const tail = await ev('document.querySelector("[role=log]").innerText.slice(-900)');
  console.log('LOG TAIL:\n' + tail);
  ws.close();
};

// Opens the demo form in the Chrome instance started with --remote-debugging-port=9222.
// Serve the demo first:  npx http-server demo -p 8123
const list = await (await fetch('http://localhost:9222/json')).json();
const page = list.find(t => t.type === 'page' && t.url.startsWith('chrome://extensions'));
if (!page) throw new Error('extensions tab not found');
const resp = await fetch(`http://localhost:9222/json/new?${encodeURIComponent('http://localhost:8123/form.html')}`, { method: 'PUT' });
const tab = await resp.json();
await new Promise(r => setTimeout(r, 2000));
console.log(tab.webSocketDebuggerUrl);

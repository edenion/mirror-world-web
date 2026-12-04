// W3C WebDriver, including native Safari on the macOS CI runner.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const driver = process.env.WEBDRIVER_URL ?? 'http://127.0.0.1:4444';
const origin = process.env.PREVIEW_URL ?? 'http://127.0.0.1:4173';
let session = '';
async function request(path, method = 'GET', body) {
  const response = await fetch(driver + session + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const { value } = await response.json();
  if (!response.ok) throw new Error(value?.message ?? String(response.status));
  return value;
}
async function until(label, probe) {
  const end = Date.now() + 30000;
  let lastError;
  while (Date.now() < end) {
    try { const result = await probe(); if (result) return result; }
    catch (error) { lastError = error; }
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + label, { cause: lastError });
}
const evaluate = (script, ...args) => request('/execute/sync','POST',{script,args});
async function click(selector) {
  const node = await request('/element','POST',{using:'css selector',value:selector});
  await request('/element/' + node['element-6066-11e4-a52e-4f735466cecf'] + '/click','POST',{});
}
const terminal = () => until('terminal collision', () => evaluate('return window.mirrorReplay?.snapshot().state === "DEAD"'));

await until('WebDriver', () => request('/status'));
await until('production files', async () => (await fetch(origin)).ok);
const browserName = process.env.SMOKE_BROWSER ?? 'safari';
const caps = { browserName };
if (browserName === 'chrome' && process.env.CHROME_BINARY) {
  caps['goog:chromeOptions'] = { binary: process.env.CHROME_BINARY, args: ['--headless','--enable-gpu'] };
}
async function createSession() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request('/session','POST',{capabilities:{alwaysMatch:caps}});
    } catch (error) {
      // Safari appends the stalled startup phase (inspector discovery or session negotiation).
      const connectionTimeout = /session timed out while connecting to a Safari instance/i.test(error.message);
      if (browserName !== 'safari' || attempt === 3 || !connectionTimeout) throw error;
      console.warn(`Safari connection timed out (session attempt ${attempt}/3): ${error.message}`);
      await delay(attempt * 1000);
    }
  }
}
const created = await createSession();
session = '/session/' + created.sessionId;
try {
  await request('/url','POST',{url:origin+'/?stats=1'});
  await until('interactive menu',()=>evaluate('return !!document.querySelector("#game-tools:not([hidden])")'));
  await click('#settings-open');
  assert.equal(await evaluate('return document.querySelector("#settings").open'),true);
  await click('#close-settings');
  await click('#action');
  await terminal();
  assert.equal(await evaluate('return mirrorReplay.snapshot().death'),'spike');
  const bestAfterPlay = await evaluate('return document.querySelector("#level-best").textContent');
  const chart = await (await fetch(origin+'/charts/demo-01.json')).json();
  const tape = { chartId:chart.meta.id,seed:713,offsetMs:35,
    inputs:[-0.24,0.012,4.13].map(beatTime=>({beatTime,action:'JUMP'})) };
  await evaluate(`
    window.trace = [];
    mirrorReplay.onJudgment = (beat, grade, combo) => window.trace.push([beat, grade, combo]);
    const transfer = new DataTransfer();
    transfer.items.add(new File([arguments[0]], 'smoke.replay.json', {type:'application/json'}));
    const file = document.querySelector('#replay-file');
    file.files = transfer.files;
    file.dispatchEvent(new Event('change'));
  `, JSON.stringify(tape));
  async function readRun() {
    await until('playback started',()=>evaluate('return mirrorReplay.snapshot().state === "PLAYING"'));
    assert.equal(await evaluate('return document.activeElement.id'),'renderCanvas');
    await terminal();
    return evaluate('return {view:mirrorReplay.snapshot(),trace:window.trace}');
  }
  const first = await readRun();
  assert.deepEqual(first.trace.map(row=>row[1]),['MISS','PERFECT','GOOD','MISS']);
  assert.equal(first.view.death,'gap');
  assert.equal(first.view.beat,8);
  for (let attempt = 0; attempt < 2; attempt++) {
    await evaluate('window.trace = []');
    await click('#watch-replay');
    assert.deepEqual(await readRun(),first);
  }
  assert.equal(await evaluate('return document.querySelector("#level-best").textContent'),bestAfterPlay);
  // Switching courses rebuilds the play scene and restores that chart's own score.
  async function selectLevel(slug, id) {
    await evaluate(`const select=document.querySelector('#level-select');
      select.value=arguments[0]; select.dispatchEvent(new Event('change'));`,slug);
    await until('selected chart '+slug,()=>evaluate('return window.mirrorReplay?.export().chartId===arguments[0] && mirrorReplay.snapshot().state==="MENU"',id));
  }
  const render = await evaluate('return mirrorPerf.report()');
  await selectLevel('demo-02','demo-02');
  await selectLevel('demo-01',chart.meta.id);
  assert.equal(await evaluate('return document.querySelector("#level-best").textContent'),bestAfterPlay);
  console.log(JSON.stringify({browser:created.capabilities.browserName,version:created.capabilities.browserVersion,
    terminal:first,render}));
} finally { await request('','DELETE'); }

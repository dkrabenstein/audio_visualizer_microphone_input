// On-board test: choosing which strip a change applies to (strip=0..3 on /api/select, /api/power and /api/white).
//
//   node test/hardware/test_board_strips.js            (board on Wi-Fi; VIZ_BOARD overrides the address)
//
// Covers the per-strip state in src/led/light_state.cpp and src/pattern/slot_store.cpp, and the parsing in
// src/led/strip_mask.h:
//   - a call with strip=N changes only strip N; a call without it changes every strip (what an old page sends);
//   - /api/slots reports one `active` / `white` while the strips agree and null when they differ, `on` is true when
//     any strip is on, and `strips` always has each strip's own values;
//   - a pattern ends white light on the strips it was selected for, and only those;
//   - a bad strip value (4, -1, 01, a, empty, 1.0, " 1") is refused with 400 and changes nothing.
//
// Safe by construction: the token is read from include/secrets.h and never printed; patterns are only SELECTED (no
// slot is written); and every strip's pattern, power and white light found at the start are put back at the end,
// also when a check fails part-way, and compared with the start. The lights are left as they were found.
// Not covered: that the per-strip values survive a reboot (they are saved to flash by settingsAutosave()).
const { suite } = require('../js/testkit.js');
const common = require('./board_common.js');
const { sleep } = common;
const t = suite('board strips');

// A request that gets no answer (status 0) is tried again, up to twice: over Wi-Fi an occasional request is lost, and
// none of these calls is harmed by being sent twice.
async function request(method, urlPath, opts) {
  let r = await common.request(method, urlPath, opts);
  for (let i = 0; i < 2 && r.status === 0; i++) { await sleep(300); r = await common.request(method, urlPath, opts); }
  return r;
}
const get = p => request('GET', p);
const form = (p, body) => request('POST', p, { token: common.TOKEN, body, form: true });   // body: "a=1&b=2"

const slots = async () => (await get('/api/slots')).json;
const strips = async () => (await slots()).strips;
const power = async () => (await strips()).map(s => s.on);
const white = async () => (await strips()).map(s => s.white);
const active = async () => (await strips()).map(s => s.active);

(async () => {
  const start = await slots();
  if (!start || !start.strips) { console.log('FAIL: the board at ' + common.HOST + ' does not answer /api/slots with a per-strip list (is it running the independent-strips firmware?)'); process.exit(1); }
  console.log('board ' + common.HOST + ' answers; strips ' + JSON.stringify(start.strips));
  const DEFAULT = 4;                                                       // DEFAULT_SLOT in slot_store.h: always filled
  const other = start.slots.find(s => s.used && s.i !== DEFAULT);          // any second filled slot, for the pattern test

  try {
    await t.test('power: strip=N switches only that strip, no strip parameter switches all, "on" means any is on', async () => {
      await form('/api/power', 'on=0');
      const r = await form('/api/power', 'on=1&strip=2');
      t.eq(r.status, 200, 'POST /api/power strip=2');
      t.eq(await power(), [false, false, true, false], 'only strip 2 is on');
      t.eq((await slots()).on, true, 'the overall "on" is true when any strip is on');
      await form('/api/power', 'on=1');
      t.eq(await power(), [true, true, true, true], 'without strip every strip is on');
      await form('/api/power', 'on=0&strip=0');
      t.eq(await power(), [false, true, true, true], 'strip 0 alone is switched off');
    });

    await t.test('white: strip=N lights only that strip; the overall value is null while the strips differ', async () => {
      await form('/api/white', 'kelvin=off');
      const r = await form('/api/white', 'kelvin=3000&strip=1');
      t.eq(r.status, 200, 'POST /api/white strip=1');
      t.eq(await white(), [null, 3000, null, null], 'only strip 1 has white light');
      t.eq((await slots()).white, null, 'the overall white is null while the strips differ');
      await form('/api/white', 'kelvin=4000');
      t.eq(await white(), [4000, 4000, 4000, 4000], 'without strip every strip gets it');
      t.eq((await slots()).white, 4000, 'the overall white is the common value when the strips agree');
    });

    await t.test('select: strip=N changes only that strip\'s pattern and ends only its white light', async () => {
      if (!other) { console.log('note: the board has only one filled slot, so the per-strip pattern select was not exercised'); return; }
      await form('/api/white', 'kelvin=4000');
      const r = await form('/api/select', 'slot=' + other.i + '&strip=3');
      t.eq(r.status, 200, 'POST /api/select strip=3');
      t.eq(await active(), [DEFAULT, DEFAULT, DEFAULT, other.i], 'only strip 3 changed pattern');
      t.eq((await slots()).active, null, 'the overall active slot is null while the strips differ');
      t.eq((await white())[3], null, 'a pattern ends white light on that strip');
      t.eq((await white())[0], 4000, 'the other strips keep their white light');
      await form('/api/select', 'slot=' + DEFAULT);
      t.eq(await active(), [DEFAULT, DEFAULT, DEFAULT, DEFAULT], 'without strip every strip changes');
    });

    await t.test('a bad strip value is refused with 400 and changes nothing', async () => {
      await form('/api/power', 'on=0');
      const before = JSON.stringify(await strips());
      for (const bad of ['4', '-1', '01', 'a', '', '1.0', '%201']) {   // %20 = a space
        const r = await form('/api/power', 'on=1&strip=' + bad);
        t.eq(r.status, 400, 'strip=' + JSON.stringify(bad) + ' is refused');
      }
      t.eq(JSON.stringify(await strips()), before, 'the refused requests changed nothing');
    });
  } catch (e) {
    t.ok(false, 'test run aborted: ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
  } finally {
    // ---- put every strip back exactly as found
    await form('/api/white', 'kelvin=off');
    for (let s = 0; s < start.strips.length; s++) {
      await form('/api/power', 'on=' + (start.strips[s].on ? 1 : 0) + '&strip=' + s);
      await form('/api/select', 'slot=' + start.strips[s].active + '&strip=' + s);
      if (start.strips[s].white) await form('/api/white', 'kelvin=' + start.strips[s].white + '&strip=' + s);   // after the select
    }
    await sleep(300);
    t.eq(await strips(), start.strips, 'FINAL: every strip is as it was at the start');
  }
  t.done();
})();

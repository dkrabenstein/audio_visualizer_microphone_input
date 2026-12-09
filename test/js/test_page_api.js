// Tests for data/www/api.js: the page's per-strip calls to the board (select, white, power, state).
const { loadScript } = require('./load_web.js');
const { suite } = require('./testkit.js');
const t = suite('page api');

// A fake fetch that records requests and answers with `answer` (status + JSON body).
function makeSandbox(answer, espUrl) {
  const calls = [];
  const sb = {
    fetch: async (url, init) => {
      calls.push({ url, method: (init && init.method) || 'GET', body: init && init.body });
      const a = typeof answer === 'function' ? answer(url) : answer;
      return { ok: a.status < 400, status: a.status, json: async () => a.body };
    },
    Number, Object, Array, Error, JSON, String,
  };
  if (espUrl) sb.espUrl = espUrl;
  return { sb, calls };
}
const load = sb => loadScript('api.js', ['vizApi'], sb).vizApi;
const OK = { status: 200, body: { ok: true } };
const rejects = async (p) => { try { await p; return null; } catch (e) { return e; } };

(async () => {
  await t.test('select: every strip when strip is left out, one strip when given', async () => {
    const { sb, calls } = makeSandbox(OK);
    const api = load(sb);
    await api.select(5);
    await api.select(5, null);
    await api.select(7, 2);
    t.eq(calls.map(c => c.url), ['/api/select', '/api/select', '/api/select'], 'paths');
    t.eq(calls.map(c => c.body), ['slot=5', 'slot=5', 'slot=7&strip=2'], 'bodies');
    t.eq(calls[0].method, 'POST', 'method');
  });

  await t.test('strip 0 is a real strip, not "all"', async () => {
    const { sb, calls } = makeSandbox(OK);
    await load(sb).power(true, 0);
    t.eq(calls[0].body, 'on=1&strip=0', 'strip=0 is sent');
  });

  await t.test('power and white bodies', async () => {
    const { sb, calls } = makeSandbox(OK);
    const api = load(sb);
    await api.power(false);
    await api.power(true, 3);
    await api.white(2700);
    await api.white(6500, 1);
    await api.white(null, 1);
    t.eq(calls.map(c => c.url), ['/api/power', '/api/power', '/api/white', '/api/white', '/api/white'], 'paths');
    t.eq(calls.map(c => c.body), ['on=0', 'on=1&strip=3', 'kelvin=2700', 'kelvin=6500&strip=1', 'kelvin=off&strip=1'], 'bodies');
  });

  await t.test('a bad strip is refused before any request is made', async () => {
    const { sb, calls } = makeSandbox(OK);
    const api = load(sb);
    for (const bad of [4, -1, 1.5, '2', NaN, 'all']) {
      const e = await rejects(api.select(0, bad));
      t.ok(e && /strip must be 0-3/.test(e.message), 'select rejects strip ' + String(bad));
    }
    t.ok(await rejects(api.power(true, 9)), 'power rejects 9');
    t.ok(await rejects(api.white(2700, 4)), 'white rejects 4');
    t.eq(calls.length, 0, 'nothing was sent');
  });

  await t.test('laptop mode: requests go to the board address', async () => {
    const { sb, calls } = makeSandbox(OK, () => 'http://192.168.1.77');
    await load(sb).select(1, 0);
    t.eq(calls[0].url, 'http://192.168.1.77/api/select', 'prefixed with espUrl()');
  });

  await t.test('a board error becomes an Error with its message and status', async () => {
    const { sb } = makeSandbox({ status: 400, body: { error: 'invalid slot index' } });
    const e = await rejects(load(sb).select(99));
    t.eq(e && e.message, 'invalid slot index', 'message from the board');
    t.eq(e && e.status, 400, 'status kept (the page matches the invalid-slot text to re-upload presets)');
    const { sb: sb2 } = makeSandbox({ status: 404, body: undefined });
    const e2 = await rejects(load(sb2).white(2700));
    t.eq(e2 && e2.status, 404, 'old firmware without the route: status 404');
  });

  await t.test('state: per-strip values pass through', async () => {
    const body = { active: null, white: null, on: true, strips: [
      { active: 3, on: true, white: null }, { active: 5, on: false, white: null },
      { active: 0, on: true, white: 2700 }, { active: 3, on: true, white: null }] };
    const { sb, calls } = makeSandbox({ status: 200, body });
    const s = await load(sb).state();
    t.eq(calls[0].url, '/api/slots', 'path');
    t.eq(s.strips.map(x => x.active), [3, 5, 0, 3], 'each strip\'s own pattern');
    t.eq(s.strips[2].white, 2700, 'one strip on white');
    t.eq(s.active, null, 'shared value is null while strips differ');
  });

  await t.test('state: firmware without `strips` is reported as four strips with the shared value', async () => {
    const { sb } = makeSandbox({ status: 200, body: { active: 4, white: 3000, on: true, slots: [] } });
    const s = await load(sb).state();
    t.eq(s.strips.length, 4, 'four strips');
    t.eq(s.strips.map(x => x.active), [4, 4, 4, 4], 'shared pattern');
    t.eq(s.strips.map(x => x.white), [3000, 3000, 3000, 3000], 'shared white');
    t.eq(s.slots, [], 'other fields kept');
  });

  await t.test('state: a failed request throws', async () => {
    const { sb } = makeSandbox({ status: 500, body: {} });
    t.ok(await rejects(load(sb).state()), 'throws on HTTP error');
  });

  await t.test('target: calls without a strip use it; an explicit null still means all', async () => {
    const { sb, calls } = makeSandbox(OK);
    const api = load(sb);
    t.eq(api.target, null, 'starts as every strip');
    api.target = 2;
    await api.select(1);
    await api.power(true);
    await api.white(3000);
    await api.select(1, null);
    await api.select(1, 0);
    t.eq(calls.map(c => c.body), ['slot=1&strip=2', 'on=1&strip=2', 'kelvin=3000&strip=2', 'slot=1', 'slot=1&strip=0'], 'bodies');
    api.target = null;
    await api.select(1);
    t.eq(calls[5].body, 'slot=1', 'back to every strip');
    let threw = false;
    try { api.target = 7; } catch (e) { threw = true; }
    t.ok(threw && api.target === null, 'an invalid target is refused and the old one kept');
  });

  t.done();
})();

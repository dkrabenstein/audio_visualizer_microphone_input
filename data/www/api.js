// api.js -- the page's calls to the board for the things that can differ per strip: which pattern runs,
// white light, and power. No UI here; the Basic and Advanced tabs can call these.
//
// Every call takes an optional `strip` (0..3). Leave it out (or pass null) to change every strip, which is
// what the page did before strips were independent. The board rejects anything else, so a bad value is
// refused here too, before a request is made, rather than risking an "all strips" change by mistake.
//
// On the laptop the board is reached through espUrl() (set by core.js); on the board the paths are relative.
const vizApi = (function () {
  const STRIPS = 4;   // matches NUM_STRIPS in src/led/strip_config.h

  // Which strip the page's controls act on: null = every strip, or 0..3. The strip selector (when there is
  // one) sets vizApi.target; a call that does not pass `strip` uses it, and an explicit `null` still means all.
  let target = null;

  function base() { return (typeof espUrl === 'function') ? espUrl() : ''; }

  // '' for every strip, '&strip=N' for one. Throws on anything the board would reject.
  function stripParam(strip) {
    if (strip === undefined) strip = target;
    if (strip === null) return '';
    if (!Number.isInteger(strip) || strip < 0 || strip >= STRIPS)
      throw new Error('strip must be 0-' + (STRIPS - 1) + ' (or left out for all strips)');
    return '&strip=' + strip;
  }

  // POST a form body; resolve to the board's JSON, or throw an Error carrying the board's message.
  async function post(path, body, opts) {
    const r = await fetch(base() + path, Object.assign({
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    }, opts || {}));
    let j = {};
    try { j = (await r.json()) || {}; } catch (e) {}
    if (!r.ok) {
      const err = new Error(j.error || String(r.status));
      err.status = r.status;
      throw err;
    }
    return j;
  }

  // The state the board reports, with `strips` always present: a board that has not been updated to
  // per-strip firmware has no `strips`, so every strip is given the single shared value.
  function normalizeState(j) {
    const out = Object.assign({}, j);
    if (!Array.isArray(out.strips)) {
      out.strips = [];
      for (let s = 0; s < STRIPS; s++)
        out.strips.push({ active: j.active === undefined ? null : j.active, on: j.on !== false, white: j.white || null });
    }
    return out;
  }

  return {
    STRIPS: STRIPS,
    normalizeState: normalizeState,   // for a state object that arrived some other way (the page's 'devstate' event)
    get target() { return target; },
    set target(s) { stripParam(s); target = (s === undefined ? null : s); },   // validated like a per-call strip

    // Run the pattern in `slot` (0..15) on one strip or all.
    select: async function (slot, strip, opts) {
      return post('/api/select', 'slot=' + slot + stripParam(strip), opts);
    },

    // White light at `kelvin` (2000..6500) on one strip or all. kelvin = null/'off' turns it off.
    white: async function (kelvin, strip, opts) {
      return post('/api/white', 'kelvin=' + (kelvin === null || kelvin === undefined ? 'off' : kelvin) + stripParam(strip), opts);
    },

    // Switch one strip or all on or off.
    power: async function (on, strip, opts) {
      return post('/api/power', 'on=' + (on ? '1' : '0') + stripParam(strip), opts);
    },

    // GET /api/slots: `active`, `white`, `on` (shared; null when the strips differ), and `strips[0..3]`
    // with each strip's own { active, on, white }. Also has slots, brightness, stripLengths, and so on.
    state: async function (opts) {
      const r = await fetch(base() + '/api/slots', opts || {});
      if (!r.ok) throw new Error(String(r.status));
      return normalizeState(await r.json());
    }
  };
})();

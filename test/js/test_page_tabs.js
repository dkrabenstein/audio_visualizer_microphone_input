// jsdom tests: the Patterns, Basic (colour wheel, white light) and Home tabs of index.html, and the
// power / brightness controls they share.
const { loadPage, json, boardSlots } = require('./dom_harness.js');
const { loadScript } = require('./load_web.js');
const { compile, evalCode } = require('./load_compiler.js');
const { suite } = require('./testkit.js');
const t = suite('page tabs');

const { PRESETS, PRESET_FIRST_SLOT: P0, STRIP_SLOT_FIRST } = loadScript('presets.js', ['PRESETS', 'PRESET_FIRST_SLOT', 'STRIP_SLOT_FIRST']);
const { rainbowRGB, fastledCss } = loadScript('fastled.js', ['rainbowRGB', 'fastledCss']);

const mouse = (p, type, x, y) => p.window.MouseEvent && new p.window.MouseEvent(type, { clientX: x, clientY: y, bubbles: true });

(async () => {
  // ---------------------------------------------------------------- Patterns tab
  await t.test('Patterns: one card per preset, with the right slot and a preview that matches the lights', async () => {
    const p = await loadPage();
    const cards = [...p.document.querySelectorAll('#cards .card')];
    t.eq(cards.map(c => c.dataset.slot), PRESETS.map((_, n) => String(P0 + n)), 'cards are in slot order');
    t.ok(cards.every(c => c.querySelector('.title').textContent.length > 0 && c.querySelector('.blurb').textContent.length > 0), 'each card has a title and a description');
    t.eq(cards[0].querySelector('.title').textContent, 'Audio Reactive', 'friendly title for audio_reactive');

    // The preview is the preset evaluated at a fixed moment of music, colour by colour, as the lights would show it.
    const bands = [0.8, 0.6, 0.5, 0.4, 0.3, 0.35, 0.25, 0.15];
    const sample = { t: 3, i: 0, bands, bass: (bands[0] + bands[1]) / 2, mid: (bands[2] + bands[3] + bands[4]) / 3,
                     treb: (bands[5] + bands[6] + bands[7]) / 3, level: bands.reduce((a, b) => a + b) / 8 };
    let allMatch = true;
    PRESETS.forEach((preset, n) => {
      const rects = cards[n].querySelector('canvas').getContext('2d').rects;
      const strips = rects.slice(1);                      // the first rect is the black background
      const code = compile(preset.expr);
      if (strips.length !== 120) allMatch = false;
      strips.forEach((r, k) => {
        sample.x = k / 119;
        const v = evalCode(code, sample);
        if (r.style.replace(/\s/g, '') !== fastledCss(v - Math.floor(v)).replace(/\s/g, '')) allMatch = false;
      });
    });
    t.ok(allMatch, 'all 7 previews are 120 colour steps identical to compiler.js + fastled.js output');
    p.close();
  });

  const cardBtn = (n, which) => '#cards .card:nth-child(' + n + ') .setRow button:nth-child(' + which + ')';   // 1 = all strips, 2 = single strip
  const allOn = slot => () => json({ slots: boardSlots(), active: slot, on: true, brightness: 80,
    strips: [0, 1, 2, 3].map(() => ({ active: slot, on: true, white: null })) });

  await t.test('Patterns: every card has "Set all" and "Set single strip" buttons', async () => {
    const p = await loadPage();
    const cards = [...p.document.querySelectorAll('#cards .card')];
    t.ok(cards.every(c => [...c.querySelectorAll('.setRow button')].map(b => b.textContent).join('|') === 'Set all|Set single strip'), 'both buttons on all ' + cards.length + ' cards');
    p.close();
  });

  await t.test('Strip chooser: is outside every tab, so it can open from any page (inside a hidden tab it shows nothing but blocks the page)', async () => {
    const p = await loadPage();
    t.eq(p.$('#strip-dlg').closest('.tab'), null, 'not inside a tab');
    t.ok(['colour', 'white'].every(k => p.$('#' + k + '-all').classList.contains('primary') && p.$('#' + k + '-one').classList.contains('secondary')), 'Basic buttons use the same scheme');
    p.close();
  });

  await t.test('Custom: has a power card with one button per strip, in step with the other pages', async () => {
    const p = await loadPage({ routes: { 'POST /api/power': () => json({ ok: true }) } });
    await p.dispatch('devstate', { on: true, strips: [{ on: true }, { on: false }, { on: true }, { on: true }] });
    t.eq([0, 1, 2, 3].map(n => p.text('#cus-pwr-strip-' + n)), ['Strip 1: on', 'Strip 2: off', 'Strip 3: on', 'Strip 4: on'], 'each strip state');
    p.forgetCalls();
    await p.click('#cus-pwr-strip-2');
    t.eq(p.to('/api/power', 'POST').map(c => c.body), ['on=0&strip=2'], 'switches only that strip');
    t.eq([p.text('#cus-pwr-strip-2'), p.text('#pwr-strip-2'), p.text('#pat-pwr-strip-2')], ['Strip 3: off', 'Strip 3: off', 'Strip 3: off'], 'all three pages follow');
    p.close();
  });

  await t.test('Patterns: the card buttons are blue and side by side', async () => {
    const p = await loadPage();
    const rows = [...p.document.querySelectorAll('#cards .card .setRow')];
    t.ok(rows.length > 0 && rows.every(r => r.children.length === 2 && r.children[0].classList.contains('primary') && r.children[1].classList.contains('secondary')), 'solid blue all-strips and outlined single-strip button side by side on every card');
    p.close();
  });

  await t.test('Patterns: clicking the card itself changes nothing', async () => {
    const p = await loadPage();
    p.forgetCalls();
    await p.click('#cards .card:nth-child(3)');
    t.eq(p.calls.length, 0, 'no requests');
    p.close();
  });

  await t.test('Patterns: "Set all" selects that preset on every strip and marks its card', async () => {
    const p = await loadPage({ routes: { 'GET /api/slots': allOn(P0 + 2) } });
    p.forgetCalls();
    await p.click(cardBtn(3, 1));
    t.eq(p.to('/api/select', 'POST').map(c => c.body), ['slot=' + (P0 + 2)], 'selected with no strip: every strip');
    t.eq(p.text('#pat-status'), '✓ all strips now showing: Spectrum Hue Shift', 'status names the pattern');
    t.eq(p.$('#pat-status').className, 'ok', 'styled as ok');
    t.eq([...p.document.querySelectorAll('#cards .card.active')].map(c => c.dataset.slot), [String(P0 + 2)], 'only that card is marked');
    p.close();
  });

  await t.test('Patterns: "Set single strip" asks which strip, then selects the preset on that strip only', async () => {
    const p = await loadPage();
    p.forgetCalls();
    await p.click(cardBtn(3, 2));
    t.ok(p.$('#strip-dlg').hasAttribute('open'), 'the strip chooser is open');
    t.eq(p.to('/api/select').length, 0, 'nothing is sent while choosing');
    await p.click('#strip-dlg [data-strip="1"]');
    await p.flush();
    t.eq(p.to('/api/select', 'POST').map(c => c.body), ['slot=' + (P0 + 2) + '&strip=1'], 'selected on strip index 1');
    t.eq(p.text('#pat-status'), '✓ strip 2 now showing: Spectrum Hue Shift', 'people see strip numbers from 1');
    p.forgetCalls();
    await p.click(cardBtn(1, 2));
    await p.click('#strip-dlg-cancel');
    t.eq(p.calls.length, 0, 'cancelling sends nothing');
    p.close();
  });

  await t.test('Patterns: after a board reboot ("invalid slot") the presets are re-sent and the choice retried once', async () => {
    let selects = 0;
    const p = await loadPage({ routes: { 'POST /api/select': () => (++selects === 1 ? json({ error: 'invalid slot' }, 400) : json({ ok: true })) } });
    p.forgetCalls();
    await p.click(cardBtn(2, 1));
    await p.flush(20);
    t.eq(p.to('/api/select', 'POST').length, 2, 'selected twice');
    t.eq(p.text('#pat-status'), '✓ all strips now showing: Dominant Frequency', 'and it worked the second time');
    p.close();
  });

  await t.test('Patterns: another failure is reported, not retried', async () => {
    const p = await loadPage({ routes: { 'POST /api/select': () => json({ error: 'busy' }, 500) } });
    p.forgetCalls();
    await p.click(cardBtn(1, 1));
    t.eq(p.to('/api/select', 'POST').length, 1, 'only one attempt');
    t.eq(p.text('#pat-status'), '✗ could not switch pattern: busy', 'error shown');
    t.eq(p.$('#pat-status').className, 'err', 'styled as an error');
    p.close();
  });

  await t.test('Patterns: a card is highlighted while any strip runs it', async () => {
    const p = await loadPage();
    const marked = () => [...p.document.querySelectorAll('#cards .card.active')].map(c => c.dataset.slot);
    await p.dispatch('devstate', { active: P0 + 4 });
    t.eq(marked(), [String(P0 + 4)], 'a board that reports one pattern for every strip');
    await p.dispatch('devstate', { active: null, strips: [{ active: P0 + 1 }, { active: P0 + 5 }, { active: P0 + 1 }, { active: 0 }] });
    t.eq(marked(), [String(P0 + 1), String(P0 + 5)], 'strips running different patterns mark each of them');
    p.close();
  });

  await t.test('Patterns: the power card matches the Basic tab and the two stay in step', async () => {
    const p = await loadPage({ routes: { 'POST /api/power': () => json({ ok: true }) } });
    const pat = n => '#pat-pwr-strip-' + n;
    await p.dispatch('devstate', { on: true, strips: [{ on: true }, { on: false }, { on: true }, { on: true }] });
    t.eq([0, 1, 2, 3].map(n => p.text(pat(n))), ['Strip 1: on', 'Strip 2: off', 'Strip 3: on', 'Strip 4: on'], 'shows each strip state');
    p.forgetCalls();
    await p.click(pat(0));
    t.eq(p.to('/api/power', 'POST').map(c => c.body), ['on=0&strip=0'], 'switches only that strip');
    t.eq([p.text(pat(0)), p.text('#pwr-strip-0')], ['Strip 1: off', 'Strip 1: off'], 'the Basic tab button follows');
    await p.click('#pwr-strip-1');
    t.eq(p.text(pat(1)), 'Strip 2: on', 'and the other way round');
    p.close();
  });

  // ---------------------------------------------------------------- Basic tab: colour wheel
  await t.test('Basic: the colour wheel is a ring of rainbow colours with a transparent middle', async () => {
    const p = await loadPage();
    const img = p.canvas('wheel').lastImage;
    const size = img.width, at = (x, y) => { const k = (y * size + x) * 4; return [...img.data.slice(k, k + 4)]; };
    t.eq(at(size >> 1, size >> 1)[3], 0, 'the centre is transparent');
    t.eq(at(2, 2)[3], 0, 'the corner is transparent');
    const top = at(size >> 1, Math.round(size * 0.5 * 0.16));   // just inside the outer edge, straight up
    t.eq(top[3], 255, 'the ring is opaque');
    t.eq(top.slice(0, 3), rainbowRGB(0), 'straight up is hue 0 (red), like the lights');
    const right = at(Math.round(size * (0.5 + 0.42)), size >> 1);   // a quarter turn clockwise
    t.eq(right.slice(0, 3), rainbowRGB(63), 'a quarter turn round is hue 63');
    p.close();
  });

  const colourBtns = '#colour-all, #colour-one';
  const tapUp = async p => { p.$('#wheel').dispatchEvent(mouse(p, 'pointerdown', 140, 140 - 0.85 * 140)); await p.flush(); };   // hue 0, straight up
  const pickStripInDialog = async (p, n) => { await p.click('#strip-dlg [data-strip="' + n + '"]'); await p.flush(); };

  await t.test('Basic: tapping the ring only chooses the colour; the lights are not touched', async () => {
    const p = await loadPage();
    t.ok([...p.document.querySelectorAll(colourBtns)].every(b => b.disabled), 'the Set buttons wait for a colour');
    p.forgetCalls();
    await tapUp(p);
    t.eq(p.calls.length, 0, 'no request until a Set button is pressed');
    t.ok([...p.document.querySelectorAll(colourBtns)].every(b => !b.disabled), 'the Set buttons are now enabled');
    t.eq(p.window.basicHue, 0, 'the page remembers the hue');
    t.eq(p.storage('viz.basicHue'), '0', 'and stores it for next time');
    t.eq(p.$('#wheel-swatch').style.background.replace(/\s/g, ''), 'rgb(' + rainbowRGB(0).join(',') + ')', 'the swatch shows the colour');
    p.close();
  });

  await t.test('Basic: "Set all" writes the hue into every strip own slot and selects each on its own strip', async () => {
    const p = await loadPage();
    await tapUp(p);
    p.forgetCalls();
    await p.click('#colour-all');
    const bodies = p.to('/api/pattern', 'POST').map(c => JSON.parse(c.body));
    t.eq(bodies.map(b => [b.slot, b.name]), [0, 1, 2, 3].map(n => [STRIP_SLOT_FIRST + n, 'basic']), 'uploaded to slots 0..3');
    t.ok(bodies.every(b => JSON.stringify(b.code) === JSON.stringify(compile(String((0 + 0.5) / 255)))), 'each program is the constant (hue+0.5)/255');
    t.eq(p.to('/api/select', 'POST').map(c => c.body), ['slot=0&strip=0', 'slot=1&strip=1', 'slot=2&strip=2', 'slot=3&strip=3'], 'each strip selects its own slot');
    t.eq(p.text('#basic-status'), '✓ all strips set to this colour', 'status says so');
    p.close();
  });

  await t.test('Basic: "Set single strip" asks which strip, then selects the colour on that strip only', async () => {
    const p = await loadPage();
    await tapUp(p);
    p.forgetCalls();
    await p.click('#colour-one');
    t.ok(p.$('#strip-dlg').hasAttribute('open'), 'the strip chooser is open');
    t.eq(p.to('/api/select').length, 0, 'nothing is sent while choosing');
    t.eq([...p.document.querySelectorAll('#strip-dlg [data-strip]')].map(b => b.textContent), ['Strip 1', 'Strip 2', 'Strip 3', 'Strip 4'], 'four strips to choose from');
    await pickStripInDialog(p, 2);
    t.ok(!p.$('#strip-dlg').hasAttribute('open'), 'the chooser closed');
    t.eq(p.to('/api/pattern', 'POST').map(c => JSON.parse(c.body).slot), [2], 'only strip 2 own slot is written');
    t.eq(p.to('/api/select', 'POST').map(c => c.body), ['slot=2&strip=2'], 'selected on strip index 2 only');
    t.eq(p.text('#basic-status'), '✓ strip 3 set to this colour', 'people see strip numbers from 1');
    p.close();
  });

  await t.test('Basic: cancelling the strip chooser changes nothing', async () => {
    const p = await loadPage();
    await tapUp(p);
    p.forgetCalls();
    await p.click('#colour-one');
    await p.click('#strip-dlg-cancel');
    t.ok(!p.$('#strip-dlg').hasAttribute('open'), 'closed');
    t.eq(p.calls.length, 0, 'no requests');
    await p.click('#colour-one');          // and it can be opened again
    t.ok(p.$('#strip-dlg').hasAttribute('open'), 'opens again');
    p.$('#strip-dlg').close();             // Escape closes the dialog by itself
    await p.flush();
    t.eq(p.calls.length, 0, 'Escape sends nothing either');
    p.close();
  });

  await t.test('Basic: taps off the ring (middle, outside) do nothing', async () => {
    const p = await loadPage();
    p.forgetCalls();
    p.$('#wheel').dispatchEvent(mouse(p, 'pointerdown', 140, 140));
    p.$('#wheel').dispatchEvent(mouse(p, 'pointerdown', 1, 1));
    await p.flush();
    t.eq(p.calls.length, 0, 'no requests');
    p.close();
  });

  await t.test('Basic: a board error is reported', async () => {
    const p = await loadPage({ routes: { 'POST /api/pattern': () => json({ error: 'full' }, 400) } });
    await tapUp(p);
    await p.click('#colour-all');
    t.eq(p.text('#basic-status'), '✗ could not reach the lights: full', 'message');
    t.eq(p.$('#basic-status').className, 'err', 'styled as an error');
    t.ok([...p.document.querySelectorAll(colourBtns)].every(b => !b.disabled), 'the buttons are usable again');
    p.close();
  });

  // ---------------------------------------------------------------- Basic tab: white light
  const slider = '#white-temp';
  await t.test('White: moving the slider only previews; "Set all" sends the temperature to every strip', async () => {
    const p = await loadPage({ routes: { 'POST /api/white': () => json({ ok: true }) } });
    p.forgetCalls();
    await p.type(slider, '3000');
    t.eq(p.calls.length, 0, 'moving the slider sends nothing');
    t.eq(p.text('#white-readout'), 'Warm white · 3000 K', 'readout');
    await p.click('#white-all');
    t.eq(p.to('/api/white', 'POST')[0].body, 'kelvin=3000', 'kelvin sent, no strip: every strip');
    t.eq(p.text('#white-status'), '✓ all strips set to warm white (3000 K)', 'status');
    await p.type(slider, '6000');
    t.eq(p.text('#white-readout'), 'Cool white · 6000 K', 'readout follows');
    p.close();
  });

  await t.test('White: "Set single strip" sends the temperature to the chosen strip only', async () => {
    const p = await loadPage({ routes: { 'POST /api/white': () => json({ ok: true }) } });
    await p.type(slider, '5000');
    p.forgetCalls();
    await p.click('#white-one');
    t.ok(p.$('#strip-dlg').hasAttribute('open'), 'the chooser opens');
    t.eq(p.calls.length, 0, 'nothing sent yet');
    await pickStripInDialog(p, 0);
    t.eq(p.to('/api/white', 'POST')[0].body, 'kelvin=5000&strip=0', 'strip 0 (shown as Strip 1)');
    t.ok(/^✓ strip 1 set to .* \(5000 K\)$/.test(p.text('#white-status')), 'status names the strip (as Strip 1)');
    p.forgetCalls();
    await p.click('#white-one');
    await p.click('#strip-dlg-cancel');
    t.eq(p.calls.length, 0, 'cancelling sends nothing');
    p.close();
  });

  await t.test('White: a board without white support says so', async () => {
    const q = await loadPage();   // default routes have no /api/white: the page gets a 404
    await q.type(slider, '3000');
    await q.click('#white-all');
    t.eq(q.text('#white-status'), '✗ could not set white: the board needs a firmware update for white', 'a 404 means old firmware');
    t.ok(!q.$('#white-all').disabled && !q.$('#white-one').disabled, 'the buttons are usable again');
    q.close();
  });

  await t.test('White: the board\'s own state does not move the chosen temperature', async () => {
    const p = await loadPage();
    await p.type(slider, '3000');
    await p.dispatch('devstate', { active: 8, white: 5600 });
    t.eq(p.$(slider).value, '3000', 'the slider keeps the person\'s choice');
    p.close();
  });

  // ---------------------------------------------------------------- Basic tab: power, one button per strip
  const sp = n => '#pwr-strip-' + n;
  await t.test('Power card: each strip button shows that strip\'s own state', async () => {
    const p = await loadPage();
    await p.dispatch('devstate', { active: 0, on: true, strips: [{ on: true }, { on: false }, { on: true }, { on: false }] });
    t.eq([0, 1, 2, 3].map(n => p.text(sp(n))), ['Strip 1: on', 'Strip 2: off', 'Strip 3: on', 'Strip 4: off'], 'labels');
    t.eq([0, 1, 2, 3].map(n => p.$(sp(n)).getAttribute('aria-pressed')), ['true', 'false', 'true', 'false'], 'pressed state follows');
    p.close();
  });

  await t.test('Power card: pushing a button switches only that strip, and the label flips', async () => {
    const p = await loadPage({ routes: { 'POST /api/power': () => json({ ok: true }) } });
    await p.dispatch('devstate', { on: true, strips: [{ on: true }, { on: true }, { on: false }, { on: true }] });
    p.forgetCalls();
    await p.click(sp(1));
    t.eq(p.to('/api/power', 'POST').map(c => c.body), ['on=0&strip=1'], 'strip 1 off');
    t.eq(p.text(sp(1)), 'Strip 2: off', 'label flipped');
    t.eq([0, 2, 3].map(n => p.text(sp(n))), ['Strip 1: on', 'Strip 3: off', 'Strip 4: on'], 'the others are untouched');
    await p.click(sp(2));
    t.eq(p.to('/api/power', 'POST')[1].body, 'on=1&strip=2', 'an off strip is switched on');
    t.eq(p.text(sp(2)), 'Strip 3: on', 'label flipped');
    p.close();
  });

  await t.test('Power card: a board state that arrives right after a click does not undo it, and a failure shows the real state', async () => {
    const p = await loadPage({ routes: { 'POST /api/power': () => json({ error: 'busy' }, 500) } });
    await p.dispatch('devstate', { on: true, strips: [{ on: true }, { on: true }, { on: true }, { on: true }] });
    await p.click(sp(0));
    t.ok(/could not switch strip 1: busy/.test(p.text('#strip-power-status')), 'error shown');
    await p.dispatch('devstate', { on: true, strips: [{ on: true }, { on: true }, { on: true }, { on: true }] });
    t.eq(p.text(sp(0)), 'Strip 1: on', 'after the failure the board\'s real state is shown');
    p.close();
  });

  // ---------------------------------------------------------------- Home tab
  await t.test('Home: the "now playing" card names what the board is running', async () => {
    const p = await loadPage();
    const name = () => p.text('#now-name');
    await p.dispatch('devstate', { active: P0 });
    t.eq(name(), 'Audio Reactive', 'a preset');
    await p.dispatch('devstate', { active: P0 + 6 });
    t.eq(name(), 'Bass Bloom', 'another preset');
    await p.dispatch('devstate', { active: STRIP_SLOT_FIRST + 1, slots: [{ i: STRIP_SLOT_FIRST + 1, name: 'advanced' }] });
    t.eq(name(), 'Custom formula', 'the Custom slot');
    t.eq(p.$('#nowcard').dataset.go, 'custom', 'clicking goes to the Custom tab');
    await p.dispatch('devstate', { active: STRIP_SLOT_FIRST + 2 });
    t.eq(name(), 'Single colour', 'the Basic slot');
    await p.dispatch('devstate', { active: STRIP_SLOT_FIRST, white: 2700 });
    t.eq(name(), 'Warm white (2700 K)', 'white light');
    t.eq(p.$('#nowcard').dataset.go, 'basic', 'clicking goes to the Basic tab');
    t.eq(p.$('#now-dot').className, 'dot on', 'green dot while online');
    await p.dispatch('devoffline');
    t.eq(name(), 'Lights not reachable', 'offline text');
    t.eq(p.$('#now-dot').className, 'dot off', 'and a red dot');
    p.close();
  });

  await t.test('Home: the live preview draws colours from the running pattern', async () => {
    const p = await loadPage();
    await p.dispatch('devstate', { active: P0 });
    await p.tick(100);      // a few animation frames
    const strip = p.canvas('now-strip').rects;
    t.ok(strip.length >= 80, 'the strip was painted (' + strip.length + ' rects)');
    t.ok(strip.every(r => /^rgb\(\d+, ?\d+, ?\d+\)$/.test(r.style) || r.style === '#000000' || r.style === '#000'), 'every fill is a valid colour');
    p.close();
  });

  // ---------------------------------------------------------------- power and brightness
  await t.test('Power: every switch stays in step, and the board is told', async () => {
    const p = await loadPage();
    const ids = ['pwr', 'pwr-basic', 'pwr-pat', 'pwr-adv'];
    t.ok(ids.every(id => p.$('#' + id).getAttribute('aria-pressed') === 'true' && p.$('#' + id).textContent === 'Lights on'), 'all show "Lights on" (the board reported on)');
    p.forgetCalls();
    await p.click('#pwr-pat');
    t.ok(ids.every(id => p.$('#' + id).getAttribute('aria-pressed') === 'false' && p.$('#' + id).textContent === 'Lights off'), 'all four flip together');
    t.eq(p.to('/api/power', 'POST')[0].body, 'on=0', 'the board is told off');
    await p.click('#pwr');
    t.eq(p.to('/api/power', 'POST').map(c => c.body), ['on=0', 'on=1'], 'and on again');
    p.close();
  });

  await t.test('Power: while one request is in flight, only the newest state is sent', async () => {
    let release;
    const gate = new Promise(r => { release = r; });
    const p = await loadPage({ routes: { 'POST /api/power': async () => { await gate; return json({ ok: true }); } } });
    p.forgetCalls();
    await p.click('#pwr');     // off
    await p.click('#pwr');     // on
    await p.click('#pwr');     // off
    await p.click('#pwr');     // on (newest)
    t.eq(p.to('/api/power').length, 1, 'one request while waiting');
    release();
    await p.flush(20);
    t.eq(p.to('/api/power').map(c => c.body), ['on=0', 'on=1'], 'then only the latest state');
    p.close();
  });

  await t.test('Brightness: all sliders move together, the board gets the value, the latest wins', async () => {
    let release;
    const gate = new Promise(r => { release = r; });
    const p = await loadPage({ routes: { 'POST /api/brightness': async () => { await gate; return json({ ok: true }); } } });
    t.eq(p.$('#home-bri').value, '80', 'sliders show the board\'s brightness (80) after load');
    t.eq(p.text('#bri-val'), '80%', 'and their labels');
    p.forgetCalls();
    await p.type('#home-bri', '30');
    await p.type('#pat-bri', '45');
    await p.type('#adv-bri', '60');
    t.ok(['bri', 'home-bri', 'pat-bri', 'adv-bri'].every(id => p.$('#' + id).value === '60' && p.text('#' + id + '-val') === '60%'), 'all four sliders and labels show 60%');
    release();
    await p.flush(20);
    t.eq(p.to('/api/brightness').map(c => c.body), ['value=30', 'value=60'], 'first value, then only the newest');
    p.close();
  });

  t.done();
})();

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../breakdown/js/script.js');
const E = require('../breakdown/js/elements.js');
const SC = require('../breakdown/js/schedule.js');
const B = require('../breakdown/js/budget.js');
const SAMPLE = require('../breakdown/js/sample.js');

function project(text, settings) {
  const r = S.parseText(text);
  const b = E.buildBreakdown(r.scenes);
  const elements = {};
  b.elements.forEach((e) => { elements[e.id] = e; });
  const scenes = r.scenes.map((s, i) => Object.assign({ id: 's' + (i + 1), items: b.items[i] }, s));
  const st = Object.assign({}, B.DEFAULT_SETTINGS, settings || {});
  return { scenes, elements, schedule: SC.autoSchedule(scenes, st), settings: st, budget: {} };
}

const byName = (p, name) => Object.values(p.elements).find((e) => e.name === name);
const sceneHas = (p, num, name) => {
  const s = p.scenes.find((x) => x.num === num);
  const el = byName(p, name);
  return !!el && s.items.some((i) => i.el === el.id);
};

test('eighths format and parse', () => {
  assert.equal(S.formatEighths(11), '1 3/8');
  assert.equal(S.formatEighths(3), '3/8');
  assert.equal(S.formatEighths(16), '2');
  assert.equal(S.parseEighths('1 3/8'), 11);
  assert.equal(S.parseEighths('5/8'), 5);
  assert.equal(S.parseEighths('2'), 16);
  assert.equal(S.parseEighths('1,5'), 12);
  assert.ok(Number.isNaN(S.parseEighths('abc')));
});

test('parseHeading splits scene headings', () => {
  assert.deepEqual(S.parseHeading("12 INT. JOHN'S HOUSE - KITCHEN - NIGHT 12"),
    { num: '12', intExt: 'INT', set: "JOHN'S HOUSE - KITCHEN", location: "JOHN'S HOUSE", time: 'NIGHT', dn: 'N' });
  const ie = S.parseHeading('INT./EXT. CAR - MOVING - DAY #4A#');
  assert.equal(ie.intExt, 'I/E');
  assert.equal(ie.num, '4A');
  assert.equal(ie.set, 'CAR - MOVING');
  assert.equal(S.parseHeading('EXT. ROAD -DAY').time, 'DAY');
  assert.equal(S.parseHeading('EXT. BEACH - DUSK').dn, 'D');
  assert.equal(S.parseHeading('INT. BAR - CONTINUOUS').dn, '');
  assert.equal(S.parseHeading('ЕКСТ. УЛИЦА - НОЋ').intExt, 'EXT');
  assert.equal(S.parseHeading('ЕКСТ. УЛИЦА - НОЋ').dn, 'N');
  assert.ok(S.isHeading('INT. KITCHEN - DAY'));
  assert.ok(!S.isHeading('Interesting things happen.'));
});

test('character cues are cleaned', () => {
  assert.equal(S.cleanCharacter("MARA (CONT'D)"), 'MARA');
  assert.equal(S.cleanCharacter('DANNY (V.O.)'), 'DANNY');
  assert.equal(S.cleanCharacter("JOHN'S VOICE"), 'JOHN');
  assert.ok(S.looksLikeCue('MARA'));
  assert.ok(!S.looksLikeCue('CUT TO:'));
  assert.ok(!S.looksLikeCue('BANG!'));
});

test('Fountain sample parses into scenes', () => {
  const r = S.parseText(SAMPLE);
  assert.equal(r.title, 'Night Shift');
  assert.equal(r.scenes.length, 11);
  const s2 = r.scenes[1];
  assert.equal(s2.heading, 'INT. DELIVERY VAN - NIGHT');
  assert.deepEqual(s2.characters, ['MARA', 'DANNY']);
  assert.deepEqual(s2.voiceOnly, ['DANNY']);
  // CONTINUOUS inherits day/night from the scene before
  assert.equal(r.scenes[3].time, 'CONTINUOUS');
  assert.equal(r.scenes[3].dn, 'N');
  assert.ok(r.scenes.every((s) => s.eighths >= 1));
});

test('sample.js matches the sample Fountain file', () => {
  const file = fs.readFileSync(path.join(__dirname, '../breakdown/samples/night-shift.fountain'), 'utf8');
  assert.equal(SAMPLE, file);
});

test('Final Draft .fdx paragraphs, numbers and lengths', () => {
  const fdx = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Version="5"><Content>
<Paragraph Type="Scene Heading" Number="1"><SceneProperties Length="1 2/8" Page="1"/><Text>INT. DINER - NIGHT</Text></Paragraph>
<Paragraph Type="Action"><Text>A WAITRESS pours coffee. Rain </Text><Text Style="Bold">lashes</Text><Text> the window.</Text></Paragraph>
<Paragraph Type="Character"><Text>SAM</Text></Paragraph>
<Paragraph Type="Parenthetical"><Text>(tired)</Text></Paragraph>
<Paragraph Type="Dialogue"><Text>Black. Like my mood &amp; the night.</Text></Paragraph>
<Paragraph Type="Scene Heading" Number="2A"><Text>EXT. PARKING LOT - NIGHT</Text></Paragraph>
<Paragraph Type="Action"><Text>Sam walks to an old pickup truck.</Text></Paragraph>
</Content></FinalDraft>`;
  const r = S.parseFdx(fdx);
  assert.equal(r.scenes.length, 2);
  assert.equal(r.scenes[0].num, '1');
  assert.equal(r.scenes[0].eighths, 10);
  assert.equal(r.scenes[0].body[0].x, 'A WAITRESS pours coffee. Rain lashes the window.');
  assert.equal(r.scenes[0].body[3].x, 'Black. Like my mood & the night.');
  assert.deepEqual(r.scenes[0].characters, ['SAM']);
  assert.equal(r.scenes[1].num, '2A');
});

test('PDF text positions: indentation, margin scene numbers, page furniture', () => {
  // letter page, 72pt = 1 inch; left margin 1.5in = 108pt
  const items = [];
  let y = 720;
  const line = (str, x) => { items.push({ str, x, y, w: str.length * 7.2 }); y -= 12; };
  const gap = () => { y -= 12; };
  items.push({ str: '2.', x: 504, y: 750, w: 14 }); // page number
  items.push({ str: '7', x: 60, y, w: 7 }); // scene number in the left margin
  line('EXT. ROOFTOP - NIGHT', 108);
  items.push({ str: '7', x: 540, y: y + 12, w: 7 }); // and in the right margin
  gap();
  line('Wind howls. KAI (20s) climbs onto the ledge.', 108); gap();
  line('KAI', 266);
  line('(to himself)', 216);
  line("Don't look down.", 180);
  line('Just once more.', 180); gap();
  line('CUT TO:', 432); gap();
  line('INT. STAIRWELL - CONTINUOUS', 108); gap();
  line('Footsteps echo.', 108);
  const r = S.parsePdfPages([{ height: 792, items }]);
  assert.equal(r.scenes.length, 2);
  assert.equal(r.scenes[0].num, '7');
  assert.equal(r.scenes[0].heading, 'EXT. ROOFTOP - NIGHT');
  assert.deepEqual(r.scenes[0].body.map((b) => b.t), ['action', 'character', 'paren', 'dialogue', 'transition']);
  assert.equal(r.scenes[0].body[3].x, "Don't look down. Just once more.");
  assert.equal(r.scenes[1].dn, 'N');
});

test('Word paragraphs with screenplay styles', () => {
  const doc = '<w:document><w:body>' +
    '<w:p><w:pPr><w:pStyle w:val="SH"/></w:pPr><w:r><w:t>INT. OFFICE - DAY</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:pStyle w:val="AC"/></w:pPr><w:r><w:t>Phones ring.</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:pStyle w:val="CH"/></w:pPr><w:r><w:t>BOSS</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:pStyle w:val="DI"/></w:pPr><w:r><w:t>Answer them!</w:t></w:r></w:p>' +
    '</w:body></w:document>';
  const styles = '<w:styles><w:style w:styleId="SH"><w:name w:val="Scene Heading"/></w:style>' +
    '<w:style w:styleId="AC"><w:name w:val="Action"/></w:style><w:style w:styleId="CH"><w:name w:val="Character"/></w:style>' +
    '<w:style w:styleId="DI"><w:name w:val="Dialogue"/></w:style></w:styles>';
  const r = S.parseDocx(doc, styles);
  assert.equal(r.scenes.length, 1);
  assert.deepEqual(r.scenes[0].characters, ['BOSS']);
});

test('element detection on the sample', () => {
  const p = project(SAMPLE);
  const cast = Object.values(p.elements).filter((e) => e.cat === 'cast').sort((a, b) => a.castNo - b.castNo);
  assert.deepEqual(cast.map((c) => c.name), ['MARA', 'LENA', 'DANNY', 'DOCK WORKER']);
  assert.equal(byName(p, 'Delivery van').cat, 'vehicles');
  // "the van" later in the script is the same delivery van
  assert.ok(sceneHas(p, '5', 'Delivery van'));
  assert.ok(!byName(p, 'Van'));
  assert.equal(byName(p, 'Pistol').cat, 'weapons');
  assert.equal(byName(p, 'Metal case').cat, 'props');
  assert.equal(byName(p, 'Phone rings').cat, 'sound');
  assert.equal(byName(p, 'Dog').cat, 'animals');
  assert.equal(byName(p, 'Rain jacket').cat, 'wardrobe');
  assert.equal(byName(p, 'Rain').cat, 'sfx');
  assert.ok(sceneHas(p, '1', 'Rain'));
  assert.ok(!sceneHas(p, '2', 'Rain')); // "rain jacket" is wardrobe, not weather
  assert.ok(sceneHas(p, '4', 'Fight'));
  assert.ok(sceneHas(p, '5', 'Gunfire'));
  assert.ok(sceneHas(p, '10', 'DANNY')); // non-speaking appearance
  const shoppers = p.scenes.find((s) => s.num === '10').items.find((i) => i.el === byName(p, 'Shoppers').id);
  assert.equal(shoppers.qty, 20);
  const workers = p.scenes.find((s) => s.num === '3').items.find((i) => i.el === byName(p, 'Dock workers').id);
  assert.equal(workers.qty, 2);
  const danny2 = p.scenes.find((s) => s.num === '2').items.find((i) => i.el === byName(p, 'DANNY').id);
  assert.equal(danny2.voiceOnly, true);
});

test('detectScene finds characters introduced with an age', () => {
  const found = E.detectScene({ body: [{ t: 'action', x: 'An OLD FISHERMAN (70s) mends a net. Three tourists watch.' }], characters: [] }, []);
  assert.ok(found.some((f) => f.cat === 'cast' && f.name === 'OLD FISHERMAN'));
  assert.ok(found.some((f) => f.cat === 'extras' && f.qty === 3));
});

test('auto schedule keeps day and night apart and limits locations', () => {
  const p = project(SAMPLE, { pagesPerDay: 32, maxLocations: 2 });
  const map = Object.fromEntries(p.scenes.map((s) => [s.id, s]));
  const scheduled = p.schedule.days.flatMap((d) => d.entries.map((e) => e.s));
  assert.equal(new Set(scheduled).size, p.scenes.length);
  p.schedule.days.forEach((d) => {
    const dn = new Set(d.entries.map((e) => map[e.s].dn));
    assert.equal(dn.size, 1);
    const st = SC.dayStats(d, p.scenes, p.elements);
    assert.ok(st.locations.length <= 2);
  });
  assert.deepEqual(SC.unscheduled(p.scenes, p.schedule), []);
});

test('long scenes are split over several days', () => {
  const scenes = [{ id: 'a', num: '1', location: 'X', set: 'X', dn: 'D', eighths: 80, items: [] }];
  const sch = SC.autoSchedule(scenes, { pagesPerDay: 32, maxLocations: 2 });
  assert.equal(sch.days.length, 3);
  assert.deepEqual(sch.days.map((d) => d.entries[0].part), [1, 2, 3]);
});

test('Day out of Days codes, holds and drops', () => {
  const elements = { a: { id: 'a', cat: 'cast', name: 'A', castNo: 1 }, b: { id: 'b', cat: 'cast', name: 'B', castNo: 2 } };
  const scenes = [1, 2, 3, 4].map((n) => ({ id: 's' + n, items: [] }));
  scenes[0].items.push({ el: 'a' }, { el: 'b' });
  scenes[2].items.push({ el: 'a' });
  scenes[3].items.push({ el: 'b' });
  const schedule = { days: scenes.map((s) => ({ entries: [{ s: s.id }] })) };
  const [a, b] = SC.dayOutOfDays(scenes, schedule, elements, { dropAfter: 10 });
  assert.deepEqual(a.codes, ['SW', 'H', 'WF', '']);
  assert.equal(a.work, 2);
  assert.equal(a.hold, 1);
  assert.deepEqual(b.codes, ['SW', 'H', 'H', 'WF']);
  const dropped = SC.dayOutOfDays(scenes, schedule, elements, { dropAfter: 1 })[1];
  assert.deepEqual(dropped.codes, ['SW', '', '', 'PWF']);
  assert.equal(dropped.hold, 0);
  assert.equal(dropped.drops, 1);
});

test('shoot dates skip weekends', () => {
  assert.deepEqual(SC.shootDates('2026-01-02', 3, 5), ['2026-01-02', '2026-01-05', '2026-01-06']);
  assert.deepEqual(SC.shootDates('2026-01-02', 3, 6), ['2026-01-02', '2026-01-03', '2026-01-05']);
});

test('budget adds up and follows the schedule', () => {
  const p = project(SAMPLE);
  const b = B.compute(p);
  const lineSum = b.accounts.reduce((t, a) => t + a.lines.reduce((u, l) => u + l.total, 0), 0);
  assert.equal(Math.round(lineSum), Math.round(b.subtotal));
  assert.equal(b.fringes, Math.round(b.fringeBase * 0.2 * 100) / 100);
  assert.equal(b.grand, Math.round((b.subtotal + b.fringes + b.contingency) * 100) / 100);
  assert.equal(b.stats.shootDays, p.schedule.days.length);

  const camera = b.accounts.find((a) => a.code === '2200').lines.find((l) => l.key === 't:ac1');
  assert.equal(camera.units, b.stats.shootDays);
  const mara = b.accounts.find((a) => a.code === '1400').lines.find((l) => l.desc.indexOf('MARA') >= 0);
  const doodMara = b.stats.dood.find((r) => r.name === 'MARA');
  assert.equal(mara.units, doodMara.work + doodMara.hold);
  assert.equal(mara.tier, 'lead');
});

test('budget overrides, excluded lines and extra lines', () => {
  const p = project(SAMPLE);
  const before = B.compute(p);
  p.budget = {
    overrides: { 't:story': { rate: 20000 }, 't:legal': { off: true } },
    extra: [{ key: 'x1', account: '3800', desc: 'Walkies', qty: 10, units: 2, rate: 15 }],
    catRates: { props: 0 }
  };
  const after = B.compute(p);
  const props = before.accounts.find((a) => a.code === '2600');
  const propsElements = props.lines.filter((l) => l.source === 'element').reduce((t, l) => t + l.total, 0);
  assert.equal(after.subtotal, before.subtotal + 10000 - 7500 + 300 - propsElements);
  assert.equal(after.accounts.find((a) => a.code === '3800').lines.find((l) => l.key === 'x1').total, 300);
});

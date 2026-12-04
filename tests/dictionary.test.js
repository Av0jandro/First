const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../dictionary/js/words.js');

test('stem joins the usual word forms', () => {
  for (const [a, b] of [['cheered', 'cheer'], ['cheers', 'cheering'], ['hoped', 'hope'], ['running', 'run'],
    ['stories', 'story'], ['shining', 'shine'], ['boxes', 'box'], ['glad', 'gladly']]) {
    assert.equal(W.stem(a), W.stem(b), `${a} ~ ${b}`);
  }
  assert.notEqual(W.stem('thing'), W.stem('th'));
  assert.notEqual(W.stem('glass'), W.stem('glas'));
});

const apiAnswer = [{
  word: 'ebullient', phonetic: '/ɪˈbʊljənt/',
  phonetics: [{ text: '/ɪˈbʊljənt/', audio: '' }, { audio: 'https://x/ebullient.mp3' }],
  meanings: [{
    partOfSpeech: 'adjective',
    definitions: [
      { definition: 'Cheerful and full of energy.', example: 'She sounded ebullient.', synonyms: ['exuberant'] },
      { definition: 'Boiling, agitated.', synonyms: [] },
    ],
    synonyms: ['buoyant', 'Exuberant', 'ebullient'], antonyms: ['depressed'],
  }],
  sourceUrls: ['https://en.wiktionary.org/wiki/ebullient'],
}];

test('parseEntries reads the Free Dictionary API answer', () => {
  const e = W.parseEntries(apiAnswer, 'Ebullient');
  assert.equal(e.word, 'ebullient');
  assert.equal(e.phonetic, '/ɪˈbʊljənt/');
  assert.equal(e.audio, 'https://x/ebullient.mp3');
  assert.equal(e.meanings[0].pos, 'adjective');
  assert.equal(e.meanings[0].defs.length, 2);
  assert.deepEqual(e.synonyms, ['buoyant', 'exuberant']);
  assert.deepEqual(e.antonyms, ['depressed']);
  assert.equal(W.firstDefinition(e).def, 'Cheerful and full of energy.');
  assert.equal(W.parseEntries({ title: 'No Definitions Found' }), null);
});

test('buildFits dedupes, drops the word itself and long phrases, keeps strength', () => {
  const fits = W.buildFits('ebullient', ['exuberant', 'buoyant'],
    [{ word: 'Exuberant' }, { word: 'cheerful' }, { word: 'ebulliently' }, { word: 'full of beans and joy' }, { word: 'in high spirits' }]);
  assert.deepEqual(fits.map(f => [f.text, f.strength]), [
    ['exuberant', 'close'], ['buoyant', 'close'], ['cheerful', 'related'], ['in high spirits', 'related'],
  ]);
});

const bank = [
  { word: 'ebullient', fits: [{ text: 'cheerful', strength: 'close' }, { text: 'lively', strength: 'related' },
    { text: 'in high spirits', strength: 'related' }, { text: 'happy', strength: 'related', on: false }] },
  { word: 'jubilant', fits: [{ text: 'cheerful', strength: 'related' }, { text: 'happy', strength: 'close' }] },
];

test('findFits finds spots, phrases, word forms and saved words already used', () => {
  const text = 'He was Cheerful and happy, in high spirits all day. The ebullient crowd cheered.';
  const r = W.findFits(text, bank);
  assert.deepEqual(r.spots.map(s => s.found), ['Cheerful', 'happy', 'in high spirits']);
  const cheerful = r.spots[0];
  assert.equal(text.slice(cheerful.start, cheerful.end), 'Cheerful');
  assert.deepEqual(cheerful.options.map(o => [o.word, o.strength]), [['ebullient', 'close'], ['jubilant', 'related']]);
  // "happy" is switched off for ebullient, still on for jubilant
  assert.deepEqual(r.spots[1].options.map(o => o.word), ['jubilant']);
  assert.deepEqual(r.present, [{ word: 'ebullient', count: 1 }]);
});

test('findFits matches other forms of a fit and respects dismissals', () => {
  const b = [{ word: 'exult', fits: [{ text: 'cheer', strength: 'close' }] }];
  const r = W.findFits('They cheered. Cheers!', b);
  assert.deepEqual(r.spots.map(s => [s.found, s.options[0].exact]), [['cheered', false], ['Cheers', false]]);
  const r2 = W.findFits('They cheered. Cheers!', b, { 'cheered|exult': true });
  assert.deepEqual(r2.spots.map(s => s.found), ['Cheers']);
  // a phrase does not run across a full stop
  const p = [{ word: 'elated', fits: [{ text: 'very happy', strength: 'close' }] }];
  assert.equal(W.findFits('It was very. Happy days.', p).spots.length, 0);
  assert.equal(W.findFits('It was very happy.', p).spots.length, 1);
});

test('matchCase and replaceRange', () => {
  assert.equal(W.matchCase('Happy', 'jubilant'), 'Jubilant');
  assert.equal(W.matchCase('HAPPY', 'jubilant'), 'JUBILANT');
  assert.equal(W.matchCase('happy', 'jubilant'), 'jubilant');
  assert.equal(W.matchCase('I', 'me'), 'Me');
  assert.equal(W.replaceRange('so happy now', 3, 8, 'jubilant'), 'so jubilant now');
});

test('lookup history counts and suggests words to save', () => {
  const h = {};
  const e = W.parseEntries(apiAnswer);
  W.recordLookup(h, e, '2026-12-01T10:00:00Z');
  W.recordLookup(h, e, '2026-12-03T10:00:00Z');
  assert.equal(h.ebullient.count, 2);
  assert.equal(h.ebullient.first, '2026-12-01T10:00:00Z');
  assert.equal(h.ebullient.last, '2026-12-03T10:00:00Z');
  assert.equal(h.ebullient.pos, 'adjective');
  h.once = { word: 'once', count: 1, last: '2026-12-02' };
  assert.deepEqual(W.saveCandidates(h, {}).map(x => x.word), ['ebullient']);
  assert.deepEqual(W.saveCandidates(h, { ebullient: {} }), []);
});

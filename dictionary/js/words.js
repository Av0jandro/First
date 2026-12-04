/*
 * Word Book logic: parsing dictionary answers, the "fits" list of each saved
 * word, and finding places in a draft where a saved word could go.
 * Pure functions (no DOM, no network).
 */
(function (root) {
  'use strict';

  // ---- words -------------------------------------------------------------

  function normalize(word) {
    return String(word || '')
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/^[^a-z]+|[^a-z]+$/g, '')
      .replace(/\s+/g, ' ');
  }

  // A deliberately small stemmer: enough that "cheered", "cheers" and
  // "cheering" all meet "cheer", without pretending to know English grammar.
  function stem(word) {
    var w = normalize(word);
    if (w.length <= 3 || w.indexOf(' ') >= 0) return w;
    var rules = [
      [/ies$/, 'y'], [/ied$/, 'y'], [/(ss|sh|ch|x|z)es$/, '$1'],
      [/([^s])s$/, '$1'], [/eed$/, 'eed'], [/(..)ed$/, '$1'], [/(...)ing$/, '$1'],
      [/(..)ly$/, '$1']
    ];
    for (var i = 0; i < rules.length; i++) {
      if (rules[i][0].test(w)) { w = w.replace(rules[i][0], rules[i][1]); break; }
    }
    // hopped -> hop, running -> run
    if (/([b-df-hj-np-tv-z])\1$/.test(w) && !/(ll|ss|zz|ff)$/.test(w)) w = w.slice(0, -1);
    // "shine"/"shining", "hope"/"hoped": compare without a final e
    if (w.length > 3) w = w.replace(/e$/, '');
    return w;
  }

  function sameWord(a, b) {
    return stem(a) === stem(b);
  }

  // ---- dictionary answers -------------------------------------------------

  var POS_SHORT = { noun: 'n.', verb: 'v.', adjective: 'adj.', adverb: 'adv.', pronoun: 'pron.',
    preposition: 'prep.', conjunction: 'conj.', interjection: 'interj.' };

  function posShort(pos) {
    return POS_SHORT[pos] || pos || '';
  }

  // Free Dictionary API (dictionaryapi.dev) answer -> one entry.
  function parseEntries(json, asked) {
    if (!Array.isArray(json) || !json.length) return null;
    var entry = {
      word: normalize(json[0].word || asked),
      phonetic: '', audio: '', meanings: [], synonyms: [], antonyms: [], source: ''
    };
    var seenSyn = {}, seenAnt = {};
    function addTo(list, seen, items) {
      (items || []).forEach(function (s) {
        var n = normalize(s);
        if (n && n !== entry.word && !seen[n]) { seen[n] = true; list.push(n); }
      });
    }
    json.forEach(function (e) {
      if (!entry.phonetic && e.phonetic) entry.phonetic = e.phonetic;
      (e.phonetics || []).forEach(function (p) {
        if (!entry.phonetic && p.text) entry.phonetic = p.text;
        if (!entry.audio && p.audio) entry.audio = p.audio;
      });
      if (!entry.source && e.sourceUrls && e.sourceUrls[0]) entry.source = e.sourceUrls[0];
      (e.meanings || []).forEach(function (m) {
        var syns = [], ants = [];
        addTo(syns, {}, m.synonyms);
        addTo(ants, {}, m.antonyms);
        var defs = (m.definitions || []).map(function (d) {
          addTo(syns, {}, d.synonyms);
          addTo(ants, {}, d.antonyms);
          return { def: d.definition || '', example: d.example || '' };
        }).filter(function (d) { return d.def; });
        if (!defs.length) return;
        entry.meanings.push({ pos: m.partOfSpeech || '', defs: defs, synonyms: syns, antonyms: ants });
        addTo(entry.synonyms, seenSyn, syns);
        addTo(entry.antonyms, seenAnt, ants);
      });
    });
    return entry.meanings.length ? entry : null;
  }

  function firstDefinition(entry) {
    var m = entry && entry.meanings && entry.meanings[0];
    return m ? { pos: m.pos, def: m.defs[0].def, example: m.defs[0].example } : { pos: '', def: '', example: '' };
  }

  // Build the list of everyday words a saved word can stand in for.
  // `close`: dictionary synonyms and Datamuse rel_syn; `related`: Datamuse ml.
  function buildFits(word, close, related, max) {
    var self = normalize(word), out = [], seen = {};
    seen[self] = true;
    function add(text, strength) {
      var n = normalize(text);
      if (!n || seen[n] || sameWord(n, self) || n.split(' ').length > 3) return;
      seen[n] = true;
      out.push({ text: n, strength: strength, on: true });
    }
    (close || []).forEach(function (t) { add(typeof t === 'string' ? t : t.word, 'close'); });
    (related || []).slice(0, 15).forEach(function (t) { add(typeof t === 'string' ? t : t.word, 'related'); });
    return out.slice(0, max || 30);
  }

  // ---- drafts ------------------------------------------------------------

  function tokenize(text) {
    var re = /[A-Za-z][A-Za-z'’-]*[A-Za-z]|[A-Za-z]/g, m, out = [];
    while ((m = re.exec(text))) out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
    return out;
  }

  /*
   * Find spots in `text` where a saved word could replace what was written.
   * bank: [{ word, fits: [{ text, strength, on }] }]
   * dismissed: { "<found>|<saved>": true } suggestions the writer said no to.
   * Returns { spots: [{ start, end, found, options: [{ word, fit, strength, exact }] }],
   *           present: [{ word, count }] }  (saved words already in the draft)
   */
  function findFits(text, bank, dismissed) {
    dismissed = dismissed || {};
    var tokens = tokenize(text);
    var single = {}, phrases = [];
    var savedStems = {};
    (bank || []).forEach(function (b) {
      savedStems[stem(b.word)] = b.word;
      (b.fits || []).forEach(function (f) {
        if (f.on === false) return;
        var opt = { word: b.word, fit: f.text, strength: f.strength || 'close' };
        if (f.text.indexOf(' ') >= 0) {
          phrases.push({ parts: f.text.split(' '), opt: opt });
        } else {
          var k = stem(f.text);
          (single[k] = single[k] || []).push(opt);
        }
      });
    });

    var spots = [], presentCount = {};
    var taken = new Array(tokens.length);

    // Phrases first so "very happy" wins over "happy".
    phrases.sort(function (a, b) { return b.parts.length - a.parts.length; });
    phrases.forEach(function (p) {
      for (var i = 0; i + p.parts.length <= tokens.length; i++) {
        var ok = true;
        for (var j = 0; j < p.parts.length; j++) {
          if (taken[i + j] || normalize(tokens[i + j].text) !== p.parts[j]) { ok = false; break; }
          if (j > 0 && /[.!?;:]/.test(text.slice(tokens[i + j - 1].end, tokens[i + j].start))) { ok = false; break; }
        }
        if (!ok) continue;
        var start = tokens[i].start, end = tokens[i + p.parts.length - 1].end;
        var found = text.slice(start, end);
        if (dismissed[normalize(found) + '|' + p.opt.word]) continue;
        for (j = 0; j < p.parts.length; j++) taken[i + j] = true;
        spots.push({ start: start, end: end, found: found,
          options: [Object.assign({ exact: true }, p.opt)] });
      }
    });

    tokens.forEach(function (t, i) {
      if (taken[i]) return;
      var s = stem(t.text);
      if (savedStems[s]) {
        var w = savedStems[s];
        presentCount[w] = (presentCount[w] || 0) + 1;
        return;
      }
      var opts = (single[s] || []).filter(function (o) {
        return !dismissed[normalize(t.text) + '|' + o.word];
      });
      if (!opts.length) return;
      // one option per saved word, close synonyms first
      var byWord = {};
      opts.forEach(function (o) {
        if (!byWord[o.word] || (byWord[o.word].strength !== 'close' && o.strength === 'close')) byWord[o.word] = o;
      });
      var list = Object.keys(byWord).map(function (k) {
        return Object.assign({ exact: normalize(t.text) === byWord[k].fit }, byWord[k]);
      }).sort(function (a, b) {
        return (a.strength === 'close' ? 0 : 1) - (b.strength === 'close' ? 0 : 1) || a.word.localeCompare(b.word);
      });
      spots.push({ start: t.start, end: t.end, found: t.text, options: list });
    });

    spots.sort(function (a, b) { return a.start - b.start; });
    var present = Object.keys(presentCount).map(function (w) { return { word: w, count: presentCount[w] }; });
    return { spots: spots, present: present };
  }

  // Keep the capitalisation of what was there.
  function matchCase(original, replacement) {
    if (original.length > 1 && original === original.toUpperCase() && /[A-Z]/.test(original)) return replacement.toUpperCase();
    if (/^[A-Z]/.test(original)) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
    return replacement;
  }

  function replaceRange(text, start, end, replacement) {
    return text.slice(0, start) + replacement + text.slice(end);
  }

  // ---- history -----------------------------------------------------------

  function recordLookup(history, entry, now) {
    var w = entry.word, h = history[w];
    var first = firstDefinition(entry);
    if (!h) h = history[w] = { word: w, count: 0, first: now };
    h.count += 1;
    h.last = now;
    h.pos = first.pos;
    h.short = first.def;
    return h;
  }

  // Words worth suggesting for the word bank: looked up more than once, not saved.
  function saveCandidates(history, bank, min) {
    min = min || 2;
    return Object.keys(history).map(function (k) { return history[k]; })
      .filter(function (h) { return h.count >= min && !bank[h.word]; })
      .sort(function (a, b) { return b.count - a.count || (b.last > a.last ? 1 : -1); });
  }

  var api = {
    normalize: normalize,
    stem: stem,
    sameWord: sameWord,
    posShort: posShort,
    parseEntries: parseEntries,
    firstDefinition: firstDefinition,
    buildFits: buildFits,
    tokenize: tokenize,
    findFits: findFits,
    matchCase: matchCase,
    replaceRange: replaceRange,
    recordLookup: recordLookup,
    saveCandidates: saveCandidates
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Words = api;
})(this);

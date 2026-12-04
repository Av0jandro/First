/* Word Book: the user interface. Logic lives in words.js. */
(function () {
  'use strict';
  var W = window.Words;
  var DICT = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
  var DATAMUSE = 'https://api.datamuse.com/';
  var KEY = 'wordbook.v1';
  var RECOUNT_AFTER_MS = 10 * 60 * 1000; // looking a word up again within 10 minutes counts once

  // ---- state ---------------------------------------------------------------

  var state = load();
  var current = null;      // entry on screen in Look up
  var analysis = { spots: [], present: [] };
  var activeSpot = -1;

  function load() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* ignore */ }
    s = s || {};
    return { history: s.history || {}, bank: s.bank || {}, draft: s.draft || '', dismissed: s.dismissed || {} };
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { toast('Could not save: browser storage is full or blocked.'); }
  }

  // ---- helpers -------------------------------------------------------------

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(html) {
    var t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstChild;
  }
  var toastTimer;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }
  function fmtDate(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function times(n) { return n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times'; }
  function debounce(fn, ms) {
    var t;
    return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); };
  }

  async function getJSON(url) {
    var r = await fetch(url);
    if (r.status === 404) return { notFound: true };
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return { json: await r.json() };
  }
  async function datamuse(path) {
    try { var r = await getJSON(DATAMUSE + path); return r.json || []; } catch (e) { return []; }
  }
  function similar(word) {
    var q = encodeURIComponent(word);
    return Promise.all([datamuse('words?rel_syn=' + q + '&max=25'), datamuse('words?ml=' + q + '&max=25')])
      .then(function (r) {
        return { close: r[0].map(function (x) { return x.word; }), related: r[1].map(function (x) { return x.word; }) };
      });
  }

  // ---- tabs ----------------------------------------------------------------

  function showTab(name) {
    document.querySelectorAll('.tabs [role=tab]').forEach(function (b) {
      b.setAttribute('aria-selected', String(b.dataset.tab === name));
    });
    document.querySelectorAll('.tab-panel').forEach(function (p) { p.hidden = p.id !== 'tab-' + name; });
    if (name === 'bank') renderBank();
    if (name === 'write') { analyse(); autosize(); }
    if (name === 'lookup') $('q').focus();
  }
  document.querySelectorAll('.tabs [role=tab]').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.tab); });
  });

  function renderStats() {
    var looked = Object.keys(state.history).length, saved = Object.keys(state.bank).length;
    $('stats').textContent = looked ? looked + ' word' + (looked === 1 ? '' : 's') + ' looked up · ' + saved + ' saved' : '';
    $('bank-count').textContent = saved ? '(' + saved + ')' : '';
  }

  // ---- look up -------------------------------------------------------------

  $('search').addEventListener('submit', function (e) {
    e.preventDefault();
    var w = W.normalize($('q').value);
    if (w) lookup(w, true);
  });

  async function lookup(word, count) {
    showTab('lookup');
    $('q').value = word;
    $('result-empty').hidden = true;
    var box = $('result');
    box.hidden = false;
    box.innerHTML = '<p class="muted">Looking up “' + esc(word) + '”…</p>';

    var res, sim = similar(word);
    try {
      res = await getJSON(DICT + encodeURIComponent(word));
    } catch (err) {
      var cached = state.history[word] && state.history[word].entry;
      if (cached) {
        current = cached;
        renderResult(cached, 'You seem to be offline: this is the copy saved when you last looked it up.');
      } else {
        current = null;
        box.innerHTML = '<p><b>Couldn’t reach the dictionary.</b></p><p class="muted">Check your internet connection and try again.</p>';
      }
      return;
    }

    if (res.notFound || !W.parseEntries(res.json, word)) {
      current = null;
      var sug = await datamuse('sug?s=' + encodeURIComponent(word) + '&max=8');
      sug = sug.map(function (s) { return s.word; }).filter(function (s) { return s !== word; });
      box.innerHTML =
        '<div class="not-found"><h2>“' + esc(word) + '” isn’t in the dictionary</h2>' +
        (sug.length ? '<p>Did you mean: <span class="chips" style="display:inline-flex">' +
          sug.map(function (s) { return '<button class="chip" data-look="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') +
          '</span></p>' : '') +
        '<p class="muted">If it’s a real word to you (slang, a name, a term from your field) you can still keep it.</p>' +
        '<p><button id="save-own" class="primary">☆ Save with my own meaning</button></p></div>';
      $('save-own').addEventListener('click', function () { openSave(word, null); });
      return;
    }

    var entry = W.parseEntries(res.json, word);
    var s = await sim;
    entry.close = s.close;
    entry.related = s.related;
    current = entry;

    var h = state.history[entry.word];
    var fresh = !h || !h.last || (Date.now() - new Date(h.last).getTime()) > RECOUNT_AFTER_MS;
    if (count && fresh) h = W.recordLookup(state.history, entry, new Date().toISOString());
    else if (!h) h = W.recordLookup(state.history, entry, new Date().toISOString());
    h.entry = entry;
    save();
    renderResult(entry);
    renderHistory();
    renderStats();
  }

  function renderResult(entry, notice) {
    var box = $('result');
    var h = state.history[entry.word];
    var saved = !!state.bank[entry.word];
    var html = '';
    if (notice) html += '<p class="muted small">' + esc(notice) + '</p>';
    html += '<div class="result-head"><h2>' + esc(entry.word) + '</h2>';
    if (entry.phonetic) html += '<span class="phonetic">' + esc(entry.phonetic) + '</span>';
    if (entry.audio) html += '<button class="small" id="play" title="Listen">▶ Listen</button>';
    html += '<span class="spacer"></span>';
    html += saved
      ? '<button id="save-btn" class="saved-btn">★ In my words · edit</button>'
      : '<button id="save-btn" class="primary">☆ Save to my words</button>';
    html += '</div>';
    if (h) {
      html += '<p class="lookup-meta muted small">Looked up ' + times(h.count) +
        (h.count > 1 ? ', first on ' + fmtDate(h.first) : '') + '.' +
        (!saved && h.count >= 2 ? ' <b>You keep coming back to this one: worth saving?</b>' : '') + '</p>';
    }
    entry.meanings.forEach(function (m) {
      html += '<div class="meaning"><h4>' + esc(m.pos) + '</h4><ol>';
      m.defs.slice(0, 6).forEach(function (d) {
        html += '<li>' + esc(d.def) + (d.example ? ' <span class="example">“' + esc(d.example) + '”</span>' : '') + '</li>';
      });
      html += '</ol>';
      if (m.synonyms.length) html += chipRow('Synonyms', m.synonyms.slice(0, 12));
      if (m.antonyms.length) html += chipRow('Opposites', m.antonyms.slice(0, 8));
      html += '</div>';
    });
    var dictSyn = {};
    entry.synonyms.forEach(function (s) { dictSyn[s] = true; });
    var more = (entry.close || []).concat(entry.related || []).filter(function (s, i, a) {
      return !dictSyn[s] && a.indexOf(s) === i && !W.sameWord(s, entry.word);
    }).slice(0, 16);
    if (more.length) html += '<div class="meaning">' + chipRow('Similar words', more) + '</div>';
    if (entry.source) html += '<p class="source muted small">Source: <a href="' + esc(entry.source) + '" target="_blank" rel="noopener">' + esc(entry.source) + '</a></p>';
    box.innerHTML = html;
    $('save-btn').addEventListener('click', function () { openSave(entry.word, entry); });
    if (entry.audio) $('play').addEventListener('click', function () {
      new Audio(entry.audio).play().catch(function () { toast('Could not play the recording.'); });
    });
  }
  function chipRow(label, words) {
    return '<div class="syn-row"><span class="label">' + label + ':</span><span class="chips" style="display:inline-flex">' +
      words.map(function (s) { return '<button class="chip" data-look="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') +
      '</span></div>';
  }
  // any chip with data-look looks that word up
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-look]');
    if (b) { e.preventDefault(); lookup(b.dataset.look, true); window.scrollTo(0, 0); }
  });

  function renderHistory() {
    var list = Object.keys(state.history).map(function (k) { return state.history[k]; });
    var sort = $('history-sort').value;
    list.sort(sort === 'count' ? function (a, b) { return b.count - a.count || (b.last > a.last ? 1 : -1); }
      : sort === 'az' ? function (a, b) { return a.word.localeCompare(b.word); }
        : function (a, b) { return b.last > a.last ? 1 : -1; });
    var ul = $('history');
    ul.innerHTML = '';
    list.slice(0, 200).forEach(function (h) {
      var li = el('<li><span class="w"><button class="link" data-show="' + esc(h.word) + '">' + esc(h.word) + '</button>' +
        (state.bank[h.word] ? ' <span class="star" title="In my words">★</span>' : '') + '</span>' +
        '<span class="times" title="Times looked up">' + h.count + '×</span></li>');
      ul.appendChild(li);
    });
    $('history-empty').hidden = list.length > 0;

    var cands = W.saveCandidates(state.history, state.bank).slice(0, 6);
    $('candidates').hidden = !cands.length;
    var cl = $('candidate-list');
    cl.innerHTML = '';
    cands.forEach(function (h) {
      cl.appendChild(el('<li class="candidate"><span class="w"><button class="link" data-show="' + esc(h.word) + '">' + esc(h.word) + '</button>' +
        ' <span class="times">' + h.count + '×</span></span><button class="small" data-save="' + esc(h.word) + '">☆ Save</button></li>'));
    });
  }
  $('history-sort').addEventListener('change', renderHistory);
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-show]');
    if (b) {
      var h = state.history[b.dataset.show];
      if (h && h.entry) { current = h.entry; showTab('lookup'); $('q').value = h.word; $('result-empty').hidden = true; $('result').hidden = false; renderResult(h.entry); window.scrollTo(0, 0); }
      else lookup(b.dataset.show, false);
      return;
    }
    b = e.target.closest('[data-save]');
    if (b) { var hh = state.history[b.dataset.save]; openSave(b.dataset.save, hh && hh.entry); }
  });

  // ---- save dialog ---------------------------------------------------------

  var editing = null; // { word, fits }

  function openSave(word, entry) {
    var existing = state.bank[word];
    var form = $('save-form');
    var first = W.firstDefinition(entry);
    editing = {
      word: word,
      entry: entry,
      fits: existing ? existing.fits.map(function (f) { return Object.assign({}, f); }) : []
    };
    $('save-title').textContent = (existing ? 'Edit “' : 'Save “') + word + '”';
    form.def.value = existing ? existing.def : first.def;
    form.note.value = existing ? existing.note || '' : '';
    $('save-delete').hidden = !existing;
    $('save-ok').textContent = existing ? 'Save changes' : 'Save';
    $('fit-loading').hidden = true;

    if (!existing) {
      var dictSyn = entry ? entry.synonyms : [];
      if (entry && (entry.close || entry.related)) {
        editing.fits = W.buildFits(word, dictSyn.concat(entry.close || []), entry.related);
      } else {
        editing.fits = W.buildFits(word, dictSyn, []);
        $('fit-loading').hidden = false;
        var ed = editing;
        similar(word).then(function (s) {
          if (editing !== ed) return;
          var mine = ed.fits.filter(function (f) { return f.strength === 'mine'; });
          ed.fits = W.buildFits(word, dictSyn.concat(s.close), s.related);
          mine.forEach(function (m) { if (!ed.fits.some(function (f) { return f.text === m.text; })) ed.fits.push(m); });
          $('fit-loading').hidden = true;
          renderFitChips();
        });
      }
    }
    renderFitChips();
    $('fit-add').value = '';
    $('save-dialog').showModal();
    form.def.focus();
  }

  function renderFitChips() {
    var box = $('fit-chips');
    box.innerHTML = '';
    if (!editing.fits.length && $('fit-loading').hidden) {
      box.appendChild(el('<span class="muted small">No similar words found. Add the everyday words this one could replace.</span>'));
    }
    editing.fits.forEach(function (f, i) {
      var b = el('<button type="button" class="chip ' + (f.strength === 'related' ? 'related' : '') + (f.on === false ? ' off' : '') + '"' +
        ' title="' + (f.strength === 'related' ? 'Related word' : f.strength === 'mine' ? 'Added by you' : 'Synonym') + ' – click to switch ' + (f.on === false ? 'on' : 'off') + '">' + esc(f.text) + '</button>');
      b.addEventListener('click', function () { f.on = f.on === false; renderFitChips(); });
      box.appendChild(b);
    });
  }

  function addFit() {
    var t = W.normalize($('fit-add').value);
    if (!t) return;
    if (W.sameWord(t, editing.word)) { toast('That is the word itself.'); return; }
    var f = editing.fits.find(function (x) { return x.text === t; });
    if (f) f.on = true;
    else editing.fits.unshift({ text: t, strength: 'mine', on: true });
    $('fit-add').value = '';
    renderFitChips();
  }
  $('fit-add-btn').addEventListener('click', addFit);
  $('fit-add').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addFit(); } });

  $('save-form').addEventListener('submit', function (e) {
    if (!e.submitter || e.submitter.value !== 'save') return;
    var form = e.target, w = editing.word, prev = state.bank[w];
    var first = W.firstDefinition(editing.entry);
    state.bank[w] = {
      word: w,
      pos: prev ? prev.pos : first.pos,
      phonetic: prev ? prev.phonetic : (editing.entry && editing.entry.phonetic) || '',
      def: form.def.value.trim(),
      example: prev ? prev.example : first.example,
      note: form.note.value.trim(),
      fits: editing.fits,
      saved: prev ? prev.saved : new Date().toISOString(),
      uses: prev ? prev.uses || 0 : 0,
      lastUsed: prev ? prev.lastUsed : null
    };
    save();
    toast(prev ? 'Saved changes to “' + w + '”' : '“' + w + '” saved to your words');
    afterBankChange();
  });
  $('save-delete').addEventListener('click', function () {
    var w = editing.word;
    if (!confirm('Remove “' + w + '” from your words? Your lookup history keeps it.')) return;
    delete state.bank[w];
    save();
    $('save-dialog').close();
    toast('“' + w + '” removed');
    afterBankChange();
  });

  function afterBankChange() {
    renderStats();
    renderHistory();
    if (current && !$('result').hidden) renderResult(current);
    if (!$('tab-bank').hidden) renderBank();
    analyse();
  }

  // ---- my words ------------------------------------------------------------

  function renderBank() {
    var q = W.normalize($('bank-filter').value);
    var list = Object.keys(state.bank).map(function (k) { return state.bank[k]; });
    var total = list.length;
    if (q) list = list.filter(function (b) {
      return b.word.indexOf(q) >= 0 || (b.note || '').toLowerCase().indexOf(q) >= 0 ||
        (b.def || '').toLowerCase().indexOf(q) >= 0 || b.fits.some(function (f) { return f.text.indexOf(q) >= 0; });
    });
    var sort = $('bank-sort').value;
    list.sort(sort === 'az' ? function (a, b) { return a.word.localeCompare(b.word); }
      : sort === 'unused' ? function (a, b) { return (a.uses || 0) - (b.uses || 0) || a.word.localeCompare(b.word); }
        : sort === 'used' ? function (a, b) { return (b.uses || 0) - (a.uses || 0) || a.word.localeCompare(b.word); }
          : function (a, b) { return b.saved > a.saved ? 1 : -1; });
    var box = $('bank');
    box.innerHTML = '';
    list.forEach(function (b) {
      var h = state.history[b.word];
      var on = b.fits.filter(function (f) { return f.on !== false; });
      var card = el('<article class="word-card">' +
        '<div class="top"><b>' + esc(b.word) + '</b>' + (b.pos ? '<span class="pos">' + esc(W.posShort(b.pos)) + '</span>' : '') +
        '<span class="usage ' + (b.uses ? 'used' : 'muted') + '">' + (b.uses ? 'used ' + times(b.uses) + ' in writing' : 'not used yet') + '</span></div>' +
        '<div>' + esc(b.def) + '</div>' +
        (b.note ? '<div class="note muted">✎ ' + esc(b.note) + '</div>' : '') +
        '<div class="fits-label">Fits where you’d write</div>' +
        '<div class="chips">' + (on.length ? on.slice(0, 14).map(function (f) {
          return '<span class="chip ' + (f.strength === 'related' ? 'related' : '') + '">' + esc(f.text) + '</span>';
        }).join('') + (on.length > 14 ? '<span class="muted small">+' + (on.length - 14) + ' more</span>' : '')
          : '<span class="muted small">nothing yet: edit to add words</span>') + '</div>' +
        '<div class="muted small">Saved ' + fmtDate(b.saved) + (h ? ' · looked up ' + times(h.count) : '') + '</div>' +
        '<div class="card-actions"><button class="link" data-look="' + esc(b.word) + '">Look up</button>' +
        '<button class="link" data-edit="' + esc(b.word) + '">Edit</button></div></article>');
      box.appendChild(card);
    });
    $('bank-empty').hidden = total > 0;
    if (total && !list.length) box.appendChild(el('<p class="muted">No saved words match “' + esc(q) + '”.</p>'));
  }
  $('bank-filter').addEventListener('input', renderBank);
  $('bank-sort').addEventListener('change', renderBank);
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-edit]');
    if (b) { var w = b.dataset.edit, h = state.history[w]; openSave(w, h && h.entry); }
  });

  // ---- write ---------------------------------------------------------------

  var draft = $('draft');
  draft.value = state.draft;

  function autosize() {
    draft.style.height = 'auto';
    draft.style.height = draft.scrollHeight + 'px';
  }

  function analyse() {
    var bank = Object.keys(state.bank).map(function (k) { return state.bank[k]; });
    analysis = W.findFits(draft.value, bank, state.dismissed);
    if (activeSpot >= analysis.spots.length) activeSpot = -1;
    renderBackdrop();
    renderFits();
    var n = W.tokenize(draft.value).length;
    $('word-count').textContent = n ? n + ' word' + (n === 1 ? '' : 's') : '';
  }

  function renderBackdrop() {
    var text = draft.value, html = '', pos = 0;
    analysis.spots.forEach(function (s, i) {
      html += esc(text.slice(pos, s.start)) + '<mark' + (i === activeSpot ? ' class="active"' : '') + '>' + esc(text.slice(s.start, s.end)) + '</mark>';
      pos = s.end;
    });
    html += esc(text.slice(pos)) + '\n';
    $('backdrop').innerHTML = html;
  }

  function renderFits() {
    var bankSize = Object.keys(state.bank).length;
    var ul = $('fits');
    ul.innerHTML = '';
    var msg = !bankSize ? 'Save some words first (Look up → ☆ Save). They’ll be suggested here when they fit.'
      : !draft.value.trim() ? 'Start writing. When you use a word that one of your saved words could replace, it shows up here.'
        : !analysis.spots.length ? 'None of your saved words fit this text yet.' : '';
    $('fits-empty').textContent = msg;
    $('fits-empty').hidden = !msg;

    analysis.spots.forEach(function (s, i) {
      var li = el('<li><div class="found muted small" title="Show in text">You wrote <b>' + esc(s.found) + '</b></div></li>');
      li.querySelector('.found').addEventListener('click', function () { focusSpot(i); });
      s.options.forEach(function (o) {
        var b = state.bank[o.word];
        var repl = W.matchCase(s.found, o.word);
        var opt = el('<div class="fit-opt"><div class="what"><b>' + esc(repl) + '</b> ' +
          (b.pos ? '<span class="muted small"><i>' + esc(W.posShort(b.pos)) + '</i></span>' : '') +
          '<div class="def">' + esc(b.def) + '</div>' +
          (b.note ? '<div class="hint">✎ ' + esc(b.note) + '</div>' : '') +
          (!o.exact ? '<div class="hint">“' + esc(s.found) + '” is a form of “' + esc(o.fit) + '”: you may need to adjust the ending.</div>' : '') +
          (o.strength === 'related' ? '<div class="hint">Related in meaning, not an exact synonym.</div>' : '') +
          '<div class="row-actions"><button class="small primary" data-act="use">Use</button>' +
          '<button class="link" data-act="skip">Doesn’t fit</button></div></div></div>');
        opt.querySelector('[data-act=use]').addEventListener('click', function () { useWord(s, o); });
        opt.querySelector('[data-act=skip]').addEventListener('click', function () {
          state.dismissed[W.normalize(s.found) + '|' + o.word] = true;
          save();
          analyse();
        });
        li.appendChild(opt);
      });
      ul.appendChild(li);
    });

    var pul = $('present');
    pul.innerHTML = '';
    analysis.present.forEach(function (p) {
      pul.appendChild(el('<li><span class="ok">✓</span><span>' + esc(p.word) + '</span>' +
        (p.count > 1 ? '<span class="times">' + p.count + '×</span>' : '') + '</li>'));
    });
    $('present-panel').hidden = !analysis.present.length;
  }

  function focusSpot(i) {
    var s = analysis.spots[i];
    activeSpot = i;
    renderBackdrop();
    draft.focus();
    draft.setSelectionRange(s.start, s.end);
    var marks = $('backdrop').querySelectorAll('mark');
    if (marks[i]) marks[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function useWord(spot, opt) {
    var repl = W.matchCase(spot.found, opt.word);
    draft.focus();
    draft.setSelectionRange(spot.start, spot.end);
    // execCommand keeps the browser's undo (Ctrl+Z) working
    var ok = false;
    try { ok = document.execCommand('insertText', false, repl); } catch (e) { ok = false; }
    if (!ok || draft.value.slice(spot.start, spot.start + repl.length) !== repl) {
      draft.value = W.replaceRange(draft.value, spot.start, spot.end, repl);
      draft.setSelectionRange(spot.start + repl.length, spot.start + repl.length);
      onDraftInput();
    }
    var b = state.bank[opt.word];
    b.uses = (b.uses || 0) + 1;
    b.lastUsed = new Date().toISOString();
    save();
    activeSpot = -1;
    toast('Used “' + opt.word + '”');
  }

  var saveDraft = debounce(function () { state.draft = draft.value; save(); }, 400);
  var analyseSoon = debounce(analyse, 150);
  function onDraftInput() {
    autosize();
    renderBackdrop(); // keep highlights roughly aligned while typing
    analyseSoon();
    saveDraft();
  }
  draft.addEventListener('input', onDraftInput);
  window.addEventListener('pagehide', function () { state.draft = draft.value; save(); });
  window.addEventListener('resize', debounce(autosize, 100));

  $('copy-draft').addEventListener('click', function () {
    navigator.clipboard.writeText(draft.value).then(function () { toast('Text copied'); },
      function () { draft.select(); toast('Press Ctrl+C (⌘C) to copy'); });
  });
  $('clear-draft').addEventListener('click', function () {
    if (draft.value && !confirm('Clear the text? This can’t be undone.')) return;
    draft.value = '';
    state.draft = '';
    state.dismissed = {};
    save();
    autosize();
    analyse();
  });

  // ---- backup --------------------------------------------------------------

  function closeMenu() { document.querySelector('.menu').open = false; }
  $('export').addEventListener('click', function () {
    closeMenu();
    var data = { app: 'word-book', version: 1, exported: new Date().toISOString(), history: state.history, bank: state.bank, draft: state.draft };
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = 'word-book-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  $('import').addEventListener('click', function () { closeMenu(); $('import-file').click(); });
  $('import-file').addEventListener('change', function (e) {
    var f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    f.text().then(function (txt) {
      var d = JSON.parse(txt);
      if (d.app !== 'word-book' || !d.bank) throw new Error('not a Word Book backup');
      var nb = Object.keys(d.bank).length, nh = Object.keys(d.history || {}).length;
      if (!confirm('Add ' + nb + ' saved words and ' + nh + ' looked-up words from this backup? Words you have in both keep the backup’s version.')) return;
      Object.assign(state.history, d.history || {});
      Object.assign(state.bank, d.bank);
      if (!state.draft && d.draft) { state.draft = d.draft; draft.value = d.draft; }
      save();
      afterBankChange();
      toast('Backup restored');
    }).catch(function (err) { alert('Could not read that file: ' + err.message); });
  });
  $('clear-history').addEventListener('click', function () {
    closeMenu();
    if (!confirm('Clear your lookup history? Your saved words stay.')) return;
    state.history = {};
    save();
    renderHistory();
    renderStats();
  });

  // ---- start ---------------------------------------------------------------

  renderStats();
  renderHistory();
  if (location.hash === '#write') showTab('write');
  else if (location.hash === '#words') showTab('bank');
})();

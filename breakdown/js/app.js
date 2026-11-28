/* global XLSX, ScriptParse, Elements, Schedule, Budget, SAMPLE_SCRIPT */
(function () {
  'use strict';

  var SP = ScriptParse, E = Elements, SC = Schedule, B = Budget;
  var STORE_KEY = 'scriptBreakdown.v1';

  var project = load();
  var ui = { view: 'breakdown', scene: null, search: '', elCat: '', elSearch: '', openAcc: {}, drag: null };

  // ---------- helpers ----------

  function $(sel, root) { return (root || document).querySelector(sel); }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'class') node.className = v;
        else if (k === 'style' && typeof v === 'object') Object.keys(v).forEach(function (p) { node.style.setProperty(p, v[p]); });
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else if (k === 'value') node.value = v;
        else if (k === 'checked' || k === 'selected' || k === 'disabled') node[k] = !!v;
        else node.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }

  function append(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { append(node, c); }); return; }
    node.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)));
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  function money(n) {
    var cur = (project && project.settings.currency) || '';
    return cur + Math.round(n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
  }

  var fmtE = SP.formatEighths;

  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 4500);
  }

  // Inside a claude.ai artifact, files are offered through the `downloads`
  // capability (plain download links don't work there); elsewhere a link is used.
  var savesP = null;
  function inArtifact() { return !!(window.claude && typeof window.claude.use === 'function'); }
  function saver() {
    if (!savesP) savesP = Promise.resolve(window.claude.use('downloads')).catch(function () { return null; });
    return savesP;
  }

  function download(name, blob) {
    if (inArtifact()) {
      saver().then(function (d) {
        if (!d) { toast('Saving files is not available in this view. Open the artifact on claude.ai in a browser to save it.'); return; }
        return d.save({ filename: name, data: blob }).then(function () { toast('Saved ' + name + '.'); }, function (err) {
          if (err && err.code === 'declined') return;
          toast('Could not save ' + name + ': ' + ((err && (err.message || err.code)) || 'unknown error') + '.');
        });
      });
      return;
    }
    var a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function catStyle(cat) {
    return { '--cat': (E.CAT[cat] || E.CAT.misc).color };
  }

  function safeName(s) { return String(s || 'Project').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Project'; }

  function todayIso() { return new Date().toISOString().slice(0, 10); }

  // ---------- state ----------

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        if (p && Array.isArray(p.scenes)) return normalizeProject(p);
      }
    } catch (e) { /* storage unavailable or corrupt: start empty */ }
    return null;
  }

  function normalizeProject(p) {
    p.settings = Object.assign({}, B.DEFAULT_SETTINGS, p.settings || {});
    p.budget = Object.assign({ overrides: {}, extra: [], catRates: {}, tierRates: {} }, p.budget || {});
    p.elements = p.elements || {};
    p.schedule = p.schedule || { days: [] };
    p.nextId = p.nextId || 1;
    p.scenes.forEach(function (s) { s.items = s.items || []; s.body = s.body || []; });
    return p;
  }

  function save() {
    try {
      if (project) localStorage.setItem(STORE_KEY, JSON.stringify(project));
      else localStorage.removeItem(STORE_KEY);
    } catch (e) {
      toast('Could not save in this browser (' + e.message + '). Use ⋯ → Download project file to keep your work.');
    }
  }

  function newId(prefix) { return prefix + (project.nextId++); }

  function newProject(parsed, fileName) {
    var b = E.buildBreakdown(parsed.scenes, 1);
    var elements = {};
    b.elements.forEach(function (e) { elements[e.id] = e; });
    var scenes = parsed.scenes.map(function (s, i) {
      return {
        id: 's' + (i + 1), num: s.num, heading: s.heading, intExt: s.intExt, set: s.set, location: s.location,
        time: s.time, dn: s.dn, eighths: s.eighths, synopsis: s.synopsis, body: s.body, items: b.items[i]
      };
    });
    var p = normalizeProject({
      version: 1,
      title: parsed.title || String(fileName || '').replace(/\.[^.]+$/, '') || 'Untitled',
      file: fileName || '',
      scenes: scenes,
      elements: elements,
      nextId: b.nextId + scenes.length + 1
    });
    p.schedule = SC.autoSchedule(p.scenes, p.settings);
    // day ids must not clash with element ids
    p.schedule.days.forEach(function (d) { d.id = 'd' + (p.nextId++); });
    return p;
  }

  function sceneById(id) { return project.scenes.filter(function (s) { return s.id === id; })[0]; }

  function elementsOf(cat) {
    return Object.keys(project.elements).map(function (k) { return project.elements[k]; })
      .filter(function (e) { return !cat || e.cat === cat; });
  }

  function findElement(cat, name) {
    var key = E.elementKey(cat, name);
    return elementsOf(cat).filter(function (e) { return E.elementKey(e.cat, e.name) === key; })[0] || null;
  }

  function nextCastNo() {
    return elementsOf('cast').reduce(function (m, e) { return Math.max(m, e.castNo || 0); }, 0) + 1;
  }

  function normName(cat, name) {
    name = String(name).replace(/\s+/g, ' ').trim().replace(/^[^\wÀ-ɏЀ-ӿ]+|[^\wÀ-ɏЀ-ӿ)'’]+$/g, '');
    return cat === 'cast' ? SP.cleanCharacter(name) : E.sentenceCase(name);
  }

  function addItem(scene, cat, name, text) {
    name = normName(cat, name);
    if (!name) return;
    var elx = findElement(cat, name);
    if (!elx) {
      elx = { id: newId('e'), cat: cat, name: name };
      if (cat === 'cast') elx.castNo = nextCastNo();
      project.elements[elx.id] = elx;
    }
    var it = scene.items.filter(function (i) { return i.el === elx.id; })[0];
    if (!it) {
      it = { el: elx.id, qty: cat === 'extras' ? 1 : 1, tx: [] };
      scene.items.push(it);
    }
    if (text && it.tx.indexOf(text) < 0) it.tx.push(text);
  }

  function pruneElements() {
    var used = {};
    project.scenes.forEach(function (s) { s.items.forEach(function (i) { used[i.el] = true; }); });
    Object.keys(project.elements).forEach(function (id) { if (!used[id]) delete project.elements[id]; });
  }

  function mergeElement(fromId, toId) {
    if (fromId === toId) return;
    project.scenes.forEach(function (s) {
      var from = s.items.filter(function (i) { return i.el === fromId; })[0];
      if (!from) return;
      var to = s.items.filter(function (i) { return i.el === toId; })[0];
      if (to) {
        to.qty = Math.max(to.qty || 1, from.qty || 1);
        (from.tx || []).forEach(function (t) { if (to.tx.indexOf(t) < 0) to.tx.push(t); });
        if (!from.voiceOnly) delete to.voiceOnly;
        s.items.splice(s.items.indexOf(from), 1);
      } else {
        from.el = toId;
      }
    });
    delete project.elements[fromId];
    var o = project.budget.overrides;
    delete o['e:' + fromId]; delete o['c:' + fromId];
  }

  function renameElement(id, name) {
    var elx = project.elements[id];
    name = normName(elx.cat, name);
    if (!name || name === elx.name) return;
    var other = findElement(elx.cat, name);
    if (other && other.id !== id) { mergeElement(id, other.id); toast('Merged into “' + other.name + '”.'); return; }
    elx.name = name;
  }

  function changeCategory(id, cat) {
    var elx = project.elements[id];
    var other = findElement(cat, elx.name);
    if (other && other.id !== id) { mergeElement(id, other.id); return; }
    elx.cat = cat;
    elx.name = normName(cat, elx.name);
    if (cat === 'cast' && !elx.castNo) elx.castNo = nextCastNo();
    var o = project.budget.overrides;
    delete o['e:' + id]; delete o['c:' + id];
  }

  function deleteElement(id) {
    project.scenes.forEach(function (s) { s.items = s.items.filter(function (i) { return i.el !== id; }); });
    delete project.elements[id];
  }

  function commit() {
    save();
    render();
  }

  // ---------- top level render ----------

  function render() {
    var has = !!project;
    $('#empty').hidden = has;
    $('#project').hidden = !has;
    $('#btn-export').disabled = !has;
    renderStats();
    if (!has) { $('#project-title').value = ''; return; }
    if ($('#project-title') !== document.activeElement) $('#project-title').value = project.title || '';
    $('#sample-banner').hidden = !project.sample;
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === ui.view);
    });
    Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) {
      v.hidden = v.id !== 'view-' + ui.view;
    });
    if (ui.view === 'breakdown') renderBreakdown();
    else if (ui.view === 'elements') renderElements();
    else if (ui.view === 'schedule') renderSchedule();
    else if (ui.view === 'dood') renderDood();
    else if (ui.view === 'budget') renderBudget();
  }

  function renderStats() {
    var box = clear($('#stats'));
    if (!project) return;
    var bud = B.compute(project);
    var s = bud.stats;
    var item = function (label, value) { return el('span', null, label + ' ', el('b', { text: value })); };
    append(box, [
      item('Scenes', s.scenes),
      item('Pages', fmtE(s.totalEighths)),
      item('Cast', elementsOf('cast').length),
      item('Shoot days', s.shootDays),
      item('Budget', money(bud.grand))
    ]);
  }

  // ---------- breakdown view ----------

  function sceneMatches(s, q) {
    if (!q) return true;
    var hay = [s.num, s.heading, s.set, s.synopsis].concat(s.items.map(function (i) {
      var e = project.elements[i.el];
      return e ? e.name : '';
    })).join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function renderBreakdown() {
    if (!ui.scene || !sceneById(ui.scene)) ui.scene = project.scenes.length ? project.scenes[0].id : null;
    var list = clear($('#scene-list'));
    var q = ui.search.toLowerCase().trim();
    project.scenes.forEach(function (s) {
      if (!sceneMatches(s, q)) return;
      list.appendChild(el('div', {
        class: 'scene-row ' + SC.stripClass(s) + (s.id === ui.scene ? ' active' : '') + (s.omitted ? ' omitted' : ''),
        'data-id': s.id, title: s.heading
      },
      el('span', { class: 'sn', text: s.num }),
      el('span', { class: 'st', text: (s.intExt || '') + ' ' + s.set + ' · ' + (s.dn === 'N' ? 'N' : 'D') }),
      el('span', { class: 'pg', text: fmtE(s.eighths) })));
    });
    var active = list.querySelector('.active');
    if (active && active.scrollIntoViewIfNeeded) active.scrollIntoViewIfNeeded(false);
    renderSheet();
  }

  function highlightHtml(text, marks) {
    if (!marks.length) return esc(text);
    var src = marks.map(function (m) { return m.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|');
    var re = new RegExp('(^|[^\\w\\u00c0-\\u024f\\u0400-\\u04ff])(' + src + ')(?![\\w\\u00c0-\\u024f\\u0400-\\u04ff])', 'gi');
    var lookup = {};
    marks.forEach(function (m) { if (!lookup[m.text.toLowerCase()]) lookup[m.text.toLowerCase()] = m; });
    var out = '', last = 0, m;
    while ((m = re.exec(text))) {
      var start = m.index + m[1].length;
      var hit = lookup[m[2].toLowerCase()];
      out += esc(text.slice(last, start));
      out += '<mark style="--cat:' + (E.CAT[hit.cat] || E.CAT.misc).color + '" title="' + esc(E.CAT[hit.cat].label + ': ' + hit.name) + '">' + esc(m[2]) + '</mark>';
      last = start + m[2].length;
      if (m[2].length === 0) re.lastIndex++;
    }
    return out + esc(text.slice(last));
  }

  function sceneMarks(scene) {
    var marks = [], seen = {};
    function add(text, elx) {
      text = String(text || '').trim();
      if (text.length < 2 || seen[text.toLowerCase()]) return;
      seen[text.toLowerCase()] = true;
      marks.push({ text: text, cat: elx.cat, name: elx.name });
    }
    scene.items.forEach(function (it) {
      var elx = project.elements[it.el];
      if (!elx) return;
      (it.tx || []).forEach(function (t) { add(t, elx); });
      add(elx.name, elx);
      if (elx.cat === 'cast') add(elx.name.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }), elx);
    });
    return marks.sort(function (a, b) { return b.text.length - a.text.length; });
  }

  function renderSheet() {
    var box = clear($('#sheet'));
    var scene = sceneById(ui.scene);
    if (!scene) { box.textContent = 'No scenes.'; return; }
    var idx = project.scenes.indexOf(scene);

    var field = function (label, input, wide) { return el('label', { class: wide ? 'wide' : null }, label, input); };
    var bind = function (input, key, transform) {
      input.addEventListener('change', function () {
        var v = transform ? transform(input.value) : input.value;
        if (v === null) { input.value = scene[key]; return; }
        scene[key] = v;
        commit();
      });
      return input;
    };
    var select = function (options, value) {
      var s = el('select');
      options.forEach(function (o) { s.appendChild(el('option', { value: o[0], text: o[1], selected: o[0] === value })); });
      return s;
    };

    var pages = el('input', { value: fmtE(scene.eighths), title: 'Length in pages and eighths, e.g. 1 3/8' });
    pages.addEventListener('change', function () {
      var e = SP.parseEighths(pages.value);
      if (isNaN(e) || e <= 0) { pages.value = fmtE(scene.eighths); toast('Write the length as pages and eighths, e.g. 1 3/8 or 5/8.'); return; }
      scene.eighths = e;
      commit();
    });
    var omit = el('input', { type: 'checkbox', checked: !!scene.omitted });
    omit.addEventListener('change', function () {
      scene.omitted = omit.checked;
      if (scene.omitted) project.schedule.days.forEach(function (d) { d.entries = d.entries.filter(function (en) { return en.s !== scene.id; }); });
      commit();
    });

    append(box, el('div', { class: 'sheet-head' },
      el('h2', { text: 'Scene ' + scene.num }),
      el('span', { class: 'muted small', text: (idx + 1) + ' of ' + project.scenes.length }),
      el('button', { text: '← Prev', disabled: idx === 0, onclick: function () { ui.scene = project.scenes[idx - 1].id; render(); } }),
      el('button', { text: 'Next →', disabled: idx === project.scenes.length - 1, onclick: function () { ui.scene = project.scenes[idx + 1].id; render(); } })
    ));

    append(box, el('div', { class: 'sheet-fields' },
      field('Scene #', bind(el('input', { value: scene.num }), 'num', function (v) { return v.trim() || null; })),
      field('Int / Ext', bind(select([['INT', 'INT'], ['EXT', 'EXT'], ['I/E', 'INT/EXT']], scene.intExt || 'INT'), 'intExt')),
      field('Set', bind(el('input', { value: scene.set }), 'set', function (v) { return v.trim().toUpperCase() || null; })),
      field('Location (where it is shot)', bind(el('input', { value: scene.location }), 'location', function (v) { return v.trim().toUpperCase() || null; })),
      field('Day / Night', bind(select([['D', 'Day'], ['N', 'Night']], scene.dn || 'D'), 'dn')),
      field('Time in script', bind(el('input', { value: scene.time }), 'time', function (v) { return v.trim().toUpperCase(); })),
      field('Pages', pages),
      field('Omitted', omit),
      field('Synopsis', bind(el('input', { value: scene.synopsis }), 'synopsis'), true)
    ));

    // Script text with highlights
    var marks = sceneMarks(scene);
    var html = '<p class="h">' + esc(scene.heading) + '</p>';
    scene.body.forEach(function (b) {
      var cls = { action: 'a', character: 'c', paren: 'p', dialogue: 'd', transition: 'tr' }[b.t] || 'a';
      html += '<p class="' + cls + '">' + highlightHtml(b.x, marks) + '</p>';
    });
    var script = el('div', { class: 'script', id: 'script-text', html: html });

    // Element boxes
    var boxes = el('div', { class: 'boxes' });
    E.CATEGORIES.forEach(function (c) {
      var items = scene.items.filter(function (i) { return project.elements[i.el] && project.elements[i.el].cat === c.id; });
      if (!items.length) return;
      if (c.id === 'cast') items.sort(function (a, b) { return (project.elements[a.el].castNo || 99) - (project.elements[b.el].castNo || 99); });
      var chips = el('div', { class: 'chips' });
      items.forEach(function (it) {
        var elx = project.elements[it.el];
        var chip = el('div', { class: 'chip' },
          el('span', { class: 'nm', text: (c.id === 'cast' && elx.castNo ? elx.castNo + '. ' : '') + elx.name }));
        if (c.id === 'cast') {
          chip.appendChild(el('button', {
            class: 'icon small', text: it.voiceOnly ? 'V.O.' : 'on set',
            title: it.voiceOnly ? 'Only heard in this scene (not on set). Click if the actor is on set.' : 'On set. Click if the actor is only heard (voice-over).',
            onclick: function () { if (it.voiceOnly) delete it.voiceOnly; else it.voiceOnly = true; commit(); }
          }));
        }
        if (c.id === 'extras') {
          var q = el('input', { class: 'qty', type: 'number', min: 1, value: it.qty || 1, title: 'How many people' });
          q.addEventListener('change', function () { it.qty = Math.max(1, parseInt(q.value, 10) || 1); commit(); });
          chip.appendChild(q);
        }
        chip.appendChild(el('button', {
          class: 'icon', text: '×', title: 'Remove from this scene',
          onclick: function () { scene.items.splice(scene.items.indexOf(it), 1); pruneElements(); commit(); }
        }));
        chips.appendChild(chip);
      });
      boxes.appendChild(el('div', { class: 'box', style: catStyle(c.id) }, el('h3', null, c.label, el('span', { text: items.length })), chips));
    });

    // Add element
    var catSel = el('select', { 'aria-label': 'Category' });
    E.CATEGORIES.forEach(function (c) { catSel.appendChild(el('option', { value: c.id, text: c.label, selected: c.id === (ui.addCat || 'props') })); });
    var listId = 'dl-elements';
    var dl = el('datalist', { id: listId });
    var fillList = function () {
      clear(dl);
      elementsOf(catSel.value).sort(function (a, b) { return a.name.localeCompare(b.name); })
        .forEach(function (e) { dl.appendChild(el('option', { value: e.name })); });
    };
    fillList();
    catSel.addEventListener('change', function () { ui.addCat = catSel.value; fillList(); });
    var nameIn = el('input', { placeholder: 'Add an element…', list: listId });
    var doAdd = function () {
      if (!nameIn.value.trim()) return;
      ui.addCat = catSel.value;
      addItem(scene, catSel.value, nameIn.value, null);
      commit();
      var again = $('.add-element input');
      if (again) again.focus();
    };
    nameIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
    boxes.appendChild(el('div', { class: 'add-element' }, catSel, nameIn, dl, el('button', { text: 'Add', onclick: doAdd })));

    append(box, el('div', { class: 'sheet-body' },
      el('div', null, script, el('p', { class: 'muted small hint', text: 'Select words in the script to tag them. Colours show what is already tagged.' })),
      boxes));
  }

  // tagging popover
  function showTagger() {
    var tagger = $('#tagger');
    var sel = window.getSelection();
    var text = sel ? sel.toString().replace(/\s+/g, ' ').trim() : '';
    var script = $('#script-text');
    if (!text || text.length > 80 || !script || !sel.rangeCount || !script.contains(sel.anchorNode) || !script.contains(sel.focusNode)) {
      tagger.hidden = true;
      return;
    }
    var rect = sel.getRangeAt(0).getBoundingClientRect();
    clear(tagger);
    tagger.appendChild(el('div', { class: 'ttl', text: 'Tag “' + text + '” as' }));
    E.CATEGORIES.forEach(function (c) {
      tagger.appendChild(el('button', {
        style: catStyle(c.id), text: c.label,
        onmousedown: function (e) { e.preventDefault(); },
        onclick: function () {
          var scene = sceneById(ui.scene);
          addItem(scene, c.id, text, text);
          tagger.hidden = true;
          window.getSelection().removeAllRanges();
          commit();
        }
      }));
    });
    tagger.hidden = false;
    var top = window.scrollY + rect.bottom + 8;
    var left = Math.min(window.scrollX + rect.left, window.scrollX + document.documentElement.clientWidth - 370);
    tagger.style.top = top + 'px';
    tagger.style.left = Math.max(8, left) + 'px';
  }

  // ---------- elements view ----------

  function renderElements() {
    var catSel = $('#el-filter-cat');
    if (!catSel.options.length) {
      catSel.appendChild(el('option', { value: '', text: 'All categories' }));
      E.CATEGORIES.forEach(function (c) { catSel.appendChild(el('option', { value: c.id, text: c.label })); });
    }
    catSel.value = ui.elCat;
    var q = ui.elSearch.toLowerCase().trim();
    var bud = B.compute(project);
    var usage = bud.stats.usage;
    var costByEl = {};
    bud.accounts.forEach(function (a) { a.lines.forEach(function (l) { if (l.elId) costByEl[l.elId] = l.total; }); });
    var dood = {};
    bud.stats.dood.forEach(function (r) { dood[r.id] = r; });

    var sceneNums = {};
    project.scenes.forEach(function (s) {
      if (s.omitted) return;
      s.items.forEach(function (i) { (sceneNums[i.el] = sceneNums[i.el] || []).push(s.num); });
    });

    var table = clear($('#el-table'));
    table.appendChild(el('thead', null, el('tr', null,
      el('th', { text: 'Category' }), el('th', { text: '#' }), el('th', { text: 'Element' }),
      el('th', { text: 'Scenes' }), el('th', { class: 'num', text: 'Shoot days' }), el('th', { class: 'num', text: 'Est. cost' }),
      el('th', { text: '' }))));
    var tbody = el('tbody');
    var count = 0;
    E.CATEGORIES.forEach(function (c) {
      if (ui.elCat && ui.elCat !== c.id) return;
      var list = elementsOf(c.id).filter(function (e) { return !q || e.name.toLowerCase().indexOf(q) >= 0; });
      if (!list.length) return;
      list.sort(function (a, b) { return c.id === 'cast' ? (a.castNo || 999) - (b.castNo || 999) : a.name.localeCompare(b.name); });
      tbody.appendChild(el('tr', { class: 'group' }, el('td', { colspan: 7 }, el('span', { class: 'dot', style: catStyle(c.id) }), c.label + ' (' + list.length + ')')));
      list.forEach(function (elx) {
        count++;
        var cat = el('select');
        E.CATEGORIES.forEach(function (cc) { cat.appendChild(el('option', { value: cc.id, text: cc.label, selected: cc.id === elx.cat })); });
        cat.addEventListener('change', function () { changeCategory(elx.id, cat.value); commit(); });
        var no = c.id === 'cast' ? el('input', { class: 'n', type: 'number', min: 1, value: elx.castNo || '', style: { width: '4em' } }) : '';
        if (no) no.addEventListener('change', function () { elx.castNo = parseInt(no.value, 10) || null; commit(); });
        var name = el('input', { class: 'name', value: elx.name });
        name.addEventListener('change', function () { renameElement(elx.id, name.value); commit(); });
        var merge = el('select', { title: 'Merge this element into another one' });
        merge.appendChild(el('option', { value: '', text: 'Merge into…' }));
        elementsOf(c.id).filter(function (o) { return o.id !== elx.id; }).sort(function (a, b) { return a.name.localeCompare(b.name); })
          .forEach(function (o) { merge.appendChild(el('option', { value: o.id, text: o.name })); });
        merge.addEventListener('change', function () { if (merge.value) { mergeElement(elx.id, merge.value); commit(); } });
        var extra = null;
        if (c.id === 'cast') {
          extra = el('select', { title: 'Pay tier (budget rate)' });
          var auto = B.castTier(Object.assign({}, elx, { tier: null }), dood[elx.id]);
          extra.appendChild(el('option', { value: '', text: 'Tier: auto (' + B.TIERS.filter(function (t) { return t.id === auto; })[0].label + ')' }));
          B.TIERS.forEach(function (t) { extra.appendChild(el('option', { value: t.id, text: t.label, selected: elx.tier === t.id })); });
          extra.addEventListener('change', function () { elx.tier = extra.value || null; commit(); });
        }
        var u = usage[elx.id] || { days: [] };
        var nums = sceneNums[elx.id] || [];
        tbody.appendChild(el('tr', null,
          el('td', null, cat),
          el('td', null, no),
          el('td', null, name),
          el('td', { class: 'scenes-cell', title: nums.join(', ') }, nums.length + ' — ' + nums.slice(0, 12).join(', ') + (nums.length > 12 ? '…' : '')),
          el('td', { class: 'num', text: u.days.length || '' }),
          el('td', { class: 'num', text: costByEl[elx.id] ? money(costByEl[elx.id]) : '' }),
          el('td', null, extra, ' ', merge, ' ', el('button', {
            class: 'icon', text: 'Delete', title: 'Remove from every scene',
            onclick: function () { ask('Remove “' + elx.name + '” from every scene?', 'Remove', function () { deleteElement(elx.id); commit(); }); }
          }))
        ));
      });
    });
    table.appendChild(tbody);
    $('#el-count').textContent = count + ' elements';
  }

  // ---------- schedule view ----------

  function renderSchedule() {
    var st = project.settings;
    if (document.activeElement !== $('#set-ppd')) $('#set-ppd').value = fmtE(st.pagesPerDay);
    $('#set-maxloc').value = st.maxLocations;
    $('#set-dpw').value = String(st.daysPerWeek);
    $('#set-start').value = st.startDate || '';

    var board = clear($('#board'));
    var days = project.schedule.days;
    var dates = SC.shootDates(st.startDate, days.length, st.daysPerWeek);
    var total = 0;

    days.forEach(function (d, i) {
      var stats = SC.dayStats(d, project.scenes, project.elements);
      total += stats.eighths;
      var warn = [];
      if (stats.eighths > st.pagesPerDay * 1.5) warn.push('long day');
      if (stats.locations.length > st.maxLocations) warn.push(stats.locations.length + ' locations');
      if (/D/.test(stats.dn) && /N/.test(stats.dn)) warn.push('day + night');
      var head = el('div', { class: 'day-head' },
        el('b', { text: 'Day ' + (i + 1) }),
        dates[i] ? el('span', { text: new Date(dates[i] + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) }) : null,
        el('span', { text: fmtE(stats.eighths) + ' pages' }),
        el('span', { class: 'muted', text: stats.locations.join(' · ') }),
        el('span', { class: 'muted', text: stats.castIds.length ? 'Cast ' + stats.castIds.map(function (id) { return project.elements[id].castNo; }).join(', ') : '' }),
        warn.length ? el('span', { class: 'warn', text: '⚠ ' + warn.join(', ') }) : null,
        el('span', { class: 'spacer' }),
        el('button', { class: 'icon', text: '↑', title: 'Move day earlier', disabled: i === 0, onclick: function () { days.splice(i - 1, 0, days.splice(i, 1)[0]); commit(); } }),
        el('button', { class: 'icon', text: '↓', title: 'Move day later', disabled: i === days.length - 1, onclick: function () { days.splice(i + 1, 0, days.splice(i, 1)[0]); commit(); } }),
        el('button', {
          class: 'icon', text: '✕', title: 'Delete day (its scenes go back to Unscheduled)',
          onclick: function () { days.splice(i, 1); commit(); }
        })
      );
      var strips = el('div', { class: 'day-strips', 'data-day': i });
      d.entries.forEach(function (en, j) { strips.appendChild(stripEl(en, i, j)); });
      board.appendChild(el('div', { class: 'day' }, head, strips));
    });

    var un = SC.unscheduled(project.scenes, project.schedule);
    var unStrips = el('div', { class: 'day-strips', 'data-day': -1 });
    un.forEach(function (s, j) { unStrips.appendChild(stripEl({ s: s.id }, -1, j)); });
    board.appendChild(el('div', { class: 'day unscheduled' },
      el('div', { class: 'day-head' }, el('b', { text: 'Unscheduled' }), el('span', { text: un.length + ' scenes' }),
        el('span', { class: 'muted', text: un.length ? 'Drag them onto a day, or run Auto-schedule.' : '' })),
      unStrips));
    board.insertBefore(el('p', { class: 'muted small' }, days.length + ' shoot days · ' + fmtE(total) + ' pages scheduled'), board.firstChild);
  }

  function stripEl(en, dayIdx, idx) {
    var s = sceneById(en.s);
    if (!s) return el('div');
    var cast = s.items.filter(function (i) { var e = project.elements[i.el]; return e && e.cat === 'cast' && !i.voiceOnly; })
      .map(function (i) { return project.elements[i.el].castNo; }).sort(function (a, b) { return a - b; });
    var row = el('div', {
      class: 'strip ' + SC.stripClass(s), draggable: 'true', 'data-day': dayIdx, 'data-idx': idx,
      title: s.heading + (s.synopsis ? '\n' + s.synopsis : '')
    },
    el('span', { class: 'grip', text: '⋮⋮' }),
    el('b', { text: s.num + (en.parts ? ' (' + en.part + '/' + en.parts + ')' : '') }),
    el('span', { text: s.intExt }),
    el('span', { class: 'set', text: s.set }),
    el('span', { text: s.dn === 'N' ? 'N' : 'D' }),
    el('span', { class: 'num', text: fmtE(SC.entryEighths(en, s)) }),
    el('span', { class: 'castn', text: cast.join(', ') }),
    el('span', { class: 'syn', text: s.synopsis }),
    dayIdx >= 0 ? el('span', null,
      el('button', { class: 'icon small', text: '+part', title: 'Split this scene over one more day', onclick: function () { splitScene(dayIdx, idx, 1); } }),
      en.parts ? el('button', { class: 'icon small', text: '−part', title: 'Shoot in one fewer part', onclick: function () { splitScene(dayIdx, idx, -1); } }) : null
    ) : el('span'));
    return row;
  }

  function splitScene(dayIdx, idx, delta) {
    var days = project.schedule.days;
    var en = days[dayIdx].entries[idx];
    var all = [];
    days.forEach(function (d) { d.entries.forEach(function (e) { if (e.s === en.s) all.push({ d: d, e: e }); }); });
    var parts = (en.parts || 1) + delta;
    if (delta > 0) {
      var nu = { s: en.s, part: parts, parts: parts };
      days[dayIdx].entries.splice(idx + 1, 0, nu);
      all.push({ d: days[dayIdx], e: nu });
    } else {
      var lastPart = all.filter(function (x) { return x.e.part === en.parts; })[0] || all[all.length - 1];
      lastPart.d.entries.splice(lastPart.d.entries.indexOf(lastPart.e), 1);
      all.splice(all.indexOf(lastPart), 1);
    }
    all.forEach(function (x, k) {
      if (parts <= 1) { delete x.e.part; delete x.e.parts; } else { x.e.parts = parts; x.e.part = Math.min(x.e.part || k + 1, parts); }
    });
    if (parts > 1) all.forEach(function (x, k) { x.e.part = k + 1; });
    commit();
  }

  function setupDragAndDrop() {
    var board = $('#board');
    board.addEventListener('dragstart', function (e) {
      var strip = e.target.closest && e.target.closest('.strip');
      if (!strip) return;
      ui.drag = { day: +strip.getAttribute('data-day'), idx: +strip.getAttribute('data-idx') };
      strip.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', 'strip'); } catch (err) { /* old browsers */ }
    });
    board.addEventListener('dragend', function () {
      ui.drag = null;
      Array.prototype.forEach.call(board.querySelectorAll('.dragging, .drop-before, .drop-target'), function (n) {
        n.classList.remove('dragging', 'drop-before', 'drop-target');
      });
    });
    board.addEventListener('dragover', function (e) {
      if (!ui.drag) return;
      var zone = e.target.closest && e.target.closest('.day-strips');
      if (!zone) return;
      e.preventDefault();
      Array.prototype.forEach.call(board.querySelectorAll('.drop-before, .drop-target'), function (n) { n.classList.remove('drop-before', 'drop-target'); });
      var strip = e.target.closest('.strip');
      if (strip) strip.classList.add('drop-before');
      else zone.closest('.day').classList.add('drop-target');
    });
    board.addEventListener('drop', function (e) {
      if (!ui.drag) return;
      var zone = e.target.closest && e.target.closest('.day-strips');
      if (!zone) return;
      e.preventDefault();
      var toDay = +zone.getAttribute('data-day');
      var strip = e.target.closest('.strip');
      var days = project.schedule.days;
      var from = ui.drag;
      var entry;
      if (from.day >= 0) entry = days[from.day].entries.splice(from.idx, 1)[0];
      else entry = { s: SC.unscheduled(project.scenes, project.schedule)[from.idx].id };
      if (toDay >= 0) {
        var list = days[toDay].entries;
        var at = strip ? +strip.getAttribute('data-idx') : list.length;
        if (strip && from.day === toDay && from.idx < at) at--;
        list.splice(Math.max(0, Math.min(at, list.length)), 0, entry);
      } else if (entry.parts) {
        // Unscheduling one part of a split scene unschedules all of it
        days.forEach(function (d) { d.entries = d.entries.filter(function (x) { return x.s !== entry.s; }); });
      }
      ui.drag = null;
      commit();
    });
  }

  // ---------- Day out of Days ----------

  function renderDood() {
    var st = project.settings;
    var rows = SC.dayOutOfDays(project.scenes, project.schedule, project.elements, { dropAfter: st.dropAfter });
    var days = project.schedule.days;
    var dates = SC.shootDates(st.startDate, days.length, st.daysPerWeek);
    var table = clear($('#dood'));
    var hr = el('tr', null, el('th', { text: '#' }), el('th', { text: 'Cast' }));
    days.forEach(function (d, i) {
      hr.appendChild(el('th', { class: 'day' }, 'Day ' + (i + 1), dates[i] ? el('div', { class: 'muted small', text: dates[i].slice(5).replace('-', '/') }) : null));
    });
    ['Work', 'Hold', 'Drop', 'Total', 'Start', 'Finish'].forEach(function (h) { hr.appendChild(el('th', { class: 'num', text: h })); });
    table.appendChild(el('thead', null, hr));
    var tbody = el('tbody');
    rows.forEach(function (r) {
      var tr = el('tr', null, el('td', { text: r.castNo || '' }), el('td', { text: r.name }));
      r.codes.forEach(function (c) { tr.appendChild(el('td', { class: 'code ' + c, text: c })); });
      tr.appendChild(el('td', { class: 'num', text: r.work }));
      tr.appendChild(el('td', { class: 'num', text: r.hold }));
      tr.appendChild(el('td', { class: 'num', text: r.drops || '' }));
      tr.appendChild(el('td', { class: 'num', text: r.work + r.hold }));
      tr.appendChild(el('td', { class: 'num', text: r.start >= 0 ? (dates[r.start] || 'Day ' + (r.start + 1)) : (r.scenes ? 'voice only' : '') }));
      tr.appendChild(el('td', { class: 'num', text: r.finish >= 0 ? (dates[r.finish] || 'Day ' + (r.finish + 1)) : '' }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
  }

  // ---------- budget ----------

  function numberInput(value, onChange, attrs) {
    var i = el('input', Object.assign({ type: 'number', step: 'any', value: value }, attrs || {}));
    i.addEventListener('change', function () { onChange(i.value === '' ? null : parseFloat(i.value)); });
    return i;
  }

  function renderBudget() {
    var st = project.settings;
    var bud = B.compute(project);
    var s = bud.stats;

    // summary
    var sum = clear($('#budget-summary'));
    var card = function (label, value, cls) { return el('div', { class: 'card' + (cls ? ' ' + cls : '') }, el('span', { class: 'label', text: label }), el('span', { class: 'value', text: value })); };
    append(sum, [
      card('Total budget', money(bud.grand), 'total'),
      card('Above the line', money(bud.sections[0].total)),
      card('Production', money(bud.sections[1].total)),
      card('Post-production', money(bud.sections[2].total)),
      card('Other', money(bud.sections[3].total)),
      card('Fringes ' + st.fringePct + '%', money(bud.fringes)),
      card('Contingency ' + st.contingencyPct + '%', money(bud.contingency)),
      card('Shoot', s.shootDays + ' days · ' + s.shootWeeks + ' wks')
    ]);

    // assumptions
    var form = clear($('#budget-settings-form'));
    var setting = function (label, key, attrs, isText) {
      var input;
      if (isText) {
        input = el('input', { value: st[key], class: 'n' });
        input.addEventListener('change', function () { st[key] = input.value; commit(); });
      } else {
        input = numberInput(st[key], function (v) { st[key] = v === null ? B.DEFAULT_SETTINGS[key] : v; commit(); }, attrs);
      }
      return el('label', null, label, input);
    };
    var holds = el('input', { type: 'checkbox', checked: !!st.payHolds });
    holds.addEventListener('change', function () { st.payHolds = holds.checked; commit(); });
    append(form, [
      setting('Currency symbol', 'currency', null, true),
      setting('Prep weeks', 'prepWeeks', { min: 0 }),
      setting('Wrap weeks', 'wrapWeeks', { min: 0 }),
      setting('Post weeks', 'postWeeks', { min: 0 }),
      setting('Crew size (for meals)', 'crewSize', { min: 0 }),
      setting('Fringes % (on labor)', 'fringePct', { min: 0 }),
      setting('Contingency %', 'contingencyPct', { min: 0 }),
      setting('Drop actors after (days off)', 'dropAfter', { min: 0 }),
      el('label', null, 'Pay cast for hold days', holds)
    ]);

    // rates
    var rates = clear($('#budget-rates'));
    B.TIERS.forEach(function (t) {
      var cur = project.budget.tierRates[t.id] !== undefined ? project.budget.tierRates[t.id] : t.rate;
      rates.appendChild(el('label', null, 'Cast: ' + t.label + ' / day', numberInput(cur, function (v) {
        if (v === null) delete project.budget.tierRates[t.id]; else project.budget.tierRates[t.id] = v;
        commit();
      }, { min: 0 })));
    });
    E.CATEGORIES.forEach(function (c) {
      if (c.cost === 'none' || c.cost === 'cast') return;
      var cur = project.budget.catRates[c.id] !== undefined ? project.budget.catRates[c.id] : c.rate;
      rates.appendChild(el('label', null, c.label + ' / ' + c.unit, numberInput(cur, function (v) {
        if (v === null) delete project.budget.catRates[c.id]; else project.budget.catRates[c.id] = v;
        commit();
      }, { min: 0 })));
    });

    // detail table
    var table = clear($('#budget-table'));
    table.appendChild(el('thead', null, el('tr', null,
      el('th', { text: 'Acct' }), el('th', { text: 'Description' }), el('th', { class: 'num', text: 'Amount' }),
      el('th', { class: 'num', text: 'Units' }), el('th', { text: 'Unit' }), el('th', { class: 'num', text: 'Rate' }),
      el('th', { class: 'num', text: 'Total' }), el('th', { text: 'Fringe' }), el('th', { text: '' }))));
    var tbody = el('tbody');
    B.SECTIONS.forEach(function (sec, si) {
      bud.accounts.filter(function (a) { return a.section === sec.id; }).forEach(function (a) {
        var open = !!ui.openAcc[a.code];
        tbody.appendChild(el('tr', {
          class: 'acc' + (open ? ' open' : ''),
          onclick: function () { ui.openAcc[a.code] = !open; renderBudget(); }
        },
        el('td', { text: a.code }), el('td', { colspan: 5, text: a.name + (a.lines.length ? ' (' + a.lines.length + ')' : '') }),
        el('td', { class: 'num', text: money(a.total) }), el('td', { colspan: 2 })));
        if (!open) return;
        a.lines.forEach(function (l) { tbody.appendChild(budgetLineRow(l)); });
        tbody.appendChild(el('tr', null, el('td'), el('td', { colspan: 8 }, el('button', {
          class: 'small', text: '+ Add line',
          onclick: function () {
            project.budget.extra.push({ key: 'x' + (project.nextId++), account: a.code, desc: 'New line', qty: 1, units: 1, unit: 'allow', rate: 0, fringe: false });
            commit();
          }
        }))));
      });
      tbody.appendChild(el('tr', { class: 'sec' }, el('td'), el('td', { colspan: 5, text: 'Total ' + sec.name.toLowerCase() }),
        el('td', { class: 'num', text: money(bud.sections[si].total) }), el('td', { colspan: 2 })));
    });
    var tail = function (label, value, cls) {
      return el('tr', { class: cls || 'sec' }, el('td'), el('td', { colspan: 5, text: label }), el('td', { class: 'num', text: money(value) }), el('td', { colspan: 2 }));
    };
    tbody.appendChild(tail('Subtotal', bud.subtotal));
    tbody.appendChild(tail('Fringes ' + st.fringePct + '% of ' + money(bud.fringeBase) + ' labor', bud.fringes));
    tbody.appendChild(tail('Contingency ' + st.contingencyPct + '%', bud.contingency));
    tbody.appendChild(tail('Grand total', bud.grand, 'grand'));
    table.appendChild(tbody);
    renderStats();
  }

  function budgetLineRow(l) {
    var isExtra = l.source === 'extra';
    var target = isExtra ? project.budget.extra.filter(function (x) { return x.key === l.key; })[0] : null;
    var set = function (field, value) {
      if (isExtra) { target[field] = value; }
      else {
        var o = project.budget.overrides[l.key] || (project.budget.overrides[l.key] = {});
        if (value === null || value === '') delete o[field]; else o[field] = value;
        if (!Object.keys(o).length) delete project.budget.overrides[l.key];
      }
      commit();
    };
    var o = project.budget.overrides[l.key] || {};
    var changed = function (f) { return !isExtra && o[f] !== undefined ? 'changed' : null; };
    var desc = el('input', { class: 'name ' + (changed('desc') || ''), value: l.desc });
    desc.addEventListener('change', function () { set('desc', desc.value.trim() || null); });
    var unit = el('input', { value: l.unit, size: 8, class: changed('unit') });
    unit.addEventListener('change', function () { set('unit', unit.value.trim() || null); });
    var fringe = el('input', { type: 'checkbox', checked: !!l.fringe });
    fringe.addEventListener('change', function () { set('fringe', fringe.checked); });
    var src = { template: '', element: 'from breakdown', cast: 'from DOOD', extra: 'added' }[l.source];
    var actions = el('td', { class: 'src' }, src ? src + ' ' : '');
    if (isExtra) {
      actions.appendChild(el('button', {
        class: 'icon', text: '✕', title: 'Delete line',
        onclick: function () { project.budget.extra.splice(project.budget.extra.indexOf(target), 1); commit(); }
      }));
    } else {
      if (project.budget.overrides[l.key] && Object.keys(o).some(function (k) { return k !== 'off'; })) {
        actions.appendChild(el('button', {
          class: 'icon', text: '↺', title: 'Back to the calculated values',
          onclick: function () { var off = o.off; project.budget.overrides[l.key] = off ? { off: true } : {}; if (!off) delete project.budget.overrides[l.key]; commit(); }
        }));
      }
      actions.appendChild(el('button', {
        class: 'icon', text: l.off ? 'include' : 'exclude', title: l.off ? 'Count this line again' : 'Leave this line out of the budget',
        onclick: function () { set('off', l.off ? null : true); }
      }));
    }
    return el('tr', { class: l.off ? 'off' : null },
      el('td', { class: 'muted small', text: l.account }),
      el('td', null, desc),
      el('td', { class: 'num' }, numberInput(l.qty, function (v) { set('qty', v); }, { class: 'n ' + (changed('qty') || '') })),
      el('td', { class: 'num' }, numberInput(l.units, function (v) { set('units', v); }, { class: 'n ' + (changed('units') || ''), title: l.basis ? 'Calculated from the schedule (' + l.basis + '). Type a number to fix it.' : '' })),
      el('td', null, unit),
      el('td', { class: 'num' }, numberInput(l.rate, function (v) { set('rate', v); }, { class: 'n ' + (changed('rate') || '') })),
      el('td', { class: 'num t', text: money(l.total) }),
      el('td', null, fringe),
      actions);
  }

  // ---------- import ----------

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = el('script', { src: src });
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.readAsArrayBuffer(file);
    });
  }

  function decodeText(buf) {
    var bytes = new Uint8Array(buf);
    var text = new TextDecoder('utf-8').decode(bytes);
    if (text.indexOf('\uFFFD') >= 0) {
      try { text = new TextDecoder('windows-1252').decode(bytes); } catch (e) { /* keep utf-8 */ }
    }
    return text.replace(/^﻿/, '');
  }

  // pdf.js lives next to SheetJS (../vendor/ in the repository, vendor/ in the artifact).
  function vendorDir() {
    var tag = document.querySelector('script[src*="xlsx.full.min.js"]');
    return tag ? tag.getAttribute('src').replace(/xlsx\.full\.min\.js.*$/, '') : '../vendor/';
  }

  function pdfPages(buf) {
    var dir = vendorDir();
    var ready = window.pdfjsLib ? Promise.resolve()
      // Loading the worker as a normal script lets pdf.js run without a Web Worker,
      // which also works when the app is opened straight from disk (file://).
      : loadScript(dir + 'pdf.worker.min.js').then(function () { return loadScript(dir + 'pdf.min.js'); });
    return ready.then(function () {
      return window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    }).then(function (pdf) {
      var nums = [];
      for (var i = 1; i <= pdf.numPages; i++) nums.push(i);
      return Promise.all(nums.map(function (n) {
        return pdf.getPage(n).then(function (page) {
          var height = page.getViewport({ scale: 1 }).height;
          return page.getTextContent().then(function (tc) {
            return {
              height: height,
              items: tc.items.filter(function (it) { return it.str !== undefined && it.transform; }).map(function (it) {
                return { str: it.str, x: it.transform[4], y: it.transform[5], w: it.width };
              })
            };
          });
        });
      }));
    });
  }

  function parseFile(file) {
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    return readFile(file).then(function (buf) {
      if (ext === 'pdf') {
        return pdfPages(buf).then(function (pages) {
          if (!pages.some(function (p) { return p.items.length; })) {
            throw new Error('This PDF has no text in it (it is probably a scan). Export the script from your screenwriting app as PDF, Final Draft or Fountain.');
          }
          return SP.parsePdfPages(pages);
        });
      }
      if (ext === 'fdx') return SP.parseFdx(decodeText(buf));
      if (ext === 'docx') {
        var zip = XLSX.CFB.read(new Uint8Array(buf), { type: 'array' });
        var doc = XLSX.CFB.find(zip, '/word/document.xml');
        if (!doc) throw new Error('This does not look like a Word document.');
        var styles = XLSX.CFB.find(zip, '/word/styles.xml');
        var dec = function (f) { return new TextDecoder('utf-8').decode(f.content instanceof Uint8Array ? f.content : new Uint8Array(f.content)); };
        return SP.parseDocx(dec(doc), styles ? dec(styles) : '');
      }
      return SP.parseText(decodeText(buf));
    });
  }

  function startProject(parsed, fileName, opts) {
    if (!parsed.scenes.length) {
      throw new Error('No scene headings found. Scene headings must start with INT. or EXT. (for example “INT. KITCHEN - DAY”).');
    }
    opts = opts || {};
    if (project && !project.sample && !opts.confirmed) {
      ask('Replace the current project “' + project.title + '” with this script? Download the project file first if you want to keep it.', 'Replace', function () {
        startProject(parsed, fileName, Object.assign({}, opts, { confirmed: true }));
      });
      return;
    }
    project = newProject(parsed, fileName);
    if (opts.sample) project.sample = true;
    ui.view = 'breakdown';
    ui.scene = project.scenes[0].id;
    ui.openAcc = {};
    commit();
    var cast = elementsOf('cast').length;
    var other = Object.keys(project.elements).length - cast;
    toast(project.scenes.length + ' scenes, ' + cast + ' cast and ' + other + ' other elements found. Go through each scene to check the breakdown.');
  }

  function handleScriptFile(file) {
    parseFile(file).then(function (parsed) {
      startProject(parsed, file.name);
    }).catch(function (err) {
      console.error(err);
      toast('Could not read ' + file.name + ': ' + err.message);
    });
  }

  // ---------- export ----------

  function sheetFrom(rows, widths) {
    var ws = {};
    var maxC = 0;
    rows.forEach(function (row, r) {
      maxC = Math.max(maxC, row.length);
      row.forEach(function (v, c) {
        if (v === '' || v === null || v === undefined) return;
        var addr = XLSX.utils.encode_cell({ r: r, c: c });
        if (typeof v === 'object') ws[addr] = { t: 'n', f: v.f, v: v.v, z: v.z };
        else ws[addr] = { t: typeof v === 'number' ? 'n' : 's', v: v };
      });
    });
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, rows.length - 1), c: Math.max(0, maxC - 1) } });
    if (widths) ws['!cols'] = widths.map(function (w) { return { wch: w }; });
    return ws;
  }

  function castNumbers(scene) {
    return scene.items.map(function (i) { return project.elements[i.el]; })
      .filter(function (e) { return e && e.cat === 'cast'; })
      .map(function (e) { return e.castNo; }).sort(function (a, b) { return a - b; }).join(', ');
  }

  function exportExcel() {
    if (!project) return;
    var wb = XLSX.utils.book_new();
    var scenes = project.scenes;
    var st = project.settings;
    var bud = B.compute(project);

    // Scenes
    var rows = [['Scene', 'I/E', 'Set', 'Location', 'D/N', 'Time', 'Pages', 'Eighths', 'Cast', 'Synopsis', 'Omitted']];
    scenes.forEach(function (s) {
      rows.push([s.num, s.intExt, s.set, s.location, s.dn === 'N' ? 'Night' : 'Day', s.time, fmtE(s.eighths), s.eighths, castNumbers(s), s.synopsis, s.omitted ? 'Omitted' : '']);
    });
    XLSX.utils.book_append_sheet(wb, sheetFrom(rows, [7, 6, 30, 24, 6, 12, 7, 8, 12, 50, 8]), 'Scenes');

    // Breakdown (one row per scene, one column per category)
    var cats = E.CATEGORIES.filter(function (c) { return elementsOf(c.id).length; });
    rows = [['Scene', 'I/E', 'Set', 'D/N', 'Pages'].concat(cats.map(function (c) { return c.label; }))];
    scenes.forEach(function (s) {
      if (s.omitted) return;
      rows.push([s.num, s.intExt, s.set, s.dn === 'N' ? 'N' : 'D', fmtE(s.eighths)].concat(cats.map(function (c) {
        return s.items.filter(function (i) { return project.elements[i.el] && project.elements[i.el].cat === c.id; }).map(function (i) {
          var e = project.elements[i.el];
          if (c.id === 'cast') return e.castNo + '. ' + e.name + (i.voiceOnly ? ' (V.O.)' : '');
          if (c.id === 'extras') return e.name + ' (' + (i.qty || 1) + ')';
          return e.name;
        }).join('; ');
      })));
    });
    XLSX.utils.book_append_sheet(wb, sheetFrom(rows, [7, 6, 28, 5, 7].concat(cats.map(function () { return 24; }))), 'Breakdown');

    // Elements
    var usage = bud.stats.usage;
    rows = [['Category', '#', 'Element', 'Scene count', 'Scenes', 'Shoot days', 'Est. cost']];
    var costByEl = {};
    bud.accounts.forEach(function (a) { a.lines.forEach(function (l) { if (l.elId) costByEl[l.elId] = l.total; }); });
    E.CATEGORIES.forEach(function (c) {
      elementsOf(c.id).sort(function (a, b) { return c.id === 'cast' ? a.castNo - b.castNo : a.name.localeCompare(b.name); }).forEach(function (e) {
        var nums = scenes.filter(function (s) { return !s.omitted && s.items.some(function (i) { return i.el === e.id; }); }).map(function (s) { return s.num; });
        rows.push([c.label, e.castNo || '', e.name, nums.length, nums.join(', '), (usage[e.id] && usage[e.id].days.length) || '', costByEl[e.id] || '']);
      });
    });
    XLSX.utils.book_append_sheet(wb, sheetFrom(rows, [18, 4, 30, 11, 40, 10, 12]), 'Elements');

    // Locations
    var locs = {};
    scenes.forEach(function (s) {
      if (s.omitted) return;
      var k = s.location || s.set;
      var L = locs[k] || (locs[k] = { sets: {}, scenes: [], eighths: 0, ie: {}, dn: {} });
      L.sets[s.set] = true; L.scenes.push(s.num); L.eighths += s.eighths; L.ie[s.intExt] = true; L.dn[s.dn === 'N' ? 'N' : 'D'] = true;
    });
    rows = [['Location', 'Sets', 'Int/Ext', 'D/N', 'Scenes', 'Scene count', 'Pages']];
    Object.keys(locs).sort().forEach(function (k) {
      var L = locs[k];
      rows.push([k, Object.keys(L.sets).join('; '), Object.keys(L.ie).join('/'), Object.keys(L.dn).join('/'), L.scenes.join(', '), L.scenes.length, fmtE(L.eighths)]);
    });
    XLSX.utils.book_append_sheet(wb, sheetFrom(rows, [28, 40, 8, 6, 30, 11, 8]), 'Locations');

    // Schedule (stripboard)
    var dates = SC.shootDates(st.startDate, project.schedule.days.length, st.daysPerWeek);
    rows = [['Day', 'Date', 'Scene', 'I/E', 'Set', 'D/N', 'Pages', 'Cast', 'Synopsis']];
    project.schedule.days.forEach(function (d, i) {
      d.entries.forEach(function (en) {
        var s = sceneById(en.s);
        if (!s) return;
        rows.push([i + 1, dates[i] || '', s.num + (en.parts ? ' (' + en.part + '/' + en.parts + ')' : ''), s.intExt, s.set, s.dn === 'N' ? 'N' : 'D', fmtE(SC.entryEighths(en, s)), castNumbers(s), s.synopsis]);
      });
      var ds = SC.dayStats(d, scenes, project.elements);
      rows.push(['End of day ' + (i + 1), '', '', '', ds.locations.join(' · '), '', fmtE(ds.eighths) + ' pages', '', '']);
      rows.push([]);
    });
    XLSX.utils.book_append_sheet(wb, sheetFrom(rows, [12, 11, 9, 6, 30, 5, 10, 12, 50]), 'Schedule');

    // Day out of Days
    var dood = bud.stats.dood;
    var hdr = ['#', 'Cast'];
    project.schedule.days.forEach(function (d, i) { hdr.push(dates[i] ? 'Day ' + (i + 1) + ' ' + dates[i].slice(5) : 'Day ' + (i + 1)); });
    rows = [hdr.concat(['Work', 'Hold', 'Drop', 'Total'])];
    dood.forEach(function (r) { rows.push([r.castNo || '', r.name].concat(r.codes, [r.work, r.hold, r.drops, r.work + r.hold])); });
    XLSX.utils.book_append_sheet(wb, sheetFrom(rows, [4, 22].concat(project.schedule.days.map(function () { return 7; }), [6, 6, 6, 6])), 'Day out of Days');

    // Budget detail with formulas, top sheet linked to it
    var detail = [['Acct', 'Description', 'Amount', 'Units', 'Unit', 'Rate', 'Total', 'Fringe']];
    var subRow = {};
    bud.accounts.forEach(function (a) {
      var lines = a.lines.filter(function (l) { return !l.off; });
      detail.push([a.code, a.name.toUpperCase()]);
      var first = detail.length + 1;
      lines.forEach(function (l) {
        var r = detail.length + 1;
        detail.push([a.code, l.desc, +l.qty || 0, +l.units || 0, l.unit, +l.rate || 0, { f: 'C' + r + '*D' + r + '*F' + r, v: l.total, z: '#,##0' }, l.fringe ? 'Y' : '']);
      });
      var last = detail.length;
      detail.push(['', 'Total ' + a.code + ' ' + a.name, '', '', '', '', { f: lines.length ? 'SUM(G' + first + ':G' + last + ')' : '0', v: a.total, z: '#,##0' }, '']);
      subRow[a.code] = detail.length;
      detail.push([]);
    });
    var top = [['Acct', 'Account', 'Total'], ['', 'Budget for ' + (project.title || '') + ' · ' + bud.stats.shootDays + ' shoot days · ' + todayIso()]];
    var secRows = [];
    B.SECTIONS.forEach(function (sec) {
      top.push(['', sec.name.toUpperCase()]);
      var first = top.length + 1;
      bud.accounts.filter(function (a) { return a.section === sec.id; }).forEach(function (a) {
        top.push([a.code, a.name, { f: "'Budget Detail'!G" + subRow[a.code], v: a.total, z: '#,##0' }]);
      });
      var last = top.length;
      var secTotal = bud.sections.filter(function (x) { return x.id === sec.id; })[0].total;
      top.push(['', 'Total ' + sec.name.toLowerCase(), { f: 'SUM(C' + first + ':C' + last + ')', v: secTotal, z: '#,##0' }]);
      secRows.push(top.length);
      top.push([]);
    });
    top.push(['', 'Subtotal', { f: secRows.map(function (r) { return 'C' + r; }).join('+'), v: bud.subtotal, z: '#,##0' }]);
    var subR = top.length;
    top.push(['', 'Fringes % (on labor lines marked Y)', st.fringePct]);
    var fpR = top.length;
    top.push(['', 'Fringes', { f: "SUMIF('Budget Detail'!H:H,\"Y\",'Budget Detail'!G:G)*C" + fpR + '/100', v: bud.fringes, z: '#,##0' }]);
    var frR = top.length;
    top.push(['', 'Contingency %', st.contingencyPct]);
    var cpR = top.length;
    top.push(['', 'Contingency', { f: '(C' + subR + '+C' + frR + ')*C' + cpR + '/100', v: bud.contingency, z: '#,##0' }]);
    var coR = top.length;
    top.push(['', 'GRAND TOTAL', { f: 'C' + subR + '+C' + frR + '+C' + coR, v: bud.grand, z: '#,##0' }]);
    XLSX.utils.book_append_sheet(wb, sheetFrom(top, [7, 44, 14]), 'Budget Top Sheet');
    XLSX.utils.book_append_sheet(wb, sheetFrom(detail, [7, 44, 9, 9, 11, 10, 13, 7]), 'Budget Detail');

    var out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    download(safeName(project.title) + ' breakdown ' + todayIso() + '.xlsx',
      new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  }

  // ---------- printing ----------

  function printSheets() {
    if (!project) return;
    var area = clear($('#print-area'));
    var active = project.scenes.filter(function (s) { return !s.omitted; });
    active.forEach(function (s, i) {
      var boxes = el('div', { class: 'print-boxes' });
      E.CATEGORIES.forEach(function (c) {
        var items = s.items.filter(function (it) { return project.elements[it.el] && project.elements[it.el].cat === c.id; });
        if (!items.length && ['cast', 'extras', 'props', 'wardrobe', 'makeup', 'vehicles', 'sfx', 'stunts', 'setdressing'].indexOf(c.id) < 0) return;
        if (c.id === 'cast') items.sort(function (a, b) { return project.elements[a.el].castNo - project.elements[b.el].castNo; });
        boxes.appendChild(el('div', { class: 'pb', style: catStyle(c.id) }, el('h3', { text: c.label }),
          items.map(function (it) {
            var e = project.elements[it.el];
            return el('div', { text: (c.id === 'cast' ? e.castNo + '. ' : '') + e.name + (c.id === 'extras' ? ' (' + (it.qty || 1) + ')' : '') + (it.voiceOnly ? ' (V.O.)' : '') });
          })));
      });
      area.appendChild(el('div', { class: 'print-sheet' },
        el('h1', { text: (project.title || 'Breakdown') + ' — Breakdown sheet' }),
        el('table', null, el('tbody', null,
          el('tr', null, el('th', { text: 'Scene' }), el('td', { text: s.num }), el('th', { text: 'Sheet' }), el('td', { text: (i + 1) + ' of ' + active.length }),
            el('th', { text: 'Pages' }), el('td', { text: fmtE(s.eighths) })),
          el('tr', null, el('th', { text: 'Int/Ext' }), el('td', { text: s.intExt }), el('th', { text: 'Day/Night' }), el('td', { text: (s.dn === 'N' ? 'Night' : 'Day') + (s.time && s.time !== (s.dn === 'N' ? 'NIGHT' : 'DAY') ? ' (' + s.time + ')' : '') }),
            el('th', { text: 'Location' }), el('td', { text: s.location })),
          el('tr', null, el('th', { text: 'Set' }), el('td', { colspan: 5, text: s.set })),
          el('tr', null, el('th', { text: 'Synopsis' }), el('td', { colspan: 5, text: s.synopsis }))
        )),
        boxes));
    });
    document.body.classList.add('print-sheets');
    window.print();
  }

  // ---------- wiring ----------

  function wire() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-click]'), function (b) {
      b.addEventListener('click', function () { $('#' + b.getAttribute('data-click')).click(); });
    });
    var closeMenu = function () { var m = $('details.menu'); if (m) m.open = false; };

    $('#btn-import').addEventListener('click', function () { $('#file-script').value = ''; $('#file-script').click(); });
    $('#file-script').addEventListener('change', function (e) { if (e.target.files[0]) handleScriptFile(e.target.files[0]); });
    $('#btn-export').addEventListener('click', exportExcel);
    $('#btn-paste').addEventListener('click', function () { closeMenu(); $('#paste-text').value = ''; $('#dlg-paste').showModal(); });
    $('#dlg-paste').addEventListener('close', function () {
      if ($('#dlg-paste').returnValue !== 'ok') return;
      try { startProject(SP.parseText($('#paste-text').value), 'Pasted script'); } catch (err) { toast(err.message); }
    });
    $('#btn-sample').addEventListener('click', function () {
      closeMenu();
      try { startProject(SP.parseText(SAMPLE_SCRIPT), 'Night Shift (sample)', { sample: true }); } catch (err) { toast(err.message); }
    });
    $('#btn-print-sheets').addEventListener('click', function () { closeMenu(); printSheets(); });
    $('#btn-print-view').addEventListener('click', function () {
      closeMenu();
      if (ui.view === 'budget') B.ACCOUNTS.forEach(function (a) { ui.openAcc[a.code] = true; });
      render();
      window.print();
    });
    window.addEventListener('afterprint', function () { document.body.classList.remove('print-sheets'); });
    $('#btn-save').addEventListener('click', function () {
      closeMenu();
      if (!project) { toast('Nothing to save yet.'); return; }
      download(safeName(project.title) + ' project ' + todayIso() + '.json', new Blob([JSON.stringify(project, null, 1)], { type: 'application/json' }));
    });
    $('#btn-open').addEventListener('click', function () { closeMenu(); $('#file-project').value = ''; $('#file-project').click(); });
    $('#file-project').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (!f) return;
      readFile(f).then(function (buf) {
        var p = JSON.parse(decodeText(buf));
        if (!p || !Array.isArray(p.scenes) || !p.elements) throw new Error('not a breakdown project file');
        var open = function () {
          project = normalizeProject(p);
          delete project.sample;
          ui.scene = null;
          commit();
          toast('Opened ' + (project.title || f.name) + '.');
        };
        if (project && !project.sample) ask('Replace the current project with “' + (p.title || f.name) + '”?', 'Replace', open);
        else open();
      }).catch(function (err) { toast('Could not open ' + f.name + ': ' + err.message); });
    });
    $('#btn-clear').addEventListener('click', function () {
      closeMenu();
      if (!project) return;
      ask('Close “' + project.title + '”? It is removed from this browser. Download the project file first if you want to keep it.', 'Close project', function () {
        project = null;
        commit();
      });
    });
    $('#project-title').addEventListener('change', function (e) { if (project) { project.title = e.target.value.trim(); save(); } });

    $('#tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-view]');
      if (!b) return;
      ui.view = b.getAttribute('data-view');
      render();
    });

    // breakdown
    $('#scene-search').addEventListener('input', function (e) { ui.search = e.target.value; renderBreakdown(); });
    $('#scene-list').addEventListener('click', function (e) {
      var row = e.target.closest('.scene-row');
      if (!row) return;
      ui.scene = row.getAttribute('data-id');
      renderBreakdown();
    });
    document.addEventListener('mouseup', function (e) {
      if ($('#tagger').contains(e.target)) return;
      setTimeout(showTagger, 0);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') $('#tagger').hidden = true;
      if (ui.view !== 'breakdown' || !project || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
      var idx = project.scenes.indexOf(sceneById(ui.scene));
      if ((e.key === 'ArrowDown' || e.key === 'j') && idx < project.scenes.length - 1) { ui.scene = project.scenes[idx + 1].id; renderBreakdown(); e.preventDefault(); }
      if ((e.key === 'ArrowUp' || e.key === 'k') && idx > 0) { ui.scene = project.scenes[idx - 1].id; renderBreakdown(); e.preventDefault(); }
    });

    // elements
    $('#el-filter-cat').addEventListener('change', function (e) { ui.elCat = e.target.value; renderElements(); });
    $('#el-search').addEventListener('input', function (e) { ui.elSearch = e.target.value; renderElements(); });

    // schedule
    $('#set-ppd').addEventListener('change', function (e) {
      var v = SP.parseEighths(e.target.value);
      if (isNaN(v) || v <= 0) { toast('Write pages per day like 4 or 4 4/8.'); e.target.value = fmtE(project.settings.pagesPerDay); return; }
      project.settings.pagesPerDay = v;
      commit();
    });
    $('#set-maxloc').addEventListener('change', function (e) { project.settings.maxLocations = Math.max(1, parseInt(e.target.value, 10) || 1); commit(); });
    $('#set-dpw').addEventListener('change', function (e) { project.settings.daysPerWeek = parseInt(e.target.value, 10) || 5; commit(); });
    $('#set-start').addEventListener('change', function (e) { project.settings.startDate = e.target.value; commit(); });
    $('#btn-autoschedule').addEventListener('click', function () {
      var go = function () {
        project.schedule = SC.autoSchedule(project.scenes, project.settings);
        project.schedule.days.forEach(function (d) { d.id = 'd' + (project.nextId++); });
        commit();
        toast(project.schedule.days.length + ' shoot days.');
      };
      if (project.schedule.days.length) ask('Replace the current schedule with a new automatic one? Changes you made to the order are lost.', 'Replace schedule', go);
      else go();
    });
    $('#btn-addday').addEventListener('click', function () {
      project.schedule.days.push({ id: newId('d'), entries: [] });
      commit();
    });
    setupDragAndDrop();
  }

  function ask(message, yesLabel, onYes) {
    var dlg = $('#dlg-confirm');
    $('#confirm-text').textContent = message;
    $('#confirm-yes').textContent = yesLabel || 'OK';
    dlg.returnValue = '';
    dlg.onclose = function () { if (dlg.returnValue === 'ok') onYes(); };
    dlg.showModal();
  }

  wire();
  if (inArtifact()) {
    // Printing is not available inside an artifact; Excel export covers it.
    $('#btn-print-sheets').hidden = true;
    $('#btn-print-view').hidden = true;
  }
  if (!project) {
    // Open on the sample so the tool shows what it does; importing replaces it without asking.
    try {
      project = newProject(SP.parseText(SAMPLE_SCRIPT), 'Night Shift (sample)');
      project.sample = true;
      ui.scene = project.scenes[0].id;
      save();
    } catch (e) { project = null; }
  }
  render();
})();

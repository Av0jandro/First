/*
 * Screenplay parsing: turns a script (Fountain / plain text, Final Draft .fdx,
 * Word .docx paragraphs or PDF text positions) into scenes.
 *
 * Every format is first turned into "tokens" ({ type, text, ... }) where type
 * is heading | action | character | paren | dialogue | transition, then
 * buildScenes() groups them into scenes and measures each scene's length in
 * eighths of a page.
 *
 * Pure functions only (no DOM), so they can be unit tested with Node.
 */
(function (root) {
  'use strict';

  var LINES_PER_PAGE = 55;

  // ---------- small helpers ----------

  function isUpper(s) {
    return s === s.toUpperCase() && s !== s.toLowerCase();
  }

  function collapse(s) {
    return String(s).replace(/\s+/g, ' ').trim();
  }

  // ---------- eighths ----------

  function formatEighths(e) {
    e = Math.max(0, Math.round(e || 0));
    var whole = Math.floor(e / 8), rest = e % 8;
    if (!rest) return String(whole);
    return (whole ? whole + ' ' : '') + rest + '/8';
  }

  /** "1 3/8" -> 11, "3/8" -> 3, "2" -> 16, "1.5" -> 12. Returns NaN when unreadable. */
  function parseEighths(s) {
    s = collapse(s);
    if (!s) return NaN;
    var m = s.match(/^(?:(\d+)\s+)?(\d+)\s*\/\s*8$/);
    if (m) return (m[1] ? +m[1] * 8 : 0) + +m[2];
    if (/^\d+(?:[.,]\d+)?$/.test(s)) return Math.round(parseFloat(s.replace(',', '.')) * 8);
    return NaN;
  }

  // ---------- scene headings ----------

  var HEADING_RE = /^(?:INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\s*\/\s*E|INT|EXT|EST|ИНТ|ЕКСТ|ЕНТ|EKST|ENT)(?:[.\s:\-–—]|$)/i;

  var NIGHT = ['NIGHT', 'EVENING', 'MIDNIGHT', 'LATE NIGHT', 'NOC', 'NOĆ', 'НОЋ', 'NOCHE', 'NUIT', 'NACHT', 'VECE', 'VEČE', 'ВЕЧЕ'];
  var DAY = ['DAY', 'MORNING', 'AFTERNOON', 'NOON', 'DAWN', 'DUSK', 'SUNSET', 'SUNRISE', 'MAGIC HOUR', 'TWILIGHT',
    'DAN', 'ДАН', 'JUTRO', 'ЈУТРО', 'DÍA', 'DIA', 'JOUR', 'TAG'];
  var RELATIVE = ['CONTINUOUS', 'LATER', 'MOMENTS LATER', 'SAME', 'SAME TIME', 'CONT', 'CONTD', "CONT'D", 'SIMULTANEOUS'];

  function timeClass(time) {
    var t = collapse(time).toUpperCase().replace(/[()]/g, '');
    if (!t) return '';
    var hit = function (list) {
      return list.some(function (w) { return t === w || t.indexOf(w + ' ') === 0 || t.indexOf(' ' + w) >= 0; });
    };
    if (hit(NIGHT)) return 'N';
    if (hit(DAY)) return 'D';
    return '';
  }

  function isTimeWord(s) {
    var t = collapse(s).toUpperCase().replace(/[()]/g, '');
    return !!timeClass(t) || RELATIVE.some(function (w) { return t === w || t.indexOf(w) === 0; });
  }

  function isHeading(text) {
    return HEADING_RE.test(collapse(text).replace(/^\d+[A-Z]?\.?\s+/i, ''));
  }

  /**
   * Split "12 INT. JOHN'S HOUSE - KITCHEN - NIGHT 12" into its parts.
   * set = everything between INT/EXT and the time ("JOHN'S HOUSE - KITCHEN"),
   * location = the first part of the set ("JOHN'S HOUSE").
   */
  function parseHeading(text) {
    var s = collapse(text);
    var num = '';
    var m = s.match(/\s*#([^#]+)#\s*$/); // Fountain scene number
    if (m) { num = m[1].trim(); s = s.slice(0, m.index).trim(); }
    m = s.match(/^(\d+[A-Z]{0,2})\.?\s+(.*)$/i);
    if (m && HEADING_RE.test(m[2])) {
      num = num || m[1].toUpperCase();
      s = m[2];
      var tail = s.match(/\s+(\d+[A-Z]{0,2})\.?$/i);
      if (tail && tail[1].toUpperCase() === num) s = s.slice(0, tail.index);
    }
    s = s.replace(/^\.(?=[^.])/, ''); // Fountain forced heading
    var ie = '';
    m = s.match(/^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\s*\/\s*E\.?|INT\.?|EXT\.?|EST\.?|ИНТ\.?|ЕКСТ\.?|ЕНТ\.?|EKST\.?|ENT\.?)\s*[:\-–—]?\s*/i);
    if (m) {
      var k = m[1].toUpperCase().replace(/[.\s]/g, '');
      if (/\//.test(k)) ie = 'I/E';
      else if (/^(INT|ИНТ|ENT|ЕНТ)/.test(k)) ie = 'INT';
      else ie = 'EXT';
      s = s.slice(m[0].length);
    }
    var parts = s.split(/\s+[-–—]+\s+|\s*[-–—]{2,}\s*|\s+[-–—](?=[A-Z])|(?<=[A-Za-z.)])[-–—]\s+/).map(collapse).filter(Boolean);
    var time = '';
    if (parts.length > 1 && isTimeWord(parts[parts.length - 1])) time = parts.pop();
    else if (parts.length === 1) {
      // "INT. KITCHEN DAY" without a dash
      var t = parts[0].match(/^(.*?)\s*[,(]?\s*(DAY|NIGHT|MORNING|EVENING|DAWN|DUSK|CONTINUOUS|LATER)\)?$/i);
      if (t && t[1]) { parts[0] = t[1]; time = t[2]; }
    }
    var set = parts.join(' - ').replace(/[\s.,:]+$/, '');
    return {
      num: num,
      intExt: ie,
      set: set.toUpperCase(),
      location: (parts[0] || '').replace(/[\s.,:]+$/, '').toUpperCase(),
      time: time.toUpperCase().replace(/[()]/g, ''),
      dn: timeClass(time)
    };
  }

  // ---------- character cues ----------

  var NOT_CHARACTERS = /^(FADE (IN|OUT)|CUT TO|DISSOLVE|SMASH CUT|MATCH CUT|THE END|END|CONTINUED|MORE|INTERCUT|BACK TO|FLASHBACK|END FLASHBACK|MONTAGE|END MONTAGE|SERIES OF SHOTS|TITLE|SUPER|INSERT|CLOSE ON|ANGLE ON|POV|BLACK|BLACK SCREEN|LATER|TITLE CARD|CREDITS)\b/;

  /** "JOHN (V.O.)" -> "JOHN", "MARY (CONT'D)" -> "MARY", "JOHN'S VOICE" -> "JOHN". */
  function cleanCharacter(text) {
    return collapse(String(text)
      .replace(/^@/, '')
      .replace(/\^$/, '')
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/\s*\[[^\]]*\]/g, '')
      .replace(/\s+CONT['’]?D\.?$/i, '')
      .replace(/['’]S VOICE$/i, '')
      .replace(/[:.]$/, ''))
      .toUpperCase();
  }

  function looksLikeCue(line) {
    var t = collapse(line);
    if (!t || t.length > 50) return false;
    if (t[0] === '@') return true;
    var base = collapse(t.replace(/\^$/, '').replace(/\s*\([^)]*\)\s*/g, ' '));
    if (!base || base.length > 38 || !isUpper(base)) return false;
    if (/[!?:]$/.test(base) || /^[\d\W]+$/.test(base)) return false;
    if (isHeading(base) || NOT_CHARACTERS.test(base)) return false;
    if (base.split(' ').length > 5) return false;
    return true;
  }

  function isTransition(t) {
    t = collapse(t);
    if (t[0] === '>' && t[t.length - 1] !== '<') return true;
    return isUpper(t) && (/\bTO:$/.test(t) || /^(FADE (OUT|TO BLACK)|CUT TO BLACK|FADE IN)[.:]?$/.test(t));
  }

  // Lines that are page furniture, not story.
  function isFurniture(t) {
    t = collapse(t);
    return /^\(?(MORE|CONTINUED|CONT['’]?D)\)?:?$/i.test(t) ||
      /^\d+[A-Z]?\s+CONTINUED:?(\s*\(\d+\))?\s*\d*[A-Z]?$/i.test(t) ||
      /^CONTINUED:?(\s*\(\d+\))?$/i.test(t) ||
      /^\d{1,3}\.?$/.test(t) ||
      /^page \d+( of \d+)?$/i.test(t);
  }

  // ---------- Fountain / plain text ----------

  function stripFountainMarkup(text) {
    return text
      .replace(/\r\n?/g, '\n')
      .replace(/\/\*[\s\S]*?\*\//g, '') // boneyard
      .replace(/\[\[[\s\S]*?\]\]/g, ''); // notes
  }

  function parseTitlePage(lines) {
    var info = {}, i = 0, key = null;
    if (!lines.length || !/^[A-Za-z][A-Za-z ]{0,30}:/.test(lines[0])) return { info: info, next: 0 };
    for (; i < lines.length; i++) {
      var l = lines[i];
      if (!l.trim()) break;
      var m = l.match(/^([A-Za-z][A-Za-z ]{0,30}):\s*(.*)$/);
      if (m) { key = m[1].toLowerCase(); info[key] = m[2].trim(); }
      else if (key) info[key] = (info[key] ? info[key] + ' ' : '') + l.trim();
    }
    return { info: info, next: i };
  }

  /** Tokens from Fountain or plain-text screenplay. */
  function fountainTokens(text) {
    var all = stripFountainMarkup(String(text)).split('\n');
    var tp = parseTitlePage(all);
    var lines = all.slice(tp.next).map(function (l) { return l.replace(/\t/g, '    ').replace(/\s+$/, ''); });
    var tokens = [];
    var blank = function (i) { return i < 0 || i >= lines.length || !lines[i].trim(); };

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i], t = raw.trim();
      if (!t || isFurniture(t)) continue;
      if (/^(#|=(?!=)|===+$)/.test(t)) continue; // sections, synopses, page breaks
      if (/^(\*\*|__)?(FADE IN|FADE IN:)(\*\*|__)?:?$/i.test(t)) continue;
      var clean = t.replace(/[*_]/g, '');

      if ((t[0] === '.' && t[1] !== '.' && blank(i - 1)) || (isHeading(clean) && blank(i - 1))) {
        tokens.push({ type: 'heading', text: clean });
        continue;
      }
      if (isTransition(t) && blank(i - 1)) {
        tokens.push({ type: 'transition', text: clean.replace(/^>\s*/, '') });
        continue;
      }
      if (blank(i - 1) && !blank(i + 1) && looksLikeCue(clean)) {
        tokens.push({ type: 'character', text: clean.replace(/^@/, '') });
        for (i = i + 1; i < lines.length && lines[i].trim(); i++) {
          var d = lines[i].trim().replace(/[*_]/g, '');
          if (isFurniture(d)) continue;
          if (d[0] === '(') {
            tokens.push({ type: 'paren', text: d });
          } else {
            var prev = tokens[tokens.length - 1];
            if (prev.type === 'dialogue') prev.text += ' ' + d;
            else tokens.push({ type: 'dialogue', text: d });
          }
        }
        i--;
        continue;
      }
      var a = clean.replace(/^!/, '').replace(/^>\s*|\s*<$/g, '');
      var last = tokens[tokens.length - 1];
      if (last && last.type === 'action' && !blank(i - 1)) last.text += '\n' + a;
      else tokens.push({ type: 'action', text: a });
    }
    return { tokens: tokens, title: tp.info.title || '' };
  }

  // ---------- Final Draft (.fdx) ----------

  function decodeXml(s) {
    return String(s)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); })
      .replace(/&#x([0-9a-f]+);/gi, function (m, n) { return String.fromCharCode(parseInt(n, 16)); })
      .replace(/&amp;/g, '&');
  }

  var FDX_TYPES = {
    'scene heading': 'heading', action: 'action', general: 'action', shot: 'action',
    character: 'character', dialogue: 'dialogue', parenthetical: 'paren', transition: 'transition'
  };

  function fdxTokens(xml) {
    var content = (String(xml).match(/<Content[^>]*>([\s\S]*?)<\/Content>/) || [])[1] || String(xml);
    var tokens = [];
    var re = /<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/g, m;
    while ((m = re.exec(content))) {
      var attrs = m[1], body = m[2];
      var type = ((attrs.match(/\bType="([^"]*)"/) || [])[1] || 'Action').toLowerCase();
      var text = '', tm, tre = /<Text\b[^>]*>([\s\S]*?)<\/Text>|<Text\b[^>]*\/>/g;
      while ((tm = tre.exec(body))) text += tm[1] ? decodeXml(tm[1]) : '';
      text = text.replace(/\r/g, '').trim();
      if (!text) continue;
      var tok = { type: FDX_TYPES[type] || 'action', text: text };
      if (tok.type === 'heading') {
        var num = (attrs.match(/\bNumber="([^"]*)"/) || [])[1];
        if (num) tok.num = decodeXml(num);
        var len = (body.match(/<SceneProperties\b[^>]*\bLength="([^"]*)"/) || [])[1];
        if (len) tok.eighths = parseEighths(len);
        var syn = (body.match(/<Summary>[\s\S]*?<Text[^>]*>([\s\S]*?)<\/Text>/) || [])[1];
        if (syn) tok.synopsis = collapse(decodeXml(syn));
      }
      tokens.push(tok);
    }
    var title = (String(xml).match(/<TitlePage>[\s\S]*?<Text[^>]*>([^<]+)<\/Text>/) || [])[1];
    return { tokens: tokens, title: title ? collapse(decodeXml(title)) : '' };
  }

  // ---------- positioned lines (PDF, Word) ----------

  /**
   * Group PDF text items into lines.
   * pages: [{ height, items: [{ str, x, y, w }] }] (pdf.js coordinates, y up).
   * Returns [{ text, x, y, page, num }] in reading order; scene numbers printed
   * in the margins are removed from the text and kept in `num`.
   */
  function pdfLines(pages) {
    var out = [];
    pages.forEach(function (pg, pi) {
      var items = pg.items.filter(function (it) { return it.str && it.str.trim(); })
        .slice().sort(function (a, b) { return b.y - a.y || a.x - b.x; });
      var groups = [];
      items.forEach(function (it) {
        var g = groups.length ? groups[groups.length - 1] : null;
        if (g && Math.abs(g.y - it.y) <= 2.5) g.items.push(it);
        else groups.push({ y: it.y, items: [it] });
      });
      groups.forEach(function (g) {
        var its = g.items.sort(function (a, b) { return a.x - b.x; });
        // Split into chunks separated by wide gaps (scene numbers sit far from the text).
        var chunks = [], cur = null;
        its.forEach(function (it) {
          var w = it.w || it.str.length * 6;
          if (cur && it.x - cur.x1 < 30) {
            cur.text += (it.x - cur.x1 > 1 && !/\s$/.test(cur.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
            cur.x1 = Math.max(cur.x1, it.x + w);
          } else {
            cur = { text: it.str, x0: it.x, x1: it.x + w };
            chunks.push(cur);
          }
        });
        chunks.forEach(function (c) { c.text = collapse(c.text); });
        var num = '';
        var isNum = function (c) { return c && /^\d{1,4}[A-Z]{0,2}\.?$/.test(c.text); };
        if (chunks.length > 1 && isNum(chunks[0])) { num = chunks[0].text.replace(/\.$/, ''); chunks.shift(); }
        if (chunks.length > 1 && isNum(chunks[chunks.length - 1])) {
          num = num || chunks[chunks.length - 1].text.replace(/\.$/, '');
          chunks.pop();
        }
        var text = collapse(chunks.map(function (c) { return c.text; }).join('   '));
        if (!text) return;
        out.push({ text: text, x: chunks[0].x0, y: g.y, page: pi, num: num, pageHeight: pg.height || 792 });
      });
    });
    return out;
  }

  function mode(values) {
    var count = {}, best = null;
    values.forEach(function (v) {
      count[v] = (count[v] || 0) + 1;
      if (best === null || count[v] > count[best]) best = v;
    });
    return best === null ? null : +best;
  }

  /**
   * Classify positioned lines by indentation (screenplay layout: action at the
   * left margin, dialogue ~1", parentheticals ~1.5", character cues ~2" in).
   * lines: [{ text, x, y?, page?, num? }], x in points.
   */
  function positionedTokens(lines) {
    lines = lines.filter(function (l) { return !isFurniture(l.text); });
    if (!lines.length) return { tokens: [] };
    var xs = lines.map(function (l) { return Math.round(l.x / 6) * 6; });
    var counts = {};
    xs.forEach(function (x) { counts[x] = (counts[x] || 0) + 1; });
    var common = Object.keys(counts).map(Number).filter(function (x) { return counts[x] >= Math.max(2, lines.length * 0.04); });
    var left = common.length ? Math.min.apply(null, common) : Math.min.apply(null, xs);
    // Most common line spacing, for spotting blank lines.
    var gaps = [];
    for (var i = 1; i < lines.length; i++) {
      if (lines[i].page === lines[i - 1].page && lines[i].y !== undefined) gaps.push(Math.round(lines[i - 1].y - lines[i].y));
    }
    var lh = mode(gaps.filter(function (g) { return g > 4 && g < 30; })) || 12;

    var tokens = [];
    var prev = null;
    lines.forEach(function (l) {
      var dx = (l.x - left) / 72; // inches from the left margin
      var t = l.text;
      var gapBefore = !prev || prev.page !== l.page || l.y === undefined || (prev.y - l.y) > lh * 1.5;
      var last = tokens[tokens.length - 1];
      var type;
      if (dx < 0.45) type = isHeading(t) ? 'heading' : (isTransition(t) ? 'transition' : 'action');
      else if (dx > 3.2 && isUpper(t)) type = 'transition';
      else if (dx >= 1.6 && looksLikeCue(t)) type = 'character';
      else if (t[0] === '(' && dx >= 0.8 || (last && last.type === 'paren' && !/\)$/.test(last.text) && !gapBefore)) type = 'paren';
      else if (dx >= 0.6) type = 'dialogue';
      else type = 'action';
      if (type === 'dialogue' && last && !(last.type === 'character' || last.type === 'paren' || last.type === 'dialogue')) type = 'action';

      var pos = { page: l.page, y: l.y, pageHeight: l.pageHeight };
      if (last && !gapBefore && last.type === type && (type === 'action' || type === 'dialogue' || type === 'paren')) {
        last.text += (type === 'action' ? '\n' : ' ') + t;
        last.end = pos;
      } else {
        var tok = { type: type, text: t, start: pos, end: pos };
        if (type === 'heading' && l.num) tok.num = l.num;
        tokens.push(tok);
      }
      prev = l;
    });
    tokens.lineHeight = lh;
    return { tokens: tokens };
  }

  /**
   * Word (.docx) document.xml -> paragraphs [{ text, style, indent }].
   * indent is in points (twips / 20).
   */
  function docxParagraphs(xml, stylesXml) {
    var styleNames = {};
    if (stylesXml) {
      var sre = /<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g, sm;
      while ((sm = sre.exec(stylesXml))) {
        var nm = (sm[2].match(/<w:name w:val="([^"]+)"/) || [])[1];
        var ind = (sm[2].match(/<w:ind\b[^>]*w:(?:left|start)="(-?\d+)"/) || [])[1];
        styleNames[sm[1]] = { name: nm || sm[1], indent: ind ? +ind / 20 : null };
      }
    }
    var out = [], re = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>|<w:p\b[^>]*\/>/g, m;
    while ((m = re.exec(xml))) {
      var body = m[1] || '';
      var text = '';
      var tre = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g, tm;
      while ((tm = tre.exec(body))) text += tm[1] !== undefined ? decodeXml(tm[1]) : (tm[0] === '<w:br/>' ? '\n' : ' ');
      var styleId = (body.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || '';
      var st = styleNames[styleId] || { name: styleId, indent: null };
      var ind = (body.match(/<w:pPr>[\s\S]*?<w:ind\b[^>]*w:(?:left|start)="(-?\d+)"/) || [])[1];
      out.push({ text: text, style: st.name, indent: ind !== undefined ? +ind / 20 : st.indent });
    }
    return out;
  }

  var STYLE_TYPES = [
    [/scene ?heading|slug/i, 'heading'], [/character/i, 'character'], [/parenthetical/i, 'paren'],
    [/dialog/i, 'dialogue'], [/transition/i, 'transition'], [/action|general|description|shot/i, 'action']
  ];

  function docxTokens(paragraphs) {
    var styled = paragraphs.filter(function (p) {
      return STYLE_TYPES.some(function (s) { return s[0].test(p.style || ''); });
    });
    if (styled.length > paragraphs.filter(function (p) { return p.text.trim(); }).length * 0.5) {
      var tokens = [];
      paragraphs.forEach(function (p) {
        var t = p.text.trim();
        if (!t || isFurniture(t)) return;
        var hit = STYLE_TYPES.filter(function (s) { return s[0].test(p.style || ''); })[0];
        var type = hit ? hit[1] : (isHeading(t) ? 'heading' : 'action');
        tokens.push({ type: type, text: t });
      });
      return { tokens: tokens };
    }
    var indented = paragraphs.filter(function (p) { return p.indent; }).length;
    if (indented > paragraphs.length * 0.2) {
      var lines = [];
      paragraphs.forEach(function (p, i) {
        if (!p.text.trim()) return;
        // Blank paragraphs become gaps so positionedTokens can see paragraph breaks.
        var y = -i * 12;
        p.text.split('\n').forEach(function (part, j) {
          if (part.trim()) lines.push({ text: collapse(part), x: (p.indent || 0) + 108, y: y - j * 12, page: 0 });
        });
      });
      // Every paragraph is its own block: use a big spacing so lines never merge across paragraphs
      return positionedTokens(lines.map(function (l, k) { return Object.assign({}, l, { y: -k * 30 }); }));
    }
    return fountainTokens(paragraphs.map(function (p) { return p.text; }).join('\n'));
  }

  // ---------- measuring ----------

  function wrapCount(text, width) {
    return String(text).split('\n').reduce(function (n, line) {
      var words = line.split(/\s+/).filter(Boolean), lines = 1, len = 0;
      words.forEach(function (w) {
        if (len && len + 1 + w.length > width) { lines++; len = w.length; }
        else len += (len ? 1 : 0) + w.length;
      });
      return n + lines;
    }, 0);
  }

  /** Estimated printed lines a token takes in standard screenplay format (incl. blank line before). */
  function tokenLines(tok) {
    switch (tok.type) {
      case 'heading': return 2 + (wrapCount(tok.text, 58) - 1);
      case 'action': return 1 + wrapCount(tok.text, 60);
      case 'character': return 2;
      case 'paren': return wrapCount(tok.text, 25);
      case 'dialogue': return wrapCount(tok.text, 35);
      case 'transition': return 2;
      default: return 1;
    }
  }

  // ---------- scenes ----------

  /**
   * Group tokens into scenes.
   * Returns { title, scenes: [{ num, heading, intExt, set, location, time, dn, eighths,
   *   synopsis, body: [{ t, x }], characters: [NAME] }] }
   */
  function buildScenes(tokens, opts) {
    opts = opts || {};
    var scenes = [], cur = null;
    var hasPositions = tokens.some(function (t) { return t.start; });

    tokens.forEach(function (tok) {
      if (tok.type === 'heading') {
        var h = parseHeading(tok.text);
        cur = {
          num: tok.num || h.num || '',
          heading: collapse(tok.text.replace(/\s*#[^#]+#\s*$/, '')).replace(/^\.(?=[^.])/, ''),
          intExt: h.intExt, set: h.set, location: h.location, time: h.time, dn: h.dn,
          eighths: tok.eighths || 0, fixedLength: !!tok.eighths, synopsis: tok.synopsis || '',
          body: [], lines: tokenLines(tok), start: tok.start, end: tok.end
        };
        cur.heading = cur.heading.replace(/^\d+[A-Z]{0,2}\.?\s+(?=\S)/i, function (m) {
          return isHeading(cur.heading.slice(m.length)) ? '' : m;
        }).replace(/\s+\d+[A-Z]{0,2}\.?$/i, function (m) {
          return m.trim().replace(/\.$/, '') === cur.num ? '' : m;
        });
        scenes.push(cur);
        return;
      }
      if (!cur) return; // title page, FADE IN, etc.
      cur.body.push({ t: tok.type, x: tok.text });
      cur.lines += tokenLines(tok);
      if (tok.end) cur.end = tok.end;
    });

    // Scene lengths
    if (hasPositions) measureByPosition(scenes, tokens.lineHeight || 12);
    scenes.forEach(function (s) {
      if (!s.fixedLength && !s.eighths) s.eighths = Math.max(1, Math.round(s.lines / LINES_PER_PAGE * 8));
      if (!s.eighths) s.eighths = 1;
    });

    // Numbering, characters, time inheritance, synopsis
    var prevDn = 'D';
    scenes.forEach(function (s, i) {
      if (!s.num) s.num = String(i + 1);
      if (!s.dn) s.dn = prevDn;
      prevDn = s.dn;
      var seen = {}, onScreen = {};
      s.characters = [];
      s.body.forEach(function (b) {
        if (b.t !== 'character') return;
        var vo = /\((V\.?\s?O|VOICE|PHONE|RADIO|FILTERED|PRE-?LAP)[^)]*\)/i.test(b.x);
        cleanCharacter(b.x).split(/\s+(?:AND|&)\s+|\s*\/\s*/).forEach(function (n) {
          n = collapse(n);
          if (!n) return;
          if (!vo) onScreen[n] = true;
          if (!seen[n]) { seen[n] = true; s.characters.push(n); }
        });
      });
      // Characters only heard as a voice-over are not on set that day.
      s.voiceOnly = s.characters.filter(function (n) { return !onScreen[n]; });
      if (!s.synopsis) {
        var firstAction = s.body.filter(function (b) { return b.t === 'action'; })[0];
        if (firstAction) {
          var sent = collapse(firstAction.x).match(/^.*?[.!?](?=\s|$)/);
          s.synopsis = (sent ? sent[0] : collapse(firstAction.x)).slice(0, 120);
        }
      }
      delete s.lines; delete s.start; delete s.end; delete s.fixedLength;
    });
    return { title: opts.title || '', scenes: scenes };
  }

  function measureByPosition(scenes, lh) {
    // Find the printed body area so page margins don't count as script length.
    var byPage = {};
    scenes.forEach(function (s) {
      [s.start, s.end].forEach(function (p) {
        if (!p) return;
        var b = byPage[p.page] || (byPage[p.page] = { top: -Infinity, bottom: Infinity, h: p.pageHeight });
        b.top = Math.max(b.top, p.y); b.bottom = Math.min(b.bottom, p.y);
      });
    });
    var tops = [], bottoms = [], h = 792;
    Object.keys(byPage).forEach(function (k) { tops.push(byPage[k].top); bottoms.push(byPage[k].bottom); h = byPage[k].h || h; });
    tops.sort(function (a, b) { return a - b; });
    bottoms.sort(function (a, b) { return a - b; });
    var top = tops.length ? tops[Math.floor(tops.length * 0.75)] : h - 72;
    var bottom = bottoms.length ? bottoms[Math.floor(bottoms.length * 0.25)] : 72;
    var body = Math.max(top - bottom + lh, h * 0.5);
    var pos = function (p) { return p.page + Math.min(1, Math.max(0, (top - p.y) / body)); };
    scenes.forEach(function (s, i) {
      if (!s.start || s.fixedLength) return;
      var next = scenes[i + 1];
      var end = next && next.start ? pos(next.start) : pos(s.end || s.start) + (lh * 2) / body;
      s.eighths = Math.max(1, Math.round((end - pos(s.start)) * 8));
    });
  }

  // ---------- entry points ----------

  function parseText(text) {
    var r = fountainTokens(text);
    return buildScenes(r.tokens, { title: r.title });
  }

  function parseFdx(xml) {
    var r = fdxTokens(xml);
    return buildScenes(r.tokens, { title: r.title });
  }

  function parsePdfPages(pages) {
    var r = positionedTokens(pdfLines(pages));
    return buildScenes(r.tokens, {});
  }

  function parseDocx(documentXml, stylesXml) {
    var r = docxTokens(docxParagraphs(documentXml, stylesXml));
    return buildScenes(r.tokens, {});
  }

  var api = {
    formatEighths: formatEighths,
    parseEighths: parseEighths,
    parseHeading: parseHeading,
    isHeading: isHeading,
    timeClass: timeClass,
    cleanCharacter: cleanCharacter,
    looksLikeCue: looksLikeCue,
    fountainTokens: fountainTokens,
    fdxTokens: fdxTokens,
    pdfLines: pdfLines,
    positionedTokens: positionedTokens,
    docxParagraphs: docxParagraphs,
    buildScenes: buildScenes,
    parseText: parseText,
    parseFdx: parseFdx,
    parsePdfPages: parsePdfPages,
    parseDocx: parseDocx,
    LINES_PER_PAGE: LINES_PER_PAGE
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ScriptParse = api;
})(this);

/*
 * Breakdown categories and automatic element detection.
 *
 * detectScene() reads a scene's action lines and returns the elements it can
 * find (cast, background, props, vehicles, stunts, effects, wardrobe, ...).
 * The result is a starting point for the breakdown, not the final word: the
 * person doing the breakdown reviews every scene.
 *
 * Pure functions only (no DOM), so they can be unit tested with Node.
 */
(function (root) {
  'use strict';

  /*
   * cost: how an element of this category is budgeted.
   *   cast       per work day from the Day out of Days (rate set per tier/actor)
   *   personDay  people x shoot days (background): qty per scene, max per day
   *   dayUsed    rate x shoot days the element is used
   *   perScene   rate x scenes it appears in (e.g. VFX shots)
   *   once       one-off allowance per element (buy / build / rent for the show)
   *   none       tracked, not costed
   */
  var CATEGORIES = [
    { id: 'cast', label: 'Cast', color: '#d93b3b', cost: 'cast', rate: 0, account: '1400' },
    { id: 'extras', label: 'Background', color: '#2e9e5b', cost: 'personDay', rate: 200, unit: 'person-day', account: '2100' },
    { id: 'stunts', label: 'Stunts', color: '#e58a1f', cost: 'dayUsed', rate: 1500, unit: 'day', account: '3000' },
    { id: 'vehicles', label: 'Picture vehicles', color: '#d6559b', cost: 'dayUsed', rate: 400, unit: 'day', account: '3100' },
    { id: 'props', label: 'Props', color: '#8b5cd6', cost: 'once', rate: 150, unit: 'allow', account: '2600' },
    { id: 'weapons', label: 'Weapons', color: '#a0522d', cost: 'once', rate: 400, unit: 'allow', account: '3300' },
    { id: 'sfx', label: 'Special effects', color: '#2f6fde', cost: 'dayUsed', rate: 1200, unit: 'day', account: '2900' },
    { id: 'vfx', label: 'Visual effects', color: '#14a3a3', cost: 'perScene', rate: 2500, unit: 'scene', account: '4300' },
    { id: 'wardrobe', label: 'Wardrobe', color: '#4d8fcc', cost: 'once', rate: 250, unit: 'allow', account: '2700' },
    { id: 'makeup', label: 'Makeup / hair', color: '#c9a400', cost: 'once', rate: 200, unit: 'allow', account: '2800' },
    { id: 'animals', label: 'Animals', color: '#cc7a52', cost: 'dayUsed', rate: 800, unit: 'day', account: '3200' },
    { id: 'music', label: 'Music', color: '#7a6a58', cost: 'once', rate: 1500, unit: 'license', account: '4100' },
    { id: 'sound', label: 'Sound', color: '#8f8f6a', cost: 'none', rate: 0, account: '4200' },
    { id: 'setdressing', label: 'Set dressing', color: '#9a6b3f', cost: 'once', rate: 300, unit: 'allow', account: '2500' },
    { id: 'greenery', label: 'Greenery', color: '#5c9a2e', cost: 'once', rate: 300, unit: 'allow', account: '2500' },
    { id: 'equipment', label: 'Special equipment', color: '#5a6b85', cost: 'dayUsed', rate: 600, unit: 'day', account: '3700' },
    { id: 'security', label: 'Security', color: '#4a4a4a', cost: 'dayUsed', rate: 350, unit: 'day', account: '3700' },
    { id: 'labor', label: 'Additional labor', color: '#6b7280', cost: 'dayUsed', rate: 300, unit: 'day', account: '3700' },
    { id: 'misc', label: 'Miscellaneous', color: '#9aa1ad', cost: 'once', rate: 100, unit: 'allow', account: '3800' },
    { id: 'notes', label: 'Notes', color: '#b0b6c0', cost: 'none', rate: 0 }
  ];

  var CAT = {};
  CATEGORIES.forEach(function (c) { CAT[c.id] = c; });

  // [category, element name, pattern (lowercase, word-bounded)]
  var DICTIONARY = [
    // vehicles
    ['vehicles', 'Police car', 'police (?:car|cruiser|van)s?|squad cars?|patrol cars?|cop cars?'],
    ['vehicles', 'Ambulance', 'ambulances?'],
    ['vehicles', 'Fire truck', 'fire ?trucks?|fire engines?'],
    ['vehicles', 'Taxi', 'taxis?|cabs?|taxicabs?'],
    ['vehicles', 'Limousine', 'limo(?:usine)?s?'],
    ['vehicles', 'Motorcycle', 'motorcycles?|motorbikes?|scooters?'],
    ['vehicles', 'Bicycle', 'bicycles?|bikes?'],
    ['vehicles', 'Helicopter', 'helicopters?|choppers?'],
    ['vehicles', 'Boat', 'boats?|yachts?|speedboats?|ferry|ferries|rowboats?'],
    ['vehicles', 'Bus', 'bus|buses'],
    ['vehicles', 'Truck', 'trucks?|pickups?|lorry|lorries|semi'],
    ['vehicles', 'Van', 'vans?|minivans?'],
    ['vehicles', 'Train', 'trains?|subway cars?|trams?'],
    ['vehicles', 'Airplane', 'airplanes?|planes?|jets?'],
    ['vehicles', 'Car', 'cars?|sedans?|suvs?|jeeps?|convertibles?|hatchbacks?'],
    // animals
    ['animals', 'Dog', 'dogs?|pupp(?:y|ies)|hounds?'],
    ['animals', 'Cat', 'cats?|kittens?'],
    ['animals', 'Horse', 'horses?|pon(?:y|ies)'],
    ['animals', 'Bird', 'birds?|pigeons?|crows?|ravens?|parrots?|seagulls?|owls?'],
    ['animals', 'Chicken', 'chickens?|hens?|roosters?'],
    ['animals', 'Snake', 'snakes?'],
    ['animals', 'Rat', 'rats?|mice'],
    ['animals', 'Cow', 'cows?|cattle'],
    ['animals', 'Goat', 'goats?|sheep'],
    ['animals', 'Pig', 'pigs?'],
    ['animals', 'Fish', 'goldfish|aquarium'],
    // weapons
    ['weapons', 'Pistol', 'pistols?|handguns?|revolvers?|guns?'],
    ['weapons', 'Rifle', 'rifles?|shotguns?|machine ?guns?|assault rifles?'],
    ['weapons', 'Knife', 'knives|knife|switchblades?|daggers?|machetes?'],
    ['weapons', 'Sword', 'swords?'],
    ['weapons', 'Axe', 'axes?|hatchets?'],
    ['weapons', 'Baseball bat', 'baseball bats?|crowbars?'],
    ['weapons', 'Grenade', 'grenades?'],
    ['weapons', 'Taser', 'tasers?|stun guns?'],
    // stunts
    ['stunts', 'Fight', 'fights?|fighting|brawls?|punch(?:es|ed)?|kicks?|kicked|tackles?|tackled|shoves?|shoved|struggles?|wrestles?|slams? (?:him|her|them) into|headbutts?'],
    ['stunts', 'Fall', 'falls? (?:through|down|from|off|over|backwards?|onto)|fell (?:through|down|from|off)|tumbles?|thrown (?:through|across|against)'],
    ['stunts', 'Jump', 'jumps? (?:from|off|over|out|across)|leaps?|dives? (?:into|off|from|through)'],
    ['stunts', 'Car crash', 'crash(?:es|ed)? into|collides?|collision|rolls over'],
    ['stunts', 'Driving stunt', 'fishtails?|skids?|swerves?|screeches|spins out|car chase|chases? after'],
    ['stunts', 'Hanging / climbing', 'dangles?|dangling|climbs? (?:the|up|down|over)|scales'],
    // special effects
    ['sfx', 'Rain', 'rain(?:s|ing)?|downpour|drizzle|storm'],
    ['sfx', 'Snow', 'snow(?:s|ing|fall)?|blizzard'],
    ['sfx', 'Fog / smoke', 'fog(?:gy)?|mist|smoke (?:fills|rises|billows|pours|curls)|plumes? of smoke|smoky|haze|smoke machine'],
    ['sfx', 'Wind', 'wind(?:y)?|gusts?'],
    ['sfx', 'Fire', 'fire|flames?|burning|blaze|ablaze|on fire'],
    ['sfx', 'Explosion', 'explo(?:des?|sions?)|blasts?|detonat(?:es|ion)'],
    ['sfx', 'Gunfire', 'gunshots?|gunfire|shoots?|shot at|fires (?:twice|again|a shot|at|wildly|into)|opens fire|muzzle flash'],
    ['sfx', 'Breakaway glass', 'shatter(?:s|ed|ing)?|smash(?:es)? through|through (?:a|the) (?:glass|window)|breaks? the window'],
    ['sfx', 'Sparks', 'sparks?'],
    ['sfx', 'Lightning', 'lightning|thunder'],
    ['sfx', 'Flickering light', 'flicker(?:s|ing)?'],
    ['sfx', 'Steam', 'steam(?:ing)?'],
    // visual effects
    ['vfx', 'Screen insert', '(?:phone|laptop|computer|tv|monitor|tablet)(?:\'s)? screen|on screen|screen reads'],
    ['vfx', 'Creature', 'monsters?|creatures?|aliens?|dragons?|ghosts?|zombies?'],
    ['vfx', 'Magic / disappearance', 'vanish(?:es)?|disappears? into thin air|materializ(?:es|ing)|teleports?|levitat(?:es|ing)|hologram'],
    ['vfx', 'Spaceship', 'spaceships?|starships?|ufos?'],
    // wardrobe
    ['wardrobe', 'Uniform', 'uniforms?'],
    ['wardrobe', 'Suit', 'suits?|tuxedos?|blazers?'],
    ['wardrobe', 'Dress', 'dress(?:es)?|gowns?|wedding dress'],
    ['wardrobe', 'Jacket', 'jackets?|coats?|raincoats?|parkas?|hoodies?'],
    ['wardrobe', 'Hat', 'hats?|caps?|helmets?|beanies?'],
    ['wardrobe', 'Mask', 'masks?|balaclavas?'],
    ['wardrobe', 'Costume', 'costumes?|robes?|pajamas|scrubs|aprons?|overalls|armou?r'],
    ['wardrobe', 'Sunglasses', 'sunglasses|glasses'],
    // makeup
    ['makeup', 'Blood / wounds', 'blood(?:y|ied)?|bleed(?:s|ing)?|wounds?|wounded|gash|cut over|cuts? (?:on|across)|stab wound|bullet wound'],
    ['makeup', 'Bruises', 'bruis(?:e|es|ed|ing)|black eye|swollen'],
    ['makeup', 'Bandages', 'bandag(?:e|es|ed)|stitches|sling|cast on'],
    ['makeup', 'Scar', 'scars?|scarred'],
    ['makeup', 'Tattoo', 'tattoos?|tattooed'],
    ['makeup', 'Wig / facial hair', 'wigs?|beard|moustache|mustache|sideburns'],
    ['makeup', 'Sweat / dirt', 'sweat(?:s|y|ing)?|grimy|filthy|covered in (?:mud|dirt|soot)|soaked'],
    ['makeup', 'Aging / prosthetics', 'aged|wrinkled|prosthetic|corpse|dead body|bodies'],
    // music
    ['music', 'Song (on screen)', 'sings?|singing|song|karaoke'],
    ['music', 'Playback music', 'music (?:plays|blares|playing|pumps)|radio plays|jukebox|stereo|dj|band plays|live band'],
    ['music', 'Instrument', 'piano|guitar|violin|drums|saxophone|trumpet|accordion'],
    // background
    ['extras', 'Crowd', 'crowds?|throng|mob'],
    ['extras', 'Patrons', 'patrons|customers|diners|clients'],
    ['extras', 'Pedestrians', 'pedestrians|passersby|passers-by|bystanders|onlookers|commuters|shoppers|tourists'],
    ['extras', 'Guests', 'guests|partygoers|party-goers|revelers|dancers'],
    ['extras', 'Students', 'students|pupils|classmates|kids|children'],
    ['extras', 'Workers', 'workers|employees|staff|office workers|dock workers|labou?rers'],
    ['extras', 'Police officers', 'police officers|cops|officers|policemen|soldiers|guards|troops'],
    ['extras', 'Medical staff', 'nurses|doctors|paramedics|orderlies|patients'],
    ['extras', 'Audience', 'audience|spectators|fans|congregation|mourners|protesters|passengers|inmates|prisoners'],
    ['extras', 'Waiters', 'waiters|waitresses|bartenders|servers']
  ].map(function (d) {
    return { cat: d[0], name: d[1], re: new RegExp('\\b(?:' + d[2] + ')\\b', 'gi') };
  });

  var SOUND_WORDS = /^(RINGS?|RINGING|BANGS?|CRASH(ES)?|SLAMS?|SLAMMED|KNOCKS?|KNOCKING|BEEPS?|BEEPING|BUZZ(ES|ING)?|SCREAMS?|SCREECH(ES)?|THUDS?|BOOMS?|CLICKS?|HONKS?|SIRENS?|WAILS?|CREAKS?|WHOOSH(ES)?|RUMBLES?|VIBRATES?|DINGS?|CHIMES?|BARKS?|HOWLS?|BLARES?|SNAPS?|POPS?|CRACKS?|THUMPS?|RATTLES?|HISS(ES)?|ROARS?|WHISTLES?|SPLASH(ES)?|SHRIEKS?|GROANS?|BLAST)$/;

  var CAPS_IGNORE = /^(INT|EXT|CONTINUED|CONT'?D|CONTINUOUS|CUT TO|FADE IN|FADE OUT|FADE TO|DISSOLVE TO|V\.?O|O\.?S|O\.?C|POV|ANGLE ON|CLOSE ON|CLOSE UP|WIDE|INSERT|BACK TO SCENE|BACK TO|FLASHBACK|END FLASHBACK|INTERCUT|MONTAGE|END MONTAGE|SERIES OF SHOTS|SUPER|TITLE|TITLE CARD|LATER|MOMENTS LATER|DAY|NIGHT|THE END|BEAT|OK|OKAY|TV|NO|YES|ID|PM|AM|USA|US|UK|FBI|CIA|NYPD|LAPD|ER|ICU|DNA|CEO|SOS|HQ|I|A|AN|THE|AND|OF|TO|IN|ON|AT|IS|IT)$/;

  var NUMBER_WORDS = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
    dozen: 12, dozens: 30, hundreds: 200, few: 3, several: 4, couple: 2, handful: 5, pair: 2
  };

  var STOP_MODIFIERS = /^(a|an|the|his|her|their|its|my|your|our|this|that|these|those|some|of|in|on|at|with|and|or|to|by|from|into|for|out|up|over|is|are|was|were|be|wears|wearing|dressed|holds|carries|grabs|has|takes|puts|its|one|two|no)$/i;

  function sentenceCase(s) {
    s = String(s).replace(/\s+/g, ' ').trim();
    if (!s) return s;
    var lower = s.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }

  function elementKey(cat, name) {
    var n = String(name).toLowerCase().replace(/[^a-z0-9À-ɏЀ-ӿ ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (cat !== 'cast' && cat !== 'extras' && n.length > 3 && /[^s]s$/.test(n)) n = n.slice(0, -1);
    return cat + '|' + n;
  }

  /** Number just before position `at` in text ("two waiters", "a crowd of 50"). */
  function quantityBefore(text, at, after) {
    var before = text.slice(Math.max(0, at - 30), at).toLowerCase();
    var m = before.match(/(\d+|[a-z]+)\s+(?:of\s+)?(?:[a-z'-]+\s+)?$/);
    if (m) {
      if (/^\d+$/.test(m[1])) return +m[1];
      if (NUMBER_WORDS[m[1]]) return NUMBER_WORDS[m[1]];
    }
    var a = (after || '').match(/^\s+of\s+(\d+)/);
    return a ? +a[1] : 0;
  }

  function defaultQty(name) {
    if (/crowd|audience|mob|throng/i.test(name)) return 20;
    return /s$/i.test(name) ? 4 : 1;
  }

  /**
   * Cast names as written in action: "MARA KOVAC (30s)", "Mara", "MARA".
   * Returns [{ name, start, end }] for every known cast name found.
   */
  function findCastMentions(text, castNames) {
    var out = [];
    castNames.forEach(function (name) {
      if (name.length < 2) return;
      var title = name.toLowerCase().replace(/(^|[\s'-])(\S)/g, function (m, a, b) { return a + b.toUpperCase(); });
      [name, title].forEach(function (form) {
        var re = new RegExp('(^|[^A-Za-zÀ-ɏ])(' + form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?![A-Za-zÀ-ɏ])', 'g');
        var m;
        while ((m = re.exec(text))) {
          var start = m.index + m[1].length;
          out.push({ name: name, start: start, end: start + m[2].length });
        }
      });
    });
    return out;
  }

  function overlaps(spans, s, e) {
    return spans.some(function (sp) { return s < sp.end && e > sp.start; });
  }

  /**
   * Detect elements in one scene.
   * scene: { body: [{ t, x }], characters: [NAME], voiceOnly: [NAME] }
   * castNames: every speaking character in the script (upper case).
   * Returns [{ cat, name, qty, voiceOnly? }]
   */
  function detectScene(scene, castNames) {
    var found = [], seen = {};
    function add(cat, name, qty, extra) {
      name = String(name).replace(/\s+/g, ' ').trim();
      if (!name) return;
      var key = elementKey(cat, name);
      var txt = extra && extra.text;
      if (extra) delete extra.text;
      if (seen[key]) {
        if (qty && qty > seen[key].qty) seen[key].qty = qty;
        if (txt && seen[key].texts.indexOf(txt) < 0) seen[key].texts.push(txt);
        return;
      }
      var el = Object.assign({ cat: cat, name: name, qty: qty || 0, texts: txt ? [txt] : [] }, extra || {});
      seen[key] = el;
      found.push(el);
    }

    var voice = {};
    (scene.voiceOnly || []).forEach(function (n) { voice[n] = true; });
    (scene.characters || []).forEach(function (n) {
      add('cast', n, 1, voice[n] ? { voiceOnly: true } : null);
    });

    var text = (scene.body || []).filter(function (b) { return b.t === 'action'; })
      .map(function (b) { return b.x; }).join('\n');
    if (!text) return found;

    var taken = [];
    var known = (castNames || []).slice().sort(function (a, b) { return b.length - a.length; });

    // Cast in the action lines (non-speaking appearances)
    findCastMentions(text, known).forEach(function (m) {
      if (overlaps(taken, m.start, m.end)) return;
      taken.push(m);
      if (seen[elementKey('cast', m.name)] && seen[elementKey('cast', m.name)].voiceOnly) {
        delete seen[elementKey('cast', m.name)].voiceOnly; // seen on screen after all
      }
      add('cast', m.name, 1, { text: text.slice(m.start, m.end) });
    });

    // New characters introduced with an age: "OLD WOMAN (70s)"
    var intro = /\b([A-Z][A-Z'’.\-]+(?:\s+[A-Z][A-Z'’.\-]+){0,3})\s*\((?:\d{1,3}s?|early \d0s|mid[- ]?\d0s|late \d0s|teens?|\d+ years? old)\)/g, im;
    while ((im = intro.exec(text))) {
      var s0 = im.index, e0 = s0 + im[1].length;
      if (overlaps(taken, s0, e0)) {
        // "MARA KOVAC (30s)": first name already matched, swallow the surname too
        taken.push({ start: s0, end: e0 });
        continue;
      }
      taken.push({ start: s0, end: e0 });
      add('cast', im[1].toUpperCase(), 1, { text: im[1] });
    }

    // CAPITALISED words in action: props, sound cues, vehicles, ...
    var caps = /[A-ZÀ-ÞЀ-Я][A-Z0-9À-ÞЀ-Я'’\-]*(?:[ \t]+[A-ZÀ-ÞЀ-Я][A-Z0-9À-ÞЀ-Я'’\-]*)*/g, cm;
    while ((cm = caps.exec(text))) {
      var phrase = cm[0], start = cm.index;
      var prevCh = text[start - 1], nextCh = text[start + phrase.length];
      if ((prevCh && /[a-zß-ÿ]/.test(prevCh)) || (nextCh && /[a-zß-ÿ]/.test(nextCh))) continue; // part of a normal word
      // Drop leading/trailing small words ("A PHONE", "THE VAN")
      var words = phrase.split(/\s+/);
      while (words.length && (CAPS_IGNORE.test(words[0]) || words[0].length < 2)) { start += words[0].length + 1; words.shift(); }
      while (words.length && CAPS_IGNORE.test(words[words.length - 1])) words.pop();
      if (!words.length) continue;
      phrase = words.join(' ');
      var end = start + phrase.length;
      if (phrase.replace(/[^A-Za-zÀ-ɏЀ-ӿ]/g, '').length < 3 && !/^\d/.test(phrase)) continue;
      if (CAPS_IGNORE.test(phrase) || overlaps(taken, start, end)) continue;
      var before = text.slice(Math.max(0, start - 2), start);
      if (/:\s?$/.test(before)) { taken.push({ start: start, end: end }); continue; } // on-screen text
      taken.push({ start: start, end: end });

      var last = words[words.length - 1];
      if (SOUND_WORDS.test(last)) {
        var prevWords = text.slice(Math.max(0, start - 40), start).trim().split(/\s+/).slice(-2)
          .filter(function (w) { return w && !STOP_MODIFIERS.test(w) && /^[a-z]/i.test(w); });
        add('sound', sentenceCase(prevWords.concat(words).join(' ').replace(/[^\w\s'’-]/g, '')), 0, { text: phrase });
        continue;
      }
      var lower = phrase.toLowerCase();
      var hit = null;
      DICTIONARY.some(function (d) {
        d.re.lastIndex = 0;
        if (d.re.test(lower)) { hit = d; return true; }
        return false;
      });
      if (hit && hit.cat === 'extras') add('extras', sentenceCase(phrase), quantityBefore(text, start) || defaultQty(phrase), { text: phrase });
      else if (hit && (hit.cat === 'sfx' || hit.cat === 'stunts' || hit.cat === 'makeup')) add(hit.cat, hit.name, 0, { text: phrase });
      else if (hit) add(hit.cat, sentenceCase(phrase), 0, { text: phrase });
      else add('props', sentenceCase(phrase), 0, { text: phrase });
    }

    // Keywords anywhere in the action
    var lowerText = text.toLowerCase();
    var crowdOf = /\b(?:a\s+)?(?:crowds?|throng|group|bunch|line|sea)\s+of\s+(?:\d+\s+)?([a-z'-]+)/gi, co;
    while ((co = crowdOf.exec(lowerText))) {
      var nounStart = co.index + co[0].length - co[1].length;
      var isExtras = DICTIONARY.some(function (d) { d.re.lastIndex = 0; return d.cat === 'extras' && d.re.test(co[1]); });
      if (!isExtras) continue;
      var q = quantityBefore(lowerText, co.index, lowerText.slice(co.index + co[0].length - co[1].length - 4));
      var num = co[0].match(/of\s+(\d+)/);
      add('extras', sentenceCase(co[1]), num ? +num[1] : (q || defaultQty('crowd')), { text: text.slice(nounStart, nounStart + co[1].length) });
      taken.push({ start: co.index, end: co.index + co[0].length });
      if (nounStart) { /* noun consumed */ }
    }

    // Wardrobe and makeup first, so "rain jacket" is a jacket, not rain.
    var ordered = DICTIONARY.filter(function (d) { return d.cat === 'wardrobe' || d.cat === 'makeup'; })
      .concat(DICTIONARY.filter(function (d) { return d.cat !== 'wardrobe' && d.cat !== 'makeup'; }));
    ordered.forEach(function (d) {
      d.re.lastIndex = 0;
      var m;
      while ((m = d.re.exec(lowerText))) {
        var s = m.index, e = s + m[0].length;
        if (overlaps(taken, s, e)) continue;
        var span = { start: s, end: e };
        taken.push(span);
        if (d.cat === 'extras') {
          if (d.name === 'Crowd' && found.some(function (f) { return f.cat === 'extras'; })) continue;
          var nm = d.name === 'Crowd' ? 'Crowd' : sentenceCase(m[0]);
          add('extras', nm, quantityBefore(lowerText, s) || defaultQty(nm), { text: text.slice(s, e) });
        } else if (d.cat === 'wardrobe' || d.cat === 'makeup' && /scar|tattoo|wig|beard/.test(d.name.toLowerCase())) {
          var pw = text.slice(Math.max(0, s - 25), s).trim().split(/\s+/).slice(-2);
          var mods = [];
          for (var k = pw.length - 1; k >= 0; k--) {
            if (!pw[k] || STOP_MODIFIERS.test(pw[k]) || /[.,;:!?)]$/.test(pw[k])) break;
            mods.unshift(pw[k]);
          }
          if (mods.length) span.start = Math.max(0, text.lastIndexOf(mods[0], s));
          add(d.cat, sentenceCase(mods.concat([text.slice(s, e)]).join(' ').replace(/[^\w\s'’-]/g, '')), 0, { text: text.slice(span.start, e) });
        } else {
          add(d.cat, d.name, 0, { word: m[0], text: text.slice(s, e) });
        }
      }
    });

    return found;
  }

  /**
   * Speaking characters across the whole script, most scenes first.
   * Returns [{ name, scenes }]
   */
  function castList(scenes) {
    var count = {}, first = {};
    scenes.forEach(function (s, i) {
      (s.characters || []).forEach(function (n) {
        count[n] = (count[n] || 0) + 1;
        if (first[n] === undefined) first[n] = i;
      });
    });
    return Object.keys(count).sort(function (a, b) { return count[b] - count[a] || first[a] - first[b]; })
      .map(function (n) { return { name: n, scenes: count[n] }; });
  }

  /**
   * Break down a whole script.
   * Returns { elements: [{ id, cat, name, castNo? }], items: [[{ el, qty, voiceOnly? }]] }
   * where items[i] belongs to scenes[i]. Keyword hits like "the van" are tied
   * to an element named earlier in the script ("DELIVERY VAN") when they match.
   */
  function buildBreakdown(scenes, nextId) {
    var n = nextId || 1;
    var cast = castList(scenes);
    var castNames = cast.map(function (c) { return c.name; });
    var elements = [], byKey = {};
    function get(cat, name) {
      var key = elementKey(cat, name);
      if (!byKey[key]) {
        byKey[key] = { id: 'e' + n++, cat: cat, name: name };
        elements.push(byKey[key]);
      }
      return byKey[key];
    }
    // Make sure speaking cast are numbered by importance
    cast.forEach(function (c, i) { get('cast', c.name).castNo = i + 1; });

    var items = scenes.map(function (scene) {
      var list = [], used = {};
      detectScene(scene, castNames).forEach(function (f) {
        var el = null;
        if (f.word) {
          var w = elementKey(f.cat, f.word).split('|')[1];
          el = elements.filter(function (e) {
            return e.cat === f.cat && elementKey(e.cat, e.name).split('|')[1].split(' ').pop() === w;
          })[0] || null;
        }
        el = el || get(f.cat, f.name);
        if (used[el.id]) {
          f.texts.forEach(function (t) { if (used[el.id].tx.indexOf(t) < 0) used[el.id].tx.push(t); });
          return;
        }
        var it = { el: el.id, qty: f.qty || 1, tx: f.texts.slice() };
        if (f.voiceOnly) it.voiceOnly = true;
        used[el.id] = it;
        list.push(it);
      });
      return list;
    });
    var castCount = cast.length;
    elements.forEach(function (e) { if (e.cat === 'cast' && !e.castNo) e.castNo = ++castCount; });
    return { elements: elements, items: items, nextId: n };
  }

  var api = {
    buildBreakdown: buildBreakdown,
    CATEGORIES: CATEGORIES,
    CAT: CAT,
    DICTIONARY: DICTIONARY,
    detectScene: detectScene,
    castList: castList,
    elementKey: elementKey,
    sentenceCase: sentenceCase,
    findCastMentions: findCastMentions
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Elements = api;
})(this);

/*
 * Production budget built from the breakdown and the schedule.
 *
 * Lines come from three places:
 *   - the chart of accounts below (crew, equipment, locations, post...), whose
 *     quantities follow the schedule (shoot days, weeks, locations, people)
 *   - every costed breakdown element (props, vehicles, background, effects...)
 *   - every cast member, paid for their days in the Day out of Days
 * Anything can be overridden per line (description, amount, units, rate),
 * and extra lines can be added by hand.
 *
 * Pure functions only (no DOM), so they can be unit tested with Node.
 */
(function (root) {
  'use strict';

  var Sched = typeof module !== 'undefined' && module.exports ? require('./schedule.js') : root.Schedule;
  var Elem = typeof module !== 'undefined' && module.exports ? require('./elements.js') : root.Elements;

  var SECTIONS = [
    { id: 'atl', name: 'Above the line' },
    { id: 'prod', name: 'Production' },
    { id: 'post', name: 'Post-production' },
    { id: 'other', name: 'Other' }
  ];

  var ACCOUNTS = [
    ['1100', 'Story & rights', 'atl'],
    ['1200', 'Producers', 'atl'],
    ['1300', 'Director', 'atl'],
    ['1400', 'Cast', 'atl'],
    ['2000', 'Production staff', 'prod'],
    ['2100', 'Background', 'prod'],
    ['2200', 'Camera', 'prod'],
    ['2300', 'Grip & electric', 'prod'],
    ['2400', 'Production sound', 'prod'],
    ['2500', 'Art department & set dressing', 'prod'],
    ['2600', 'Props', 'prod'],
    ['2700', 'Wardrobe', 'prod'],
    ['2800', 'Makeup & hair', 'prod'],
    ['2900', 'Special effects', 'prod'],
    ['3000', 'Stunts', 'prod'],
    ['3100', 'Picture vehicles', 'prod'],
    ['3200', 'Animals', 'prod'],
    ['3300', 'Weapons', 'prod'],
    ['3400', 'Locations', 'prod'],
    ['3500', 'Transportation', 'prod'],
    ['3600', 'Catering & craft service', 'prod'],
    ['3700', 'Special equipment, security & labor', 'prod'],
    ['3800', 'Production office & expendables', 'prod'],
    ['4000', 'Editorial', 'post'],
    ['4100', 'Music', 'post'],
    ['4200', 'Post sound', 'post'],
    ['4300', 'Visual effects', 'post'],
    ['4400', 'Color & deliverables', 'post'],
    ['5000', 'Insurance', 'other'],
    ['5100', 'Legal & accounting', 'other']
  ].map(function (a) { return { code: a[0], name: a[1], section: a[2] }; });

  var BASIS = {
    flat: { label: 'allow' },
    shootDays: { label: 'days' },
    shootWeeks: { label: 'weeks' },
    prepShootWeeks: { label: 'weeks' },
    allWeeks: { label: 'weeks' },
    postWeeks: { label: 'weeks' },
    locations: { label: 'locations' },
    sets: { label: 'sets' },
    locationDays: { label: 'loc-days' },
    castCount: { label: 'actors' },
    mealDays: { label: 'meals' },
    'daysWith:sfx': { label: 'days' },
    'daysWith:stunts': { label: 'days' },
    'daysWith:animals': { label: 'days' },
    'daysWith:weapons': { label: 'days' },
    'daysWith:vehicles': { label: 'days' }
  };

  // [key, account, description, qty (people / items), basis, rate, fringe]
  // Example rates for a low-budget independent feature. Replace with your own.
  var TEMPLATE = [
    ['story', '1100', 'Screenplay & rights', 1, 'flat', 10000, false],
    ['producer', '1200', 'Producer fees', 1, 'flat', 15000, false],
    ['director', '1300', 'Director fee', 1, 'flat', 15000, false],
    ['casting', '1400', 'Casting director', 1, 'flat', 5000, false],
    ['lineprod', '2000', 'Line producer / UPM', 1, 'allWeeks', 1500, true],
    ['ad1', '2000', '1st assistant director', 1, 'prepShootWeeks', 1400, true],
    ['ad2', '2000', '2nd assistant director', 1, 'shootDays', 300, true],
    ['scripty', '2000', 'Script supervisor', 1, 'shootDays', 350, true],
    ['pa', '2000', 'Production assistants', 3, 'shootDays', 200, true],
    ['bgcasting', '2100', 'Background casting', 1, 'flat', 1500, false],
    ['dp', '2200', 'Director of photography', 1, 'prepShootWeeks', 2500, true],
    ['ac1', '2200', '1st AC', 1, 'shootDays', 450, true],
    ['ac2', '2200', '2nd AC', 1, 'shootDays', 350, true],
    ['dit', '2200', 'DIT / data wrangler', 1, 'shootDays', 350, true],
    ['campkg', '2200', 'Camera & lens package', 1, 'shootWeeks', 4000, false],
    ['gaffer', '2300', 'Gaffer', 1, 'shootDays', 450, true],
    ['keygrip', '2300', 'Key grip', 1, 'shootDays', 450, true],
    ['swing', '2300', 'Best boys / swings', 2, 'shootDays', 350, true],
    ['gepkg', '2300', 'Grip & lighting package', 1, 'shootWeeks', 3500, false],
    ['mixer', '2400', 'Sound mixer', 1, 'shootDays', 500, true],
    ['boom', '2400', 'Boom operator', 1, 'shootDays', 350, true],
    ['soundpkg', '2400', 'Sound package', 1, 'shootWeeks', 800, false],
    ['pd', '2500', 'Production designer', 1, 'prepShootWeeks', 1800, true],
    ['setdress', '2500', 'Set dressing (per set)', 1, 'sets', 500, false],
    ['propmaster', '2600', 'Prop master', 1, 'prepShootWeeks', 1300, true],
    ['costume', '2700', 'Costume designer', 1, 'prepShootWeeks', 1300, true],
    ['castwardrobe', '2700', 'Wardrobe allowance (per actor)', 1, 'castCount', 300, false],
    ['mua', '2800', 'Key makeup artist', 1, 'shootDays', 400, true],
    ['hair', '2800', 'Hair stylist', 1, 'shootDays', 350, true],
    ['mukit', '2800', 'Makeup & hair kit rental', 1, 'shootDays', 60, false],
    ['sfxcoord', '2900', 'SFX coordinator', 1, 'daysWith:sfx', 650, true],
    ['stuntcoord', '3000', 'Stunt coordinator', 1, 'daysWith:stunts', 900, true],
    ['picturecars', '3100', 'Picture car coordinator', 1, 'daysWith:vehicles', 400, true],
    ['wrangler', '3200', 'Animal wrangler', 1, 'daysWith:animals', 500, true],
    ['armorer', '3300', 'Armorer', 1, 'daysWith:weapons', 700, true],
    ['locmgr', '3400', 'Location manager', 1, 'prepShootWeeks', 1200, true],
    ['locfees', '3400', 'Location fees', 1, 'locationDays', 1000, false],
    ['permits', '3400', 'Permits (per location)', 1, 'locations', 300, false],
    ['vans', '3500', 'Production vans', 2, 'shootWeeks', 900, false],
    ['truck', '3500', 'Grip & electric truck', 1, 'shootWeeks', 1500, false],
    ['fuel', '3500', 'Fuel & parking', 1, 'shootDays', 200, false],
    ['catering', '3600', 'Meals & craft service (per person)', 1, 'mealDays', 25, false],
    ['office', '3800', 'Office, phones & expendables', 1, 'allWeeks', 500, false],
    ['editor', '4000', 'Editor', 1, 'postWeeks', 2000, true],
    ['editsuite', '4000', 'Edit suite & storage', 1, 'postWeeks', 300, false],
    ['composer', '4100', 'Composer', 1, 'flat', 5000, false],
    ['postsound', '4200', 'Sound design & mix', 1, 'flat', 12000, false],
    ['color', '4400', 'Color grade', 1, 'flat', 6000, false],
    ['deliver', '4400', 'Deliverables, DCP & masters', 1, 'flat', 4000, false],
    ['insurance', '5000', 'Production insurance', 1, 'flat', 8000, false],
    ['legal', '5100', 'Legal & accounting', 1, 'flat', 7500, false]
  ].map(function (t) {
    return { key: 't:' + t[0], account: t[1], desc: t[2], qty: t[3], basis: t[4], rate: t[5], fringe: t[6] };
  });

  var TIERS = [
    { id: 'lead', label: 'Lead', rate: 1000 },
    { id: 'supporting', label: 'Supporting', rate: 600 },
    { id: 'day', label: 'Day player', rate: 400 },
    { id: 'voice', label: 'Voice only', rate: 300 }
  ];

  var DEFAULT_SETTINGS = {
    currency: '$',
    pagesPerDay: 32, // eighths
    maxLocations: 2,
    daysPerWeek: 5,
    startDate: '',
    prepWeeks: 4,
    wrapWeeks: 1,
    postWeeks: 12,
    crewSize: 25,
    fringePct: 20,
    contingencyPct: 10,
    payHolds: true,
    dropAfter: 10
  };

  function round2(n) { return Math.round((n || 0) * 100) / 100; }

  function elementsArray(elements) {
    return Object.keys(elements || {}).map(function (k) { return elements[k]; });
  }

  /** Numbers the budget is driven by. */
  function stats(project) {
    var st = Object.assign({}, DEFAULT_SETTINGS, project.settings || {});
    var scenes = (project.scenes || []).filter(function (s) { return !s.omitted; });
    var days = (project.schedule && project.schedule.days) || [];
    var totalEighths = scenes.reduce(function (t, s) { return t + (s.eighths || 0); }, 0);
    var shootDays = days.filter(function (d) { return d.entries.length; }).length ||
      Math.ceil(totalEighths / (st.pagesPerDay || 32));
    var shootWeeks = Math.ceil(shootDays / (st.daysPerWeek || 5) * 10) / 10;
    var usage = Sched.elementUsage(project.scenes || [], project.schedule, project.elements || {});
    var dood = Sched.dayOutOfDays(project.scenes || [], project.schedule, project.elements || {}, { dropAfter: st.dropAfter });

    var locs = {}, sets = {}, locationDays = 0;
    scenes.forEach(function (s) { locs[s.location || s.set] = true; sets[s.set] = true; });
    var sceneById = {};
    (project.scenes || []).forEach(function (s) { sceneById[s.id] = s; });
    days.forEach(function (d) {
      var l = {};
      d.entries.forEach(function (en) { var s = sceneById[en.s]; if (s) l[s.location || s.set] = true; });
      locationDays += Object.keys(l).length;
    });
    if (!days.length) locationDays = Object.keys(locs).length;

    var daysWith = {};
    elementsArray(project.elements).forEach(function (el) {
      var u = usage[el.id];
      if (!u) return;
      var set = daysWith[el.cat] || (daysWith[el.cat] = {});
      u.days.forEach(function (d) { set[d] = true; });
    });

    var castWorking = dood.filter(function (r) { return r.work > 0; });
    var castDays = castWorking.reduce(function (t, r) { return t + r.work; }, 0);
    var extrasDays = elementsArray(project.elements).filter(function (e) { return e.cat === 'extras'; })
      .reduce(function (t, e) { return t + (usage[e.id] ? usage[e.id].personDays : 0); }, 0);

    return {
      settings: st,
      scenes: scenes.length,
      totalEighths: totalEighths,
      shootDays: shootDays,
      shootWeeks: shootWeeks,
      prepWeeks: st.prepWeeks,
      wrapWeeks: st.wrapWeeks,
      postWeeks: st.postWeeks,
      locations: Object.keys(locs).length,
      sets: Object.keys(sets).length,
      locationDays: locationDays,
      castCount: castWorking.length,
      castDays: castDays,
      extrasDays: extrasDays,
      mealDays: st.crewSize * shootDays + castDays + extrasDays,
      daysWith: Object.keys(daysWith).reduce(function (o, k) { o[k] = Object.keys(daysWith[k]).length; return o; }, {}),
      usage: usage,
      dood: dood
    };
  }

  function basisUnits(basis, s) {
    switch (basis) {
      case 'flat': return 1;
      case 'shootDays': return s.shootDays;
      case 'shootWeeks': return s.shootWeeks;
      case 'prepShootWeeks': return round2(s.prepWeeks + s.shootWeeks);
      case 'allWeeks': return round2(s.prepWeeks + s.shootWeeks + s.wrapWeeks);
      case 'postWeeks': return s.postWeeks;
      case 'locations': return s.locations;
      case 'sets': return s.sets;
      case 'locationDays': return s.locationDays;
      case 'castCount': return s.castCount;
      case 'mealDays': return s.mealDays;
      default:
        if (/^daysWith:/.test(basis)) return s.daysWith[basis.split(':')[1]] || 0;
        return 1;
    }
  }

  /** Cast tier: set by hand, or guessed from billing order and days worked. */
  function castTier(el, row) {
    if (el.tier) return el.tier;
    if (row && row.work === 0) return 'voice';
    if ((el.castNo || 99) <= 2) return 'lead';
    if (row && row.work >= 3) return 'supporting';
    return 'day';
  }

  /**
   * Compute the whole budget.
   * Returns { accounts, sections, subtotal, fringeBase, fringes, contingency, grand, stats }
   */
  function compute(project) {
    var s = stats(project);
    var st = s.settings;
    var b = project.budget || {};
    var overrides = b.overrides || {};
    var catRates = b.catRates || {};
    var tierRates = b.tierRates || {};
    var lines = [];

    TEMPLATE.forEach(function (t) {
      lines.push({
        key: t.key, account: t.account, desc: t.desc, qty: t.qty,
        units: basisUnits(t.basis, s), unit: BASIS[t.basis] ? BASIS[t.basis].label : '', basis: t.basis,
        rate: t.rate, fringe: t.fringe, source: 'template'
      });
    });

    var dood = {};
    s.dood.forEach(function (r) { dood[r.id] = r; });
    elementsArray(project.elements).sort(function (a, b2) {
      return (a.castNo || 999) - (b2.castNo || 999) || String(a.name).localeCompare(String(b2.name));
    }).forEach(function (el) {
      var cat = Elem.CAT[el.cat];
      if (!cat) return;
      var u = s.usage[el.id] || { days: [], scenes: 0, personDays: 0 };
      if (!u.scenes) return; // not in any (active) scene
      if (el.cat === 'cast') {
        var row = dood[el.id] || { work: 0, hold: 0 };
        var tier = castTier(el, row);
        var paid = row.work + (st.payHolds ? row.hold : 0);
        lines.push({
          key: 'c:' + el.id, account: '1400',
          desc: (el.castNo ? el.castNo + '. ' : '') + el.name + ' (' + (TIERS.filter(function (t) { return t.id === tier; })[0] || TIERS[2]).label.toLowerCase() + ')',
          qty: 1, units: paid || 1, unit: 'days', rate: tierRates[tier] !== undefined ? tierRates[tier] : (TIERS.filter(function (t) { return t.id === tier; })[0] || TIERS[2]).rate,
          fringe: true, source: 'cast', elId: el.id, tier: tier
        });
        return;
      }
      if (cat.cost === 'none') return;
      var units, unit;
      switch (cat.cost) {
        case 'personDay': units = u.personDays; unit = 'person-days'; break;
        case 'dayUsed': units = u.days.length; unit = 'days'; break;
        case 'perScene': units = u.scenes; unit = 'scenes'; break;
        default: units = 1; unit = 'allow';
      }
      if (!units && cat.cost !== 'once') units = cat.cost === 'perScene' ? u.scenes : 1; // not scheduled yet
      lines.push({
        key: 'e:' + el.id, account: cat.account, desc: el.name + ' (' + cat.label.toLowerCase() + ')',
        qty: 1, units: units, unit: unit, rate: catRates[el.cat] !== undefined ? catRates[el.cat] : cat.rate,
        fringe: el.cat === 'extras', source: 'element', elId: el.id
      });
    });

    (b.extra || []).forEach(function (x) {
      lines.push(Object.assign({ qty: 1, units: 1, unit: 'allow', rate: 0, fringe: false }, x, { source: 'extra' }));
    });

    // Apply overrides and totals
    lines.forEach(function (l) {
      var o = overrides[l.key];
      if (o) {
        ['desc', 'qty', 'units', 'rate', 'fringe', 'unit'].forEach(function (k) {
          if (o[k] !== undefined && o[k] !== null && o[k] !== '') { l[k] = o[k]; l.overridden = true; }
        });
        if (o.off) l.off = true;
      }
      l.total = l.off ? 0 : round2((+l.qty || 0) * (+l.units || 0) * (+l.rate || 0));
    });

    var byCode = {};
    var accounts = ACCOUNTS.map(function (a) {
      var acc = { code: a.code, name: a.name, section: a.section, lines: [], total: 0, fringeBase: 0 };
      byCode[a.code] = acc;
      return acc;
    });
    lines.forEach(function (l) {
      var acc = byCode[l.account] || byCode['3800'];
      acc.lines.push(l);
      acc.total = round2(acc.total + l.total);
      if (l.fringe) acc.fringeBase = round2(acc.fringeBase + l.total);
    });

    var sections = SECTIONS.map(function (sec) {
      var accs = accounts.filter(function (a) { return a.section === sec.id; });
      return { id: sec.id, name: sec.name, total: round2(accs.reduce(function (t, a) { return t + a.total; }, 0)) };
    });
    var subtotal = round2(sections.reduce(function (t, x) { return t + x.total; }, 0));
    var fringeBase = round2(accounts.reduce(function (t, a) { return t + a.fringeBase; }, 0));
    var fringes = round2(fringeBase * (st.fringePct || 0) / 100);
    var contingency = round2((subtotal + fringes) * (st.contingencyPct || 0) / 100);
    return {
      accounts: accounts,
      sections: sections,
      subtotal: subtotal,
      fringeBase: fringeBase,
      fringes: fringes,
      contingency: contingency,
      grand: round2(subtotal + fringes + contingency),
      stats: s
    };
  }

  var api = {
    SECTIONS: SECTIONS,
    ACCOUNTS: ACCOUNTS,
    TEMPLATE: TEMPLATE,
    TIERS: TIERS,
    BASIS: BASIS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    stats: stats,
    compute: compute,
    castTier: castTier,
    basisUnits: basisUnits
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Budget = api;
})(this);

/*
 * Shooting schedule: automatic stripboard, per-day stats, Day out of Days and
 * how many shoot days each element is needed.
 *
 * A schedule is { days: [{ id, entries: [{ s: sceneId, part?, parts? }] }] }.
 * A long scene can be split across days (part 1 of 2, 2 of 2); its pages are
 * shared evenly between the parts.
 *
 * Pure functions only (no DOM), so they can be unit tested with Node.
 */
(function (root) {
  'use strict';

  function sceneMap(scenes) {
    var m = {};
    scenes.forEach(function (s) { m[s.id] = s; });
    return m;
  }

  function entryEighths(entry, scene) {
    if (!scene) return 0;
    return (scene.eighths || 0) / (entry.parts || 1);
  }

  function naturalCompare(a, b) {
    var re = /(\d+)|(\D+)/g;
    var ax = String(a).match(re) || [], bx = String(b).match(re) || [];
    for (var i = 0; i < Math.max(ax.length, bx.length); i++) {
      if (ax[i] === undefined) return -1;
      if (bx[i] === undefined) return 1;
      var an = /^\d/.test(ax[i]), bn = /^\d/.test(bx[i]);
      if (an && bn && +ax[i] !== +bx[i]) return +ax[i] - +bx[i];
      if (ax[i] !== bx[i]) return ax[i] < bx[i] ? -1 : 1;
    }
    return 0;
  }

  /**
   * Build a schedule from scratch.
   * Scenes at the same location and time of day are shot together; a day holds
   * about `pagesPerDay` (in eighths) and at most `maxLocations` locations, and
   * day and night work never share a day.
   */
  function autoSchedule(scenes, opts) {
    opts = opts || {};
    var target = opts.pagesPerDay || 32;
    var maxLoc = opts.maxLocations || 2;
    var active = scenes.filter(function (s) { return !s.omitted; });

    var groups = [], byKey = {};
    active.forEach(function (s, i) {
      var key = (s.dn === 'N' ? 'N' : 'D') + '|' + (s.location || s.set || '?');
      if (!byKey[key]) {
        byKey[key] = { key: key, night: s.dn === 'N', loc: s.location || s.set || '?', first: i, scenes: [] };
        groups.push(byKey[key]);
      }
      byKey[key].scenes.push(s);
    });
    // Day work first, then night; bigger locations first so small ones fill gaps.
    groups.forEach(function (g) { g.size = g.scenes.reduce(function (t, s) { return t + (s.eighths || 0); }, 0); });
    groups.sort(function (a, b) { return (a.night - b.night) || (b.size - a.size) || (a.first - b.first); });

    var days = [], day = null, n = 1;
    function newDay(night) {
      day = { id: 'd' + n++, entries: [], eighths: 0, locs: {}, night: night };
      days.push(day);
    }
    groups.forEach(function (g) {
      g.scenes.sort(function (a, b) {
        return (a.intExt === b.intExt ? 0 : a.intExt === 'EXT' ? -1 : 1) || String(a.set).localeCompare(String(b.set)) || naturalCompare(a.num, b.num);
      });
      g.scenes.forEach(function (s) {
        var e = s.eighths || 1;
        var parts = e > target * 1.25 ? Math.ceil(e / target) : 1;
        for (var p = 1; p <= parts; p++) {
          var share = e / parts;
          var locCount = day ? Object.keys(day.locs).length : 0;
          var needNew = !day || day.night !== g.night ||
            (day.entries.length && day.eighths + share > target + 2) ||
            (!day.locs[g.loc] && locCount >= maxLoc);
          if (needNew) newDay(g.night);
          var entry = { s: s.id };
          if (parts > 1) { entry.part = p; entry.parts = parts; }
          day.entries.push(entry);
          day.eighths += share;
          day.locs[g.loc] = true;
        }
      });
    });
    return {
      days: days.map(function (d) { return { id: d.id, entries: d.entries }; })
    };
  }

  /** Scenes not in any day (and not omitted). */
  function unscheduled(scenes, schedule) {
    var used = {};
    (schedule && schedule.days || []).forEach(function (d) { d.entries.forEach(function (e) { used[e.s] = true; }); });
    return scenes.filter(function (s) { return !used[s.id] && !s.omitted; });
  }

  /** Stats for one day: pages (eighths), locations, cast numbers, D/N. */
  function dayStats(day, scenes, elements) {
    var map = sceneMap(scenes);
    var eighths = 0, locs = {}, cast = {}, dn = {};
    day.entries.forEach(function (en) {
      var s = map[en.s];
      if (!s) return;
      eighths += entryEighths(en, s);
      locs[s.location || s.set] = true;
      dn[s.dn || 'D'] = true;
      (s.items || []).forEach(function (it) {
        var el = elements[it.el];
        if (el && el.cat === 'cast' && !it.voiceOnly) cast[el.id] = el.castNo || 0;
      });
    });
    return {
      eighths: Math.round(eighths),
      locations: Object.keys(locs),
      castIds: Object.keys(cast).sort(function (a, b) { return cast[a] - cast[b]; }),
      dn: Object.keys(dn).join('/')
    };
  }

  /**
   * For every element: the schedule days it is needed on, the scenes it is
   * in, and (for background) the people needed per day.
   * Returns { [elId]: { days: [dayIndex], scenes: n, personDays: n } }
   */
  function elementUsage(scenes, schedule, elements) {
    var map = sceneMap(scenes);
    var usage = {};
    function u(id) { return usage[id] || (usage[id] = { days: [], scenes: 0, personDays: 0, perDay: {} }); }
    scenes.forEach(function (s) {
      if (s.omitted) return;
      (s.items || []).forEach(function (it) { u(it.el).scenes++; });
    });
    (schedule && schedule.days || []).forEach(function (d, di) {
      d.entries.forEach(function (en) {
        var s = map[en.s];
        if (!s) return;
        (s.items || []).forEach(function (it) {
          var x = u(it.el);
          if (it.voiceOnly) return;
          if (x.days[x.days.length - 1] !== di) x.days.push(di);
          x.perDay[di] = Math.max(x.perDay[di] || 0, it.qty || 1);
        });
      });
    });
    Object.keys(usage).forEach(function (id) {
      var x = usage[id];
      x.personDays = Object.keys(x.perDay).reduce(function (t, k) { return t + x.perDay[k]; }, 0);
      delete x.perDay;
    });
    return usage;
  }

  /**
   * Day out of Days for cast.
   * Codes: SW start work, W work, WF work finish, SWF start-work-finish,
   * H hold (paid day between work days), PW pick up after a drop, '' not working.
   * With opts.dropAfter, a gap longer than that many days becomes a drop/pick-up
   * instead of holds.
   */
  function dayOutOfDays(scenes, schedule, elements, opts) {
    opts = opts || {};
    var usage = elementUsage(scenes, schedule, elements);
    var nDays = (schedule && schedule.days || []).length;
    var cast = Object.keys(elements).map(function (k) { return elements[k]; })
      .filter(function (e) { return e.cat === 'cast'; })
      .sort(function (a, b) { return (a.castNo || 999) - (b.castNo || 999) || a.name.localeCompare(b.name); });
    return cast.map(function (el) {
      var work = (usage[el.id] && usage[el.id].days) || [];
      var codes = [];
      for (var i = 0; i < nDays; i++) codes.push('');
      var hold = 0, drops = 0;
      work.forEach(function (d, i) {
        codes[d] = 'W';
        if (i > 0) {
          var gap = d - work[i - 1] - 1;
          if (gap > 0 && opts.dropAfter && gap > opts.dropAfter) {
            codes[d] = 'PW';
            drops++;
          } else {
            for (var g = work[i - 1] + 1; g < d; g++) { codes[g] = 'H'; hold++; }
          }
        }
      });
      if (work.length) {
        var f = work[0], l = work[work.length - 1];
        codes[f] = f === l ? 'SWF' : 'SW';
        if (f !== l) codes[l] = codes[l] === 'PW' ? 'PWF' : 'WF';
      }
      return {
        id: el.id, name: el.name, castNo: el.castNo, codes: codes,
        work: work.length, hold: hold, drops: drops,
        start: work.length ? work[0] : -1, finish: work.length ? work[work.length - 1] : -1,
        scenes: usage[el.id] ? usage[el.id].scenes : 0
      };
    });
  }

  /** Calendar dates for shoot days, skipping weekends (5-day weeks skip Sat+Sun, 6-day skip Sun). */
  function shootDates(start, count, daysPerWeek) {
    var out = [];
    if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return out;
    var d = new Date(start + 'T12:00:00Z');
    var dpw = daysPerWeek || 5;
    while (out.length < count) {
      var wd = d.getUTCDay(); // 0 Sun .. 6 Sat
      var off = wd === 0 || (dpw <= 5 && wd === 6) || (dpw <= 4 && wd === 5);
      if (!off || dpw >= 7) out.push(d.toISOString().slice(0, 10));
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return out;
  }

  /** Strip colour class from INT/EXT and day/night (stripboard convention). */
  function stripClass(scene) {
    var ext = scene.intExt === 'EXT' || scene.intExt === 'I/E';
    var night = scene.dn === 'N';
    if (ext && night) return 'ext-night';
    if (ext) return 'ext-day';
    if (night) return 'int-night';
    return 'int-day';
  }

  var api = {
    autoSchedule: autoSchedule,
    unscheduled: unscheduled,
    dayStats: dayStats,
    elementUsage: elementUsage,
    dayOutOfDays: dayOutOfDays,
    shootDates: shootDates,
    stripClass: stripClass,
    entryEighths: entryEighths,
    naturalCompare: naturalCompare
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Schedule = api;
})(this);

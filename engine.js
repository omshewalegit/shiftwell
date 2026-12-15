// Dates are civil YYYY-MM-DD strings. Never convert through the host timezone.
const Planner = (() => {
  const monthOK = (m) =>
    typeof m === 'string' && /^(19[0-9]{2}|[2-9][0-9]{3})-(0[1-9]|1[0-2])$/.test(m);
  const calendar = new Map();
  function weekday(d) {
    if (calendar.has(d)) return calendar.get(d);
    if (
      typeof d !== 'string' ||
      !monthOK(d.slice(0, 7)) ||
      !/^.{7}-(0[1-9]|[12][0-9]|3[01])$/.test(d)
    )
      throw new RangeError('Invalid date');
    const dt = new Date(d + 'T12:00:00Z');
    if (dt.toISOString().slice(0, 10) !== d) throw new RangeError('Invalid date');
    if (calendar.size > 1500) calendar.clear();
    calendar.set(d, dt.getUTCDay());
    return dt.getUTCDay();
  }
  const validDate = (d) => {
    try {
      weekday(d);
      return true;
    } catch {
      return false;
    }
  };
  function dateRange(a, b) {
    if (!validDate(a) || !validDate(b) || a > b) return [];
    const n = (Date.parse(b) - Date.parse(a)) / 86400000 + 1;
    return n > 366
      ? []
      : Array.from({ length: n }, (_, i) =>
          new Date(Date.parse(a) + i * 86400000).toISOString().slice(0, 10),
        );
  }
  function percent(filled, needed) {
    if (!needed) return '—';
    if (filled === needed) return '100%';
    return (
      Math.min(99.99, (100 * filled) / needed)
        .toFixed(2)
        .replace(/\.00$/, '') + '%'
    );
  }
  const minimum = (n, low = 0) => {
    if (!Number.isInteger(n) || n < low || n > 99) throw new RangeError('Invalid staffing minimum');
    return n;
  };
  const dates = (m) => {
    if (!monthOK(m)) throw new RangeError('Invalid month');
    return Array.from(
      { length: new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate() },
      (_, i) => m + '-' + String(i + 1).padStart(2, '0'),
    );
  };
  function demand(db, r, d) {
    const index = weekday(d);
    if (!['always', 'daily', 'six'].includes(r.calendar)) throw new RangeError('Invalid calendar');
    if (Object.hasOwn(r.special, d)) return minimum(r.special[d]);
    if ((db.holidays[d] && r.calendar !== 'always') || (r.calendar === 'six' && weekday(d) === 0))
      return 0;
    return Object.hasOwn(r.week, index) ? minimum(r.week[index]) : minimum(r.min, 1);
  }
  function absence(e, d) {
    if ((e.start && d < e.start) || (e.end && d > e.end)) return 'Outside employment';
    return e.time[d] || (e.off.includes(weekday(d)) ? 'Weekly off' : '');
  }
  function block(db, e, r, d) {
    if (!e || !Object.hasOwn(db.people, e.id)) return 'Unknown employee';
    if (!r || !Object.hasOwn(db.brands, r.brand) || !Object.hasOwn(db.procs, r.proc))
      return 'Unknown duty';
    if (
      !r.owners.includes(e.id) &&
      !(e.pod === db.brands[r.brand].pod && e.skills.includes(r.proc))
    )
      return 'No allocation or relief skill';
    return absence(e, d) || (!e.slots.includes(r.slot) ? 'Shift unavailable' : '');
  }
  // Unit-capacity people feed process nodes with integer demand. A residual path
  // can move a flexible person to another job to make room for a specialist.
  function match(db, d, slot, load = {}, previous = {}) {
    if (!['AM', 'PM'].includes(slot)) throw new RangeError('Invalid shift');
    const people = Object.values(db.people);
    const rules = Object.values(db.rules).filter((r) => r.slot === slot && demand(db, r, d) > 0);
    // Split independent qualification networks. Cross-pod assignments union their
    // pods before solving. A person can therefore never appear in two solves.
    const parent = new Map();
    function root(p) {
      while (parent.has(p)) p = parent.get(p);
      return p;
    }
    for (const r of rules)
      for (const id of r.owners) {
        if (!Object.hasOwn(db.people, id)) continue;
        const a = root(db.people[id].pod),
          b = root(db.brands[r.brand].pod);
        if (a !== b) parent.set(a, b);
      }
    const grouped = new Map();
    for (const r of rules) {
      const p = root(db.brands[r.brand].pod);
      if (!grouped.has(p)) grouped.set(p, { people: [], rules: [] });
      grouped.get(p).rules.push(r);
    }
    for (const e of people) grouped.get(root(e.pod))?.people.push(e);
    const result = {};
    for (const group of grouped.values())
      Object.assign(result, solve(db, d, load, previous, group));
    return result;
  }
  function solve(db, d, load, previous, { people, rules }) {
    const sink = people.length + rules.length + 1,
      graph = Array.from({ length: sink + 1 }, () => []);
    const candidates = [];
    function edge(a, b, cap, cost) {
      const forward = { to: b, cap, cost, rev: graph[b].length };
      graph[a].push(forward);
      graph[b].push({ to: a, cap: 0, cost: -cost, rev: graph[a].length - 1 });
      return forward;
    }
    const scale = people.length + 1;
    rules.forEach((r, j) => edge(1 + people.length + j, sink, demand(db, r, d), 0));
    people.forEach((e, i) => {
      edge(0, i + 1, 1, 0);
      rules.forEach((r, j) => {
        if (block(db, e, r, d)) return;
        const moved = previous[r.id]?.includes(e.id) ? 0 : 1;
        const backup = r.owners.includes(e.id) ? 0 : 1;
        const pref = e.pref === weekday(d) ? 1 : 0;
        const cost = ((moved * scale + backup) * scale + pref) * scale * 64 + (load[e.id] || 0);
        candidates.push({
          person: e.id,
          rule: r.id,
          arc: edge(i + 1, people.length + j + 1, 1, cost),
        });
      });
    });
    // Shortest augmenting paths with signed reverse edges. Continue until no
    // path remains, even if the next assignment has a preference penalty.
    for (;;) {
      const dist = graph.map(() => Infinity),
        prev = [],
        queue = [0],
        queued = new Set(queue);
      dist[0] = 0;
      for (let t = 0; t < queue.length; t++) {
        const a = queue[t];
        queued.delete(a);
        graph[a].forEach((arc) => {
          if (arc.cap < 1 || dist[a] + arc.cost >= dist[arc.to]) return;
          dist[arc.to] = dist[a] + arc.cost;
          prev[arc.to] = [a, arc];
          if (!queued.has(arc.to)) {
            queue.push(arc.to);
            queued.add(arc.to);
          }
        });
      }
      if (!prev[sink]) break;
      for (let v = sink; v !== 0;) {
        const [a, arc] = prev[v];
        arc.cap--;
        graph[v][arc.rev].cap++;
        v = a;
      }
    }
    const result = {};
    for (const { person, rule, arc } of candidates)
      if (!arc.cap) (result[rule] ??= []).push(person);
    return result;
  }
  // Validate independently of generation, including arbitrary manual rosters.
  // A rejected allocation never counts towards coverage.
  function inspect(db, d, plan = {}) {
    const busy = {},
      clean = {},
      gaps = [],
      errors = [],
      preferences = [];
    let needed = 0,
      filled = 0;
    for (const [key, ids] of Object.entries(plan)) {
      const r = Object.hasOwn(db.rules, key) ? db.rules[key] : null;
      if (!Array.isArray(ids)) {
        errors.push({ key, reason: 'Invalid assignment list' });
        continue;
      }
      for (const id of ids) {
        const e = typeof id === 'string' && Object.hasOwn(db.people, id) ? db.people[id] : null,
          conflict = r && busy[id]?.[r.slot];
        const reason = !r
          ? 'Rule removed'
          : block(db, e, r, d) ||
            (conflict
              ? 'Already scheduled for ' +
                db.brands[conflict.brand].name +
                ' / ' +
                db.procs[conflict.proc].name
              : (clean[key]?.length || 0) >= demand(db, r, d)
                ? 'Closed or fully staffed'
                : '');
        if (reason) {
          errors.push({ key, id, reason });
          continue;
        }
        (busy[id] ??= {})[r.slot] = r;
        (clean[key] ??= []).push(id);
        filled++;
      }
    }
    for (const r of Object.values(db.rules)) {
      const n = demand(db, r, d),
        count = clean[r.id]?.length || 0;
      needed += n;
      if (count < n) gaps.push({ r, d, n, count });
    }
    for (const id of Object.keys(busy))
      if (db.people[id].pref === weekday(d)) preferences.push({ id, d });
    return { busy, clean, gaps, errors, preferences, needed, filled };
  }
  function generate(db, month, old = {}, only = null) {
    const result = {},
      load = {};
    for (const d of dates(month)) {
      let plan = inspect(db, d, old[d]).clean;
      if (!only || only.includes(d)) {
        plan = ['AM', 'PM'].reduce((p, slot) => {
          const a = match(db, d, slot, load, plan);
          for (const ids of Object.values(a)) for (const id of ids) load[id] = (load[id] || 0) + 1;
          return { ...p, ...a };
        }, {});
      } else
        for (const ids of Object.values(plan)) for (const id of ids) load[id] = (load[id] || 0) + 1;
      result[d] = plan;
    }
    return result;
  }
  function candidates(db, r, d, a, load = {}) {
    const assigned = a.clean[r.id] || [];
    return Object.values(db.people)
      .filter(
        (e) =>
          !assigned.includes(e.id) &&
          (r.owners.includes(e.id) ||
            (e.pod === db.brands[r.brand].pod && e.skills.includes(r.proc))),
      )
      .map((e) => {
        const other = a.busy[e.id]?.[r.slot];
        const reason =
          block(db, e, r, d) ||
          (other
            ? 'Busy at ' + db.brands[other.brand].name + ' · ' + db.procs[other.proc].name
            : assigned.length >= demand(db, r, d)
              ? 'No vacancy'
              : '');
        return {
          e,
          reason,
          owner: r.owners.includes(e.id),
          preferred: e.pref === weekday(d),
          shifts: load[e.id] || 0,
          capacity: e.slots.length - Object.keys(a.busy[e.id] || {}).length,
        };
      })
      .sort(
        (a, b) =>
          Number(!!a.reason) - Number(!!b.reason) ||
          b.owner - a.owner ||
          a.preferred - b.preferred ||
          a.shifts - b.shifts ||
          b.capacity - a.capacity,
      );
  }
  function setupIssues(db) {
    const rules = Object.values(db.rules);
    const assigned = new Set(rules.map((r) => r.brand));
    return Object.values(db.brands)
      .filter((b) => !assigned.has(b.id))
      .map((b) => b.name + ' needs an operating rule')
      .concat(
        rules
          .filter((r) => !r.owners.length)
          .map(
            (r) =>
              db.brands[r.brand].name +
              ' · ' +
              db.procs[r.proc].name +
              ' ' +
              r.slot +
              ' needs a direct owner',
          ),
      );
  }
  function audit(db, month, plan = db.months[month] || {}) {
    const stats = {
      filled: 0,
      needed: 0,
      gaps: [],
      errors: [],
      preferences: [],
      backups: 0,
      days: {},
      off: 0,
      load: {},
      setup: setupIssues(db),
    };
    for (const d of dates(month)) {
      const a = inspect(db, d, plan[d]);
      stats.days[d] = a;
      stats.needed += a.needed;
      stats.filled += a.filled;
      stats.gaps.push(...a.gaps);
      stats.preferences.push(...a.preferences);
      for (const error of a.errors) stats.errors.push({ ...error, d });
      for (const [key, ids] of Object.entries(a.clean))
        for (const id of ids) {
          stats.load[id] = (stats.load[id] || 0) + 1;
          if (!db.rules[key].owners.includes(id)) stats.backups++;
        }
      stats.off += Object.values(db.people).filter((e) => e.time[d]).length;
    }
    stats.ready =
      !!stats.needed && !stats.errors.length && !stats.gaps.length && !stats.setup.length;
    return stats;
  }
  return {
    monthOK,
    validDate,
    dateRange,
    percent,
    candidates,
    setupIssues,
    audit,
    weekday,
    dates,
    demand,
    absence,
    block,
    match,
    inspect,
    generate,
  };
})();
if (typeof module !== 'undefined') module.exports = Planner;

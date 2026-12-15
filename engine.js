// Dates are civil YYYY-MM-DD strings. Never convert through the host timezone.
const Planner = (() => {
  const weekday = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
  const dates = (m) =>
    Array.from(
      { length: new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate() },
      (_, i) => m + '-' + String(i + 1).padStart(2, '0'),
    );
  function demand(db, r, d) {
    if (Object.hasOwn(r.special, d)) return r.special[d];
    if ((db.holidays[d] && r.calendar !== 'always') || (r.calendar === 'six' && weekday(d) === 0))
      return 0;
    return r.week[weekday(d)] ?? r.min;
  }
  function absence(e, d) {
    return e.time[d] || (e.off.includes(weekday(d)) ? 'Weekly off' : '');
  }
  function block(db, e, r, d) {
    if (!e) return 'Unknown employee';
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
    const people = Object.values(db.people);
    const rules = Object.values(db.rules).filter((r) => r.slot === slot && demand(db, r, d) > 0);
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
      const r = db.rules[key];
      for (const id of ids) {
        const e = db.people[id],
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
  return { weekday, dates, demand, absence, block, match, inspect, generate };
})();
if (typeof module !== 'undefined') module.exports = Planner;

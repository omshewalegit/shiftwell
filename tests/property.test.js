const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../engine');
const sample = require('../sample');
function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const date = '2027-01-07'; // Thursday, ordinary business day
function better(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
}
test('Oracle · 1,000 independent exhaustive matches including exact cost ordering', () => {
  const rand = random(27043);
  for (let i = 0; i < 1000; i++) {
    const db = sample(),
      people = Object.values(db.people).slice(0, 5),
      rules = ['r0', 'r2', 'r4'].map((k) => db.rules[k]);
    db.people = Object.fromEntries(people.map((e) => [e.id, e]));
    db.rules = Object.fromEntries(rules.map((r) => [r.id, r]));
    const load = {},
      old = {};
    for (const e of people) {
      e.time = rand() < 0.18 ? { [date]: 'Planned leave' } : {};
      e.off = rand() < 0.12 ? [4] : [];
      e.pref = rand() < 0.36 ? 4 : -1;
      e.slots = rand() < 0.1 ? ['PM'] : ['AM', 'PM'];
      e.skills = rand() < 0.5 ? ['q0'] : [];
      load[e.id] = Math.floor(rand() * 60);
    }
    for (const r of rules) {
      r.owners = people.filter(() => rand() < 0.46).map((e) => e.id);
      r.min = rand() < 0.4 ? 2 : 1;
      old[r.id] = people.filter(() => rand() < 0.16).map((e) => e.id);
    }
    // Enumerate each employee's independent choice of idle or one valid queue.
    // The reference never calls the engine's cost, eligibility or validation functions.
    let best = [0, 0, 0, 0, 0];
    const eligible = (e, r) =>
      !e.time[date] &&
      !e.off.includes(4) &&
      e.slots.includes('AM') &&
      (r.owners.includes(e.id) || (e.pod === db.brands[r.brand].pod && e.skills.includes('q0')));
    function assign(score, e, r) {
      return [
        score[0] - 1,
        score[1] + Number(!old[r.id].includes(e.id)),
        score[2] + Number(!r.owners.includes(e.id)),
        score[3] + Number(e.pref === 4),
        score[4] + load[e.id],
      ];
    }
    const counts = rules.map(() => 0);
    function visit(j, score) {
      if (j === people.length) {
        if (better(score, best)) best = score;
        return;
      }
      visit(j + 1, score);
      const e = people[j];
      rules.forEach((r, k) => {
        if (counts[k] >= r.min || !eligible(e, r)) return;
        counts[k]++;
        visit(j + 1, assign(score, e, r));
        counts[k]--;
      });
    }
    visit(0, [0, 0, 0, 0, 0]);
    const result = P.match(db, date, 'AM', load, old);
    let actual = [0, 0, 0, 0, 0];
    const used = new Set();
    for (const [key, ids] of Object.entries(result)) {
      const rule = db.rules[key];
      assert.ok(ids.length <= rule.min);
      for (const id of ids) {
        assert.ok(!used.has(id) && eligible(db.people[id], rule));
        used.add(id);
        actual = assign(actual, db.people[id], rule);
      }
    }
    assert.deepEqual(actual, best, 'case ' + i);
  }
});
test('Invariants · 100 randomized monthly rosters across varied dates, skills and closures', () => {
  const rand = random(1928);
  for (let i = 0; i < 100; i++) {
    const s = sample(),
      month = new Date(Date.UTC(2026, i, 1)).toISOString().slice(0, 7);
    const days = P.dates(month);
    for (const d of days) if (rand() < 0.1) s.holidays[d] = 'Closed';
    for (const e of Object.values(s.people)) {
      if (rand() < 0.32) e.slots = rand() < 0.5 ? ['PM'] : ['AM'];
      for (const d of days)
        if (rand() < 0.065) e.time[d] = rand() < 0.5 ? 'Planned leave' : 'Comp-off';
    }
    for (const r of Object.values(s.rules)) {
      if (rand() < 0.17) r.min = 2;
      if (rand() < 0.25) r.special[days[1]] = 0;
    }
    const plan = P.generate(s, month),
      a = P.audit(s, month, plan);
    let required = 0,
      filled = 0,
      gaps = 0;
    for (const d of days) {
      const seen = new Set(),
        day = new Date(d + 'T00:00Z').getUTCDay();
      for (const r of Object.values(s.rules)) {
        const closed =
          r.calendar !== 'always' && (s.holidays[d] || (r.calendar === 'six' && day === 0));
        const n = r.special[d] ?? (closed ? 0 : (r.week[day] ?? r.min));
        const ids = plan[d][r.id] || [];
        assert.ok(ids.length <= n);
        required += n;
        filled += ids.length;
        if (n > ids.length) gaps++;
        for (const id of ids) {
          const e = s.people[id],
            pair = id + '/' + r.slot;
          assert.ok(!seen.has(pair));
          seen.add(pair);
          assert.ok(!e.time[d] && !e.off.includes(day) && e.slots.includes(r.slot));
          assert.ok(
            r.owners.includes(id) || (s.brands[r.brand].pod === e.pod && e.skills.includes(r.proc)),
          );
        }
      }
    }
    assert.deepEqual(
      [a.needed, a.filled, a.gaps.length, a.errors.length],
      [required, filled, gaps, 0],
    );
    assert.equal(
      a.gaps.reduce((sum, g) => sum + g.n - g.count, 0),
      required - filled,
    );
    assert.equal(a.ready, required === filled);
  }
});

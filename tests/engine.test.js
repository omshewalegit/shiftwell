const test = require('node:test');
const assert = require('node:assert/strict');
const { dates, weekday, demand, match, inspect, generate, block } = require('../engine');
const sample = require('../sample');
const month = '2027-01',
  jan7 = '2027-01-07',
  jan19 = '2027-01-19';

test('80% dedicated brands, many-to-many assignments and relief pool', () => {
  const db = sample();
  const owners = Object.keys(db.brands).map(
    (b) =>
      new Set(
        Object.values(db.rules)
          .filter((r) => r.brand === b)
          .flatMap((r) => r.owners),
      ).size,
  );
  assert.equal(Object.keys(db.people).length, 40);
  assert.equal(owners.length, 25);
  assert.equal(owners.filter((n) => n === 1).length, 20);
  assert.ok(owners.every((n) => n > 0 && n <= 3));
  assert.equal(
    new Set(
      Object.values(db.rules)
        .filter((r) => r.owners.includes('e26'))
        .map((r) => r.brand),
    ).size,
    2,
  );
});
test('leap days, year boundaries and local timezone independence', () => {
  assert.equal(dates('2028-02').length, 29);
  assert.equal(dates('2027-02').length, 28);
  assert.equal(dates('2027-12').at(-1), '2027-12-31');
  assert.equal(weekday('2027-01-03'), 0);
});
test('client calendars and explicit date overrides including zero', () => {
  const db = sample(),
    { r0, r1, r2, r35 } = db.rules;
  assert.deepEqual(
    [r0, r1, r2].map((r) => demand(db, r, '2027-01-03')),
    [1, 0, 1],
  );
  assert.deepEqual(
    [r0, r1, r2].map((r) => demand(db, r, '2027-01-26')),
    [1, 0, 0],
  );
  r1.special['2027-01-26'] = 2;
  assert.equal(demand(db, r1, '2027-01-26'), 2);
  r0.special[jan7] = 0;
  assert.equal(demand(db, r0, jan7), 0);
  assert.equal(demand(db, r35, '2027-01-03'), 1);
  assert.equal(demand(db, r35, '2027-01-09'), 3);
});
test('seed audit catches the exact shortage and no invalid assignments', () => {
  const db = sample(),
    plan = generate(db, month);
  const audit = dates(month).map((d) => inspect(db, d, plan[d]));
  assert.equal(
    audit.reduce((n, a) => n + a.needed, 0),
    1285,
  );
  assert.equal(
    audit.reduce((n, a) => n + a.filled, 0),
    1284,
  );
  assert.deepEqual(
    audit.flatMap((a) => a.gaps.map((g) => [g.d, g.r.id])),
    [[jan19, 'r42']],
  );
  assert.ok(audit.every((a) => !a.errors.length));
  assert.deepEqual(plan, generate(db, month));
});
test('one absence exposes both single-owner duties, repair preserves other days', () => {
  const db = sample(),
    plan = generate(db, month);
  db.people.e0.time[jan7] = 'Planned leave';
  const a = inspect(db, jan7, plan[jan7]);
  assert.equal(a.errors.length, 2);
  assert.deepEqual(
    a.gaps.map((g) => g.r.id),
    ['r0', 'r1'],
  );
  const next = generate(db, month, plan, [jan7]);
  for (const d of dates(month)) if (d !== jan7) assert.deepEqual(next[d], plan[d]);
  const repaired = inspect(db, jan7, next[jan7]);
  assert.equal(repaired.gaps.length, 0);
  assert.equal(repaired.busy.e0, undefined);
  assert.deepEqual(next[jan7].r0, ['e32']);
  assert.deepEqual(next[jan7].r1, ['e33']);
});
test('two brands lose coverage when a cross-brand employee is unavailable', () => {
  const db = sample(),
    plan = generate(db, month);
  db.people.e26.time['2027-01-05'] = 'Unavailable';
  const a = inspect(db, '2027-01-05', plan['2027-01-05']);
  assert.deepEqual(a.gaps.map((g) => g.r.brand).sort(), ['b22', 'b23']);
});
test('multi-owner event can use a qualified third backup, never double counts', () => {
  const db = sample(),
    d = '2027-01-09';
  const plan = match(db, d, 'AM');
  assert.equal(new Set(plan.r35).size, 3);
  assert.ok(plan.r35.includes('e33'));
  db.people.e33.time[d] = 'Comp-off';
  const next = match(db, d, 'AM');
  assert.equal(next.r35.length, 2);
});
test('hard off, leave, comp-off and shift limits exclude candidates', () => {
  const db = sample(),
    e = db.people.e0;
  e.slots = ['PM'];
  assert.equal(block(db, e, db.rules.r0, jan7), 'Shift unavailable');
  assert.equal(block(db, e, db.rules.r1, '2027-01-03'), 'Weekly off');
  for (const reason of ['Planned leave', 'Comp-off', 'Unavailable']) {
    e.time[jan7] = reason;
    assert.equal(block(db, e, db.rules.r1, jan7), reason);
  }
});
test('preferred off yields to hard coverage and is reported', () => {
  const db = sample(),
    d = '2027-01-02';
  const a = inspect(db, d, match(db, d, 'AM'));
  assert.ok(a.preferences.some((x) => x.id === 'e0'));
  assert.ok(a.busy.e0.AM);
});
test('same-shift collision, closed work and wrong pod rejected independently', () => {
  const db = sample();
  db.rules.r2.owners.push('e0');
  const a = inspect(db, jan7, { r0: ['e0'], r2: ['e0'], r1: ['e0'], r7: ['e34'] });
  assert.match(a.errors[0].reason, /Already scheduled/);
  assert.equal(a.errors.length, 2);
  assert.equal(a.filled, 2);
  assert.equal(inspect(db, '2027-01-26', { r1: ['e0'] }).filled, 0);
});
test('a new staffing minimum creates an immediate measurable gap', () => {
  const db = sample(),
    plan = generate(db, month);
  db.rules.r0.min = 3;
  const g = inspect(db, jan7, plan[jan7]).gaps[0];
  assert.equal(g.n - g.count, 2);
});
test('training approval closes last gap and preserves the other shift', () => {
  const db = sample(),
    plan = generate(db, month);
  assert.ok(block(db, db.people.e29, db.rules.r42, jan19));
  db.people.e29.skills.push('q0');
  const next = generate(db, month, plan, [jan19]);
  const a = inspect(db, jan19, next[jan19]);
  assert.equal(a.gaps.length, 0);
  assert.deepEqual(Object.keys(a.busy.e29).sort(), ['AM', 'PM']);
});
test('residual path moves a generalist instead of stranding the specialist', () => {
  const db = sample(),
    { r0, r2 } = db.rules;
  db.rules = { r0, r2 };
  db.people = { e0: db.people.e0, e1: db.people.e1 };
  r0.owners = ['e0', 'e1'];
  r2.owners = ['e0'];
  assert.deepEqual(match(db, jan7, 'AM', {}, { r0: ['e0'] }), { r0: ['e1'], r2: ['e0'] });
});
test('exact maximum coverage agrees with exhaustive search on 100 small cases', () => {
  let seed = 89;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  for (let i = 0; i < 100; i++) {
    const db = sample();
    db.people = Object.fromEntries(Object.entries(db.people).slice(0, 5));
    db.rules = Object.fromEntries(['r0', 'r2', 'r4', 'r6'].map((k) => [k, db.rules[k]]));
    const rules = Object.values(db.rules);
    for (const r of rules) {
      r.owners = Object.keys(db.people).filter(() => rand() < 0.47);
      r.min = rand() < 0.5 ? 1 : 2;
    }
    function best(j, used) {
      if (j === rules.length) return 0;
      const r = rules[j];
      let max = 0;
      for (let mask = 0; mask < 1 << r.owners.length; mask++) {
        const picked = r.owners.filter((_, k) => mask & (1 << k));
        if (picked.length <= r.min && !picked.some((id) => used.includes(id)))
          max = Math.max(max, picked.length + best(j + 1, used.concat(picked)));
      }
      return max;
    }
    assert.equal(Object.values(match(db, jan7, 'AM')).flat().length, best(0, []));
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const P = require('../engine');
const { validate } = require('../schema');
const seed = require('../sample');
const jan = '2027-01',
  d = jan + '-07';
function miniature() {
  const s = seed();
  s.people = { e0: s.people.e0 };
  s.rules = { r0: s.rules.r0 };
  s.brands = { b0: s.brands.b0 };
  return s;
}
for (const [m, n] of [
  ['2027-02', 28],
  ['2028-02', 29],
  ['2027-04', 30],
  ['2027-12', 31],
  ['2100-02', 28],
  ['2000-02', 29],
]) {
  test('Calendar · ' + m + ' generates ' + n + ' civil days', () => {
    const s = miniature(),
      plan = P.generate(s, m);
    const ds = Object.keys(plan);
    assert.equal(ds.length, n);
    assert.equal(ds[0], m + '-01');
    assert.equal(ds.at(-1), m + '-' + n);
    const a = P.audit(s, m, plan);
    assert.equal(a.needed, n);
    assert.equal(
      a.gaps.length,
      ds.filter((day) => new Date(day + 'T00:00Z').getUTCDay() === 0).length,
    );
  });
}
test('Calendar · every start weekday, first and last partial weeks', () => {
  const first = new Set();
  for (let i = 0; i < 24; i++) {
    const m = new Date(Date.UTC(2027, i, 1)).toISOString().slice(0, 7);
    const s = miniature(),
      p = P.generate(s, m);
    first.add(P.weekday(m + '-01'));
    for (const [date, assignments] of Object.entries(p)) {
      assert.equal(!!assignments.r0, new Date(date + 'T12:00Z').getUTCDay() !== 0);
    }
  }
  assert.equal(first.size, 7);
});
test('Calendar · reject invalid months and rollover dates', () => {
  for (const m of [
    undefined,
    2027,
    '1899-12',
    '2027-00',
    '2027-13',
    '0000-01',
    '2027-1',
    ' 2027-02',
    '10000-01',
  ])
    assert.throws(() => P.generate(seed(), m), RangeError);
  for (const date of ['2027-02-29', '2028-04-31', '2028-01-32', '2027-12-00', 'not a date', null])
    assert.equal(P.validDate(date), false);
  assert.throws(() => P.match(seed(), d, 'NIGHT'), RangeError);
  assert.deepEqual(P.dateRange('2027-02-29', d), []);
  assert.deepEqual(P.dateRange('2027-02-20', d), []);
  assert.equal(P.dateRange('2028-01-01', '2028-12-31').length, 366);
  assert.deepEqual(P.dateRange('2028-01-01', '2029-01-01'), []);
});
test('Calendar · Sunday holiday, adjacent weekdays and another holiday that week', () => {
  const s = seed();
  for (const date of ['2027-01-03', '2027-01-04', '2027-01-05', '2027-01-08']) {
    s.holidays[date] = 'Holiday';
    assert.deepEqual(
      ['r0', 'r1', 'r2'].map((k) => P.demand(s, s.rules[k], date)),
      [1, 0, 0],
    );
  }
});
test('Calendar · timezone and daylight saving cannot change the plan', () => {
  const run = (TZ) =>
    execFileSync(
      process.execPath,
      [
        '-e',
        `const P=require('./engine');const s=require('./sample')();process.stdout.write(JSON.stringify(P.generate(s,'2027-03')))`,
      ],
      { env: { ...process.env, TZ }, encoding: 'utf8' },
    );
  const reference = run('UTC');
  for (const tz of ['America/Los_Angeles', 'Asia/Kolkata', 'Pacific/Kiritimati'])
    assert.equal(run(tz), reference);
});
test('Leave · cross-month absence and December rollover', () => {
  const s = miniature(),
    days = P.dateRange('2027-12-30', '2028-01-02');
  assert.equal(days.length, 4);
  for (const day of days) s.people.e0.time[day] = 'Planned leave';
  for (const m of ['2027-12', '2028-01']) {
    const plan = P.generate(s, m);
    for (const day of days.filter((x) => x.startsWith(m))) assert.deepEqual(plan[day], {});
  }
});
test('Availability · no shifts, outside employment, inclusive start and end', () => {
  const s = miniature(),
    e = s.people.e0;
  e.start = '2027-01-06';
  e.end = '2027-01-08';
  const a = P.audit(s, jan, P.generate(s, jan));
  assert.equal(a.filled, 3);
  assert.deepEqual(Object.keys(a.days[d].busy), ['e0']);
  e.slots = [];
  assert.equal(P.audit(s, jan, P.generate(s, jan)).filled, 0);
  e.slots = ['AM'];
  e.start = e.end = '';
  for (const day of P.dates(jan)) e.time[day] = 'Unavailable';
  assert.equal(P.audit(s, jan, P.generate(s, jan)).gaps.length, 31);
});
test('Staffing · no owner, zero resources, and no rules cannot be signed off', () => {
  const s = miniature();
  s.people = {};
  s.rules.r0.owners = [];
  const a = P.audit(s, jan, P.generate(s, jan));
  assert.equal(a.filled, 0);
  assert.equal(a.needed, 31);
  assert.ok(a.setup.length);
  assert.equal(a.ready, false);
  s.rules = {};
  assert.equal(P.audit(s, jan).setup.length, 1);
  s.brands = {};
  assert.equal(P.audit(s, jan).ready, false);
  assert.doesNotThrow(() => validate(s));
});
test('Staffing · competition for a single remaining eligible backup', () => {
  const s = miniature();
  s.people.e0.skills = ['q0'];
  s.rules.r0.owners = [];
  s.brands.b1 = { id: 'b1', name: 'Second', pod: 'p0' };
  s.rules.r1 = { ...s.rules.r0, id: 'r1', brand: 'b1', min: 2 };
  const plan = P.match(s, d, 'AM');
  const a = P.inspect(s, d, plan);
  assert.equal(a.needed, 3);
  assert.equal(a.filled, 1);
  assert.equal(
    a.gaps.reduce((sum, g) => sum + g.n - g.count, 0),
    2,
  );
  const missing = a.gaps[0];
  assert.ok(P.candidates(s, missing.r, d, a).every((x) => x.reason));
});
test('Staffing · partial coverage, exact missing seats, no double-count on duplicated duty', () => {
  const s = miniature();
  s.rules.r0.min = 99;
  const a = P.inspect(s, d, { r0: ['e0', 'e0', 'e888'], bad: ['e0'], r1: null });
  assert.equal(a.filled, 1);
  assert.equal(a.errors.length, 4);
  assert.equal(a.gaps[0].n - a.gaps[0].count, 98);
  assert.equal(P.block(s, null, s.rules.r0, d), 'Unknown employee');
  assert.equal(P.block(s, s.people.e0, null, d), 'Unknown duty');
  assert.equal(P.percent(99999, 100000), '99.99%');
  assert.equal(P.percent(0, 0), '—');
  assert.equal(P.percent(100, 100), '100%');
});
test('Staffing · unassigned employee may be idle but never recommended', () => {
  const s = miniature();
  s.people.e1 = seed().people.e1;
  const a = P.inspect(s, d);
  assert.deepEqual(
    P.candidates(s, s.rules.r0, d, a).map((x) => x.e.id),
    ['e0'],
  );
  assert.equal(P.inspect(s, d, { r0: ['e1'] }).filled, 0);
});
test('Backups · mandatory exclusions, day capacity and month load drive ranking', () => {
  const s = seed(),
    r = s.rules.r0;
  s.people.e0.time[d] = 'Comp-off';
  let a = P.inspect(s, d);
  const rank = () => P.candidates(s, r, d, a, { e32: 20, e33: 5 });
  assert.deepEqual(
    rank()
      .filter((x) => !x.reason)
      .map((x) => x.e.id),
    ['e33', 'e32'],
  );
  assert.equal(rank().at(-1).reason, 'Comp-off');
  s.people.e33.pref = P.weekday(d);
  assert.equal(rank()[0].e.id, 'e32');
  a = P.inspect(s, d, { r7: ['e32'], r1: ['e33'] });
  assert.equal(rank()[0].capacity, 1);
  assert.match(rank().find((x) => x.e.id === 'e32').reason, /Busy/);
  a = P.inspect(s, d, { r0: ['e32'] });
  assert.ok(rank().every((x) => x.reason));
});
test('Repair · maximum coverage takes priority over keeping an incumbent, then minimize movement', () => {
  const s = seed();
  const plan = P.generate(s, jan);
  const stable = P.generate(s, jan, plan);
  for (const day of Object.keys(plan))
    for (const [k, staff] of Object.entries(plan[day]))
      assert.deepEqual(new Set(stable[day][k]), new Set(staff));
  const changed = P.generate(s, jan, plan, []);
  assert.deepEqual(changed, plan);
});
test('Staffing · reject malformed calendars, negative, fractional and excessive demand', () => {
  const s = seed();
  for (const bad of [0, -1, 1.1, 100, NaN, null, '1'])
    assert.throws(() => P.demand(s, { ...s.rules.r0, min: bad }, d));
  assert.throws(() => P.demand(s, { ...s.rules.r0, calendar: 'unexpected' }, d));
  assert.throws(() => P.demand(s, { ...s.rules.r0, special: { [d]: -2 } }, d));
});
const invalid = [
  ['empty name', (s) => (s.people.e0.name = ' ')],
  ['duplicate name', (s) => (s.people.e1.name = ' aanya   SHAH ')],
  ['duplicate owner', (s) => s.rules.r0.owners.push('e0')],
  ['duplicate rule', (s) => (s.rules.r2 = { ...s.rules.r0, id: 'r2' })],
  ['unknown pod', (s) => delete s.pods.p0],
  ['missing employee', (s) => delete s.people.e0],
  ['invalid key', (s) => (s.people.e0.id = 'invalid')],
  ['invalid holiday', (s) => (s.holidays['2027-02-29'] = 'Leap')],
  ['invalid leave', (s) => (s.people.e0.time[d] = 'Unknown')],
  ['invalid week', (s) => (s.rules.r0.week[7] = 1)],
  ['invalid preferred off', (s) => (s.people.e0.pref = 9)],
  ['invalid skills', (s) => (s.people.e0.skills = ['q999'])],
  ['invalid shift', (s) => (s.people.e0.slots = ['Evening'])],
  ['duplicate shift', (s) => (s.people.e0.slots = ['AM', 'AM'])],
  ['bad dates', (s) => Object.assign(s.people.e0, { start: '2028-01-01', end: d })],
  ['invalid override', (s) => (s.rules.r0.special[d] = -1)],
  ['bad calendar', (s) => (s.rules.r0.calendar = 'bad')],
  ['invalid month record', (s) => (s.months[jan] = {})],
  ['unexpected final', (s) => (s.final[jan] = true)],
  ['extra state', (s) => (s.extra = true)],
  ['missing map', (s) => (s.pods = null)],
];
for (const [issue, change] of invalid)
  test('Schema · ' + issue, () => {
    const s = seed();
    change(s);
    assert.throws(() => validate(s));
  });
test('Schema · rejects a double booking in saved data and invalidates a false final', () => {
  const s = seed();
  s.months[jan] = P.generate(s, jan);
  validate(s);
  s.months[jan][d].r2 = ['e0'];
  assert.throws(() => validate(s));
  s.months[jan] = P.generate(s, jan);
  s.final[jan] = true;
  assert.throws(() => validate(s));
});

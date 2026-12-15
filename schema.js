// One trust boundary for browser storage, API writes and API reads.
const RosterSchema = (() => {
  const P = typeof module === 'object' ? require('./engine') : Planner;
  function check(condition, reason = 'Invalid workspace data') {
    if (!condition) throw new TypeError(reason);
  }
  const record = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
  function fields(row, required, optional = '') {
    const keys = required.split(' '),
      allowed = new Set([...keys, ...optional.split(' ').filter(Boolean)]);
    check(
      record(row) &&
        keys.every((k) => Object.hasOwn(row, k)) &&
        Object.keys(row).every((k) => allowed.has(k)),
    );
  }
  const between = (n, min, max) => Number.isInteger(n) && min <= n && n <= max;
  const map = (m, key, value) => {
    check(record(m));
    for (const [k, v] of Object.entries(m)) check(key(k) && value(v));
  };
  const ref = (table) => (id) => typeof id === 'string' && Object.hasOwn(table, id);
  const unique = (arr, test) =>
    Array.isArray(arr) && new Set(arr).size === arr.length && arr.every(test);
  const name = (v) =>
    typeof v === 'string' &&
    v.trim().length > 0 &&
    v.length <= 100 &&
    !/[\u0000-\u001f\u007f]/.test(v);
  const slot = (s) => s === 'AM' || s === 'PM';
  const date = P.validDate;
  const off = (t) => ['Planned leave', 'Comp-off', 'Unavailable', 'Weekly off'].includes(t);
  function validate(db) {
    fields(db, 'pods people brands procs rules holidays months final');
    for (const table of ['pods', 'people', 'brands', 'procs', 'rules']) {
      check(record(db[table]));
      const names = new Set();
      for (const [id, x] of Object.entries(db[table])) {
        check(/^[a-z]\d{1,24}$/.test(id) && x?.id === id, 'Invalid record identifier');
        if (table === 'rules') continue;
        check(name(x.name), 'Enter a valid name of up to 100 characters.');
        const key = x.name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
        check(!names.has(key), 'Names must be unique.');
        names.add(key);
        if (table === 'pods') {
          fields(x, 'id name lead');
          check(name(x.lead), 'Invalid pod lead');
        }
        if (table === 'procs') fields(x, 'id name');
        if (table === 'brands') fields(x, 'id name pod');
        if (['brands', 'people'].includes(table)) check(ref(db.pods)(x.pod), 'Unknown pod');
        if (table === 'people') {
          fields(x, 'id name pod off pref slots skills time', 'start end');
          check(
            unique(x.off, (n) => between(n, 0, 6)) &&
              between(x.pref, -1, 6) &&
              unique(x.slots, slot) &&
              unique(x.skills, ref(db.procs)),
            'Invalid availability or qualification',
          );
          for (const d of [x.start, x.end])
            check(d === undefined || d === '' || date(d), 'Invalid employment date');
          check(!x.start || !x.end || x.start <= x.end, 'End date precedes start date.');
          map(x.time, date, off);
        }
      }
    }
    const duties = new Set();
    for (const r of Object.values(db.rules)) {
      fields(r, 'id brand proc slot calendar min owners week special');
      check(
        ref(db.brands)(r.brand) &&
          ref(db.procs)(r.proc) &&
          slot(r.slot) &&
          unique(r.owners, ref(db.people)),
        'Check the duty and its owners.',
      );
      const key = [r.brand, r.proc, r.slot].join('/');
      check(!duties.has(key), 'Duplicate staffing rule');
      duties.add(key);
      check(
        ['always', 'daily', 'six'].includes(r.calendar) && between(r.min, 1, 99),
        'Staffing must be 1 to 99.',
      );
      map(
        r.week,
        (k) => /^[0-6]$/.test(k),
        (n) => between(n, 0, 99),
      );
      map(r.special, date, (n) => between(n, 0, 99));
    }
    map(db.holidays, date, name);
    map(
      db.final,
      (m) => Object.hasOwn(db.months, m),
      (b) => typeof b === 'boolean',
    );
    for (const [m, plan] of Object.entries(db.months)) {
      const ds = P.dates(m);
      check(record(plan) && Object.keys(plan).length === ds.length, 'Incomplete roster');
      for (const d of ds) {
        check(Object.hasOwn(plan, d), 'Invalid day in roster');
        map(plan[d], ref(db.rules), (ids) => unique(ids, ref(db.people)));
      }
      const audit = P.audit(db, m, plan);
      check(!audit.errors.length, 'Ineligible or overlapping duties');
      check(!db.final[m] || audit.ready, 'A final roster must pass validation');
    }
    return db;
  }
  return { validate };
})();
if (typeof module === 'object') module.exports = RosterSchema;

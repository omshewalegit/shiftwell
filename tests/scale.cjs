// Each group of 10 has 5 single-owner accounts, one 3-owner account and 2 relief staff.
// Staggered rest, absence and second shifts make this a sparse operational workload.
function scale(n) {
  const s = require('../sample')();
  s.people = {};
  s.rules = {};
  s.pods = {};
  s.brands = {};
  for (let p = 0; p < n / 10; p++) {
    const pod = 'p' + p;
    s.pods[pod] = { id: pod, name: 'Pod ' + p, lead: 'Lead ' + p };
    const emp = (j) => 'e' + (10 * p + j);
    for (let i = 0; i < 10; i++) {
      const id = emp(i);
      s.people[id] = {
        id,
        pod,
        name: 'Employee ' + id,
        off: [(i + p) % 7],
        pref: (i + 4) % 7,
        slots: ['AM', 'PM'],
        skills: i >= 8 ? Object.keys(s.procs) : [],
        time:
          i < 2
            ? {
                ['2027-01-' + String(10 + (p % 12)).padStart(2, '0')]: i
                  ? 'Comp-off'
                  : 'Planned leave',
              }
            : {},
      };
    }
    for (let i = 0; i < 6; i++) {
      const brand = 'b' + (6 * p + i);
      s.brands[brand] = { id: brand, pod, name: 'Brand ' + brand };
      function add(proc, slot, owners, min, calendar) {
        const id = 'r' + (12 * p + i * 2 + (slot === 'PM' ? 1 : 0));
        s.rules[id] = { id, brand, proc, slot, owners, min, calendar, week: {}, special: {} };
      }
      add(
        'q0',
        'AM',
        i === 5 ? [emp(5), emp(6), emp(7)] : [emp(i)],
        i === 5 ? 2 : 1,
        ['always', 'daily', 'six'][i % 3],
      );
      add('q' + ((i % 3) + 1), 'PM', i === 5 ? [emp(6), emp(7)] : [emp(i)], 1, 'six');
    }
  }
  return s;
}
module.exports = scale;
if (require.main === module) process.stdout.write(JSON.stringify(scale(Number(process.argv[2]))));

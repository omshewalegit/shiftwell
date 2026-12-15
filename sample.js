function sample() {
  const db = {
    people: {},
    pods: {},
    brands: {},
    procs: {},
    rules: {},
    holidays: { '2027-01-14': 'Harvest holiday', '2027-01-26': 'Republic Day' },
    months: {},
    final: {},
  };
  const names =
    'Aanya Shah,Rohan Kapoor,Meera Iyer,Arjun Das,Sana Khan,Kabir Sethi,Riya Bose,Dev Joshi,Neha Patil,Ishaan Roy,Tara Nair,Rahul Dev,Kavya Rao,Manav Jain,Diya Sen,Aditya Shah,Anika Paul,Rishi Mehta,Sia Bhat,Ved Naik,Priya Kulkarni,Sameer Singh,Anjali Rao,Mohit Kumar,Lavanya Das,Nikhil Patel,Avantika Rao,Kiran Gill,Ira Anand,Yash Verma,Anup Roy,Saloni Jain,Naina Sharma,Aman Gupta,Maya Reddy,Vivek Rao,Ritu Sen,Varun Pal,Simran Kaur,Neil Bose'.split(
      ',',
    );
  const brands =
    'Bloom & Co,Clayhouse,Nova Skin,Stride Lab,Cedar Home,Silk Road,Kind Roots,Good Grains,Terra Tea,Paper Moon,Indigo Lane,Nest & Nook,Chai Theory,Evo Gear,True Leaf,Dune Studio,Sunloom,Green Jar,Plum Edit,Kin Coffee,Urban Thread,Pet Parade,Halo Beauty,Drift Shoes,Amber Living'.split(
      ',',
    );
  ['Orchid', 'Cedar', 'Lotus', 'Maple'].forEach(
    (name, i) => (db.pods['p' + i] = { id: 'p' + i, name, lead: names[i + 20] }),
  );
  ['Customer support', 'Cart recovery', 'NDR', 'Retention'].forEach(
    (name, i) => (db.procs['q' + i] = { id: 'q' + i, name }),
  );
  const pods = [0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 0, 0];
  names.forEach((name, i) => {
    const relief = i >= 32;
    const pod = i < 20 ? i % 4 : relief ? Math.floor((i - 32) / 2) : pods[i - 20];
    db.people['e' + i] = {
      id: 'e' + i,
      name,
      pod: 'p' + pod,
      off: [relief ? (i % 2 ? 3 : 6) : i < 20 ? (i % 5 === 1 ? 2 : 0) : [0, 2, 4][i % 3]],
      pref: i % 6 === 0 ? 6 : -1,
      slots: ['AM', 'PM'],
      skills: relief ? Object.keys(db.procs) : [],
      time: {},
    };
  });
  const add = (i, q, slot, calendar, ids, min = 1) => {
    const id = 'r' + Object.keys(db.rules).length;
    db.rules[id] = {
      id,
      brand: 'b' + i,
      proc: 'q' + q,
      slot,
      calendar,
      owners: ids.map((x) => 'e' + x),
      min,
      week: {},
      special: {},
    };
    return db.rules[id];
  };
  brands.forEach((name, i) => {
    db.brands['b' + i] = {
      name,
      id: 'b' + i,
      pod: 'p' + (i < 20 ? i % 4 : [0, 1, 2, 3, 0][i - 20]),
    };
    if (i < 20) {
      add(i, 0, 'AM', i % 5 === 0 ? 'always' : i % 5 === 1 ? 'daily' : 'six', [i]);
      if (i % 4 !== 3) add(i, 1 + (i % 3), 'PM', i % 5 === 1 ? 'daily' : 'six', [i]);
    }
  });
  const priority = add(20, 0, 'AM', 'always', [20, 21, 22], 2);
  priority.week[0] = 1;
  priority.special['2027-01-09'] = 3;
  add(20, 1, 'PM', 'six', [21]);
  add(20, 2, 'PM', 'daily', [20, 22]);
  add(21, 0, 'AM', 'daily', [23, 24], 2);
  add(21, 3, 'PM', 'six', [25]);
  [26, 28, 30].forEach((p, j) => {
    add(22 + j, 0, 'AM', 'six', [p]);
    add(22 + j, 2, 'PM', 'always', [p + 1]);
  });
  // One cross-brand specialist covers two non-overlapping responsibilities.
  add(23, 3, 'PM', 'six', [26]);
  db.people.e3.time['2027-01-04'] = 'Planned leave';
  db.people.e4.time['2027-01-08'] = 'Comp-off';
  db.people.e2.time['2027-01-11'] = 'Unavailable';
  db.people.e1.time['2027-01-15'] = 'Planned leave';
  db.people.e20.time['2027-01-09'] = 'Planned leave';
  db.people.e7.time['2027-01-19'] = 'Planned leave';
  return db;
}
if (typeof module !== 'undefined') module.exports = sample;

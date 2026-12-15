const test = require('node:test');
const assert = require('node:assert/strict');
const { w, doc, el, click, state, submit, change } = require('./dom.cjs');
const key = 'shiftwell-v1';
function reset() {
  click('help');
  click('reset');
  submit();
}
function send() {
  click('#form [type=submit]');
}
test('Forms · blank names, normalized duplicates and invalid staffing', () => {
  click('nav:Team');
  click('edit:people');
  assert.equal(el('#form').checkValidity(), false);
  change('[name=title]', '  Aanya    Shah ');
  send();
  assert.match(el('#error').textContent, /unique/);
  assert.equal(Object.keys(state().db.people).length, 40);
  click('close');
  click('nav:Rules');
  click('edit:rules:r0');
  for (const n of ['', '0', '-1', '1.5', '100']) {
    change('[name=min]', n);
    assert.ok(!el('#form').checkValidity());
  }
  change('[name=min]', 1);
  click('addRow');
  click('addRow');
  for (const x of doc.querySelectorAll('[name=date]')) x.value = '2027-01-06';
  send();
  assert.match(el('#error').textContent, /override per date/);
  click('close');
});
test('Forms · deleted dependencies, duplicate duty and unowned rule', () => {
  click('nav:Team');
  click('tab:Pods');
  click('edit:pods:p0');
  click('delete:pods:p0');
  assert.match(el('#error').textContent, /in use/);
  click('close');
  click('nav:Rules');
  click('edit:rules');
  send();
  assert.match(el('#error').textContent, /already have a rule/);
  click('close');
  click('edit:rules:r0');
  el('[name=owners][value=e0]').click();
  submit();
  assert.ok(state().summary.setup.some((x) => x.includes('direct owner')));
  assert.equal(state().summary.ready, false);
  click('undo');
});
test('Changes · employee availability, joining boundary and deleted records are revalidated', () => {
  click('nav:Team');
  click('edit:people:e0');
  change('[name=start]', '2027-01-18');
  change('[name=end]', '2027-01-10');
  send();
  assert.match(el('#error').textContent, /precedes/);
  change('[name=end]', '2027-01-25');
  el('[name=slots][value=AM]').click();
  submit();
  const a = state().summary;
  assert.ok(!a.days['2027-01-07'].busy.e0);
  assert.equal(a.days['2027-01-18'].busy.e0.PM.id, 'r1');
  assert.ok(!a.days['2027-01-18'].busy.e0.AM);
  click('undo');
  click('edit:people:e0');
  click('delete:people:e0');
  submit();
  assert.ok(!state().db.people.e0);
  assert.ok(Object.values(state().db.rules).every((r) => !r.owners.includes('e0')));
  assert.ok(Object.values(state().summary.days).every((a) => !a.busy.e0));
  click('undo');
});
test('Forms · edit a leave, protect a comp-off, reject a reversed range and rapid resubmission', () => {
  click('nav:Time off');
  click('edit:time:e3:2027-01-04');
  change('[name=kind]', 'Unavailable');
  submit();
  assert.equal(state().db.people.e3.time['2027-01-04'], 'Unavailable');
  click('leave');
  change('[name=person]', 'e4');
  change('[name=start]', '2027-01-09');
  change('[name=end]', '2027-01-08');
  send();
  assert.match(el('#error').textContent, /chronological/);
  change('[name=start]', '2027-01-05');
  send();
  assert.match(el('#error').textContent, /2027-01-08/);
  assert.equal(state().db.people.e4.time['2027-01-08'], 'Comp-off');
  assert.ok(!state().db.people.e4.time['2027-01-05']);
  click('close');
  click('nav:Team');
  click('edit:people');
  change('[name=title]', 'New employee');
  const button = el('#form [type=submit]');
  button.click();
  button.click();
  assert.equal(Object.keys(state().db.people).length, 41);
});
test('Data safety · display literal names, quote CSV formula-like cells and embedded delimiters', async () => {
  click('nav:Team');
  click('edit:people:e0');
  change('[name=title]', '=Sample, "Team" <b>');
  submit();
  assert.match(el('.list').textContent, /=Sample, "Team" <b>/);
  assert.ok(!doc.querySelector('.list .name b'));
  click('nav:Roster');
  let blob;
  w.URL.createObjectURL = (x) => {
    blob = x;
    return 'blob:test';
  };
  w.HTMLAnchorElement.prototype.click = () => {};
  click('export');
  click('csv:roster');
  const csv = await blob.text();
  assert.ok(csv.includes('"\'=Sample, ""Team"" <b>"'));
  reset();
});
test('Persistence · two tabs, corrupted storage, local quota failure and recovery', () => {
  const sample = JSON.parse(w.localStorage.getItem(key));
  const sendStorage = () =>
    w.dispatchEvent(new w.StorageEvent('storage', { key, newValue: w.localStorage.getItem(key) }));
  const updated = structuredClone(sample);
  updated.people.e0.name = 'Updated in another tab';
  w.localStorage.setItem(key, JSON.stringify(updated));
  click('nav:Team');
  click('edit:people:e0');
  change('[name=title]', 'Stale edit');
  submit();
  assert.equal(state().db.people.e0.name, 'Updated in another tab');
  w.localStorage.setItem(key, 'broken');
  sendStorage();
  assert.match(doc.body.textContent, /Invalid data from another tab/);
  assert.equal(w.localStorage.getItem(key), 'broken');
  w.localStorage.setItem(key, JSON.stringify(sample));
  sendStorage();
  const saved = w.Storage.prototype.setItem;
  try {
    w.Storage.prototype.setItem = () => {
      throw new Error('quota');
    };
    click('nav:Team');
    click('edit:people:e0');
    change('[name=title]', 'Unsaved');
    submit();
    assert.match(doc.body.textContent, /Local storage failed/);
    assert.equal(JSON.parse(w.localStorage.getItem(key)).people.e0.name, 'Aanya Shah');
  } finally {
    w.Storage.prototype.setItem = saved;
  }
  reset();
});
test('Network · cloud errors preserve local state and allow retry', async () => {
  const before = JSON.stringify(state().db);
  for (const status of [0, 409, 413, 503]) {
    w.fetch = async () => {
      if (status === 0) throw new Error('offline');
      return { ok: false, status };
    };
    w.AbortSignal.timeout = () => null;
    click('cloud');
    click('sync:new');
    send();
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(
      el('#error').textContent,
      /Network unavailable|Another save|Too large|storage unavailable/,
    );
    assert.equal(el('#form [type=submit]').disabled, false);
    assert.equal(JSON.stringify(state().db), before);
    click('close');
  }
});
test('Workload totals agree with audited shift counts, route navigation and new month empty state', () => {
  click('nav:Roster');
  click('balance');
  assert.equal(
    [...doc.querySelectorAll('#modal tbody tr')].reduce(
      (n, row) => n + Number(row.cells[2].textContent),
      0,
    ),
    1284,
  );
  click('close');
  click('next');
  assert.match(doc.body.textContent, /No roster/);
  click('prev');
  click('nav:Coverage');
  assert.equal(w.location.hash, '#coverage');
});

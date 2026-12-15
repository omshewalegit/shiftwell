const { JSDOM } = require('jsdom'),
  fs = require('fs'),
  assert = require('node:assert/strict');
const dir = __dirname + '/../';
const dom = new JSDOM(fs.readFileSync(dir + 'index.html', 'utf8'), {
  runScripts: 'outside-only',
  url: 'https://local.test/',
});
const w = dom.window,
  doc = w.document;
w.HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '');
};
w.HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open');
};
w.HTMLElement.prototype.scrollIntoView = w.scrollTo = () => {};
w.setTimeout = () => {};
w.addEventListener('error', (e) => {
  console.log(e.error);
  process.exit(1);
});
w.eval(
  ['icons', 'engine', 'schema', 'cloud', 'sample', 'app']
    .map((k) => fs.readFileSync(dir + k + '.js', 'utf8'))
    .join('\n;\n') + '\nwindow.snapshotState=()=>({db,summary,view,month})',
);
const el = (s) => {
  const x = doc.querySelector(s);
  assert.ok(x, s);
  return x;
};
const click = (a) =>
  el(a.startsWith('#') ? a : '[data-act="' + a + '"]').click();
const change = (s, v) => {
  const x = el(s);
  x.value = v;
  x.dispatchEvent(new w.Event('change', { bubbles: true }));
};
const submit = () => {
  click('#form [type="submit"]');
  if (doc.querySelector('#error')?.textContent)
    throw Error(el('#error').textContent);
};
module.exports = {
  w,
  doc,
  click,
  el,
  change,
  submit,
  state: w.snapshotState,
  dir,
};

const { performance } = require('node:perf_hooks');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const P = require('../engine');
const { validate } = require('../schema');
const scale = require('./scale.cjs');
const now = () => performance.now();
const round = (n) => Number(n.toFixed(2));
const median = (a) => round(a.sort((a, b) => a - b)[Math.floor(a.length / 2)]);
const db = new DatabaseSync(':memory:');
db.exec(fs.readFileSync('drizzle/0000_workspace.sql', 'utf8'));
const put = db.prepare('INSERT OR REPLACE INTO workspaces VALUES(?,1,?,?)');
const get = db.prepare('SELECT snapshot FROM workspaces WHERE key_hash=?');
const key = 'x'.repeat(64);
console.log(
  'people,brands,positions,missing,generate_ms,audit_ms,validate_ms,sqlite_roundtrip_ms,snapshot_bytes,peak_rss_MiB',
);
for (const n of [30, 50, 100, 200, 500]) {
  const s = scale(n),
    m = '2027-01';
  const gen = [],
    check = [],
    integrity = [],
    sql = [];
  let a, buf;
  for (let i = -1; i < 5; i++) {
    const start = now();
    s.months[m] = P.generate(s, m);
    const t1 = now();
    a = P.audit(s, m);
    const t2 = now();
    assert.equal(a.errors.length, 0);
    assert.equal(
      a.gaps.reduce((sum, g) => sum + g.n - g.count, 0),
      a.needed - a.filled,
    );
    validate(s);
    const t3 = now();
    buf = JSON.stringify(s);
    const t4 = now();
    put.run(key, buf, Date.now());
    const back = get.get(key).snapshot;
    const t5 = now();
    assert.equal(back, buf);
    if (i < 0) continue;
    gen.push(t1 - start);
    check.push(t2 - t1);
    integrity.push(t3 - t2);
    sql.push(t5 - t4);
  }
  console.log(
    [
      n,
      Object.keys(s.brands).length,
      a.needed,
      a.needed - a.filled,
      ...[gen, check, integrity, sql].map(median),
      Buffer.byteLength(buf),
      round(process.resourceUsage().maxRSS / 1024),
    ].join(','),
  );
}
db.close();

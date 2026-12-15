// The 256-bit workspace capability is only sent in a header. No public listing.
// One validated snapshot per workspace gives atomic roster and settings changes.
export async function workspace(request, DB, validate) {
  const reply = (status, body) =>
    Response.json(body, {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...(status === 405 ? { Allow: 'GET, PUT, DELETE' } : {}),
      },
    });
  const fail = (status, error) => reply(status, { error });
  const method = request.method;
  if (!['GET', 'PUT', 'DELETE'].includes(method)) return fail(405, 'Method not allowed');
  if (
    request.headers.has('Origin') &&
    request.headers.get('Origin') !== new URL(request.url).origin
  )
    return fail(403, 'Origin mismatch');
  const key = request.headers.get('X-Workspace-Key') || '';
  if (!/^[0-9a-f]{64}$/.test(key)) return fail(401, 'Workspace key required');
  const version = request.headers.get('If-Match');
  if (method !== 'GET' && !/^(0|[1-9][0-9]{0,9})$/.test(version || ''))
    return fail(428, 'Revision required');
  let snapshot;
  if (method === 'PUT') {
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json')
      return fail(415, 'JSON required');
    const max = 1000000;
    if (Number(request.headers.get('Content-Length')) > max)
      return fail(413, 'Workspace too large');
    try {
      let bytes = 0,
        body = '';
      const reader = request.body.getReader(),
        decoder = new TextDecoder('utf-8', { fatal: true });
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > max) {
          await reader.cancel();
          return fail(413, 'Workspace too large');
        }
        body += decoder.decode(value, { stream: true });
      }
      snapshot = JSON.parse(body + decoder.decode());
    } catch {
      return fail(400, 'Unreadable JSON');
    }
    try {
      if (
        Object.keys(snapshot.months).length > 24 ||
        Object.keys(snapshot.people).length > 600 ||
        Object.keys(snapshot.rules).length > 1000 ||
        Object.keys(snapshot.rules).length * Math.max(1, Object.keys(snapshot.months).length) > 3500
      )
        return fail(413, 'Workspace too large');
      validate(snapshot);
    } catch {
      return fail(422, 'Invalid workspace or inconsistent roster');
    }
  }
  try {
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))),
      (b) => b.toString(16).padStart(2, '0'),
    ).join('');
    if (method === 'GET') {
      const row = await DB.prepare('SELECT revision,snapshot FROM workspaces WHERE key_hash=?')
        .bind(hash)
        .first();
      if (!row) return fail(404, 'Workspace not found');
      return reply(200, { revision: row.revision, snapshot: validate(JSON.parse(row.snapshot)) });
    }
    const now = Date.now();
    // Keep the anonymous assessment database bounded. A single conditional
    // insert prevents racing creators from exceeding the row budget.
    const query =
      method === 'DELETE'
        ? DB.prepare('DELETE FROM workspaces WHERE key_hash=? AND revision=?').bind(hash, +version)
        : version === '0'
          ? DB.prepare(
              'INSERT INTO workspaces(key_hash,revision,snapshot,updated_at) SELECT ?,1,?,? WHERE (SELECT count(*) FROM workspaces)<250 ON CONFLICT(key_hash) DO NOTHING',
            ).bind(hash, JSON.stringify(snapshot), now)
          : DB.prepare(
              'UPDATE workspaces SET snapshot=?,revision=revision+1,updated_at=? WHERE key_hash=? AND revision=?',
            ).bind(JSON.stringify(snapshot), now, hash, +version);
    const result = await query.run();
    if (!result.meta.changes && method === 'PUT' && version === '0') {
      const exists = await DB.prepare('SELECT revision FROM workspaces WHERE key_hash=?')
        .bind(hash)
        .first();
      if (!exists) return fail(507, 'Checkpoint capacity reached');
    }
    if (!result.meta.changes)
      return fail(409, 'Workspace changed. Load the latest revision before saving.');
    if (method === 'DELETE') return reply(200, { deleted: true });
    return reply(version === '0' ? 201 : 200, { revision: +version + 1 });
  } catch {
    return fail(503, 'Workspace storage unavailable');
  }
}

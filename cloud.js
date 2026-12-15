// Explicit checkpoints keep the anonymous demo local until the manager opts in.
const Checkpoints = (() => {
  const storageKey = 'shiftwell-checkpoint-v1';
  const valid = (key) => /^[0-9a-f]{64}$/.test(key);
  function current() {
    try {
      const state = JSON.parse(localStorage.getItem(storageKey));
      if (state && valid(state.key) && Number.isSafeInteger(state.revision) && state.revision > 0)
        return state;
    } catch {}
    return null;
  }
  function createKey() {
    return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
  }
  async function request(method, { key, revision }, snapshot) {
    if (!valid(key)) throw new Error('Enter a full 64-character workspace key.');
    const headers = { 'X-Workspace-Key': key };
    if (method !== 'GET') headers['If-Match'] = String(revision);
    if (method === 'PUT') headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetch('/api/workspace', {
        headers,
        method,
        body: JSON.stringify(snapshot),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new Error(
        'Network unavailable. Check the saved version before retrying. Your local roster is unchanged.',
      );
    }
    const errors = {
      507: 'Server checkpoint capacity reached. Keep working locally or update an existing checkpoint.',
      409: 'Another save won. Load the current copy before editing or create a separate checkpoint.',
      413: 'Too large for a shared copy. The local roster is still available.',
      404: 'No checkpoint found. Verify your key and the server address.',
      422: 'This roster did not pass server validation.',
    };
    if (!response.ok)
      throw new Error(
        errors[response.status] ||
          'Checkpoint storage unavailable. Your local roster is unchanged.',
      );
    const data = await response.json();
    if (method === 'GET') RosterSchema.validate(data.snapshot);
    return data;
  }
  function remember(state) {
    if (state) localStorage.setItem(storageKey, JSON.stringify(state));
    else localStorage.removeItem(storageKey);
  }
  return { request, createKey, current, remember, valid };
})();

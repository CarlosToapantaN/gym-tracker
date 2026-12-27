// Optional sync: one JSON file in a private GitHub repository the user owns.
import { clean, merge, shared } from './logic.js';
const API = 'https://api.github.com';

const enc = s => { let b = ''; for (const c of new TextEncoder().encode(s)) b += String.fromCharCode(c); return btoa(b); };
const dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

export async function syncOnce(getState, { repo, token }, fetchFn = fetch) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Repository must look like owner/name.');
  const url = `${API}/repos/${repo}/contents/data.json`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  const call = (u, o = {}) => fetchFn(u, { cache: 'no-store', ...o, headers: { ...headers, ...o.headers } });
  const fail = r => new Error(r.status === 401 ? 'GitHub rejected the token. It may have expired.'
    : r.status === 403 ? 'The token lacks permission for this repository.'
    : r.status === 404 ? 'Repository not found, or the token has no access to it.' : `GitHub error ${r.status}.`);

  for (let attempt = 0; attempt < 3; attempt++) {
    let sha, remote = null;
    const res = await call(url);
    if (res.ok) {
      const f = await res.json();
      sha = f.sha;
      let text = f.content ? dec(f.content) : '';
      if (!text && f.size) { // files over 1 MB come back without content
        const raw = await call(url, { headers: { Accept: 'application/vnd.github.raw+json' } });
        if (!raw.ok) throw fail(raw);
        text = await raw.text();
      }
      remote = clean(JSON.parse(text));
    } else if (res.status === 404) {
      const r = await call(`${API}/repos/${repo}`);
      if (!r.ok) throw fail(r);
      // Workouts are personal: never upload them to a public repository.
      if (!(await r.json()).private) throw new Error('That repository is public. Use a private one.');
    } else throw fail(res);

    // Read the state after the network wait, so sets typed meanwhile are kept.
    const merged = remote ? merge(getState(), remote) : getState();
    const body = JSON.stringify(shared(merged));
    if (remote && body === JSON.stringify(shared(remote))) return merged;
    const put = await call(url, { method: 'PUT', body: JSON.stringify({ message: 'Sync workouts', content: enc(body), ...(sha && { sha }) }) });
    if (put.ok) return remote ? merge(getState(), remote) : getState();
    if (put.status !== 409 && put.status !== 422) throw fail(put);
  }
  throw new Error('Another device is syncing. Try again in a moment.');
}

// Jarvis data lives as JSON files in your private GitHub repo.
// Every change is recorded as a small "operation", shown straight away,
// and saved to GitHub in the background. If the phone is offline or
// someone else changed the file, the operations are simply re-applied
// to the newest copy, so nothing is lost.

export const FILES = {
  shopping: 'data/shopping.json',
  recipes: 'data/recipes.json',
  plan: 'data/plan.json',
};

const DEFAULTS = {
  shopping: { version: 1, items: [] },
  recipes: { version: 1, recipes: [] },
  plan: { version: 1, meals: [] },
};

const clone = (x) => JSON.parse(JSON.stringify(x));
export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
export const nowISO = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

// ---------------------------------------------------------------- settings

export function getSettings() {
  const saved = JSON.parse(localStorage.getItem('jarvis.settings') || '{}');
  const host = location.hostname;
  const guessOwner = host.endsWith('.github.io') ? host.split('.')[0] : '';
  return { owner: saved.owner || guessOwner, repo: saved.repo || 'jarvis-data', token: saved.token || '' };
}

export function saveSettings(s) {
  localStorage.setItem('jarvis.settings', JSON.stringify({ owner: s.owner.trim(), repo: s.repo.trim(), token: s.token.trim() }));
}

export const isConfigured = () => { const s = getSettings(); return !!(s.owner && s.repo && s.token); };

// ---------------------------------------------------------------- GitHub API

const API_TIMEOUT_MS = 20000; // to start answering
const API_BODY_TIMEOUT_MS = 120000; // to finish sending the reply (slow mobile data)

async function api(path, { timeout = API_TIMEOUT_MS, ...options } = {}) {
  const s = getSettings();
  // Give up on a request that hangs (it can happen when iOS pauses the app),
  // so saving and importing never wait for ever. Once GitHub starts answering,
  // the reply gets a longer allowance; aborting a finished request does nothing.
  const controller = new AbortController();
  let timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetchRepo(s, path, options, controller.signal);
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), API_BODY_TIMEOUT_MS);
    return res;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') throw new Error('GitHub took too long to answer. Please try again.');
    throw err;
  }
}

async function fetchRepo(s, path, options, signal) {
  const res = await fetch(`https://api.github.com/repos/${s.owner}/${s.repo}${path ? `/${path}` : ''}`, {
    cache: 'no-store',
    ...options,
    signal,
    headers: {
      Authorization: `Bearer ${s.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {}),
    },
  });
  return res;
}

function decodeBase64(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function readFile(name) {
  const res = await api(`contents/${FILES[name]}`);
  if (res.status === 404) return { data: clone(DEFAULTS[name]), sha: null };
  if (!res.ok) throw new ApiError(res.status);
  const body = await res.json();
  let text;
  if (body.content) text = decodeBase64(body.content);
  else {
    // Over 1 MB GitHub leaves "content" empty, so fetch that exact version by its sha.
    const blob = await api(`git/blobs/${body.sha}`, { headers: { Accept: 'application/vnd.github.raw' } });
    if (!blob.ok) throw new ApiError(blob.status);
    text = await blob.text();
  }
  try {
    return { data: JSON.parse(text), sha: body.sha };
  } catch {
    throw new DataError(`Jarvis couldn't read ${FILES[name]} on GitHub (the file looks damaged).`);
  }
}

// A problem with the saved data itself, not the connection.
export class DataError extends Error {}

async function writeFile(name, data, sha, message) {
  const res = await api(`contents/${FILES[name]}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: encodeBase64(JSON.stringify(data, null, 1) + '\n'), ...(sha ? { sha } : {}) }),
  });
  if (!res.ok) throw new ApiError(res.status);
}

export class ApiError extends Error {
  constructor(status) {
    super(status === 401 ? 'GitHub didn\'t accept your token. Check Settings.'
      : status === 404 ? 'Jarvis can\'t find your data repo. Check Settings.'
      : `GitHub error ${status}`);
    this.status = status;
  }
}

export async function testConnection() {
  if (!isConfigured()) throw new Error('Please fill in your username, data repo and token.');
  const res = await api('');
  if (res.ok) return res.json();
  if (res.status !== 404) throw new ApiError(res.status);
  // The token works but can't see the repo. Work out why, in plain words.
  const s = getSettings();
  let login = '';
  try {
    const me = await fetch('https://api.github.com/user', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${s.token}`, Accept: 'application/vnd.github+json' },
    });
    if (me.ok) login = (await me.json()).login || '';
  } catch { /* offline: fall through to the general message */ }
  const err = new ApiError(404);
  if (login && login.toLowerCase() !== s.owner.toLowerCase()) {
    err.message = `Your token belongs to "${login}", not "${s.owner}". Check the username is spelled right. If it is, make a new token with Resource owner set to ${s.owner}.`;
  } else if (login) {
    err.message = `Your token works, but it can't see "${s.repo}". Check the repo name is spelled right. If it is, make a new token and under Repository access tick ${s.repo}.`;
  }
  throw err;
}

async function startRecipeImport(url, id) {
  const res = await api('actions/workflows/save-recipe.yml/dispatches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { url, id } }),
  });
  if (!res.ok) throw new ApiError(res.status);
}

// ---------------------------------------------------------------- photos

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Couldn\'t read a photo'));
    reader.readAsDataURL(blob);
  });
}

async function apiJSON(path, method, body) {
  const res = await api(path, {
    method,
    timeout: 90000, // photos can take a while to go up on mobile data
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new ApiError(res.status);
  return res.json();
}

// Uploads the photos of one recipe as a single commit to inbox/photos-<id>/,
// which starts one "Save recipe" run that reads them all together.
export class Cancelled extends Error {}

export async function sendPhotos(id, blobs, { isCancelled = () => false } = {}) {
  if (!isConfigured()) throw new Error('Jarvis isn\'t connected to GitHub yet. Check Settings.');
  const folder = `inbox/photos-${id}`;
  const tree = [];
  for (let i = 0; i < blobs.length; i++) {
    if (isCancelled()) throw new Cancelled();
    const { sha } = await apiJSON('git/blobs', 'POST', { content: await blobToBase64(blobs[i]), encoding: 'base64' });
    tree.push({ path: `${folder}/${String(i + 1).padStart(2, '0')}.jpg`, mode: '100644', type: 'blob', sha });
  }
  for (let attempt = 0; ; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 500 * attempt));
    const refRes = await api('git/ref/heads/main');
    if (!refRes.ok) throw new ApiError(refRes.status);
    const parent = (await refRes.json()).object.sha;
    const commitRes = await api(`git/commits/${parent}`);
    if (!commitRes.ok) throw new ApiError(commitRes.status);
    const baseTree = (await commitRes.json()).tree.sha;
    const newTree = await apiJSON('git/trees', 'POST', { base_tree: baseTree, tree });
    const commit = await apiJSON('git/commits', 'POST', {
      message: `Photos for a recipe (${blobs.length})`, tree: newTree.sha, parents: [parent],
    });
    if (isCancelled()) throw new Cancelled(); // removed while sending: don't start reading it
    try {
      await apiJSON('git/refs/heads/main', 'PATCH', { sha: commit.sha, force: false });
      return;
    } catch (err) {
      // Someone else (a list change, or the reader) saved first: build on top of theirs.
      if (err.status === 422 && attempt < 5) continue;
      throw err;
    }
  }
}

const imageCache = new Map();
export async function imageURL(path) {
  if (!path) return null;
  if (/^https?:/.test(path)) return path;
  if (!imageCache.has(path)) {
    imageCache.set(path, (async () => {
      try {
        const res = await api(`contents/${path}`, { headers: { Accept: 'application/vnd.github.raw' } });
        if (res.ok) return URL.createObjectURL(await res.blob());
      } catch { /* offline or too slow */ }
      imageCache.delete(path); // try again next time the picture is shown
      return null;
    })());
  }
  return imageCache.get(path);
}

// ---------------------------------------------------------------- operations

function shoppingKey(name) { return name.trim().toLowerCase(); }

export function cleanItem(text) {
  let t = text.trim().replace(/^[.,;:!?\s]+|[.,;:!?\s]+$/g, '');
  for (const p of ['some ', 'a few ', 'more ']) if (t.toLowerCase().startsWith(p)) t = t.slice(p.length);
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

export function splitItems(text) {
  let t = text.trim();
  for (const sep of [/ and /gi, / plus /gi, / & /g, /&/g, /;/g, /\n/g]) t = t.replace(sep, ',');
  return t.split(',').map(cleanItem).filter(Boolean);
}

const REDUCERS = {
  // shopping
  addItems(d, op) {
    const have = new Set(d.items.filter((i) => !i.done).map((i) => shoppingKey(i.name)));
    const ids = new Set(d.items.map((i) => i.id));
    op.items.forEach((it) => {
      const name = cleanItem(it.name);
      // Skip an item already saved (a save retried after a lost reply) or already on the list.
      if (!name || ids.has(it.id) || have.has(shoppingKey(name))) return;
      have.add(shoppingKey(name));
      d.items.push({ id: it.id, name, note: it.note || null, done: false, addedAt: op.at, doneAt: null });
    });
  },
  toggleItem(d, op) {
    const item = d.items.find((i) => i.id === op.id);
    if (item) { item.done = op.done; item.doneAt = op.done ? op.at : null; }
  },
  renameItem(d, op) {
    const item = d.items.find((i) => i.id === op.id);
    const name = cleanItem(op.name || '');
    if (item && name) item.name = name;
  },
  deleteItems(d, op) { const ids = new Set(op.ids); d.items = d.items.filter((i) => !ids.has(i.id)); },
  // recipes
  recipeUpsert(d, op) {
    const r = d.recipes.find((x) => x.id === op.recipe.id);
    if (r) Object.assign(r, op.recipe); else d.recipes.unshift(op.recipe);
  },
  // Shows "reading…" for a link Jarvis has been asked to read. Skipped when the
  // reader has already started or finished a newer attempt, so a placeholder
  // saved late (after the phone was offline) never hides the finished recipe.
  recipeStart(d, op) {
    const r = d.recipes.find((x) => x.id === op.id);
    // (A failed photo recipe is never read again, so a late placeholder must not revive it.)
    if (r && (r.status !== 'failed' || r.source === 'photos') && ((r.finishedAt || '') >= op.at || (r.startedAt || '') > op.at)) return;
    const fields = { status: 'working', title: 'Reading recipe…', sourceUrl: op.url, error: null, startedAt: op.at };
    if (op.source) fields.source = op.source;
    if (r) Object.assign(r, fields); else d.recipes.unshift({ id: op.id, createdAt: op.at, ...fields });
  },
  // GitHub refused to start reading. Ignored if the reader did start (or finish) after all.
  recipeFail(d, op) {
    const r = d.recipes.find((x) => x.id === op.id);
    if (!r || r.status !== 'working' || (r.finishedAt || '') >= op.at || (r.startedAt || '') > op.at) return;
    Object.assign(r, { status: 'failed', title: 'Couldn\'t read this recipe', error: op.error });
  },
  recipeDelete(d, op) { d.recipes = d.recipes.filter((r) => r.id !== op.id); },
  // plan
  mealAdd(d, op) { if (!d.meals.some((m) => m.id === op.meal.id)) d.meals.push(op.meal); },
  mealDelete(d, op) { d.meals = d.meals.filter((m) => m.id !== op.id); },
};

const FILE_OF = {
  addItems: 'shopping', toggleItem: 'shopping', renameItem: 'shopping', deleteItems: 'shopping',
  recipeUpsert: 'recipes', recipeStart: 'recipes', recipeFail: 'recipes', recipeDelete: 'recipes',
  mealAdd: 'plan', mealDelete: 'plan',
};

function apply(data, ops) {
  const d = clone(data);
  ops.forEach((op) => REDUCERS[op.type](d, op));
  return d;
}

// ---------------------------------------------------------------- the store

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const notify = () => listeners.forEach((fn) => fn());

let remote = JSON.parse(localStorage.getItem('jarvis.cache') || 'null') || clone(DEFAULTS);
let queue = JSON.parse(localStorage.getItem('jarvis.queue') || '[]');
// Placeholders queued by the previous version become guarded ones.
queue = queue.map((op) => (op.type === 'recipeUpsert' && op.recipe?.status === 'working' && op.recipe.title === 'Reading recipe…'
  ? { type: 'recipeStart', id: op.recipe.id, url: op.recipe.sourceUrl, at: op.recipe.startedAt || op.at, opId: op.opId } : op));
// Links waiting to be sent to GitHub for reading. Kept on the phone so closing
// Jarvis or losing signal never leaves a recipe that was never asked for.
let toRead = JSON.parse(localStorage.getItem('jarvis.toRead') || '[]');
export const status = { syncing: false, error: null, lastSync: null };

function persist() {
  // The queue and links come first: they are the changes that can't be fetched again.
  localStorage.setItem('jarvis.queue', JSON.stringify(queue));
  localStorage.setItem('jarvis.toRead', JSON.stringify(toRead));
  try { localStorage.setItem('jarvis.cache', JSON.stringify(remote)); } catch { localStorage.removeItem('jarvis.cache'); /* full: the copy on GitHub is enough */ }
}

export function state(name) {
  return apply(remote[name] || DEFAULTS[name], queue.filter((op) => FILE_OF[op.type] === name));
}

export function pendingCount() { return queue.length + toRead.length; }
export function linksWaiting() { return toRead.length; }

// Ask GitHub to read some links. Each shows as "reading…" straight away.
// Returns how many GitHub accepted now; the rest are retried until it answers.
export async function readRecipes(jobs) {
  const at = nowISO();
  jobs.forEach(({ url, id }) => {
    change({ type: 'recipeStart', id, url, at });
    toRead = toRead.filter((j) => j.id !== id); // asked again: send it once, not twice
    toRead.push({ url, id, at });
  });
  persist();
  return sendLinks();
}

let sending = null;
let linkError = null; // why links are still waiting, shown in the save status
function sendLinks() {
  if (!sending) sending = sendLinksNow().finally(() => { sending = null; });
  return sending;
}

async function sendLinksNow() {
  let started = 0;
  while (toRead.length && isConfigured()) {
    const job = toRead[0];
    try {
      await startRecipeImport(job.url, job.id);
      started++;
    } catch (err) {
      // No answer (offline, or the reply was lost), GitHub busy, or a token problem
      // that a new token fixes: keep it and try again later. If GitHub did start
      // it, the second run just reads the same link again.
      if (!(err instanceof ApiError) || err.status >= 500 || [401, 403, 429].includes(err.status)) {
        linkError = err.status === 403 ? 'GitHub won\'t start reading recipes. Check your token has Actions: Read and write.'
          : err instanceof ApiError ? err.message : null;
        break;
      }
      change({ type: 'recipeFail', id: job.id, error: err.message, at: nowISO() });
    }
    linkError = null;
    toRead = toRead.filter((j) => j !== job);
    persist();
    notify();
  }
  return started;
}

export function change(op) {
  op.opId = newId();
  op.at = op.at || nowISO();
  queue.push(op);
  persist();
  notify();
  scheduleSync();
}

let syncTimer = null;
function scheduleSync(delay = 400) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, delay);
}

const MESSAGES = { shopping: 'Update shopping list', recipes: 'Update recipes', plan: 'Update meal plan' };

// Only one save runs at a time. If something changes while a save is
// running, it goes up straight after, and anyone waiting on sync() waits
// for that too.
let running = null;
let again = false;

export function sync() {
  if (!isConfigured()) return Promise.resolve();
  clearTimeout(syncTimer); // this run covers anything a timer was waiting to save
  if (running) { again = true; return running; }
  running = runSync();
  return running;
}

// Each file is saved on its own, so a problem with one (say, the recipe book)
// never stops the shopping list or meal plan from saving.
async function syncOnce() {
  let firstError = null;
  for (const name of Object.keys(FILES)) {
    try { await syncFile(name); } catch (err) { firstError = firstError || err; }
  }
  if (firstError) throw firstError;
}

async function syncFile(name) {
  const ops = queue.filter((op) => FILE_OF[op.type] === name);
  for (let attempt = 0; ; attempt++) {
    const { data, sha } = await readFile(name);
    if (!ops.length) { remote[name] = data; break; }
    const updated = apply(data, ops);
    try {
      await writeFile(name, updated, sha, MESSAGES[name]);
      remote[name] = updated;
      const done = new Set(ops.map((o) => o.opId));
      queue = queue.filter((o) => !done.has(o.opId));
      break;
    } catch (err) {
      if ((err.status === 409 || err.status === 422) && attempt < 5) continue; // someone else saved first
      throw err;
    }
  }
  persist();
  notify();
}

async function runSync() {
  status.syncing = true;
  notify();
  try {
    do {
      again = false;
      try { await syncOnce(); } finally { await sendLinks(); } // links go even if a file won't save
    } while (again);
    status.error = linkError;
    status.lastSync = new Date();
  } catch (err) {
    again = false;
    status.error = err instanceof ApiError || err instanceof DataError ? err.message
      : err.name === 'AbortError' || /too long/.test(err.message) ? 'GitHub is slow to answer. Jarvis will keep trying.'
      : navigator.onLine === false || err instanceof TypeError ? 'Offline. Changes will save when you\'re back online.'
      : `Couldn't save: ${err.message}. Jarvis will keep trying.`;
    scheduleSync(15000);
  } finally {
    status.syncing = false;
    running = null;
    if (again) { again = false; scheduleSync(0); } // something changed while we were finishing
    persist();
    notify();
  }
}

window.addEventListener('online', () => scheduleSync(100));
document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleSync(100); });

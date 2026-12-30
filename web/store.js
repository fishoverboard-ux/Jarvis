// Jarvis data lives as JSON files in your private GitHub repo.
// Every change is recorded as a small "operation", shown straight away,
// and saved to GitHub in the background. If the phone is offline or
// someone else changed the file, the operations are simply re-applied
// to the newest copy, so nothing is lost.

export const FILES = {
  shopping: 'data/shopping.json',
  recipes: 'data/recipes.json',
  plan: 'data/plan.json',
  reminders: 'data/reminders.json',
  apartment: 'data/apartment.json', // jobs around the apartment
  alerts: 'data/alerts.json', // phones to send urgent reminders to
  // Choices are read first: the workflow writes the calendar first, so a new event is never missing from both.
  choices: 'data/calendar-choices.json',
  calendar: 'data/calendar.json', // written by the calendar workflow, only read here
};

const DEFAULTS = {
  shopping: { version: 1, items: [] },
  recipes: { version: 1, recipes: [] },
  plan: { version: 1, meals: [] },
  reminders: { version: 1, reminders: [] },
  apartment: { version: 1, jobs: [] },
  alerts: { version: 1, devices: [], lastSent: null },
  calendar: { version: 1, updatedAt: null, problem: null, calendar: null, events: [] },
  choices: { version: 1, away: {}, add: [] },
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
  localStorage.setItem('jarvis.settings', JSON.stringify({ owner: s.owner.trim(), repo: s.repo.trim(), token: s.token.trim().replace(/^Bearer\s+/i, '') }));
}

export const isConfigured = () => { const s = getSettings(); return !!(s.owner && s.repo && s.token); };

// ---------------------------------------------------------------- GitHub API

const API_TIMEOUT_MS = 20000; // to start answering
const API_BODY_TIMEOUT_MS = 120000; // to finish sending the reply (slow mobile data)

async function api(path, options = {}) {
  const s = getSettings();
  // Give up on a request that hangs (it can happen when iOS pauses the app),
  // so saving and importing never wait for ever. Once GitHub starts answering,
  // the reply gets a longer allowance; aborting a finished request does nothing.
  const controller = new AbortController();
  let timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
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

// Several shopping lists share data/shopping.json: "lists" names them and each item's
// "list" says which one it is on. An item with no list (from before there were lists, or
// from Siri), or one whose list has since been removed, is on the main list, so no item
// is ever hidden. pipeline/datastore.py follows the same rule.
export const MAIN_LIST = 'big';
// Used until the first change to the lists saves them in the file.
const STARTING_LISTS = [
  { id: MAIN_LIST, name: 'Big shop' },
  { id: 'little', name: 'Little shop' },
  { id: 'toiletries', name: 'Toiletries' },
];

export function shoppingLists(d) {
  const lists = Array.isArray(d.lists) && d.lists.length ? d.lists : STARTING_LISTS;
  return lists.some((l) => l.id === MAIN_LIST) ? lists : [STARTING_LISTS[0], ...lists];
}
const knownList = (d, id) => (shoppingLists(d).some((l) => l.id === id) ? id : MAIN_LIST);
export const itemsOn = (d, listId) => d.items.filter((i) => knownList(d, i.list) === listId);

// The same thing already to buy on that list, if the two can become one without losing a "for …" note.
export function twinOn(d, listId, item, name = item.name) {
  if (item.done) return null;
  const same = itemsOn(d, listId).find((i) => i.id !== item.id && !i.done && shoppingKey(i.name) === shoppingKey(name));
  return same && (!item.note || item.note === same.note) ? same : null;
}
// Something urgent is saved as 'soon' or, if it has to be done today, that day (see urgent.js).
// When two become one, the more pressing of the two is kept.
function moreUrgent(a, b) {
  const days = [a, b].filter((u) => u && u !== 'soon').sort();
  return days.pop() || a || b || null;
}
// Merging is decided here, against the newest copy, so an item is only dropped if its twin is really still there.
function place(d, item, list, name = item.name) {
  const twin = twinOn(d, list, item, name);
  if (twin) {
    if (item.urgent) twin.urgent = moreUrgent(twin.urgent, item.urgent);
    d.items = d.items.filter((i) => i !== item);
  } else Object.assign(item, { name, list });
}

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

export const cleanJob = (text) => { const t = String(text || '').trim().replace(/\s+/g, ' '); return t ? t[0].toUpperCase() + t.slice(1) : ''; };
// The same job still waiting to be done, if there is one.
export const openJob = (d, title) => d.jobs.find((j) => !j.done && shoppingKey(j.title) === shoppingKey(cleanJob(title)));

const REDUCERS = {
  // shopping
  addItems(d, op) {
    const list = knownList(d, op.list);
    const have = new Set(itemsOn(d, list).filter((i) => !i.done).map((i) => shoppingKey(i.name)));
    const ids = new Set(d.items.map((i) => i.id));
    op.items.forEach((it) => {
      const name = cleanItem(it.name);
      // Skip an item already saved (a save retried after a lost reply) or already on this list.
      if (!name || ids.has(it.id)) return;
      if (have.has(shoppingKey(name))) {
        const same = op.urgent && itemsOn(d, list).find((i) => !i.done && shoppingKey(i.name) === shoppingKey(name));
        if (same) same.urgent = moreUrgent(same.urgent, op.urgent);
        return;
      }
      have.add(shoppingKey(name));
      d.items.push({ id: it.id, name, note: it.note || null, list, done: false, addedAt: op.at, doneAt: null, ...(op.urgent && { urgent: op.urgent }) });
    });
  },
  toggleItem(d, op) {
    const item = d.items.find((i) => i.id === op.id);
    if (item) { item.done = op.done; item.doneAt = op.done ? op.at : null; }
  },
  itemUrgent(d, op) {
    const item = d.items.find((i) => i.id === op.id);
    if (item) item.urgent = op.urgent;
  },
  renameItem(d, op) {
    const item = d.items.find((i) => i.id === op.id);
    const name = cleanItem(op.name || '');
    if (item && name) place(d, item, knownList(d, op.list || item.list), name);
  },
  moveItems(d, op) {
    const ids = new Set(op.ids);
    const list = knownList(d, op.list);
    d.items.filter((i) => ids.has(i.id)).forEach((i) => place(d, i, list));
  },
  listAdd(d, op) {
    if (!shoppingLists(d).some((l) => l.id === op.id)) d.lists = [...clone(shoppingLists(d)), { id: op.id, name: op.name }];
  },
  listRename(d, op) {
    d.lists = shoppingLists(d).map((l) => (l.id === op.id ? { ...l, name: op.name } : l));
  },
  // Takes only the items that were showing when it was removed (itemIds). Anything added
  // to it elsewhere in the meantime moves to the main list.
  listDelete(d, op) {
    if (op.id === MAIN_LIST) return;
    const ids = new Set(op.itemIds);
    d.items = d.items.filter((i) => !(i.list === op.id && ids.has(i.id)));
    d.lists = clone(shoppingLists(d)).filter((l) => l.id !== op.id);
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
    if (r && r.status !== 'failed' && ((r.finishedAt || '') >= op.at || (r.startedAt || '') > op.at)) return;
    const fields = { status: 'working', title: 'Reading recipe…', sourceUrl: op.url, error: null, startedAt: op.at };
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
  // reminders (added by the "Jarvis remind me" Shortcut)
  reminderDone(d, op) {
    const r = d.reminders.find((x) => x.id === op.id);
    if (r) { r.done = op.done; r.doneAt = op.done ? op.at : null; }
  },
  reminderDelete(d, op) { d.reminders = d.reminders.filter((r) => r.id !== op.id); },
  // apartment: jobs to do. Finished ones are only ever hidden, because the furniture
  // in the little apartment is worked out from them.
  jobAdd(d, op) {
    const title = cleanJob(op.job.title);
    // Not matched by title here: dropping one would also lose a tick made to it while offline.
    if (!title || d.jobs.some((j) => j.id === op.job.id)) return;
    d.jobs.push({ id: op.job.id, title, room: null, done: false, addedAt: op.at, doneAt: null, ...(op.job.urgent && { urgent: op.job.urgent }) });
  },
  jobDone(d, op) {
    const j = d.jobs.find((x) => x.id === op.id);
    if (j && j.done !== op.done) { j.done = op.done; j.doneAt = op.done ? op.at : null; if (!op.done) delete j.hidden; }
  },
  jobUrgent(d, op) {
    const j = d.jobs.find((x) => x.id === op.id);
    if (j) j.urgent = op.urgent;
  },
  jobSave(d, op) {
    const j = d.jobs.find((x) => x.id === op.id);
    // Only what was changed is in op, so an edit never undoes someone else's.
    if (j) Object.assign(j, op.title && { title: op.title }, op.room && { room: op.room });
  },
  jobRemove(d, op) {
    const j = d.jobs.find((x) => x.id === op.id);
    if (!j || !!j.done !== op.done) return; // ticked or unticked elsewhere in the meantime
    // Something kept in it from another phone, that wasn't showing when it was removed: leave it.
    if (!j.done && (j.notes || []).some((n) => !(op.noteIds || []).includes(n.id))) return;
    if (j.done) j.hidden = true; else d.jobs = d.jobs.filter((x) => x !== j);
  },
  // Links and notes inside a job.
  noteAdd(d, op) {
    const j = d.jobs.find((x) => x.id === op.id);
    if (!j) return;
    j.notes = j.notes || [];
    if (!j.notes.some((n) => n.id === op.note.id)) j.notes.push({ ...op.note, addedAt: op.at });
  },
  noteSave(d, op) {
    const n = d.jobs.find((x) => x.id === op.id)?.notes?.find((x) => x.id === op.noteId);
    if (n) Object.assign(n, op.changes); // only what was changed
  },
  noteRemove(d, op) {
    const j = d.jobs.find((x) => x.id === op.id);
    if (j?.notes) j.notes = j.notes.filter((n) => n.id !== op.noteId);
  },
  // Skips any that have been unticked elsewhere in the meantime.
  jobsTidy(d, op) { const ids = new Set(op.ids); d.jobs.forEach((j) => { if (j.done && ids.has(j.id)) j.hidden = true; }); },
  // calendar: which events mean being away, and new events on their way to Google
  calAway(d, op) { d.away[op.id] = op.away; },
  calAdd(d, op) { if (!d.add.some((e) => e.id === op.event.id)) d.add.push({ ...op.event, at: op.at }); },
  calRetry(d, op) { const e = d.add.find((x) => x.id === op.id); if (e) { delete e.error; delete e.tries; e.at = op.at; } },
  calCancel(d, op) { d.add = d.add.filter((e) => e.id !== op.id); },
  // phones that want urgent reminders
  alertsOn(d, op) { d.devices = [...d.devices.filter((x) => x.id !== op.device.id && x.id !== op.replaces), { ...op.device, addedAt: op.at }]; },
  alertsOff(d, op) { d.devices = d.devices.filter((x) => x.id !== op.id); },
};

const FILE_OF = {
  addItems: 'shopping', toggleItem: 'shopping', renameItem: 'shopping', deleteItems: 'shopping',
  moveItems: 'shopping', listAdd: 'shopping', listRename: 'shopping', listDelete: 'shopping',
  recipeUpsert: 'recipes', recipeStart: 'recipes', recipeFail: 'recipes', recipeDelete: 'recipes',
  mealAdd: 'plan', mealDelete: 'plan',
  reminderDone: 'reminders', reminderDelete: 'reminders',
  jobAdd: 'apartment', jobDone: 'apartment', jobSave: 'apartment', jobRemove: 'apartment', jobsTidy: 'apartment',
  noteAdd: 'apartment', noteSave: 'apartment', noteRemove: 'apartment',
  itemUrgent: 'shopping', jobUrgent: 'apartment', alertsOn: 'alerts', alertsOff: 'alerts',
  calAway: 'choices', calAdd: 'choices', calRetry: 'choices', calCancel: 'choices',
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

const MESSAGES = { shopping: 'Update shopping list', recipes: 'Update recipes', plan: 'Update meal plan', reminders: 'Update reminders', apartment: 'Update apartment jobs', choices: 'Update calendar choices', alerts: 'Update urgent reminders' };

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

// Asks for a hello notification, to show that urgent reminders reach this phone.
export async function testAlerts() {
  const res = await api('actions/workflows/urgent-alerts.yml/dispatches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { test: 'true' } }),
  });
  if (res.status === 404) throw new Error('The urgent reminders workflow isn\'t in your data repo yet. Ask Claude to add it.');
  if (res.status === 403) throw new Error('Check your token has Actions: Read and write.');
  if (!res.ok) throw new ApiError(res.status);
}

// Asks GitHub to check Google Calendar: soon when a new event is waiting to go,
// otherwise at most once an hour. It also runs by itself a few times a day.
let asking = false;
// Only fresh ones count, so an event that's stuck doesn't keep GitHub busy.
export const newEventsWaiting = () => (remote.choices?.add || []).some((e) => !e.error && Date.now() - Date.parse(e.at) < 12 * 60000);
export async function checkCalendar() {
  if (asking || !isConfigured() || !remote.calendar?.updatedAt || queue.some((op) => op.type === 'calAdd' || op.type === 'calRetry')) return;
  const waiting = !remote.calendar.problem && newEventsWaiting();
  const last = Number(localStorage.getItem('jarvis.calendarAsked') || 0);
  if (Date.now() - last < (waiting ? 3 : 60) * 60000) return;
  asking = true;
  localStorage.setItem('jarvis.calendarAsked', String(Date.now()));
  try {
    await api('actions/workflows/calendar.yml/dispatches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main' }),
    });
  } catch { calendarSoon(); /* offline: asked again after the next save or check */ }
  asking = false;
}
// A new event shouldn't wait out the time since the last check.
export function calendarSoon() { localStorage.removeItem('jarvis.calendarAsked'); }

window.addEventListener('online', () => scheduleSync(100));
document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleSync(100); });

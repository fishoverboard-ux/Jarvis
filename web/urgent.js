// Urgent things: how they look in the lists, and turning on the phone notifications about them.
// The notifications are sent by a workflow in the data repo (pipeline/urgent_alerts.py), as a
// home-screen app can only be sent them, not set its own.
import * as store from './store.js?v=12';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// What's saved is null, 'soon', or the day it has to be done. Once that day has passed it counts as 'soon'.
export function level(x) {
  if (!x?.urgent) return '';
  return x.urgent !== 'soon' && x.urgent >= today() ? 'today' : 'soon';
}
export const toSave = (lvl) => (lvl === 'today' ? today() : lvl === 'soon' ? 'soon' : null);

const RANK = { today: 0, soon: 1, '': 2 };
export const mostUrgentFirst = (list) => [...list].sort((a, b) => RANK[level(a)] - RANK[level(b)]);
export const cls = (x) => (level(x) && !x.done ? 'urgent' : '');
export const badge = (x) => (cls(x) ? `<span class="badge urgentbadge">${level(x) === 'today' ? 'Urgent today' : 'Urgent'}</span>` : '');

// "Urgent" to tick, then "Today" beside it. With a job, it changes that job; without, what's being added.
export function picker(lvl, jobId = '') {
  const chip = (name, on, label) => `<button type="button" class="chip urgentchip ${on ? 'on' : ''}" data-action="urgent-pick" data-chip="${name}" data-id="${esc(jobId)}" role="checkbox" aria-checked="${on}"><span class="box"></span>${label}</button>`;
  return `<div class="urgentpick">${chip('urgent', !!lvl, 'Urgent')}${lvl ? chip('today', lvl === 'today', 'Needs doing today') : ''}</div>`;
}
export const nextLevel = (lvl, chip) => (chip === 'today' ? (lvl === 'today' ? 'soon' : 'today') : lvl ? '' : 'soon');

export const select = (lvl) => `<label>Urgent<select name="urgent">${[['', 'No'], ['soon', 'Urgent'], ['today', 'Urgent, needs doing today']].map(([v, t]) => `<option value="${v}" ${v === lvl ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;

// ---------------------------------------------------------------- notifications on this phone

const ID = 'jarvis.alertsDevice';
export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const device = () => { const id = localStorage.getItem(ID); return id && store.state('alerts').devices.find((d) => d.id === id); };
export const isOn = () => supported() && Notification.permission === 'granted' && !!device();

const PATTERN = 'Urgent things: about 9 AM and 7:30 PM until they’re done. Urgent today: about 9 AM, 12:30, 4 PM and 7:30 PM.';
const BLOCKED = 'Notifications are switched off for Jarvis. On your iPhone, go to Settings → Notifications → Jarvis and allow them.';
const HOME_SCREEN = 'Open Jarvis from your home screen to turn on reminders. They don’t work in Safari.';

// Shown under the add box while something is urgent and this phone won't be told about it.
export function offer(things) {
  if (isOn() || !things.some((x) => cls(x))) return '';
  return `<section class="card urgentoffer"><p>${supported() ? 'Shall I remind you on your phone until urgent things are done?' : HOME_SCREEN}</p>
    ${supported() ? '<button class="primary" data-action="alerts-on">Turn on reminders</button>' : ''}</section>`;
}

export function settingsCard() {
  const on = isOn();
  return `<section class="card"><h2>Urgent reminders</h2>
    <p class="muted">${on ? `On for this phone. ${PATTERN}` : supported() ? `Off for this phone. ${PATTERN}` : HOME_SCREEN}</p>
    ${on ? '<div class="buttons"><button data-action="alerts-test">Send a test</button><button class="danger" data-action="alerts-off">Turn off</button></div>'
      : supported() ? '<button class="primary" data-action="alerts-on">Turn on reminders</button>' : ''}</section>`;
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function registration() {
  const late = new Promise((_, no) => { setTimeout(() => no(new Error('Jarvis isn’t ready yet. Close it fully, open it again and retry.')), 10000); });
  return Promise.race([navigator.serviceWorker.ready, late]);
}

// Must be called straight from a tap: the iPhone only shows its question then.
export async function turnOn() {
  if (!supported()) throw new Error(HOME_SCREEN);
  if (await Notification.requestPermission() !== 'granted') throw new Error(BLOCKED);
  const reg = await registration();
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  // Each phone gets its own pair of keys. The private one goes in the private data repo, for the
  // workflow that sends the notifications: all it can do is send a notification to this phone.
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const { d: privateKey } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  const { endpoint, keys } = sub.toJSON();
  const id = store.newId();
  const replaces = localStorage.getItem(ID);
  localStorage.setItem(ID, id);
  store.change({ type: 'alertsOn', replaces, device: { id, endpoint, keys, publicKey: b64url(publicKey), privateKey } });
}

export async function turnOff() {
  const id = localStorage.getItem(ID);
  localStorage.removeItem(ID);
  if (id) store.change({ type: 'alertsOff', id });
  try { await (await (await registration()).pushManager.getSubscription())?.unsubscribe(); } catch { /* already gone */ }
}

// The iPhone can drop a phone's sign-up by itself. Then it's off, and Jarvis offers to turn it on again.
export async function stillOn() {
  if (!isOn()) return;
  const id = localStorage.getItem(ID);
  try {
    const sub = await (await registration()).pushManager.getSubscription();
    if (!sub && localStorage.getItem(ID) === id) await turnOff();
  } catch { /* not ready: checked again next time */ }
}

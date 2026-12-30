// The calendar section: dates, trips and weekend plans, and how they're drawn.
// Events come from Google (copied into the data repo by the calendar workflow) and
// new ones wait in "choices.add" until that workflow has put them in Google.
import * as crew from './crew.js?v=12';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY_MS = 86400000;

// ---------------------------------------------------------------- days

export const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dateOf = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export function addDays(k, n) { const d = dateOf(k); d.setDate(d.getDate() + n); return keyOf(d); }
export const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / DAY_MS);
export const todayKey = () => keyOf(new Date());
const nice = (k, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => dateOf(k).toLocaleDateString('en-GB', opts);
const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const nights = (n) => `${n} night${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- events

// Adds the first and last day (in the phone's own time) to an event.
function placeOnDays(e) {
  const allDay = e.start.length === 10;
  if (allDay) {
    const last = addDays(e.end > e.start ? e.end : addDays(e.start, 1), -1);
    return { ...e, allDay, first: e.start, last, sort: `${e.start}T00:00` };
  }
  const from = new Date(e.start), to = new Date(e.end);
  // Finishing at midnight belongs to the evening before.
  const last = keyOf(to > from ? new Date(to - 1) : to);
  return { ...e, allDay, from, to, first: keyOf(from), last, sort: `${keyOf(from)}T${from.toTimeString().slice(0, 5)}` };
}

export function eventsOf(calendar, choices) {
  const saved = calendar.events.map(placeOnDays);
  // Google already has it: the calendar can arrive a moment before the waiting copy goes.
  const same = (e) => `${e.title}|${e.start}|${e.end}`;
  const known = new Set(saved.map(same));
  const waiting = choices.add.map((e) => ({ ...placeOnDays(e), waiting: true })).filter((e) => e.error || !known.has(same(e)));
  return [...saved, ...waiting].sort((a, b) => a.sort.localeCompare(b.sort) || a.title.localeCompare(b.title));
}

const onDay = (events, k) => events.filter((e) => e.first <= k && e.last >= k);

// ---------------------------------------------------------------- trips

const STAY = /^\s*stay(ing|s)?\s+(at|with|near)\b(?!\s*home\b)\s*/i;
const TRAVEL = /^\s*(flight|(train|ferry|eurostar|coach)\s+(to|from))\b/i;
const isOvernight = (e) => e.last > e.first && (e.allDay || e.to - e.from >= 16 * 3600000);

// true or false when it's known, null when Jarvis should ask rather than guess.
function awayFor(e, choices) {
  if (Object.hasOwn(choices.away, e.id)) return choices.away[e.id];
  if (e.last > e.first && STAY.test(e.title)) return true;
  const oneJourney = TRAVEL.test(e.title) && daysBetween(e.first, e.last) <= 1;
  return isOvernight(e) && !oneJourney ? null : false;
}

// Overlapping stays count as one trip, and a flight the day before or after a trip is part of it.
export function tripsOf(events, choices) {
  const travel = events.filter((e) => TRAVEL.test(e.title) && choices.away[e.id] !== false);
  const trips = [];
  events.filter((e) => awayFor(e, choices)).map((e) => {
    const before = addDays(e.first, -1), after = addDays(e.last, 1);
    return {
      first: travel.some((t) => t.first === before) ? before : e.first,
      last: travel.some((t) => t.last === after) ? after : e.last,
      name: e.title.replace(STAY, '').replace(/\?+\s*$/, '').trim() || e.title,
    };
  }).sort((a, b) => a.first.localeCompare(b.first)).forEach((s) => {
    const t = trips.at(-1);
    if (t && s.first <= t.last) { if (s.last > t.last) t.last = s.last; } else trips.push(s);
  });
  trips.forEach((t) => { t.nights = daysBetween(t.first, t.last); });
  return trips;
}

const toAsk = (events, choices, today, until) => events.filter((e) => !e.waiting && awayFor(e, choices) === null && e.last > today && e.first <= until);

// ---------------------------------------------------------------- notes on the shopping page

const LONG_TRIP_NIGHTS = 3;
const WARN_DAYS_BEFORE = 7;
const WEEKEND_NOTE_DAYS = [2, 4]; // Tuesday and Thursday

function weekendOf(today) {
  const dow = dateOf(today).getDay();
  const sat = addDays(today, dow === 0 ? -1 : 6 - dow);
  return [sat, addDays(sat, 1)];
}

const say = (kind, mood, html, cls = '') => `<section class="says ${cls}">${crew.friend(kind, mood)}<div class="speech">${html}</div></section>`;

function askCard(e) {
  return say('avo', 'happy', `<strong>Are you away for this?</strong>
    <p>${esc(e.title)}<br><small>${esc(nice(e.first))} to ${esc(nice(e.last))}</small></p>
    <div class="buttons"><button class="small primary" data-action="cal-away" data-id="${esc(e.id)}" data-away="yes">Yes, I'm away</button><button class="small" data-action="cal-away" data-id="${esc(e.id)}" data-away="no">No</button></div>`);
}

export function groceriesNote(events, choices, today = todayKey()) {
  const until = addDays(today, WARN_DAYS_BEFORE);
  const trip = tripsOf(events, choices).find((t) => t.nights >= LONG_TRIP_NIGHTS && t.first >= today && t.first <= until);
  if (trip) {
    const n = daysBetween(today, trip.first);
    return say('carrot', 'cheer', `<strong>Don't get too many groceries!</strong>
      <p>You're going away ${n < 2 ? inDays(n) : `on ${esc(nice(trip.first, { weekday: 'long', day: 'numeric', month: 'long' }))}`} for ${nights(trip.nights)} (${esc(trip.name)}).</p>`, 'trip');
  }
  const unsure = toAsk(events, choices, today, until).find((e) => e.first >= today && daysBetween(e.first, e.last) >= LONG_TRIP_NIGHTS);
  return unsure ? askCard(unsure) : '';
}

const eventLine = (e, k) => `<li><b>${esc(e.first === e.last && !e.allDay ? clock(e.from) : whenText(e, k))}</b> ${esc(e.title)}</li>`;

function weekendPlans(events, choices, today) {
  const [sat, sun] = weekendOf(today);
  const trip = tripsOf(events, choices).find((t) => t.first <= sun && t.last >= sat);
  const lines = [sat, sun].filter((k) => k >= today).map((k) => {
    const list = onDay(events, k);
    return list.length ? `<h4>${esc(nice(k, { weekday: 'long' }))}</h4><ul>${list.map((e) => eventLine(e, k)).join('')}</ul>` : '';
  }).join('');
  return { trip, lines, id: sat };
}

// On Tuesdays and Thursdays, until it's closed that day.
export function weekendNote(events, choices, closedOn, today = todayKey()) {
  if (!WEEKEND_NOTE_DAYS.includes(dateOf(today).getDay()) || closedOn === today) return '';
  const { trip, lines } = weekendPlans(events, choices, today);
  if (!lines) return '';
  return say(trip ? 'peach' : 'berry', 'cheer', `<button class="icon del close" data-action="cal-close-note" aria-label="Close">✕</button>
    <strong>${trip ? 'You\'re away this weekend!' : 'You\'ve got plans this weekend!'}</strong>${lines}`, 'weekend');
}

// ---------------------------------------------------------------- the calendar page

const clock = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const kindFor = (e) => crew.exactFriend(e.title) || crew.friendById(e.title);

export function whenText(e, day) {
  if (e.allDay || (day && e.first < day && e.last > day)) return 'All day';
  if (e.first === e.last) return +e.to > +e.from ? `${clock(e.from)}–${clock(e.to)}` : clock(e.from);
  if (day === e.first) return `From ${clock(e.from)}`;
  if (day === e.last) return `Until ${clock(e.to)}`;
  return clock(e.from);
}

function eventRow(e, day, choices) {
  const away = !e.waiting && (isOvernight(e) || (e.last > e.first && STAY.test(e.title))) ? awayFor(e, choices) : null;
  return `<li class="event ${e.waiting ? 'waiting' : ''}">${crew.friend(kindFor(e), e.waiting ? 'sleep' : 'happy', 'friend mini')}
    <span class="label">${esc(e.title)}<small>${esc(whenText(e, day))}${e.last > e.first ? ` · ${esc(nice(e.first))} to ${esc(nice(e.last))}` : ''}</small>
    ${e.place && !/^https?:/i.test(e.place) ? `<small>${esc(e.place)}</small>` : ''}
    ${e.waiting ? `<small class="${e.error ? 'bad' : ''}">${esc(e.error || 'On its way to Google Calendar…')}</small>` : ''}
    ${away === null ? '' : `<button class="link awaytoggle" data-action="cal-away" data-id="${esc(e.id)}" data-away="${away ? 'no' : 'yes'}">${away ? 'Counted as away. Not away?' : 'Not counted as away. Change'}</button>`}</span>
    ${e.error ? `<button class="small" data-action="cal-retry" data-id="${esc(e.id)}">Try again</button>` : ''}
    ${e.error ? `<button class="icon del" data-action="cal-cancel" data-id="${esc(e.id)}" aria-label="Remove ${esc(e.title)}">✕</button>` : ''}</li>`;
}

function monthGrid(month, events, trips, chosen, today) {
  const first = `${month}-01`;
  const start = addDays(first, -((dateOf(first).getDay() + 6) % 7));
  const cells = [];
  for (let k = start; cells.length % 7 || k.slice(0, 7) <= month; k = addDays(k, 1)) {
    const list = onDay(events, k);
    const trip = trips.find((t) => t.first <= k && t.last >= k);
    const plain = list.find((e) => !(isOvernight(e) && trip)) || list[0];
    const cls = [k.slice(0, 7) !== month && 'other', k === today && 'today', k === chosen && 'chosen',
      trip && 'away', trip?.first === k && 'starts', trip?.last === k && 'ends'].filter(Boolean).join(' ');
    cells.push(`<button class="cell ${cls}" data-action="cal-day" data-date="${k}" aria-pressed="${k === chosen}" aria-label="${esc(nice(k, { weekday: 'long', day: 'numeric', month: 'long' }))}, ${list.length ? `${list.length} event${list.length === 1 ? '' : 's'}` : 'nothing on'}${trip ? ', away' : ''}">
      <span class="num">${dateOf(k).getDate()}</span>${plain ? crew.friend(kindFor(plain), k === today ? 'cheer' : 'happy', 'friend tinyfriend') : ''}${list.length > 1 ? `<span class="more">${list.length}</span>` : ''}</button>`);
  }
  return `<div class="month"><div class="dow">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<span>${d}</span>`).join('')}</div><div class="cells">${cells.join('')}</div></div>`;
}

const PEEKERS = [['avo', 'happy'], ['berry', 'cheer'], ['pip', 'happy'], ['mush', 'sleep'], ['carrot', 'happy'], ['peach', 'cheer']];

export function page({ calendar, choices, month, chosen, header }) {
  if (!calendar.updatedAt) {
    return `${header('')}<div class="empty">${crew.friend('mush', 'sleep', 'friend big')}
      <p><strong>${calendar.problem ? 'Jarvis can\'t reach your calendar' : 'Your calendar isn\'t linked yet'}</strong></p>
      <p>${calendar.problem ? 'The link needs checking.' : 'It takes a few minutes on a computer.'} Ask Claude for the calendar steps.</p></div>`;
  }
  const today = todayKey();
  const events = eventsOf(calendar, choices);
  const trips = tripsOf(events, choices);
  const next = trips.find((t) => t.last >= today);
  const { trip: weekendTrip, lines } = weekendPlans(events, choices, today);
  const dayList = onDay(events, chosen);
  const soon = events.filter((e) => e.first > today && e.first <= addDays(today, 30)).slice(0, 8);
  const stale = Date.now() - Date.parse(calendar.updatedAt) > 3 * DAY_MS;
  return `${header(`<button class="icon" data-action="cal-month" data-step="-1" aria-label="Previous month">‹</button><button class="icon" data-action="cal-month" data-step="1" aria-label="Next month">›</button><button class="primary small" data-action="cal-add">+ Add</button>`)}
    ${calendar.problem || stale ? '<p class="warn">Jarvis hasn\'t been able to check Google lately, so this may be out of date. If it carries on, ask Claude to check the calendar link.</p>' : ''}
    <div class="peek" aria-hidden="true">${PEEKERS.map(([k, mood]) => crew.friend(k, mood)).join('')}</div>
    <section class="calcard"><h2 class="monthname">${esc(dateOf(`${month}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }))}${month !== today.slice(0, 7) || chosen !== today ? '<button class="small" data-action="cal-month" data-step="0">Today</button>' : ''}</h2>
      ${monthGrid(month, events, trips, chosen, today)}</section>
    <h2>${chosen === today ? 'Today' : esc(nice(chosen, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>
    <ul class="list">${dayList.map((e) => eventRow(e, chosen, choices)).join('')}<li><button class="link" data-action="cal-add" data-date="${chosen}">+ Add something</button></li></ul>
    ${toAsk(events, choices, today, addDays(today, 60)).slice(0, 2).map(askCard).join('')}
    ${lines ? say(weekendTrip ? 'peach' : 'berry', 'cheer', `<strong>${weekendTrip ? 'You\'re away this weekend' : 'This weekend'}</strong>${lines}`, 'weekend') : ''}
    ${next ? say('carrot', 'happy', `<strong>${next.first <= today ? `You're away until ${esc(nice(next.last))}` : `Next trip ${inDays(daysBetween(today, next.first))}`}</strong>
      <p>${esc(next.name)}<br><small>${esc(nice(next.first))} to ${esc(nice(next.last))} · ${nights(next.nights)}</small></p>`, 'trip') : ''}
    ${soon.length ? `<h2>Coming up</h2><ul class="list">${soon.map((e) => `<li class="event" data-action="cal-day" data-date="${e.first}"><span class="when">${esc(nice(e.first))}</span><span class="label">${esc(e.title)}<small>${esc(whenText(e, e.first))}</small></span></li>`).join('')}</ul>` : ''}
    ${calendar.calendar ? `<p class="linked">Linked to ${esc(calendar.calendar)}</p>` : ''}`;
}

// How far the copy from Google reaches (see DAYS_BACK and DAYS_AHEAD in calendar_sync.py).
const earliest = () => addDays(todayKey(), -40);
const latest = () => addDays(todayKey(), 395);
export const inRange = (month) => month >= earliest().slice(0, 7) && month <= latest().slice(0, 7);

export function addForm(date) {
  const time = `${String(Math.min(22, new Date().getHours() + 1)).padStart(2, '0')}:00`;
  const later = `${String(Number(time.slice(0, 2)) + 1).padStart(2, '0')}:00`;
  return `<h2>Add to your calendar</h2>
    <form class="form newevent" data-action="cal-save" data-was="${esc(date)}">
      <label>What's happening?<input name="title" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="e.g. Lunch with Dad"></label>
      <label class="toggle"><input type="checkbox" name="allDay" data-action="cal-allday"> All day</label>
      <div class="pair"><label>Starts<input type="date" name="date" value="${esc(date)}" required></label><label class="timed">Time<input type="time" name="time" value="${time}"></label></div>
      <div class="pair"><label>Finishes<input type="date" name="endDate" value="${esc(date)}" required></label><label class="timed">Time<input type="time" name="endTime" value="${later}"></label></div>
      <label>Where? (optional)<input name="place" maxlength="200" autocomplete="off"></label>
      <button class="primary">Add</button>
    </form>
    <p class="muted">It goes into your Google Calendar too, usually within a minute or two.</p>
    <button class="wide" data-action="close-sheet">Cancel</button>`;
}

// Turns the form into an event, or says what's wrong with it.
export function readForm(form) {
  const title = form.title.value.trim().replace(/\s+/g, ' ');
  const date = form.date.value, endDate = form.endDate.value || date;
  if (!title) return { problem: 'What\'s it called?' };
  if (!date) return { problem: 'Pick a day' };
  if (date < earliest() || endDate > latest()) return { problem: 'Jarvis can add things up to about a year ahead' };
  const place = form.place.value.trim() || null;
  if (form.allDay.checked) {
    if (endDate < date) return { problem: 'It finishes before it starts' };
    return { event: { title, place, start: date, end: addDays(endDate, 1) } };
  }
  if (!form.time.value || !form.endTime.value) return { problem: 'Pick the times, or tick All day' };
  const from = new Date(`${date}T${form.time.value}`), to = new Date(`${endDate}T${form.endTime.value}`);
  if (to <= from) return { problem: 'It finishes before it starts' };
  const iso = (d) => d.toISOString().replace(/\.\d+Z$/, 'Z');
  return { event: { title, place, start: iso(from), end: iso(to) } };
}

// Versioned with index.html and sw.js, so a phone never mixes files from two releases.
import * as store from './store.js?v=12';
import * as crew from './crew.js?v=12';
import * as cal from './calendar.js?v=12';
import * as home from './apartment.js?v=12';
import * as notes from './notes.js?v=12';
import * as urgent from './urgent.js?v=12';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main');
const sheetRoot = $('#sheet');
// Made here (not in index.html) so a newer app.js never depends on an older cached page.
document.body.insertAdjacentHTML('beforeend', `<div id="cheer" aria-hidden="true"></div><svg id="crew-defs" width="0" height="0" aria-hidden="true" focusable="false">${crew.DEFS}</svg>`);

// ---------------------------------------------------------------- helpers

function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), Math.max(2600, text.length * 70));
}

// A crew friend pops up and cheers when something is ticked off.
function cheer(kind) {
  const el = $('#cheer');
  el.innerHTML = crew.friend(kind, 'cheer', 'friend pop');
  el.classList.remove('show');
  void el.offsetWidth; // restart the animation
  el.classList.add('show');
  clearTimeout(cheer.timer);
  cheer.timer = setTimeout(() => el.classList.remove('show'), 1600);
}

const FAVOURITES = 'Favourites';
const groupsOf = (r) => (Array.isArray(r.groups) ? r.groups : []);
function allGroups() {
  const names = new Set();
  store.state('recipes').recipes.forEach((r) => groupsOf(r).forEach((g) => names.add(g)));
  names.delete(FAVOURITES);
  return [FAVOURITES, ...[...names].sort((a, b) => a.localeCompare(b))];
}
function recipeFriend(r) {
  return crew.exactFriend(r.title) || crew.exactFriend((r.ingredients || []).join(' ')) || crew.friendById(r.id);
}

function route() {
  const [, page = 'shopping', id] = (location.hash || '#/shopping').split('/');
  return { page, id };
}

function go(hash) { location.hash = hash; }

const UNITS = 'g|kg|grams?|ml|l|litres?|liters?|tbsp|tbs|tablespoons?|tsp|teaspoons?|cups?|oz|ounces?|lbs?|pounds?|pinch(?:es)?|handfuls?|cloves?|tins?|cans?|packs?|packets?|bunch(?:es)?|slices?|sprigs?|sticks?|knobs?|large|medium|small|heaped|level|x';
const AMOUNT = new RegExp(`^(?:\\s*(?:[0-9½¼¾⅓⅔⅛.,/\\-–]+|(?:${UNITS})\\b\\.?))+\\s*(?:of\\s+)?`, 'i');

function shoppingName(text) {
  let t = text.replace(AMOUNT, '').replace(/\([^)]*\)/g, '');
  t = t.split(',')[0].trim();
  return t ? t[0].toUpperCase() + t.slice(1) : text;
}

const isHeading = (line) => line.trim().endsWith(':');

// A recipe still "reading" after this long has almost certainly got stuck.
const STUCK_AFTER_MS = 30 * 60 * 1000;
function isStuck(r) {
  const started = Date.parse(r.startedAt || r.createdAt || '');
  return r.status === 'working' && !Number.isNaN(started) && Date.now() - started > STUCK_AFTER_MS;
}

function listText(name, items) {
  if (!items.length) return `My “${name}” list is empty.`;
  return [`My “${name}” list (from Jarvis):`, ...items.map((i) => `- ${i.name}${i.note ? ` (for ${i.note})` : ''}`)].join('\n');
}

async function copy(text, message) {
  try { await navigator.clipboard.writeText(text); toast(message); }
  catch { toast('Couldn\'t copy. Try Share instead.'); }
}

function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
const MEALS = ['Breakfast', 'Lunch', 'Dinner'];

// ---------------------------------------------------------------- render

// Redrawing replaces the page, so keep anything half-typed (and where the cursor was).
function render() {
  const drafts = [...main.querySelectorAll('input[name], textarea[name]')]
    .filter((el) => el.type !== 'checkbox' && el.value !== el.defaultValue)
    .map((el) => ({ form: el.form?.dataset.action, name: el.name, value: el.value }));
  const active = document.activeElement;
  const focused = main.contains(active) && active.name ? { form: active.form?.dataset.action, name: active.name, start: active.selectionStart, end: active.selectionEnd } : null;
  drawPage();
  const find = (d) => main.querySelector(`form[data-action="${d.form}"] [name="${d.name}"]`);
  drafts.forEach((d) => { const el = find(d); if (el) el.value = d.value; });
  if (focused) {
    const el = find(focused);
    if (el) { el.focus(); try { el.setSelectionRange(focused.start, focused.end); } catch { /* not a text box */ } }
  }
}

function drawPage() {
  const { page, id } = route();
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === ({ recipe: 'recipes', job: 'apartment' }[page] || page)));
  if (!store.isConfigured() && page !== 'settings') return renderWelcome();
  if (page === 'recipes') renderRecipes();
  else if (page === 'recipe') renderRecipe(id);
  else if (page === 'plan') renderPlan();
  else if (page === 'reminders') renderReminders();
  else if (page === 'calendar') renderCalendar();
  else if (page === 'apartment') renderApartment();
  else if (page === 'job') renderJob(id);
  else if (page === 'settings') renderSettings();
  else renderShopping();
  renderStatus();
}

function renderStatus() {
  const el = $('#syncstatus');
  const pending = store.pendingCount();
  el.textContent = store.status.error ? store.status.error : store.status.syncing ? 'Saving…' : pending ? 'Waiting to save…' : '';
  el.classList.toggle('error', !!store.status.error);
}

function header(title, right = '') {
  return `<header class="top"><h1>${esc(title)}</h1><div class="actions">${right}</div></header>`;
}

// Settings is rarely needed, so it's a cog at the top of the first page, not a tab.
const COG = '<a class="button icon cog" href="#/settings" aria-label="Settings"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6.2"/><circle cx="12" cy="12" r="2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M5.5 18.5l2.1-2.1M16.4 7.6l2.1-2.1"/></svg></a>';

function renderWelcome() {
  main.innerHTML = `${header('Jarvis')}
    <section class="card welcome">
      <p class="big">Hello! Jarvis needs to be connected to your GitHub data before it can start.</p>
      <a class="button primary" href="#/settings">Connect Jarvis</a>
    </section>`;
}

// Brings the chosen chip into view sideways only (scrollIntoView would also jump the page to the top).
function showChip(chips) {
  const on = chips.querySelector('.chip.on');
  if (!on) return;
  const box = chips.getBoundingClientRect();
  const r = on.getBoundingClientRect();
  if (r.left < box.left) chips.scrollLeft -= box.left - r.left;
  else if (r.right > box.right) chips.scrollLeft += r.right - box.right;
}

// ---- Shopping

let cheering = null;

function islandFor(items) {
  const got = items.filter((i) => i.done).length;
  const friends = ['pip', ...new Set(items.map((i) => crew.exactFriend(i.name)).filter((k) => k && k !== 'pip'))].slice(0, 6);
  if (cheering && !friends.includes(cheering)) friends[Math.min(friends.length, 5)] = cheering;
  const caption = !items.length ? 'Add something and watch the island grow'
    : got === items.length ? 'All done! The island is in full bloom'
    : `${got} of ${items.length} ticked off`;
  return `${crew.island({ growth: items.length ? got / items.length : 0, friends, cheer: cheering, label: esc(caption) })}<p class="caption">${esc(caption)}</p>`;
}

// Whether what's being added is urgent: '', 'soon' or 'today'. Back to not urgent after each add.
let addLevel = '';
const addedAs = (lvl) => (lvl === 'soon' ? 'Added as urgent'
  : new Date().getHours() < 19 ? 'Added as urgent for today'
  : 'Added as urgent. Today\'s last reminder has gone, so the next one is in the morning.');

// The list being looked at. Remembered on this phone, so Jarvis reopens on the same one.
let openList = localStorage.getItem('jarvis.openList') || store.MAIN_LIST;
{
  const d = store.state('shopping');
  if (!store.itemsOn(d, openList).length) openList = store.shoppingLists(d).find((l) => store.itemsOn(d, l.id).length)?.id || store.MAIN_LIST;
}
// While picking items to move to another list: the ids picked so far. Otherwise null.
let selecting = null;
function showList(id) {
  openList = id;
  selecting = null;
  localStorage.setItem('jarvis.openList', id);
}
// Everything about the open list. Falls back to the main list if it was removed on another device.
function current() {
  const d = store.state('shopping');
  const lists = store.shoppingLists(d);
  const list = lists.find((l) => l.id === openList) || lists.find((l) => l.id === store.MAIN_LIST);
  return { d, lists, list, items: store.itemsOn(d, list.id) };
}
const listName = (id) => store.shoppingLists(store.state('shopping')).find((l) => l.id === id)?.name || 'Shopping';

function renderShopping() {
  const chipsScroll = $('.chips.lists')?.scrollLeft || 0;
  const { d, lists, list, items } = current();
  // Only lists with something on them get a tab, plus the open one. "+ List" reaches the rest.
  const tabs = lists.filter((l) => l.id === list.id || store.itemsOn(d, l.id).length);
  const toBuy = urgent.mostUrgentFirst(items.filter((i) => !i.done));
  const got = items.filter((i) => i.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  if (selecting) selecting = new Set(items.map((i) => i.id).filter((id) => selecting.has(id))); // some may have gone
  if (!items.length) selecting = null;
  const row = (i) => {
    const kind = crew.exactFriend(i.name);
    if (selecting) {
      const on = selecting.has(i.id);
      return `<li class="item ${on ? 'chosen' : ''} ${urgent.cls(i)}" data-action="select-item" data-id="${esc(i.id)}">
        <span class="check"></span><span class="label">${esc(i.name)}${urgent.badge(i)}${i.note ? `<small>for ${esc(i.note)}</small>` : ''}</span></li>`;
    }
    return `<li class="item ${i.done ? 'done' : ''} ${urgent.cls(i)}" data-action="toggle" data-id="${esc(i.id)}">
      <span class="check"></span><span class="label">${esc(i.name)}${urgent.badge(i)}${i.note ? `<small>for ${esc(i.note)}</small>` : ''}</span>
      ${kind ? crew.friend(kind, i.done ? 'cheer' : 'happy', 'friend mini') : ''}
      <button class="icon del edit" data-action="edit-item" data-id="${esc(i.id)}" aria-label="Edit ${esc(i.name)}">✎\uFE0E</button>
      <button class="icon del" data-action="delete-item" data-id="${esc(i.id)}" aria-label="Remove ${esc(i.name)}">✕</button></li>`;
  };
  main.innerHTML = `${header('Shopping', `<button class="icon" data-action="share-list" aria-label="Share">⇪</button>${COG}`)}
    <div class="chips lists">${tabs.map((l) => {
      const open = store.itemsOn(d, l.id).filter((i) => !i.done);
      const left = open.length;
      return `<button class="chip ${l.id === list.id ? 'on' : ''} ${open.some(urgent.cls) ? 'hasurgent' : ''}" data-action="open-list" data-id="${esc(l.id)}" aria-pressed="${l.id === list.id}">${esc(l.name)}${left ? ` <span class="count">${left}</span>` : ''}</button>`;
    }).join('')}<button class="chip" data-action="lists">+ List</button></div>
    <div class="world">${islandFor(items)}</div>
    ${selecting ? '' : calendarNotes(['big', 'little'].includes(list.id))}
    <form class="add" data-action="add-item"><input name="item" placeholder="Add to ${esc(list.name)}…" autocomplete="off" enterkeyhint="done"><button class="primary">Add</button></form>
    ${selecting ? '' : urgent.picker(addLevel) + urgent.offer(d.items)}
    <div class="buttons">
      <button data-action="copy-list" ${toBuy.length ? '' : 'disabled'}>Copy list for Claude</button>
      ${items.length && !selecting ? '<button data-action="select-start">Move items</button>' : ''}
    </div>
    ${selecting ? `<p class="muted">Tap everything you want to move.</p>
    <div class="movebar"><button data-action="select-cancel">Cancel</button><button class="primary" data-action="move-items" ${selecting.size ? '' : 'disabled'}>Move ${selecting.size || ''} to…</button></div>` : ''}
    ${items.length ? '' : `<p class="empty">${esc(list.name)} is empty. Type above${list.id === store.MAIN_LIST ? ', or say “Hey Siri, add to Jarvis”' : ' to add the first thing'}.</p>`}
    ${toBuy.length ? `<h2>To buy (${toBuy.length})</h2><ul class="list">${toBuy.map(row).join('')}</ul>` : ''}
    ${got.length ? `<h2>Got it (${got.length}) ${selecting ? '' : '<button class="link" data-action="clear-done">Clear</button>'}</h2><ul class="list">${got.map(row).join('')}</ul>` : ''}`;
  const chips = $('.chips.lists');
  chips.scrollLeft = chipsScroll;
  showChip(chips);
}

// ---- Recipes

let recipeSearch = '';
let recipeGroup = '';

function recipeCard(r) {
  const busy = r.status === 'working' && !isStuck(r);
  const kind = busy ? 'pip' : recipeFriend(r);
  const fav = groupsOf(r).includes(FAVOURITES);
  const sub = isStuck(r) ? '<span class="badge failed">This seems to be stuck</span>'
    : busy ? '<span class="badge working">Jarvis is reading this…</span>'
    : r.status === 'failed' ? '<span class="badge failed">Couldn\'t read this</span>'
    : esc([(r.ingredients || []).filter((x) => !isHeading(x)).length + ' ingredients', r.totalTime].filter(Boolean).join(' · '));
  const img = r.image || r.imageUrl || '';
  return `<li class="rcard" data-action="open-recipe" data-id="${esc(r.id)}">
    <div class="art ${img ? 'photo' : ''} k-${kind}" ${img ? `data-image="${esc(img)}"` : ''}>
      ${crew.friend(kind, busy ? 'sleep' : 'happy', img ? 'friend badge-friend' : 'friend')}
      ${busy ? '<span class="bubble">reading…</span>' : ''}
      ${r.status === 'working' || r.status === 'failed' ? '' : `<button class="heart ${fav ? 'on' : ''}" data-action="favourite" data-id="${esc(r.id)}" aria-label="${fav ? 'Remove from favourites' : 'Add to favourites'}" aria-pressed="${fav}">${fav ? '♥\uFE0E' : '♡\uFE0E'}</button>`}
    </div>
    <div class="txt"><strong>${esc(r.title || 'Recipe')}</strong><small>${sub}</small></div>
  </li>`;
}

function renderRecipes() {
  const chipsScroll = $('.chips')?.scrollLeft || 0;
  const recipes = store.state('recipes').recipes;
  const groups = allGroups();
  if (recipeGroup && !groups.includes(recipeGroup)) recipeGroup = '';
  const q = recipeSearch.trim().toLowerCase();
  let shown = recipeGroup ? recipes.filter((r) => groupsOf(r).includes(recipeGroup)) : recipes;
  if (q) shown = shown.filter((r) => (r.title || '').toLowerCase().includes(q) || (r.ingredients || []).some((i) => i.toLowerCase().includes(q)));
  const chip = (name, label) => `<button class="chip ${recipeGroup === name ? 'on' : ''}" data-action="recipe-group" data-group="${esc(name)}">${label}</button>`;
  main.innerHTML = `${header('Recipes', `<button class="primary small" data-action="new-recipe">+ Add</button>`)}
    ${recipes.length ? `<input class="search" type="search" placeholder="Search recipes or ingredients" value="${esc(recipeSearch)}" data-input="recipe-search">
    <div class="chips">${chip('', 'All')}${groups.map((g) => chip(g, g === FAVOURITES ? '♥\uFE0E Favourites' : esc(g))).join('')}</div>` : ''}
    ${recipes.length ? '' : `<div class="empty">${crew.friend('pip', 'sleep', 'friend big')}<p>No recipes yet. Tap + Add and paste a link, or tap Share → Save to Jarvis in Instagram, YouTube or Safari.</p></div>`}
    ${recipes.length && !shown.length ? `<p class="empty">${recipeGroup && !q ? `Nothing in ${esc(recipeGroup === FAVOURITES ? 'your favourites' : recipeGroup)} yet. Open a recipe and tap ${recipeGroup === FAVOURITES ? 'the heart' : 'Groups'} to add it.` : 'No recipes match that.'}</p>` : ''}
    <ul class="recipes">${shown.map(recipeCard).join('')}</ul>`;
  const chips = $('.chips');
  if (chips) { chips.scrollLeft = chipsScroll; showChip(chips); }
  loadImages();
}

function loadImages() {
  document.querySelectorAll('[data-image]').forEach(async (el) => {
    const path = el.dataset.image;
    if (!path) return;
    const url = await store.imageURL(path);
    if (url) el.style.backgroundImage = `url("${url}")`;
  });
}

function findRecipe(id) { return store.state('recipes').recipes.find((r) => r.id === id); }

function renderRecipe(id) {
  const r = findRecipe(id);
  if (!r) { main.innerHTML = `${header('Recipe')}<p class="empty">This recipe isn't here any more. <a href="#/recipes">Back to recipes</a></p>`; return; }
  const back = `<a class="back" href="#/recipes">‹ Recipes</a>`;
  if (r.status === 'working') {
    const stuck = isStuck(r);
    main.innerHTML = `${back}<section class="card">${stuck
      ? '<h1>This seems to be stuck</h1><p>Jarvis has been reading this for over half an hour, so something probably went wrong. You can try again or remove it.</p>'
      : `<div class="center">${crew.friend('pip', 'sleep', 'friend big')}</div><h1>Reading the recipe…</h1><p>Jarvis is watching, listening and writing it up. This usually takes 2 to 4 minutes. You can leave this page.</p>`}
      <p class="muted">${esc(r.sourceUrl)}</p>
      <div class="buttons">${stuck && r.sourceUrl ? `<button class="primary" data-action="retry-recipe" data-id="${esc(r.id)}">Try again</button>` : ''}<button class="danger" data-action="delete-recipe" data-id="${esc(r.id)}">Remove</button></div></section>`;
    return;
  }
  if (r.status === 'failed') {
    main.innerHTML = `${back}<section class="card"><h1>Couldn't read this recipe</h1><p>${esc(r.error || '')}</p><p class="muted">${esc(r.sourceUrl)}</p>
      <div class="buttons">${r.sourceUrl ? `<button class="primary" data-action="retry-recipe" data-id="${esc(r.id)}">Try again</button>` : ''}<button class="danger" data-action="delete-recipe" data-id="${esc(r.id)}">Remove</button></div></section>`;
    return;
  }
  const ingredients = (r.ingredients || []).map((x) => isHeading(x) ? `<li class="heading">${esc(x)}</li>` : `<li>${esc(x)}</li>`).join('');
  const steps = (r.steps || []).map((x) => isHeading(x) ? `<li class="heading">${esc(x)}</li>` : `<li class="step">${esc(x)}</li>`).join('');
  let host = '';
  try { const u = new URL(r.sourceUrl || ''); if (/^https?:$/.test(u.protocol)) host = u.hostname.replace('www.', ''); } catch {}
  main.innerHTML = `${back}
    <article class="recipe-page">
      ${r.image || r.imageUrl ? `<div class="hero" data-image="${esc(r.image || r.imageUrl)}"></div>` : ''}
      <div class="titlerow"><h1>${esc(r.title)}</h1>${crew.friend(recipeFriend(r), 'happy', 'friend title-friend')}</div>
      ${groupsOf(r).length ? `<div class="chips small">${groupsOf(r).map((g) => `<span class="chip on">${g === FAVOURITES ? '♥\uFE0E Favourites' : esc(g)}</span>`).join('')}</div>` : ''}
      ${r.summary ? `<p class="summary">${esc(r.summary)}</p>` : ''}
      <p class="meta">${[r.servings && `Serves ${esc(r.servings)}`, r.totalTime && esc(r.totalTime)].filter(Boolean).join(' · ')}
        ${host ? ` · <a href="${esc(r.sourceUrl)}" target="_blank" rel="noopener">${esc(host)}</a>` : ''}</p>
      <div class="buttons noprint">
        <button class="primary" data-action="shop-recipe" data-id="${esc(r.id)}" ${(r.ingredients || []).length ? '' : 'disabled'}>Add ingredients to list</button>
        <button data-action="plan-recipe" data-id="${esc(r.id)}">Add to meal plan</button>
        <button class="heartbtn ${groupsOf(r).includes(FAVOURITES) ? 'on' : ''}" data-action="favourite" data-id="${esc(r.id)}" aria-pressed="${groupsOf(r).includes(FAVOURITES)}">${groupsOf(r).includes(FAVOURITES) ? '♥\uFE0E Favourite' : '♡\uFE0E Favourite'}</button>
        <button data-action="groups" data-id="${esc(r.id)}">Groups</button>
      </div>
      ${(r.uncertain || []).length ? `<div class="warn noprint"><strong>Worth checking</strong><ul>${r.uncertain.map((u) => `<li>${esc(u)}</li>`).join('')}</ul></div>` : ''}
      <div class="columns">
        <section><h2>Ingredients</h2><ul class="ingredients">${ingredients || '<li class="muted">None yet</li>'}</ul></section>
        <section><h2>Method</h2><ol class="steps">${steps || '<li class="muted">None yet</li>'}</ol></section>
      </div>
      ${r.notes ? `<section><h2>Notes</h2><p class="notes">${esc(r.notes)}</p></section>` : ''}
      <div class="buttons noprint">
        <button data-action="print-recipe">Print or save PDF</button>
        <button data-action="edit-recipe" data-id="${esc(r.id)}">Edit</button>
        <button class="danger" data-action="delete-recipe" data-id="${esc(r.id)}">Delete</button>
      </div>
    </article>`;
  loadImages();
}

// ---- Meal plan

let weekStart = mondayOf(new Date());

function renderPlan() {
  const meals = store.state('plan').meals;
  const recipes = store.state('recipes').recipes;
  const today = dateKey(new Date());
  const days = [...Array(7)].map((_, i) => { const d = new Date(weekStart); d.setDate(d.getDate() + i); return d; });
  const thisWeek = dateKey(weekStart) === dateKey(mondayOf(new Date()));
  const title = thisWeek ? 'This week' : `w/c ${weekStart.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
  const weekKeys = new Set(days.map(dateKey));
  const weekRecipes = meals.filter((m) => weekKeys.has(m.date) && m.recipeId && recipes.some((r) => r.id === m.recipeId));
  main.innerHTML = `${header(title, `<button class="icon" data-action="week" data-step="-1" aria-label="Previous week">‹</button>${thisWeek ? '' : '<button class="small" data-action="week" data-step="0">Today</button>'}<button class="icon" data-action="week" data-step="1" aria-label="Next week">›</button>`)}
    ${weekRecipes.length ? `<div class="buttons"><button class="primary" data-action="shop-week">Shop for this week's meals</button></div>` : ''}
    ${days.map((d) => {
      const key = dateKey(d);
      const dayMeals = meals.filter((m) => m.date === key).sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
      const first = dayMeals[0];
      const firstRecipe = first && first.recipeId && recipes.find((x) => x.id === first.recipeId);
      const kind = first ? (firstRecipe ? recipeFriend(firstRecipe) : crew.friendFor(first.title, null)) : null;
      return `<section class="day ${key === today ? 'today' : ''}">
        <h2 class="dayhead">${crew.tinyIsland(kind, key === today)}<span>${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}${key === today ? ' <span class="badge">Today</span>' : ''}</span></h2>
        <ul class="list">${dayMeals.map((m) => {
          const r = m.recipeId && recipes.find((x) => x.id === m.recipeId);
          return `<li class="meal"><span class="mealtype">${esc(m.meal)}</span>
            <span class="label" ${r ? `data-action="open-recipe" data-id="${esc(r.id)}"` : ''}>${esc(r ? r.title : m.title || 'Meal')}</span>
            <button class="icon del" data-action="delete-meal" data-id="${esc(m.id)}" aria-label="Remove">✕</button></li>`;
        }).join('')}
        <li><button class="link" data-action="add-meal" data-date="${key}">+ Add meal</button></li></ul>
      </section>`;
    }).join('')}`;
}

// ---- Reminders (made by the "Jarvis remind me" Shortcut; the alerts come from Apple's Reminders app)

function dayLabel(key) {
  const today = parseKey(dateKey(new Date()));
  const days = Math.round((parseKey(key) - today) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return parseKey(key).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(Math.abs(days) > 300 ? { year: 'numeric' } : {}) });
}

const safeLink = (url) => (/^https?:\/\//i.test(url || '') ? url : '');

function renderReminders() {
  const all = store.state('reminders').reminders.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date || ''));
  const open = all.filter((r) => !r.done).sort((a, b) => a.date.localeCompare(b.date));
  const done = all.filter((r) => r.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  const today = dateKey(new Date());
  const row = (r) => {
    const link = safeLink(r.url);
    return `<li class="reminder ${r.done ? 'done' : ''} ${!r.done && r.date < today ? 'late' : ''}">
      <span class="when">${esc(dayLabel(r.date))}</span>
      <span class="label">${esc(r.title)}${link ? `<a class="openlink" href="${esc(link)}" target="_blank" rel="noopener">Open link</a>` : ''}</span>
      ${r.done ? `<button class="icon del" data-action="delete-reminder" data-id="${esc(r.id)}" aria-label="Remove ${esc(r.title)}">✕</button>`
        : `<button class="small primary" data-action="reminder-done" data-id="${esc(r.id)}">Done</button>`}</li>`;
  };
  main.innerHTML = `${header('Reminders')}
    ${all.length ? '' : `<p class="empty">No reminders yet. Share a web page and tap “Jarvis remind me”, or say “Hey Siri, Jarvis remind me”.</p>`}
    ${open.length ? `<h2>Coming up (${open.length})</h2><ul class="list">${open.map(row).join('')}</ul>` : ''}
    ${done.length ? `<h2>Done (${done.length})</h2><ul class="list">${done.slice(0, 30).map(row).join('')}</ul>` : ''}`;
}

// ---- Calendar (copied from Google; see calendar.js)

let calMonth = cal.todayKey().slice(0, 7);
let calDay = cal.todayKey();
let calSeen = cal.todayKey(); // the day it was last drawn

function renderCalendar() {
  // Left open overnight: move on to the new day.
  const today = cal.todayKey();
  if (calSeen !== today) { if (calDay === calSeen) { calDay = today; calMonth = today.slice(0, 7); } calSeen = today; }
  main.innerHTML = cal.page({ calendar: store.state('calendar'), choices: store.state('choices'), month: calMonth, chosen: calDay, header: (right) => header('Calendar', right) });
}

// Friends with something to say about your plans, at the top of the shopping list.
function calendarNotes(groceries) {
  const calendar = store.state('calendar');
  if (!calendar.updatedAt) return '';
  const choices = store.state('choices');
  const events = cal.eventsOf(calendar, choices);
  return cal.weekendNote(events, choices, localStorage.getItem('jarvis.weekendClosed')) + (groceries ? cal.groceriesNote(events, choices) : '');
}

// ---- Apartment (jobs around the home, and the little apartment they furnish; see apartment.js)

let freshPiece = null; // what the job just ticked off brought in

function apartmentPicture(jobs) {
  const have = home.earned(jobs);
  const left = home.TOTAL - have.length;
  const caption = !have.length ? 'Finish a job and something cosy moves in'
    : !left ? 'Fully furnished! Everyone has moved in'
    : `${have.length} cosy ${have.length === 1 ? 'thing' : 'things'} in, ${left} to go`;
  return `${home.apartment({ have, fresh: freshPiece, cheer: !!freshPiece, label: esc(caption) })}<p class="caption">${esc(caption)}</p>`;
}

function renderApartment() {
  const { jobs } = store.state('apartment');
  const open = urgent.mostUrgentFirst(jobs.filter((j) => !j.done));
  const done = jobs.filter((j) => j.done && !j.hidden).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  const row = (j) => {
    const room = home.ROOMS[home.roomOf(j)];
    const kept = notes.notesOf(j).length;
    const small = [room, kept && `${kept} saved`].filter(Boolean).join(' · ');
    return `<li class="item job ${j.done ? 'done' : ''} ${urgent.cls(j)}" data-action="job-open" data-id="${esc(j.id)}">
      <button class="tick" data-action="job-toggle" data-id="${esc(j.id)}" role="checkbox" aria-checked="${!!j.done}" aria-label="${esc(j.title)}"><span class="check"></span></button>
      <a class="label" href="#/job/${esc(j.id)}">${esc(j.title)}${urgent.badge(j)}${small ? `<small>${esc(small)}</small>` : ''}</a>
      <span class="chevron" aria-hidden="true">›</span></li>`;
  };
  main.innerHTML = `${header('Apartment')}
    <div class="world">${apartmentPicture(jobs)}</div>
    <form class="add" data-action="job-add"><input name="job" placeholder="Add a job…" maxlength="120" autocomplete="off" enterkeyhint="done" aria-label="Job to add"><button class="primary">Add</button></form>
    ${urgent.picker(addLevel)}${urgent.offer(jobs)}
    ${open.length || done.length ? '' : '<p class="empty">Nothing to do yet. Add a job, like “Paint bathroom door”. Bathroom jobs furnish the bathroom, kitchen jobs the kitchen, and so on.</p>'}
    ${open.length ? `<h2>To do (${open.length})</h2><ul class="list">${open.map(row).join('')}</ul>` : ''}
    ${done.length ? `<h2>Done (${done.length}) <button class="link" data-action="jobs-tidy">Tidy away</button></h2><ul class="list">${done.map(row).join('')}</ul><p class="muted center">Tidying away keeps your furniture.</p>` : ''}`;
}

// One job, with the links and notes kept inside it.
const findJob = (id) => store.state('apartment').jobs.find((j) => j.id === id);

function noteRow(n, jobId) {
  const link = safeLink(n.url);
  const pic = link && notes.thumbnail(link);
  const edit = `<button class="icon del edit" data-action="note-edit" data-id="${esc(jobId)}" data-note="${esc(n.id)}" aria-label="Edit ${esc(n.text || notes.nameFor(link))}">✎\uFE0E</button>`;
  if (!link) return `<li class="note"><span class="label words">${esc(n.text)}</span>${edit}</li>`;
  return `<li class="note"><a class="notelink" href="${esc(link)}" target="_blank" rel="noopener noreferrer">
    ${pic ? `<img src="${esc(pic)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
    <span class="label">${esc(n.text || notes.nameFor(link))}<small>${esc(notes.siteName(link))}</small></span></a>${edit}</li>`;
}

function renderJob(id) {
  const back = '<a class="back" href="#/apartment">‹ Apartment</a>';
  const job = findJob(id);
  if (!job) { main.innerHTML = `${back}<p class="empty">This job isn't here any more.</p>`; return; }
  const kept = notes.notesOf(job);
  const room = home.ROOMS[home.roomOf(job)];
  main.innerHTML = `${back}
    <section class="card jobcard"><h1>${esc(job.title)}</h1>
      <p class="meta">${esc([room, job.done && 'Done'].filter(Boolean).join(' · '))}</p>
      ${job.done ? '' : urgent.picker(urgent.level(job), job.id)}
      <div class="buttons">
        <button class="${job.done ? '' : 'primary'}" data-action="job-finish" data-id="${esc(job.id)}">${job.done ? 'Not done after all' : 'Mark as done'}</button>
        <button data-action="job-edit" data-id="${esc(job.id)}">Edit</button>
        <button class="danger" data-action="job-remove" data-id="${esc(job.id)}">Remove</button>
      </div></section>
    ${urgent.offer([job])}
    <button class="primary wide" data-action="note-new" data-id="${esc(job.id)}">+ Add a link or note</button>
    ${kept.length ? notes.grouped(kept).map(([name, list]) => `<h2>${esc(name)} (${list.length})</h2><ul class="list">${list.map((n) => noteRow(n, job.id)).join('')}</ul>`).join('')
      : `<div class="empty">${crew.friend('pip', 'happy', 'friend big')}<p>Keep everything for this job here: things to buy, how-to videos, measurements, paint colours.</p></div>`}`;
}

// ---- Settings

function renderSettings() {
  const s = store.getSettings();
  const base = `https://api.github.com/repos/${s.owner || 'YOUR-USERNAME'}/${s.repo || 'jarvis-data'}`;
  main.innerHTML = `${header('Settings')}
    <form class="card form" data-action="save-settings">
      <label>GitHub username<input name="owner" value="${esc(s.owner)}" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"></label>
      <label>Data repo<input name="repo" value="${esc(s.repo)}" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"></label>
      <label>GitHub token<input name="token" type="password" value="${esc(s.token)}" placeholder="github_pat_…" autocomplete="off"></label>
      <button class="primary">Save and connect</button>
      <p class="muted">Your token is kept only on this phone. The setup guide explains how to make one.</p>
    </form>
    ${urgent.settingsCard()}
    <section class="card">
      <h2>For your Shortcuts</h2>
      <p class="muted">Tap to copy, then paste into the Shortcut as the guide describes.</p>
      <button class="copyline" data-action="copy" data-text="${esc(base + '/actions/workflows/add-items.yml/dispatches')}">“Add to Jarvis” address</button>
      <button class="copyline" data-action="copy" data-text="${esc(base + '/actions/workflows/save-recipe.yml/dispatches')}">“Save to Jarvis” address</button>
      <button class="copyline" data-action="copy" data-text="${esc(base + '/contents/inbox/')}">“Send video to Jarvis” address</button>
      <button class="copyline" data-action="copy" data-text="${esc('Bearer ' + s.token)}">Authorization value</button>
    </section>`;
}

// ---------------------------------------------------------------- sheets

function openSheet(html) {
  sheetRoot.innerHTML = `<div class="backdrop" data-action="close-sheet"></div><div class="panel">${html}</div>`;
  sheetRoot.classList.add('open');
  const first = sheetRoot.querySelector('input, textarea');
  if (first && !first.dataset.noautofocus) setTimeout(() => first.focus(), 50);
}
// Changes made while a sheet is open aren't drawn behind it, so redraw the page when it closes.
function closeSheet(redraw = true) {
  const wasOpen = sheetRoot.classList.contains('open');
  sheetRoot.classList.remove('open');
  sheetRoot.innerHTML = '';
  if (redraw && wasOpen) render();
}

// Groups the user makes up (Easy dinners, Healthy…). A group exists while a recipe is in it.
function groupsSheet(id) {
  const r = findRecipe(id);
  if (!r) return;
  const mine = groupsOf(r);
  const names = [...new Set([...allGroups(), ...mine])];
  openSheet(`<h2>Groups</h2>
    <p class="muted">Pick the groups for “${esc(r.title)}”, or make a new one.</p>
    <ul class="list">${names.map((g) => `<li class="item ${mine.includes(g) ? 'chosen' : ''}" data-action="group-toggle" data-id="${esc(r.id)}" data-group="${esc(g)}">
      <span class="check"></span><span class="label">${g === FAVOURITES ? '♥\uFE0E Favourites' : esc(g)}</span></li>`).join('')}</ul>
    <form class="add newgroup" data-action="group-new" data-id="${esc(r.id)}"><input name="name" placeholder="New group, e.g. Easy dinners" maxlength="40" autocomplete="off" enterkeyhint="done" data-noautofocus="1"><button class="primary">Add</button></form>
    <button class="wide" data-action="close-sheet">Done</button>`);
}

// Every list, including the empty ones that have no tab.
function listsSheet() {
  const { d, lists, list } = current();
  openSheet(`<h2>Your lists</h2>
    <p class="muted">Tap a list to open it. Empty lists wait here until you add something.</p>
    <ul class="list">${lists.map((l) => {
      const all = store.itemsOn(d, l.id);
      const left = all.filter((i) => !i.done).length;
      return `<li class="item ${l.id === list.id ? 'chosen' : ''}" data-action="open-list" data-id="${esc(l.id)}">
        <span class="check"></span><span class="label">${esc(l.name)}<small>${left ? `${left} to buy` : all.length ? 'All ticked off' : 'Empty'}</small></span>
        <button class="icon del edit" data-action="edit-list" data-id="${esc(l.id)}" aria-label="Edit ${esc(l.name)}">✎\uFE0E</button></li>`;
    }).join('')}</ul>
    <form class="add newgroup" data-action="list-new"><input name="name" placeholder="New list, e.g. Christmas presents" maxlength="40" autocomplete="off" enterkeyhint="done" data-noautofocus="1"><button class="primary">Add</button></form>
    <button class="wide" data-action="close-sheet">Done</button>`);
}

function listSheet(id) {
  const l = current().lists.find((x) => x.id === id);
  if (!l) return;
  openSheet(`<h2>Edit list</h2>
    <form class="form" data-action="list-save" data-id="${esc(l.id)}">
      <label>Name<input name="name" value="${esc(l.name)}" data-noautofocus="1" maxlength="40" autocomplete="off" enterkeyhint="done"></label>
      <button class="primary">Save</button>
    </form>
    ${l.id === store.MAIN_LIST ? '<p class="muted">Siri and recipes add to this list, so you can rename it but not remove it.</p>'
      : `<button class="danger wide" data-action="delete-list" data-id="${esc(l.id)}">Remove this list</button>`}
    <button class="wide" data-action="lists">Back</button>`);
}

function moveSheet() {
  const { lists, list } = current();
  const n = selecting.size;
  openSheet(`<h2>Move ${n === 1 ? '1 item' : `${n} items`} to…</h2>
    <ul class="list">${lists.filter((l) => l.id !== list.id).map((l) => `<li class="pickrecipe" data-action="move-to" data-id="${esc(l.id)}">${esc(l.name)}</li>`).join('')}</ul>
    <form class="add newgroup" data-action="move-new"><input name="name" placeholder="Or a new list" maxlength="40" autocomplete="off" enterkeyhint="done" data-noautofocus="1"><button class="primary">Move</button></form>
    <button class="wide" data-action="close-sheet">Cancel</button>`);
}

function moveSelected(listId) {
  const items = current().items.filter((i) => selecting?.has(i.id));
  const twins = items.filter((i) => store.twinOn(store.state('shopping'), listId, i));
  selecting = null;
  if (items.length) store.change({ type: 'moveItems', ids: items.map((i) => i.id), list: listId });
  closeSheet();
  toast(`Moved ${items.length - twins.length} to ${listName(listId)}${twins.length ? ` (${twins.length} already on it)` : ''}`);
}

const tidyName = (text) => text.trim().replace(/\s+/g, ' ').slice(0, 40);
const listNamed = (name) => current().lists.find((l) => l.name.toLowerCase() === name.toLowerCase());

// Fix an item's spelling, e.g. when Siri hears "red miso" as "read me so", or move it to another list.
function itemSheet(id) {
  const d = store.state('shopping');
  const item = d.items.find((i) => i.id === id);
  if (!item) return;
  const on = store.shoppingLists(d).find((l) => store.itemsOn(d, l.id).includes(item));
  openSheet(`<h2>Edit item</h2>
    <form class="form" data-action="item-save" data-id="${esc(item.id)}">
      <label>Item<input name="item" value="${esc(item.name)}" data-noautofocus="1" maxlength="80" autocomplete="off" enterkeyhint="done"></label>
      <label>List<select name="list">${store.shoppingLists(d).map((l) => `<option value="${esc(l.id)}" ${l === on ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      ${urgent.select(urgent.level(item))}
      <button class="primary">Save</button>
    </form>
    <button class="wide" data-action="close-sheet">Cancel</button>`);
}

function jobSheet(id) {
  const job = store.state('apartment').jobs.find((j) => j.id === id);
  if (!job) return;
  const room = home.roomOf(job);
  openSheet(`<h2>Edit job</h2>
    <form class="form" data-action="job-save" data-id="${esc(job.id)}" data-title="${esc(job.title)}" data-was="${esc(room)}">
      <label>Job<input name="job" value="${esc(job.title)}" data-noautofocus="1" maxlength="120" autocomplete="off" enterkeyhint="done"></label>
      <label>Room<select name="room">${[['any', 'Anywhere'], ...Object.entries(home.ROOMS)].map(([k, name]) => `<option value="${k}" ${k === room ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
      <button class="primary">Save</button>
    </form>
    <button class="wide" data-action="close-sheet">Cancel</button>`);
}

// Adding (note is null) or changing something kept inside a job.
function noteSheet(jobId, note = null) {
  if (!findJob(jobId)) return;
  const used = store.state('apartment').jobs.flatMap((j) => notes.notesOf(j).map(notes.sectionOf));
  const names = [...notes.SECTIONS, ...[...new Set(used)].filter((n) => !notes.SECTIONS.includes(n)).sort((a, b) => a.localeCompare(b))];
  const now = note ? notes.sectionOf(note) : notes.NOTES;
  const isLink = !!safeLink(note?.url);
  openSheet(`<h2>${note ? (isLink ? 'Edit link' : 'Edit note') : 'Add a link or note'}</h2>
    <form class="form" data-action="note-save" data-id="${esc(jobId)}" ${note ? `data-note="${esc(note.id)}" data-text="${esc(note.text || '')}" data-was="${esc(now)}"` : ''}>
      ${isLink ? `<label>Name<input name="text" value="${esc(note.text || '')}" placeholder="${esc(notes.nameFor(note.url))}" maxlength="200" autocomplete="off" data-noautofocus="1"></label>`
        : `<label>${note ? 'Note' : 'Paste a link, or type a note'}<textarea name="text" rows="3" maxlength="4000" ${note ? 'data-noautofocus="1"' : ''}>${esc(note?.text || '')}</textarea></label>`}
      ${note ? '' : '<button type="button" data-action="note-paste">Paste</button><label>Name for the link (if you like)<input name="name" maxlength="200" autocomplete="off"></label>'}
      <label>Section<select name="section">${names.map((n) => `<option ${n === now ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="">New section…</option></select></label>
      <label class="newsection" hidden>New section's name<input name="newSection" maxlength="40" autocomplete="off"></label>
      <button class="primary">${note ? 'Save' : 'Add'}</button>
    </form>
    ${note ? `<button class="wide danger" data-action="note-remove" data-id="${esc(jobId)}" data-note="${esc(note.id)}">Remove</button>` : ''}
    <button class="wide" data-action="close-sheet">Cancel</button>`);
}
// Until a section is picked by hand, it follows what's in the box.
function guessNoteSection(form) {
  if (form.dataset.note || form.dataset.picked) return;
  form.section.value = notes.guessSection(notes.readPasted(form.text.value).links[0]?.url);
}

function newRecipeSheet(prefill = '') {
  openSheet(`<h2>New recipe</h2>
    <form data-action="import-link" class="form">
      <label>Links to recipe websites, YouTube videos or Instagram reels
        <textarea name="url" rows="3" placeholder="Paste one link, or several (one per line)" autocapitalize="off" autocorrect="off" spellcheck="false" data-noautofocus="1">${esc(prefill)}</textarea></label>
      <button type="button" data-action="paste-links">Paste link</button>
      <button class="primary">Get recipes</button>
    </form>
    <p class="muted">In Instagram, tap Send, then Copy link, then come back here and tap Paste link. Jarvis reads each one on GitHub's computers, usually in 2 to 4 minutes. For a video saved on your phone, share it to “Send video to Jarvis”.</p>
    <button class="link" data-action="manual-recipe">Or type a recipe in myself</button>`);
}

let pickerState = null;
function ingredientSheet(title, lines) {
  pickerState = { lines: lines.filter((l) => !isHeading(l.text)), chosen: new Set(), amounts: true };
  pickerState.lines.forEach((l, i) => pickerState.chosen.add(i));
  drawPicker(title);
}
function drawPicker(title) {
  const p = pickerState;
  const scroll = sheetRoot.querySelector('.panel')?.scrollTop || 0;
  const many = new Set(p.lines.map((l) => l.note)).size > 1;
  openSheet(`<h2>${esc(title)}</h2>
    <label class="toggle"><input type="checkbox" data-action="toggle-amounts" ${p.amounts ? 'checked' : ''} data-noautofocus="1"> Include amounts (e.g. 200g)</label>
    <p class="muted">Untick anything you already have.</p>
    <ul class="list picker">${p.lines.map((l, i) => `<li class="item ${p.chosen.has(i) ? 'chosen' : ''}" data-action="pick" data-index="${i}">
      <span class="check"></span><span class="label">${esc(p.amounts ? l.text : shoppingName(l.text))}${many ? `<small>${esc(l.note)}</small>` : ''}</span></li>`).join('')}</ul>
    <button class="primary wide" data-action="add-picked" ${p.chosen.size ? '' : 'disabled'}>Add ${p.chosen.size} to ${esc(listName(store.MAIN_LIST))}</button>`);
  const panel = sheetRoot.querySelector('.panel');
  if (panel) panel.scrollTop = scroll;
  pickerState.title = title;
}

function planSheet(recipeId) {
  const today = dateKey(new Date());
  openSheet(`<h2>Add to meal plan</h2>
    <form class="form" data-action="plan-save" data-id="${esc(recipeId)}">
      <label>Day<input type="date" name="date" value="${today}" data-noautofocus="1"></label>
      <label>Meal<select name="meal">${MEALS.map((m) => `<option ${m === 'Dinner' ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <button class="primary">Add</button>
    </form>`);
}

function addMealSheet(date) {
  const recipes = store.state('recipes').recipes.filter((r) => r.status !== 'working' && r.status !== 'failed');
  const label = parseKey(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  openSheet(`<h2>${esc(label)}</h2>
    <form class="form" data-action="meal-custom" data-date="${date}">
      <label>Meal<select name="meal">${MEALS.map((m) => `<option ${m === 'Dinner' ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      <label>Something else<input name="title" placeholder="e.g. Takeaway, leftovers" data-noautofocus="1"></label>
      <button>Add</button>
    </form>
    <h3>Or pick a recipe</h3>
    <ul class="list">${recipes.map((r) => `<li class="pickrecipe" data-action="meal-recipe" data-date="${date}" data-id="${esc(r.id)}">${esc(r.title)}</li>`).join('') || '<li class="muted">Save some recipes first.</li>'}</ul>`);
}

function editSheet(r) {
  openSheet(`<h2>${r ? 'Edit recipe' : 'New recipe'}</h2>
    <form class="form" data-action="save-recipe" data-id="${r ? esc(r.id) : ''}">
      <label>Name<input name="title" value="${esc(r?.title)}" data-noautofocus="1"></label>
      <label>Serves<input name="servings" value="${esc(r?.servings)}"></label>
      <label>Time<input name="totalTime" value="${esc(r?.totalTime)}"></label>
      <label>Ingredients (one per line)<textarea name="ingredients" rows="8">${esc((r?.ingredients || []).join('\n'))}</textarea></label>
      <label>Method (one step per line)<textarea name="steps" rows="8">${esc((r?.steps || []).join('\n'))}</textarea></label>
      <label>Notes<textarea name="notes" rows="3">${esc(r?.notes)}</textarea></label>
      <label>Link<input name="sourceUrl" value="${esc(r?.sourceUrl)}" autocapitalize="off"></label>
      <button class="primary">Save</button>
    </form>`);
}

// ---------------------------------------------------------------- actions

// The same link pattern the recipe reader uses.
const findLinks = (text) => [...new Set(String(text || '').match(/https?:\/\/[^\s"'<>)\]]+/g) || [])];

// Starts reading one or more links. Each shows as "reading" straight away; the
// request to GitHub is kept on the phone until GitHub has it.
async function importLinks(urls, existingId) {
  const jobs = urls.map((url, i) => ({ url, id: (i === 0 && existingId) || store.newId() }));
  store.readRecipes(jobs).then((started) => {
    if (started) toast(started === 1 ? 'Jarvis is reading the recipe…' : `Jarvis is reading ${started} recipes…`);
    else if (store.linksWaiting()) toast('Jarvis will ask GitHub to read it as soon as it can.');
  });
  return jobs;
}

async function importLink(url, existingId) {
  const [job] = await importLinks([url], existingId);
  go(`#/recipe/${job.id}`);
}

// The sign-up has to be on GitHub before GitHub can send anything to it.
async function testAlerts(message) {
  try {
    await store.sync();
    if (store.status.error) throw new Error(store.status.error);
    await store.testAlerts();
    toast(message);
  } catch (err) { toast(`Couldn't send a test just now. ${err instanceof TypeError ? 'You seem to be offline.' : err.message}`); }
}

const actions = {
  toggle(el) {
    const item = store.state('shopping').items.find((i) => i.id === el.dataset.id);
    if (!item) return;
    if (!item.done) {
      const kind = crew.friendFor(item.name);
      cheering = kind;
      clearTimeout(actions.toggle.timer);
      // Only the island is redrawn, so typing in the add box isn't interrupted.
      actions.toggle.timer = setTimeout(() => { cheering = null; const w = $('.world'); if (w && route().page === 'shopping') w.innerHTML = islandFor(current().items); }, 1800);
      cheer(kind);
    }
    store.change({ type: 'toggleItem', id: item.id, done: !item.done });
  },
  'job-toggle'(el) {
    const { jobs } = store.state('apartment');
    const job = jobs.find((j) => j.id === el.dataset.id);
    if (!job) return;
    const had = home.earned(jobs);
    const op = { type: 'jobDone', id: job.id, done: !job.done, at: store.nowISO() };
    freshPiece = null;
    clearTimeout(actions['job-toggle'].timer);
    if (op.done) {
      const have = home.earned(jobs.map((j) => (j === job ? { ...j, done: true, doneAt: op.at } : j)));
      freshPiece = have.find((id) => !had.includes(id)) || null;
      if (freshPiece) {
        const friend = home.newcomer(have.length);
        toast(`You got ${home.pieceName(freshPiece)}!${friend ? ` And ${friend} moved in.` : ''}`);
        // Only the picture is redrawn, so typing in the add box isn't interrupted.
        actions['job-toggle'].timer = setTimeout(() => { freshPiece = null; const w = $('.world'); if (w && route().page === 'apartment') w.innerHTML = apartmentPicture(store.state('apartment').jobs); }, 2600);
        if (matchMedia('(prefers-reduced-motion: no-preference)').matches) window.scrollTo({ top: 0, behavior: 'smooth' }); else window.scrollTo(0, 0);
      } else cheer(crew.friendById(job.id));
    }
    store.change(op);
  },
  'urgent-pick'(el) {
    const { id, chip } = el.dataset;
    if (!id) { addLevel = urgent.nextLevel(addLevel, chip); render(); return; }
    const job = findJob(id);
    if (job) store.change({ type: 'jobUrgent', id, urgent: urgent.toSave(urgent.nextLevel(urgent.level(job), chip)) });
  },
  async 'alerts-on'(el) {
    el.disabled = true;
    try {
      await urgent.turnOn();
      render();
      await testAlerts('Reminders are on. A hello from Jarvis should pop up in a minute.');
    } catch (err) { toast(err.message || 'Couldn\'t turn on reminders'); render(); }
  },
  async 'alerts-off'() { await urgent.turnOff(); render(); toast('Urgent reminders are off for this phone'); },
  async 'alerts-test'() { await testAlerts('A hello from Jarvis should pop up in a minute.'); },
  'job-open'(el) { go(`#/job/${el.dataset.id}`); },
  // From the job's own page. Finishing goes back to the apartment, to see what arrived.
  'job-finish'(el) {
    if (!findJob(el.dataset.id)?.done) go('#/apartment');
    actions['job-toggle'](el);
  },
  'note-new'(el) {
    noteSheet(el.dataset.id);
    sheetRoot.querySelector('textarea')?.focus(); // during the tap itself, so iOS shows the keyboard
  },
  'note-edit'(el) { const n = notes.notesOf(findJob(el.dataset.id)).find((x) => x.id === el.dataset.note); if (n) noteSheet(el.dataset.id, n); },
  'note-remove'(el) { store.change({ type: 'noteRemove', id: el.dataset.id, noteId: el.dataset.note }); closeSheet(); },
  async 'note-paste'() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      const form = sheetRoot.querySelector('form[data-action="note-save"]');
      if (!form) return;
      if (!text) { toast('There\'s nothing copied yet'); return; }
      form.text.value = [form.text.value.trim(), text].filter(Boolean).join('\n');
      guessNoteSection(form);
    } catch { toast('Couldn\'t paste. Press and hold in the box, then tap Paste.'); }
  },
  'job-edit'(el, e) { e.stopPropagation(); jobSheet(el.dataset.id); },
  'job-remove'(el, e) {
    e.stopPropagation();
    const job = store.state('apartment').jobs.find((j) => j.id === el.dataset.id);
    if (!job) return;
    const kept = notes.notesOf(job).length;
    if (!confirm(`Remove “${job.title}”${kept ? ` and the ${kept === 1 ? 'link or note' : `${kept} links and notes`} in it` : ''}?`)) return;
    store.change({ type: 'jobRemove', id: job.id, done: !!job.done, noteIds: notes.notesOf(job).map((n) => n.id) });
    go('#/apartment');
  },
  'jobs-tidy'() { store.change({ type: 'jobsTidy', ids: store.state('apartment').jobs.filter((j) => j.done).map((j) => j.id) }); },
  favourite(el, e) {
    e.stopPropagation();
    const r = findRecipe(el.dataset.id);
    if (!r) return;
    const on = !groupsOf(r).includes(FAVOURITES);
    store.change({ type: 'recipeUpsert', recipe: { id: r.id, groups: on ? [FAVOURITES, ...groupsOf(r)] : groupsOf(r).filter((g) => g !== FAVOURITES) } });
    if (on) cheer(recipeFriend(r));
  },
  'recipe-group'(el) { recipeGroup = el.dataset.group; renderRecipes(); },
  groups(el) { groupsSheet(el.dataset.id); },
  'group-toggle'(el) {
    const r = findRecipe(el.dataset.id);
    if (!r) return;
    const g = el.dataset.group;
    const has = groupsOf(r).includes(g);
    store.change({ type: 'recipeUpsert', recipe: { id: r.id, groups: has ? groupsOf(r).filter((x) => x !== g) : [...groupsOf(r), g] } });
    groupsSheet(r.id);
  },
  'edit-item'(el, e) {
    e.stopPropagation();
    itemSheet(el.dataset.id);
    // Focus during the tap itself, so iOS shows the keyboard straight away.
    const box = sheetRoot.querySelector('input[name=item]');
    if (box) { box.focus(); box.setSelectionRange(0, box.value.length); }
  },
  'delete-item'(el, e) { e.stopPropagation(); store.change({ type: 'deleteItems', ids: [el.dataset.id] }); },
  'clear-done'() { store.change({ type: 'deleteItems', ids: current().items.filter((i) => i.done).map((i) => i.id) }); },
  lists() { listsSheet(); },
  'select-start'() { selecting = new Set(); render(); },
  'select-cancel'() { selecting = null; render(); },
  'select-item'(el) {
    if (!selecting) return;
    if (!selecting.delete(el.dataset.id)) selecting.add(el.dataset.id);
    render();
  },
  'move-items'() { if (selecting?.size) moveSheet(); },
  'move-to'(el) { moveSelected(el.dataset.id); },
  'open-list'(el) {
    const empty = !store.itemsOn(store.state('shopping'), el.dataset.id).length;
    showList(el.dataset.id);
    closeSheet(false);
    render();
    if (empty) $('form.add input[name=item]')?.focus(); // ready to type the first item
  },
  'edit-list'(el, e) { e.stopPropagation(); listSheet(el.dataset.id); },
  'delete-list'(el) {
    const { d, lists } = current();
    const l = lists.find((x) => x.id === el.dataset.id);
    if (!l) { closeSheet(); return; }
    const items = store.itemsOn(d, l.id);
    if (items.length && !confirm(`Remove “${l.name}” and the ${items.length === 1 ? 'item' : `${items.length} items`} on it?`)) return;
    store.change({ type: 'listDelete', id: l.id, itemIds: items.map((i) => i.id) });
    listsSheet();
  },
  'copy-list'() { const { list, items } = current(); copy(listText(list.name, items.filter((i) => !i.done)), 'Copied. Paste it into Claude on your Mac.'); },
  async 'share-list'() {
    const { list, items } = current();
    const text = listText(list.name, items.filter((i) => !i.done));
    if (navigator.share) { try { await navigator.share({ text }); } catch {} } else copy(text, 'Copied');
  },
  'new-recipe'() { newRecipeSheet(); },
  'open-recipe'(el) { go(`#/recipe/${el.dataset.id}`); },
  'retry-recipe'(el) { const r = findRecipe(el.dataset.id); if (r) importLink(r.sourceUrl, r.id); },
  'delete-recipe'(el) {
    if (!confirm('Delete this recipe?')) return;
    store.change({ type: 'recipeDelete', id: el.dataset.id });
    go('#/recipes');
  },
  'manual-recipe'() { editSheet(null); },
  'edit-recipe'(el) { editSheet(findRecipe(el.dataset.id)); },
  'print-recipe'() { window.print(); },
  'shop-recipe'(el) {
    const r = findRecipe(el.dataset.id);
    ingredientSheet(r.title, r.ingredients.map((text) => ({ text, note: r.title })));
  },
  'plan-recipe'(el) { planSheet(el.dataset.id); },
  week(el) {
    const step = Number(el.dataset.step);
    if (step === 0) weekStart = mondayOf(new Date()); else weekStart.setDate(weekStart.getDate() + 7 * step);
    weekStart = new Date(weekStart);
    render();
  },
  'shop-week'() {
    const keys = new Set([...Array(7)].map((_, i) => { const d = new Date(weekStart); d.setDate(d.getDate() + i); return dateKey(d); }));
    // One set of ingredients per planned meal, so a dinner planned twice is shopped for twice.
    const planned = store.state('plan').meals.filter((m) => keys.has(m.date) && m.recipeId).map((m) => findRecipe(m.recipeId)).filter(Boolean);
    const lines = planned.flatMap((r) => (r.ingredients || []).map((text) => ({ text, note: r.title })));
    ingredientSheet('This week\'s shop', lines);
  },
  'add-meal'(el) { addMealSheet(el.dataset.date); },
  'reminder-done'(el) {
    const r = store.state('reminders').reminders.find((x) => x.id === el.dataset.id);
    if (!r) return;
    store.change({ type: 'reminderDone', id: r.id, done: true });
    cheer('pip');
    // Stop the nudges in Apple's Reminders too: the "Jarvis done" Shortcut ticks them all off.
    setTimeout(() => {
      location.href = `shortcuts://run-shortcut?name=${encodeURIComponent('Jarvis done')}&input=text&text=${encodeURIComponent(r.title)}`;
    }, 700);
  },
  'cal-month'(el) {
    const step = Number(el.dataset.step);
    if (step) {
      const d = cal.dateOf(`${calMonth}-01`);
      d.setMonth(d.getMonth() + step);
      const month = cal.keyOf(d).slice(0, 7);
      if (!cal.inRange(month)) { toast('Jarvis keeps about a year ahead. Google Calendar has the rest.'); return; }
      calMonth = month;
    } else { calDay = cal.todayKey(); calMonth = calDay.slice(0, 7); }
    render();
  },
  'cal-day'(el) { calDay = el.dataset.date; calMonth = calDay.slice(0, 7); render(); },
  'cal-add'(el) { openSheet(cal.addForm(el.dataset.date || calDay)); },
  'cal-allday'(el) { el.form.classList.toggle('allday', el.checked); },
  'cal-away'(el) { store.change({ type: 'calAway', id: el.dataset.id, away: el.dataset.away === 'yes' }); },
  'cal-retry'(el) { store.calendarSoon(); store.change({ type: 'calRetry', id: el.dataset.id }); },
  'cal-cancel'(el) { store.change({ type: 'calCancel', id: el.dataset.id }); },
  'cal-close-note'() { localStorage.setItem('jarvis.weekendClosed', cal.todayKey()); render(); },
  'delete-reminder'(el) { store.change({ type: 'reminderDelete', id: el.dataset.id }); },
  'delete-meal'(el, e) { e.stopPropagation(); store.change({ type: 'mealDelete', id: el.dataset.id }); },
  'meal-recipe'(el) {
    const meal = sheetRoot.querySelector('select[name=meal]').value;
    store.change({ type: 'mealAdd', meal: { id: store.newId(), date: el.dataset.date, meal, recipeId: el.dataset.id, title: findRecipe(el.dataset.id)?.title || null } });
    closeSheet();
  },
  'close-sheet'() { closeSheet(); },
  pick(el) {
    const i = Number(el.dataset.index);
    if (pickerState.chosen.has(i)) pickerState.chosen.delete(i); else pickerState.chosen.add(i);
    drawPicker(pickerState.title);
  },
  'toggle-amounts'(el) { pickerState.amounts = el.checked; drawPicker(pickerState.title); },
  'add-picked'() {
    const p = pickerState;
    // The same line from two meals (say "2 eggs" twice) becomes one item marked ×2.
    const merged = new Map();
    p.lines.filter((_, i) => p.chosen.has(i)).forEach((l) => {
      const name = p.amounts ? l.text : shoppingName(l.text);
      const key = store.cleanItem(name).toLowerCase();
      const m = merged.get(key);
      if (m) { m.count++; if (!m.notes.includes(l.note)) m.notes.push(l.note); } else merged.set(key, { name, count: 1, notes: [l.note] });
    });
    const onList = new Set(store.itemsOn(store.state('shopping'), store.MAIN_LIST).filter((i) => !i.done).map((i) => i.name.trim().toLowerCase()));
    const items = [...merged.values()].map((m) => ({ id: store.newId(), name: p.amounts && m.count > 1 ? `${m.name} (×${m.count})` : m.name, note: m.notes.join(', ') }));
    const fresh = items.filter((i) => !onList.has(store.cleanItem(i.name).toLowerCase()));
    store.change({ type: 'addItems', list: store.MAIN_LIST, items });
    closeSheet();
    const skipped = items.length - fresh.length;
    toast(`Added ${fresh.length} to ${listName(store.MAIN_LIST)}${skipped ? ` (${skipped} already on it)` : ''}`);
  },
  copy(el) { copy(el.dataset.text, 'Copied'); },
  async 'paste-links'() {
    const box = sheetRoot.querySelector('textarea[name=url]');
    if (!box) return;
    try {
      const links = findLinks(await navigator.clipboard.readText());
      if (!links.length) { toast('There\'s no link on your clipboard. Copy one first.'); return; }
      box.value = [box.value.trim(), ...links].filter(Boolean).join('\n');
    } catch {
      toast('Tap the box, then tap Paste.');
      box.focus();
    }
  },
};

const forms = {
  'group-new'(form) {
    const r = findRecipe(form.dataset.id);
    const name = form.name.value.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!r || !name) return;
    const existing = allGroups().find((g) => g.toLowerCase() === name.toLowerCase()) || name;
    if (!groupsOf(r).includes(existing)) store.change({ type: 'recipeUpsert', recipe: { id: r.id, groups: [...groupsOf(r), existing] } });
    groupsSheet(r.id);
  },
  'list-new'(form) {
    const name = tidyName(form.name.value);
    if (!name) return;
    const existing = listNamed(name);
    const id = existing?.id || store.newId();
    if (!existing) store.change({ type: 'listAdd', id, name });
    showList(id);
    closeSheet();
    $('form.add input[name=item]')?.focus();
  },
  'move-new'(form) {
    const name = tidyName(form.name.value);
    if (!name) return;
    const existing = listNamed(name);
    if (existing?.id === current().list.id) { toast(`They're already on ${existing.name}`); return; }
    const id = existing?.id || store.newId();
    if (!existing) store.change({ type: 'listAdd', id, name });
    moveSelected(id);
  },
  'list-save'(form) {
    const name = tidyName(form.name.value);
    if (!name) { toast('Type a name for the list'); return; }
    const existing = listNamed(name);
    if (existing && existing.id !== form.dataset.id) { toast(`You already have a list called ${existing.name}`); return; }
    if (existing?.name !== name) store.change({ type: 'listRename', id: form.dataset.id, name });
    listsSheet();
  },
  'item-save'(form) {
    const d = store.state('shopping');
    const item = d.items.find((i) => i.id === form.dataset.id);
    const list = form.list.value;
    const name = store.cleanItem(form.item.value);
    if (!name) { toast('Type a name, or remove the item with ✕'); return; }
    if (!item) { toast('That item was removed'); closeSheet(); return; }
    const moved = !store.itemsOn(d, list).includes(item);
    // Before any move: if the item then joins its twin on that list, the twin becomes urgent too.
    if (form.urgent.value !== urgent.level(item)) store.change({ type: 'itemUrgent', id: item.id, urgent: urgent.toSave(form.urgent.value) });
    if (name === item.name && !moved) { closeSheet(); return; } // nothing else changed
    const merges = store.twinOn(d, list, item, name);
    store.change({ type: 'renameItem', id: item.id, name, ...(moved ? { list } : {}) });
    if (merges) toast(`${name} is already on ${listName(list)}`);
    else if (moved) toast(`Moved to ${listName(list)}`);
    closeSheet();
  },
  'add-item'(form) {
    const names = store.splitItems(form.item.value);
    if (!names.length) return;
    form.item.value = '';
    const lvl = addLevel;
    addLevel = '';
    store.change({ type: 'addItems', list: current().list.id, urgent: urgent.toSave(lvl), items: names.map((name) => ({ id: store.newId(), name })) });
    if (lvl) toast(addedAs(lvl));
    $('form.add input[name=item]')?.focus(); // the list was redrawn, so focus the new box
  },
  'import-link'(form) {
    const urls = findLinks(form.url.value);
    if (!urls.length) { toast('That doesn\'t look like a link'); return; }
    if (urls.length > 1 && !confirm(`Read ${urls.length} recipes? Videos cost about 5 to 10p each.`)) return;
    closeSheet();
    if (urls.length === 1) importLink(urls[0]);
    else { go('#/recipes'); importLinks(urls); }
  },
  'cal-save'(form) {
    const { event, problem } = cal.readForm(form);
    if (problem) { toast(problem); return; }
    store.calendarSoon();
    store.change({ type: 'calAdd', event: { id: store.newId(), ...event } });
    calDay = cal.eventsOf({ events: [] }, { add: [event] })[0].first;
    calMonth = calDay.slice(0, 7);
    closeSheet();
    cheer('berry');
    toast('Added. It\'ll be in Google Calendar soon.');
  },
  'job-add'(form) {
    const title = store.cleanJob(form.job.value);
    if (!title) return;
    const lvl = addLevel;
    const same = store.openJob(store.state('apartment'), title);
    if (same && !lvl) { toast('That\'s already on the list'); return; }
    form.job.value = '';
    addLevel = '';
    if (same) { // never made less urgent by adding it again
      if (urgent.level(same) !== 'today') store.change({ type: 'jobUrgent', id: same.id, urgent: urgent.toSave(lvl) });
      else render();
    } else store.change({ type: 'jobAdd', job: { id: store.newId(), title, urgent: urgent.toSave(lvl) } });
    if (lvl) toast(same ? 'That was already on the list. It\'s urgent now.' : addedAs(lvl));
    $('form[data-action="job-add"] input')?.focus();
  },
  'note-save'(form) {
    const { id, note } = form.dataset;
    const section = form.section.value || tidyName(form.newSection.value);
    if (!section) { toast('Give the new section a name'); return; }
    if (note) {
      const changes = {};
      const text = form.text.value.trim();
      const link = form.text.tagName === 'INPUT';
      if (!text && !link) { toast('Type something, or tap Remove'); return; }
      if (text !== form.dataset.text) changes.text = text;
      if (section !== form.dataset.was) changes.section = section;
      if (Object.keys(changes).length) store.change({ type: 'noteSave', id, noteId: note, changes });
      closeSheet();
      return;
    }
    const { links, text } = notes.readPasted(form.text.value);
    const name = form.name.value.trim();
    if (!links.length && !text) { toast('Paste a link or type a note first'); return; }
    const items = links.map((l) => ({ ...l }));
    const words = [text];
    if (name && links.length) {
      if (items[0].text) words.unshift(items[0].text); // the typed name wins, and the pasted words become a note
      items[0].text = name;
    } else words.unshift(name);
    const left = words.filter(Boolean).join('\n');
    if (left) items.push({ url: null, text: left });
    items.forEach((it) => {
      const own = form.dataset.picked || (!it.url && !links.length) ? section : notes.guessSection(it.url);
      store.change({ type: 'noteAdd', id, note: { id: store.newId(), ...it, section: own } });
    });
    closeSheet();
  },
  'job-save'(form) {
    const job = store.state('apartment').jobs.find((j) => j.id === form.dataset.id);
    const title = store.cleanJob(form.job.value);
    if (job && title) {
      // Only a room picked by hand is saved. Otherwise Jarvis goes on working it out from the words.
      const op = { type: 'jobSave', id: job.id };
      if (title !== form.dataset.title) op.title = title;
      if (form.room.value !== form.dataset.was) op.room = form.room.value;
      if (op.title || op.room) store.change(op);
    }
    closeSheet();
  },
  async 'save-settings'(form) {
    store.saveSettings({ owner: form.owner.value, repo: form.repo.value, token: form.token.value });
    try {
      await store.testConnection();
      toast('Connected');
      await store.sync();
      go('#/shopping');
    } catch (err) {
      toast(err.message || 'Couldn\'t connect');
    }
  },
  'plan-save'(form) {
    store.change({ type: 'mealAdd', meal: { id: store.newId(), date: form.date.value, meal: form.meal.value, recipeId: form.dataset.id, title: findRecipe(form.dataset.id)?.title || null } });
    closeSheet();
    toast('Added to your meal plan');
  },
  'meal-custom'(form) {
    const title = form.title.value.trim();
    if (!title) return;
    store.change({ type: 'mealAdd', meal: { id: store.newId(), date: form.dataset.date, meal: form.meal.value, recipeId: null, title } });
    closeSheet();
  },
  'save-recipe'(form) {
    const lines = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);
    const id = form.dataset.id || store.newId();
    const existing = findRecipe(id);
    store.change({ type: 'recipeUpsert', recipe: {
      id, status: 'ready', title: form.title.value.trim() || 'Untitled recipe', servings: form.servings.value.trim(),
      totalTime: form.totalTime.value.trim(), ingredients: lines(form.ingredients.value), steps: lines(form.steps.value),
      notes: form.notes.value.trim(), sourceUrl: form.sourceUrl.value.trim(),
      ...(existing ? {} : { createdAt: store.nowISO(), summary: '', uncertain: [] }),
    } });
    closeSheet();
    go(`#/recipe/${id}`);
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'FORM' || el.type === 'checkbox') return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-action]');
  if (el && el.type === 'checkbox' && actions[el.dataset.action]) actions[el.dataset.action](el, e);
});
document.addEventListener('submit', (e) => {
  const fn = forms[e.target.dataset.action];
  if (fn) { e.preventDefault(); fn(e.target); }
});
// Moving the start of a new event moves its finish along with it.
document.addEventListener('change', (e) => {
  const form = e.target.closest('form.newevent');
  if (!form || !form.date.value) return;
  if (e.target.name === 'date') {
    const gap = form.dataset.was && form.endDate.value ? Math.max(0, cal.daysBetween(form.dataset.was, form.endDate.value)) : 0;
    form.endDate.value = cal.addDays(form.date.value, gap);
  }
  if (e.target.name === 'time' && form.time.value && form.endDate.value === form.date.value && form.endTime.value <= form.time.value) {
    const [h, m] = form.time.value.split(':');
    if (Number(h) < 23) form.endTime.value = `${String(Number(h) + 1).padStart(2, '0')}:${m}`;
    else { form.endDate.value = cal.addDays(form.date.value, 1); form.endTime.value = `00:${m}`; }
  }
  form.dataset.was = form.date.value;
});
document.addEventListener('change', (e) => {
  const form = e.target.name === 'section' && e.target.closest('form[data-action="note-save"]');
  if (!form) return;
  form.dataset.picked = '1';
  const box = form.querySelector('.newsection');
  box.hidden = e.target.value !== '';
  if (!box.hidden) form.newSection.focus();
});
document.addEventListener('input', (e) => {
  if (e.target.name === 'text' && e.target.form?.dataset.action === 'note-save') guessNoteSection(e.target.form);
  if (e.target.dataset.input === 'recipe-search') {
    recipeSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderRecipes();
    const box = $('.search');
    box.focus();
    box.setSelectionRange(pos, pos);
  }
});

// ---------------------------------------------------------------- start

let lastRender = '';
store.onChange(() => {
  // Avoid re-rendering (and losing typing) when only the save status changed.
  const key = JSON.stringify([cal.todayKey(), store.state('shopping'), store.state('recipes'), store.state('plan'), store.state('reminders'), store.state('calendar'), store.state('choices'), store.state('apartment'), store.state('alerts').devices]);
  if (key !== lastRender) { lastRender = key; if (!sheetRoot.classList.contains('open')) render(); }
  renderStatus();
  if (!store.status.syncing) store.checkCalendar();
});
// An urgent reminder opens the list its item is on: #/shopping/<list>
function openLinkedList() {
  const { page, id } = route();
  if (page !== 'shopping' || !id) return;
  showList(id);
  history.replaceState(null, '', '#/shopping');
}
window.addEventListener('hashchange', () => { openLinkedList(); selecting = null; addLevel = ''; closeSheet(false); render(); window.scrollTo(0, 0); });

// Keep checking while Jarvis is reading a recipe, and redraw the recipe
// pages when one gets stuck (but never while the user is typing).
const stuckNow = () => store.state('recipes').recipes.filter(isStuck).map((r) => r.id).join(',');
let stuckIds = stuckNow();
setInterval(() => {
  const nowStuck = stuckNow();
  const typing = main.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if (nowStuck !== stuckIds && !typing && !sheetRoot.classList.contains('open')) {
    stuckIds = nowStuck;
    if (['recipes', 'recipe'].includes(route().page)) render();
  }
  // Check often while a recipe is being read, and every minute otherwise, so
  // things added by Siri or the Share menu show up without reopening Jarvis.
  ticks++;
  if (!document.hidden && (ticks % 4 === 0 || store.state('recipes').recipes.some((r) => r.status === 'working' && !isStuck(r)) || store.newEventsWaiting())) store.sync();
}, 15000);
let ticks = 0;

// Links shared into Jarvis: index.html?url=…
const shared = new URLSearchParams(location.search).get('url');
openLinkedList();
render();
store.sync();
if (shared && store.isConfigured()) {
  history.replaceState(null, '', location.pathname + '#/recipes');
  importLink(shared);
}

if ('serviceWorker' in navigator) {
  // When a new version takes over, reload once so the phone shows it straight
  // away (a home-screen app is often resumed rather than restarted).
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if (hadController && !reloaded && !typing && !sheetRoot.classList.contains('open')) { reloaded = true; location.reload(); }
  });
  // Tapping a reminder while Jarvis is already open.
  navigator.serviceWorker.addEventListener('message', (e) => { if (/^#\//.test(e.data?.go || '')) go(e.data.go); });
  urgent.stillOn();
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then((reg) => document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); }))
    .catch(() => {});
}

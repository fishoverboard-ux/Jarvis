// Versioned with index.html and sw.js, so a phone never mixes files from two releases.
import * as store from './store.js?v=6';
import * as crew from './crew.js?v=6';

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

function listText(items) {
  if (!items.length) return 'My shopping list is empty.';
  return ['My shopping list (from Jarvis):', ...items.map((i) => `- ${i.name}${i.note ? ` (for ${i.note})` : ''}`)].join('\n');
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
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === (page === 'recipe' ? 'recipes' : page)));
  if (!store.isConfigured() && page !== 'settings') return renderWelcome();
  if (page === 'recipes') renderRecipes();
  else if (page === 'recipe') renderRecipe(id);
  else if (page === 'plan') renderPlan();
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

function renderWelcome() {
  main.innerHTML = `${header('Jarvis')}
    <section class="card welcome">
      <p class="big">Hello! Jarvis needs to be connected to your GitHub data before it can start.</p>
      <a class="button primary" href="#/settings">Connect Jarvis</a>
    </section>`;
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

function renderShopping() {
  const items = store.state('shopping').items;
  const toBuy = items.filter((i) => !i.done);
  const got = items.filter((i) => i.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  const row = (i) => {
    const kind = crew.exactFriend(i.name);
    return `<li class="item ${i.done ? 'done' : ''}" data-action="toggle" data-id="${esc(i.id)}">
      <span class="check"></span><span class="label">${esc(i.name)}${i.note ? `<small>for ${esc(i.note)}</small>` : ''}</span>
      ${kind ? crew.friend(kind, i.done ? 'cheer' : 'happy', 'friend mini') : ''}
      <button class="icon del edit" data-action="edit-item" data-id="${esc(i.id)}" aria-label="Edit ${esc(i.name)}">✎\uFE0E</button>
      <button class="icon del" data-action="delete-item" data-id="${esc(i.id)}" aria-label="Remove ${esc(i.name)}">✕</button></li>`;
  };
  main.innerHTML = `${header('Shopping', `<button class="icon" data-action="share-list" aria-label="Share">⇪</button>`)}
    <div class="world">${islandFor(items)}</div>
    <form class="add" data-action="add-item"><input name="item" placeholder="Add an item…" autocomplete="off" enterkeyhint="done"><button class="primary">Add</button></form>
    <div class="buttons">
      <button data-action="copy-list" ${toBuy.length ? '' : 'disabled'}>Copy list for Claude</button>
    </div>
    ${items.length ? '' : `<p class="empty">Your list is empty. Type above, or say “Hey Siri, add to Jarvis”.</p>`}
    ${toBuy.length ? `<h2>To buy (${toBuy.length})</h2><ul class="list">${toBuy.map(row).join('')}</ul>` : ''}
    ${got.length ? `<h2>Got it (${got.length}) <button class="link" data-action="clear-done">Clear</button></h2><ul class="list">${got.map(row).join('')}</ul>` : ''}`;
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
    ${recipes.length ? '' : `<div class="empty">${crew.friend('pip', 'sleep', 'friend big')}<p>No recipes yet. Tap + Add to paste a link or send photos of a recipe, or tap Share → Save to Jarvis in Instagram, YouTube or Safari.</p></div>`}
    ${recipes.length && !shown.length ? `<p class="empty">${recipeGroup && !q ? `Nothing in ${esc(recipeGroup === FAVOURITES ? 'your favourites' : recipeGroup)} yet. Open a recipe and tap ${recipeGroup === FAVOURITES ? 'the heart' : 'Groups'} to add it.` : 'No recipes match that.'}</p>` : ''}
    <ul class="recipes">${shown.map(recipeCard).join('')}</ul>`;
  const chips = $('.chips');
  if (chips) { chips.scrollLeft = chipsScroll; chips.querySelector('.chip.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }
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
      : sendingPhotos.has(r.id) ? `<div class="center">${crew.friend('pip', 'sleep', 'friend big')}</div><h1>Sending your photos…</h1><p>Please keep Jarvis open until they've gone. It only takes a moment on Wi-Fi.</p>`
      : r.source === 'photos' ? `<div class="center">${crew.friend('pip', 'sleep', 'friend big')}</div><h1>Reading your photos…</h1><p>Jarvis is reading the photos and writing the recipe up. This usually takes 1 to 3 minutes. You can leave this page.</p>`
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
        ${host ? ` · <a href="${esc(r.sourceUrl)}" target="_blank" rel="noopener">${esc(host)}</a>` : r.source === 'photos' ? ' · From your photos' : ''}</p>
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

// Fix an item's spelling, e.g. when Siri hears "red miso" as "read me so".
function itemSheet(id) {
  const item = store.state('shopping').items.find((i) => i.id === id);
  if (!item) return;
  openSheet(`<h2>Edit item</h2>
    <form class="form" data-action="item-save" data-id="${esc(item.id)}">
      <label>Item<input name="item" value="${esc(item.name)}" data-noautofocus="1" maxlength="80" autocomplete="off" enterkeyhint="done"></label>
      <button class="primary">Save</button>
    </form>
    <button class="wide" data-action="close-sheet">Cancel</button>`);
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
    <h3>Or from photos</h3>
    <label class="button wide photo-pick">Add from photos<input type="file" accept="image/*" multiple data-action="pick-photos" data-noautofocus="1"></label>
    <p class="muted">Pick all the photos of one recipe together, in order: screenshots of each slide of an Instagram carousel, a recipe card, or cookbook pages. You can also take a picture with the camera. The first photo becomes the recipe's picture.</p>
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
    <button class="primary wide" data-action="add-picked" ${p.chosen.size ? '' : 'disabled'}>Add ${p.chosen.size} to shopping list</button>`);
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

// ---- Photos of a recipe

const MAX_PHOTOS = 20;
const sendingPhotos = new Set(); // recipe ids whose photos are still going up
const cancelledPhotos = new Set(); // removed while their photos were going up
// Also kept on the phone, so if iOS closes Jarvis mid-send the recipe is marked
// as not sent next time instead of looking like it's being read.
const SENDING_KEY = 'jarvis.sendingPhotos';
function rememberSending() { localStorage.setItem(SENDING_KEY, JSON.stringify([...sendingPhotos])); }

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Jarvis couldn\'t open one of the photos')); };
    img.src = url;
  });
}

// Shrinks a photo to at most 1568 pixels on its longest side (all Claude needs
// to read it), as a JPEG. That's usually about 300 KB, so it sends quickly.
async function shrinkPhoto(file, max = 1568) {
  let src;
  // from-image turns camera photos the right way up (older Safari throws, and the <img> fallback does it).
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { src = await loadImage(file); }
  const w = src.naturalWidth || src.width;
  const h = src.naturalHeight || src.height;
  if (!w || !h) throw new Error('Jarvis couldn\'t open one of the photos');
  const scale = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // see-through screenshots get a white background, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  if (src.close) src.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  canvas.width = canvas.height = 0; // let iOS free the memory straight away
  if (!blob) throw new Error('Jarvis couldn\'t open one of the photos');
  return blob;
}

async function sendRecipePhotos(fileList) {
  const files = [...fileList].filter((f) => !f.type || f.type.startsWith('image/'));
  if (!files.length) { toast('Those don\'t look like photos'); return; }
  if (files.length > MAX_PHOTOS) { toast(`Pick up to ${MAX_PHOTOS} photos for one recipe`); return; }
  if (!store.isConfigured()) { toast('Connect Jarvis to GitHub in Settings first'); return; }
  closeSheet(false);
  const id = store.newId();
  sendingPhotos.add(id);
  rememberSending();
  store.change({ type: 'recipeStart', id, url: '', source: 'photos', at: store.nowISO() });
  go(`#/recipe/${id}`);
  try {
    const blobs = [];
    for (const f of files) blobs.push(await shrinkPhoto(f));
    await store.sendPhotos(id, blobs, { isCancelled: () => cancelledPhotos.has(id) });
    toast(files.length === 1 ? 'Photo sent. Jarvis is reading it…' : `${files.length} photos sent. Jarvis is reading them…`);
  } catch (err) {
    if (err instanceof store.Cancelled) return;
    const why = err.name === 'AbortError' || /too long/.test(err.message || '') ? 'GitHub took too long to answer'
      : err instanceof TypeError ? 'you seem to be offline' : (err.message || 'something went wrong').replace(/\.$/, '');
    store.change({ type: 'recipeFail', id, error: `The photos didn't send (${why}). Remove this and try again.`, at: store.nowISO() });
  } finally {
    sendingPhotos.delete(id);
    cancelledPhotos.delete(id);
    rememberSending();
  }
  if (route().page === 'recipe') render();
}

async function importLink(url, existingId) {
  const [job] = await importLinks([url], existingId);
  go(`#/recipe/${job.id}`);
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
      actions.toggle.timer = setTimeout(() => { cheering = null; const w = $('.world'); if (w && route().page === 'shopping') w.innerHTML = islandFor(store.state('shopping').items); }, 1800);
      cheer(kind);
    }
    store.change({ type: 'toggleItem', id: item.id, done: !item.done });
  },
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
  'clear-done'() { store.change({ type: 'deleteItems', ids: store.state('shopping').items.filter((i) => i.done).map((i) => i.id) }); },
  'copy-list'() { copy(listText(store.state('shopping').items.filter((i) => !i.done)), 'Copied. Paste it into Claude on your Mac.'); },
  async 'share-list'() {
    const text = listText(store.state('shopping').items.filter((i) => !i.done));
    if (navigator.share) { try { await navigator.share({ text }); } catch {} } else copy(text, 'Copied');
  },
  'new-recipe'() { newRecipeSheet(); },
  'open-recipe'(el) { go(`#/recipe/${el.dataset.id}`); },
  'retry-recipe'(el) { const r = findRecipe(el.dataset.id); if (r) importLink(r.sourceUrl, r.id); },
  'delete-recipe'(el) {
    if (!confirm('Delete this recipe?')) return;
    if (sendingPhotos.has(el.dataset.id)) cancelledPhotos.add(el.dataset.id);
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
    const onList = new Set(store.state('shopping').items.filter((i) => !i.done).map((i) => i.name.trim().toLowerCase()));
    const items = [...merged.values()].map((m) => ({ id: store.newId(), name: p.amounts && m.count > 1 ? `${m.name} (×${m.count})` : m.name, note: m.notes.join(', ') }));
    const fresh = items.filter((i) => !onList.has(store.cleanItem(i.name).toLowerCase()));
    store.change({ type: 'addItems', items });
    closeSheet();
    const skipped = items.length - fresh.length;
    toast(`Added ${fresh.length} to your shopping list${skipped ? ` (${skipped} already on it)` : ''}`);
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
  'item-save'(form) {
    const item = store.state('shopping').items.find((i) => i.id === form.dataset.id);
    const name = store.cleanItem(form.item.value);
    if (!name) { toast('Type a name, or remove the item with ✕'); return; }
    if (!item) { toast('That item was removed'); closeSheet(); return; }
    if (name === item.name) { closeSheet(); return; } // nothing changed
    // Renaming a to-buy item onto another one on the list merges them, unless that would lose its "for …" note.
    const same = !item.done && store.state('shopping').items.find((i) => i.id !== item.id && !i.done && i.name.toLowerCase() === name.toLowerCase());
    if (same && (!item.note || item.note === same.note)) { store.change({ type: 'deleteItems', ids: [item.id] }); toast(`${name} is already on your list`); }
    else store.change({ type: 'renameItem', id: item.id, name });
    closeSheet();
  },
  'add-item'(form) {
    const names = store.splitItems(form.item.value);
    if (!names.length) return;
    form.item.value = '';
    store.change({ type: 'addItems', items: names.map((name) => ({ id: store.newId(), name })) });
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
  if (e.target.dataset?.action === 'pick-photos') {
    const files = e.target.files ? [...e.target.files] : [];
    e.target.value = ''; // so picking the same photos again still counts
    if (files.length) sendRecipePhotos(files);
    return;
  }
  const el = e.target.closest('[data-action]');
  if (el && el.type === 'checkbox' && actions[el.dataset.action]) actions[el.dataset.action](el, e);
});
document.addEventListener('submit', (e) => {
  const fn = forms[e.target.dataset.action];
  if (fn) { e.preventDefault(); fn(e.target); }
});
document.addEventListener('input', (e) => {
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
  const key = JSON.stringify([store.state('shopping'), store.state('recipes'), store.state('plan')]);
  if (key !== lastRender) { lastRender = key; if (!sheetRoot.classList.contains('open')) render(); }
  renderStatus();
});
window.addEventListener('hashchange', () => { closeSheet(false); render(); window.scrollTo(0, 0); });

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
  if (!document.hidden && (ticks % 4 === 0 || store.state('recipes').recipes.some((r) => r.status === 'working' && !isStuck(r)))) store.sync();
}, 15000);
let ticks = 0;

// Photos that were still sending when Jarvis was last closed never arrived.
JSON.parse(localStorage.getItem(SENDING_KEY) || '[]').forEach((id) => {
  store.change({ type: 'recipeFail', id, error: 'Jarvis was closed before the photos finished sending. Remove this and try again.', at: store.nowISO() });
});
localStorage.removeItem(SENDING_KEY);

// Links shared into Jarvis: index.html?url=…
const shared = new URLSearchParams(location.search).get('url');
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
    if (hadController && !reloaded && !typing && !sendingPhotos.size && !sheetRoot.classList.contains('open')) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then((reg) => document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); }))
    .catch(() => {});
}

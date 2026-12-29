// Links and notes kept inside an apartment job: working out what a pasted link is,
// which section it belongs in, and a readable name for it.

// The usual sections, in the order they're shown. New ones can be typed in.
export const PRODUCTS = 'Useful products', VIDEOS = 'How-to videos', PAGES = 'Helpful pages', NOTES = 'Notes';
export const SECTIONS = [PRODUCTS, VIDEOS, PAGES, NOTES];

const VIDEO_SITES = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|instagram\.com)$/;
const SHOPS = /(^|\.)(diy\.com|screwfix\.com|toolstation\.com|wickes\.co\.uk|homebase\.co\.uk|ikea\.com|dunelm\.com|argos\.co\.uk|johnlewis\.com|amazon\.co\.uk|amazon\.com|amzn\.eu|amzn\.to|ebay\.co\.uk|ebay\.com|etsy\.com|therange\.co\.uk|bmstores\.co\.uk|wilko\.com|lakeland\.co\.uk|habitat\.co\.uk|tesco\.com|robertdyas\.co\.uk|dulux\.co\.uk|next\.co\.uk)$/;
const SHOP_NAMES = { 'diy.com': 'B&Q' };

function parse(url) {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; }
}
const hostOf = (u) => u.hostname.toLowerCase().replace(/^(www|m)\./, '');
export function siteName(url) {
  const u = parse(url);
  return u ? SHOP_NAMES[hostOf(u)] || hostOf(u) : '';
}

export function guessSection(url) {
  const u = parse(url);
  if (!u) return NOTES;
  return VIDEO_SITES.test(hostOf(u)) ? VIDEOS : SHOPS.test(hostOf(u)) ? PRODUCTS : PAGES;
}

// The picture YouTube shows for a video, or null for anything else.
export function thumbnail(url) {
  const u = parse(url);
  if (!u) return null;
  const host = hostOf(u);
  const id = host === 'youtu.be' ? u.pathname.split('/')[1]
    : /(^|\.)youtube\.com$/.test(host) ? u.searchParams.get('v') || /^\/(?:shorts|live|embed)\/([^/]+)/.exec(u.pathname)?.[1] : null;
  return /^[\w-]{11}$/.test(id || '') ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : null;
}

// Shops and blogs usually put the name in the address: ".../goodhome-soft-close-hinge/123_BQ.prd".
export function nameFor(url) {
  const u = parse(url);
  if (!u) return '';
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(hostOf(u))) return 'YouTube video';
  const words = u.pathname.split('/').map((part) => {
    try { part = decodeURIComponent(part); } catch { /* leave it as it is */ }
    return part.replace(/\.\w{2,5}$/, '').split(/[-_+\s]+/).filter((w) => /^[a-z0-9'.&]+$/i.test(w) && !/^(?=.*\d)[a-z0-9]{8,}$/i.test(w));
  }).filter((w) => w.length > 1 && w.some((x) => /[a-z]{3}/i.test(x))).sort((a, b) => b.length - a.length)[0];
  const name = (words || []).join(' ').slice(0, 90).trim();
  return name ? name[0].toUpperCase() + name.slice(1) : siteName(url);
}

// Takes whatever was pasted or typed apart into links and the words around them.
export function readPasted(text) {
  const urls = [];
  const rest = String(text || '').replace(/(?:https?:\/\/|\bwww\.)[^\s<>"]+/gi, (m) => {
    const tail = /[.,;:!?]+$/.exec(m)?.[0] || '';
    let link = m.slice(0, m.length - tail.length);
    if (link.endsWith(')') && !link.includes('(')) link = link.slice(0, -1);
    const url = /^https?:/i.test(link) ? link : `https://${link}`;
    if (!parse(url)) return m;
    if (!urls.includes(url)) urls.push(url);
    return ' ';
  });
  return { urls, text: urls.length ? rest.replace(/\s+/g, ' ').replace(/^[\s:–-]+|[\s:–-]+$/g, '') : rest.trim() };
}

export const notesOf = (job) => (Array.isArray(job?.notes) ? job.notes : []);
export const sectionOf = (note) => note.section || guessSection(note.url);

// [section, notes] pairs, the usual sections first and typed-in ones after them.
export function grouped(notes) {
  const names = [...new Set(notes.map(sectionOf))];
  const extra = names.filter((n) => !SECTIONS.includes(n)).sort((a, b) => a.localeCompare(b));
  return [...SECTIONS.filter((n) => names.includes(n)), ...extra].map((n) => [n, notes.filter((x) => sectionOf(x) === n)]);
}

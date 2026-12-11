// The Jarvis crew (little fruit and veg friends) and the island they live on.
// Everything is drawn as inline SVG, so it works offline with no image files.
// The shared gradients (DEFS below) are added to the page once, by app.js.

const INK = '#3b1830';

function face(mood) {
  const eyes = mood === 'sleep'
    ? `<path d="M36 62q4 4 8 0M56 62q4 4 8 0" stroke="${INK}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`
    : mood === 'cheer'
      ? `<path d="M36 63q4-5 8 0M56 63q4-5 8 0" stroke="${INK}" stroke-width="2.8" fill="none" stroke-linecap="round"/>`
      : `<circle cx="40" cy="62" r="4" fill="${INK}"/><circle cx="60" cy="62" r="4" fill="${INK}"/><circle cx="41.4" cy="60.6" r="1.4" fill="#fff"/><circle cx="61.4" cy="60.6" r="1.4" fill="#fff"/>`;
  const mouth = mood === 'cheer'
    ? `<path d="M44 70q6 9 12 0z" fill="${INK}"/>`
    : mood === 'sleep'
      ? `<ellipse cx="50" cy="72" rx="2.5" ry="2" fill="${INK}"/>`
      : `<path d="M45 70q5 5 10 0" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  return `${eyes}${mouth}<ellipse cx="32" cy="70" rx="5.5" ry="3.5" fill="#ff4f8a" opacity=".45"/><ellipse cx="68" cy="70" rx="5.5" ry="3.5" fill="#ff4f8a" opacity=".45"/>`;
}

const shine = (x, y, r = 6) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 1.5}" fill="#fff" opacity=".42" transform="rotate(25 ${x} ${y})"/>`;

const BODIES = {
  pip: `<path d="M50 34C44 22 34 16 26 18c4 10 12 16 22 18z" fill="#4fcf8f"/><path d="M50 34c6-12 16-18 24-16-4 10-12 16-22 18z" fill="#6ee0a4"/><path d="M50 32c30 0 38 28 26 50-7 12-17 18-26 26-9-8-19-14-26-26-12-22-4-50 26-50z" fill="#ff8fb8"/>${shine(34, 48, 7)}`,
  berry: `<path d="M50 102C28 94 16 72 18 54c2-14 16-20 32-18 16-2 30 4 32 18 2 18-10 40-32 48z" fill="#ff5d8f"/><g fill="#ffe08a">${[[30, 50], [70, 50], [26, 76], [74, 76], [50, 93], [38, 87], [62, 87]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="1.8" ry="2.6"/>`).join('')}</g><path d="M50 40l-8-12 10 4 4-12 4 12 10-4-8 12c-4 3-8 3-12 0z" fill="#4fcf8f"/>${shine(32, 54, 5)}`,
  peach: `<path d="M50 38c-6-12 4-20 16-18-2 10-8 16-16 18z" fill="#5bd897"/><circle cx="50" cy="68" r="34" fill="#ffb59a"/><path d="M50 36c-10 10-10 22-4 30" stroke="#ff8f7a" stroke-width="2.5" fill="none" opacity=".6"/><circle cx="50" cy="68" r="34" fill="url(#crew-peach)"/>${shine(32, 52, 6)}`,
  carrot: `<path d="M44 30c-6-10-4-16 2-18 2 6 4 12 4 18zM56 30c6-10 4-16-2-18-2 6-4 12-4 18zM50 30V10" stroke="#3fb87c" stroke-width="5" fill="#4fcf8f" stroke-linecap="round"/><path d="M22 46c0-10 12-16 28-16s28 6 28 16c0 22-16 44-28 60-12-16-28-38-28-60z" fill="#ffa24c"/><path d="M28 80h8M64 86h6M30 52h6" stroke="#e7832e" stroke-width="2.5" stroke-linecap="round"/>${shine(32, 46, 5)}`,
  mush: `<path d="M30 66h40c2 16 0 28-4 36H34c-4-8-6-20-4-36z" fill="#fff1e6"/><path d="M8 58c0-26 20-40 42-40s42 14 42 40c0 6-6 8-42 8S8 64 8 58z" fill="#ff7aa8"/><g fill="#fff">${[[30, 36, 6], [56, 30, 5], [74, 46, 6], [46, 50, 4]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`,
  avo: `<path d="M50 14c16 0 22 18 28 36 8 22 6 54-28 54S14 72 22 50c6-18 12-36 28-36z" fill="#3f9e5a"/><path d="M50 22c12 0 17 16 22 30 6 18 4 46-22 46S22 70 28 52c5-14 10-30 22-30z" fill="#c8ef8c"/><circle cx="50" cy="84" r="11" fill="#b9774a"/>${shine(40, 88, 3)}`,
};
const FACE_SHIFT = { mush: 20, avo: -6 };
export const CREW = Object.keys(BODIES);

const SPARKS = '<path d="M14 30l2-6 2 6 6 2-6 2-2 6-2-6-6-2z" fill="#ffd23f"/><path d="M84 22l1.5-4 1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5z" fill="#ffd23f"/>';

// The inside of a 100×110 character, for placing inside another SVG.
export function body(kind, mood = 'happy') {
  const k = BODIES[kind] ? kind : 'pip';
  return `${BODIES[k]}<g transform="translate(0 ${FACE_SHIFT[k] || 0})">${face(mood)}</g>${mood === 'cheer' ? SPARKS : ''}`;
}

// A character as its own little picture.
export function friend(kind, mood = 'happy', cls = 'friend') {
  return `<svg class="${cls}" viewBox="0 0 100 110" aria-hidden="true">${body(kind, mood)}</svg>`;
}

// Which friend belongs to a shopping item or recipe. Pip is the default.
const MATCH = [
  ['berry', /strawberr|raspberr|berr(y|ies)|cherr|jam\b/i],
  ['pip', /radish|beetroot|onion|garlic|turnip/i],
  ['peach', /peach|apricot|nectarine|apple|orange|plum|mango|fruit/i],
  ['carrot', /carrot|parsnip|sweet potato|pumpkin|squash/i],
  ['mush', /mushroom/i],
  ['avo', /avocado|guac|lime|cucumber|spinach|lettuce|kale|broccoli|pea\b|peas|courgette|pepper|herb|basil|salad|green/i],
];
export function friendFor(text, fallback = 'pip') {
  const t = String(text || '');
  for (const [kind, re] of MATCH) if (re.test(t)) return kind;
  return fallback;
}
// Matches only, with no default (null when nothing fits).
export function exactFriend(text) {
  const t = String(text || '');
  for (const [kind, re] of MATCH) if (re.test(t)) return kind;
  return null;
}
// A steady pick for something with no obvious friend, so it doesn't change between visits.
export function friendById(id) {
  let h = 0;
  for (const c of String(id || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CREW[h % CREW.length];
}

// ---------------------------------------------------------------- island

// Point on the island's diamond top: u and v run 0..1.
const P = (u, v) => [300 + (u - v) * 230, 25 + (u + v) * 115];

function pine(u, v, s = 1, c = ['#2f8f5b', '#1f6e45', '#4fbf7a']) {
  const [x, y] = P(u, v);
  const h = 58 * s, w = 22 * s;
  return `<ellipse cx="${x + 6 * s}" cy="${y + 2}" rx="${14 * s}" ry="${5 * s}" fill="#1f6e45" opacity=".35"/><rect x="${x - 2.5 * s}" y="${y - 12 * s}" width="${5 * s}" height="${13 * s}" fill="#8a5a3c"/>${
    [0, 1].map((t) => {
      const by = y - 10 * s - t * 20 * s, ty = by - h * 0.62;
      return `<path d="M${x} ${ty}L${x - w + t * 4 * s} ${by}L${x} ${by + 5 * s}z" fill="${c[2]}"/><path d="M${x} ${ty}L${x + w - t * 4 * s} ${by}L${x} ${by + 5 * s}z" fill="${c[0]}"/><path d="M${x} ${ty}L${x - w * 0.35} ${by - 2 * s}L${x} ${by - 12 * s}z" fill="#9be8a6" opacity=".55"/>`;
    }).join('')}`;
}

function blossom(u, v, s = 1, c = ['#ff9cc6', '#e86aa0', '#ffc6de', '#d4538b']) {
  const [x, y] = P(u, v);
  const r = 26 * s, cy = y - 34 * s;
  return `<ellipse cx="${x + 6 * s}" cy="${y + 2}" rx="${16 * s}" ry="${5 * s}" fill="#1f6e45" opacity=".35"/><path d="M${x - 2.5 * s} ${y}l1-${26 * s}h3l1 ${26 * s}z" fill="#8a5a3c"/>
<path d="M${x} ${cy - r}L${x - r} ${cy - r * 0.2}L${x - r * 0.4} ${cy + r * 0.7}z" fill="${c[2]}"/><path d="M${x} ${cy - r}L${x - r * 0.4} ${cy + r * 0.7}L${x + r * 0.5} ${cy + r * 0.6}z" fill="${c[0]}"/><path d="M${x} ${cy - r}L${x + r * 0.5} ${cy + r * 0.6}L${x + r} ${cy - r * 0.1}z" fill="${c[1]}"/><path d="M${x - r} ${cy - r * 0.2}L${x - r * 0.4} ${cy + r * 0.7}L${x - r * 0.85} ${cy + r * 0.35}z" fill="${c[0]}"/><path d="M${x + r} ${cy - r * 0.1}L${x + r * 0.5} ${cy + r * 0.6}L${x + r * 0.8} ${cy + r * 0.45}z" fill="${c[3]}"/><circle cx="${x - r * 0.35}" cy="${cy - r * 0.35}" r="${r * 0.22}" fill="#fff" opacity=".45"/>`;
}
const GREEN = ['#5fd08a', '#2f9e62', '#a6f0b4', '#23824f'];

function bush(u, v, s = 1) {
  const [x, y] = P(u, v);
  return `<path d="M${x - 12 * s} ${y}q0-14 12-14 12 0 12 14z" fill="#4fbf7a"/><path d="M${x} ${y - 14 * s}q12 0 12 14h-12z" fill="#2f9e62"/><circle cx="${x - 4 * s}" cy="${y - 8 * s}" r="${2 * s}" fill="#ff8dc0"/><circle cx="${x + 5 * s}" cy="${y - 5 * s}" r="${2 * s}" fill="#fff"/>`;
}
function sprout(u, v) {
  const [x, y] = P(u, v);
  return `<ellipse cx="${x}" cy="${y}" rx="7" ry="3" fill="#2f9e62" opacity=".5"/><path d="M${x} ${y}v-8" stroke="#2f9e62" stroke-width="2"/><path d="M${x} ${y - 8}q-7-2-6-8 6 1 6 8zM${x} ${y - 8}q7-2 6-8-6 1-6 8z" fill="#7be09a"/>`;
}
function flower(u, v, c = '#ff8dc0') {
  const [x, y] = P(u, v);
  return `<path d="M${x} ${y}v-9" stroke="#2f9e62" stroke-width="1.6"/>${[0, 72, 144, 216, 288].map((a) => `<circle cx="${(x + 3.5 * Math.cos(a * Math.PI / 180)).toFixed(1)}" cy="${(y - 11 + 3.5 * Math.sin(a * Math.PI / 180)).toFixed(1)}" r="3" fill="${c}"/>`).join('')}<circle cx="${x}" cy="${y - 11}" r="2" fill="#ffd23f"/>`;
}

// Things that grow, in the order they appear as the list gets ticked off.
const GROWTH = [
  [0.08, 0.12, () => pine(0.08, 0.12, 1.25)], [0.3, 0.06, () => blossom(0.3, 0.06, 1.1)], [0.5, 0.1, () => pine(0.5, 0.1, 1)],
  [0.06, 0.36, () => blossom(0.06, 0.36, 0.95, GREEN)], [0.72, 0.1, () => blossom(0.72, 0.1, 1.05)], [0.42, 0.5, () => flower(0.42, 0.5)],
  [0.2, 0.24, () => pine(0.2, 0.24, 0.9, ['#3aa86a', '#23824f', '#7bd98f'])], [0.88, 0.2, () => bush(0.88, 0.2, 1.2)], [0.25, 0.7, () => flower(0.25, 0.7, '#fff')],
  [0.1, 0.6, () => pine(0.1, 0.6, 1.1)], [0.38, 0.3, () => bush(0.38, 0.3)], [0.9, 0.42, () => pine(0.9, 0.42, 1.15)],
  [0.7, 0.88, () => flower(0.7, 0.88, '#ffb3d1')], [0.08, 0.84, () => blossom(0.08, 0.84, 0.9)], [0.92, 0.7, () => blossom(0.92, 0.7, 0.9, GREEN)],
  [0.5, 0.9, () => bush(0.5, 0.9, 1.1)], [0.88, 0.92, () => pine(0.88, 0.92, 0.85)],
];
const SPROUTS = [[0.3, 0.3], [0.8, 0.3], [0.3, 0.8], [0.62, 0.62]];
const SPOTS = [[0.48, 0.56], [0.32, 0.42], [0.62, 0.42], [0.36, 0.74], [0.74, 0.66], [0.58, 0.8]];

function fireflies(n) {
  let out = '', r = 7;
  const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < n; i++) {
    const x = (60 + rnd() * 480).toFixed(0), y = (20 + rnd() * 260).toFixed(0), s = 1.5 + rnd() * 2.5;
    out += `<g class="ff"><circle cx="${x}" cy="${y}" r="${(s * 3).toFixed(1)}" fill="url(#crew-halo)"/><circle cx="${x}" cy="${y}" r="${(s * 0.7).toFixed(1)}" fill="#fffbe0"/></g>`;
  }
  return out;
}

// growth: 0 (bare) to 1 (full bloom). friends: up to six crew kinds standing on it.
// cheer: which of those friends is celebrating. label must already be HTML-escaped.
export function island({ growth = 0, friends = ['pip'], cheer = null, label = '' } = {}) {
  const n = Math.round(Math.max(0, Math.min(1, growth)) * GROWTH.length);
  const parts = GROWTH.slice(0, n).map(([u, v, draw]) => ({ d: u + v, s: draw() }));
  if (n < 3) SPROUTS.forEach(([u, v]) => parts.push({ d: u + v, s: sprout(u, v) }));
  friends.slice(0, SPOTS.length).forEach((kind, i) => {
    const [u, v] = SPOTS[i];
    const [x, y] = P(u, v);
    const s = 0.42;
    parts.push({ d: u + v, s: `<g transform="translate(${(x - 50 * s).toFixed(1)} ${(y - 106 * s).toFixed(1)}) scale(${s})"><ellipse cx="50" cy="106" rx="26" ry="6" fill="#1f6e45" opacity=".3"/>${body(kind, kind === cheer ? 'cheer' : 'happy')}</g>` });
  });
  parts.sort((a, b) => a.d - b.d);
  const a = P(0, 0), b = P(1, 0), c = P(1, 1), d = P(0, 1), pond = P(0.66, 0.3);
  const pondSvg = n >= 3 ? `<ellipse cx="${pond[0]}" cy="${pond[1]}" rx="44" ry="20" fill="#2f9e62"/><ellipse cx="${pond[0]}" cy="${pond[1] - 2}" rx="40" ry="17" fill="url(#crew-water)"/><ellipse cx="${pond[0] - 10}" cy="${pond[1] - 7}" rx="12" ry="4" fill="#fff" opacity=".7"/>` : '';
  return `<svg class="island" viewBox="10 -55 580 395" role="img" aria-label="${label || 'Jarvis island'}">
<ellipse cx="300" cy="150" rx="290" ry="170" fill="url(#crew-glow)"/>
<path d="M${d} L${c} L${c[0]} ${c[1] + 70} L${d[0] + 40} ${d[1] + 56} Z" fill="url(#crew-sl)"/><path d="M${c} L${b} L${b[0] - 40} ${b[1] + 56} L${c[0]} ${c[1] + 70} Z" fill="url(#crew-sr)"/>
<path d="M${d} L${c} L${c[0]} ${c[1] + 12} L${d[0]} ${d[1] + 12} Z" fill="#3aa86a"/><path d="M${c} L${b} L${b[0]} ${b[1] + 12} L${c[0]} ${c[1] + 12} Z" fill="#23824f"/>
<path d="M${d[0] + 40} ${d[1] + 56} L${c[0]} ${c[1] + 70} L${c[0] - 10} ${c[1] + 110} Z" fill="#7c4466"/><path d="M${c[0]} ${c[1] + 70} L${b[0] - 40} ${b[1] + 56} L${c[0] - 10} ${c[1] + 110} Z" fill="#5c2c4c"/>
<path d="M${a} L${b} L${c} L${d} Z" fill="url(#crew-top)"/><path d="M${a} L${b} L${c} L${d} Z" fill="url(#crew-sheen)"/>
${pondSvg}
${[[0.4, 0.62], [0.47, 0.68], [0.54, 0.7], [0.6, 0.76]].map(([u, v]) => { const [x, y] = P(u, v); return `<ellipse cx="${x}" cy="${y}" rx="7" ry="3.2" fill="#fbe7ef" opacity=".85"/>`; }).join('')}
${parts.map((p) => p.s).join('')}
${fireflies(3 + Math.round(growth * 15))}
</svg>`;
}

// A tiny island tile for the meal plan.
export function tinyIsland(kind, glow = false) {
  return `<svg class="tiny" viewBox="0 0 60 50" aria-hidden="true">${glow ? '<ellipse cx="30" cy="28" rx="30" ry="18" fill="url(#crew-glow)"/>' : ''}<path d="M6 22L30 34 30 46 6 34z" fill="#a86a8a"/><path d="M54 22L30 34 30 46 54 34z" fill="#7c4466"/><path d="M30 10L54 22 30 34 6 22z" fill="url(#crew-top)"/><path d="M14 22l4-10 4 10z" fill="#2f8f5b"/><path d="M18 12l4 10h-4z" fill="#1f6e45"/><circle cx="44" cy="18" r="4.5" fill="#ff9cc6"/>${kind ? `<g transform="translate(22 6) scale(.2)">${body(kind, glow ? 'cheer' : 'happy')}</g>` : ''}</svg>`;
}

// Gradients and filters used by every drawing above.
export const DEFS = `<defs>
<radialGradient id="crew-peach" cx=".7" cy=".7"><stop offset="0" stop-color="#ff7f8f" stop-opacity=".55"/><stop offset=".7" stop-color="#ff7f8f" stop-opacity="0"/></radialGradient>
<linearGradient id="crew-top" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b9f7a8"/><stop offset=".5" stop-color="#6fd889"/><stop offset="1" stop-color="#3aa86a"/></linearGradient>
<linearGradient id="crew-sl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c98aa6"/><stop offset="1" stop-color="#8a4f72"/></linearGradient>
<linearGradient id="crew-sr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a86a8a"/><stop offset="1" stop-color="#6a3658"/></linearGradient>
<radialGradient id="crew-water" cx=".4" cy=".35"><stop offset="0" stop-color="#e9fffb"/><stop offset=".45" stop-color="#8ff0e0"/><stop offset="1" stop-color="#3cbcb4"/></radialGradient>
<radialGradient id="crew-glow"><stop offset="0" stop-color="#fffbe0" stop-opacity=".95"/><stop offset=".5" stop-color="#ffe7a8" stop-opacity=".35"/><stop offset="1" stop-color="#ffe7a8" stop-opacity="0"/></radialGradient>
<radialGradient id="crew-sheen" cx=".35" cy=".3"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>
<radialGradient id="crew-halo"><stop offset="0" stop-color="#fff6b8" stop-opacity=".6"/><stop offset="1" stop-color="#fff6b8" stop-opacity="0"/></radialGradient>
</defs>`;

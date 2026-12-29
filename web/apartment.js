// The little apartment that fills up as jobs around the real one get done.
// Each finished job earns one piece. A job that belongs to a room (it says "bathroom",
// "freezer"…) furnishes that room first. Which pieces are in is always worked out from
// the finished jobs, never saved, so every phone draws the same apartment.
import { body } from './crew.js?v=11';

// ---------------------------------------------------------------- rooms

export const ROOMS = { bathroom: 'Bathroom', kitchen: 'Kitchen', bedroom: 'Bedroom', living: 'Living room' };

// Only words that clearly mean one room. Anything else is "anywhere".
const ROOM_WORDS = [
  ['bathroom', /\b(bathrooms?|bath|bathtub|showers?|toilets?|loo|towels?)\b/i],
  ['kitchen', /\b(kitchens?|freezers?|fridges?|ovens?|hob|cooker|dishwasher|pantry|microwave|kettle|toaster|worktops?)\b/i],
  ['bedroom', /\b(bedrooms?|bed|beds|bedside|wardrobes?|mattress|duvets?|pillows?|bedding)\b/i],
  ['living', /\b(living ?rooms?|lounge|sofa|couch|tv|bookcase|bookshel(f|ves)|coffee table)\b/i],
];
// The word that comes first wins, so "Move towels to the bedroom" is about the towels.
export function guessRoom(title) {
  let best = null;
  for (const [room, re] of ROOM_WORDS) {
    const m = re.exec(title || '');
    if (m && (!best || m.index < best.at)) best = { room, at: m.index };
  }
  return best ? best.room : 'any';
}
// A room picked by hand beats the guess.
export const roomOf = (job) => (job.room && (job.room === 'any' || ROOMS[job.room]) ? job.room : guessRoom(job.title));

// ---------------------------------------------------------------- drawing in 3D

// The floor is 20 × 20 units. x runs down to the right, y down to the left, z is up.
const U = 12;
const px = (x, y, z = 0) => [300 + (x - y) * U, 138 + (x + y) * (U / 2) - z * U].map((n) => Math.round(n * 10) / 10);
const poly = (pts, fill, extra = '') => `<path d="M${pts.map((p) => px(...p).join(' ')).join('L')}z" fill="${fill}" ${extra}/>`;
const soft = (fill) => `stroke="${fill}" stroke-width="1.6" stroke-linejoin="round"`;
const C = {
  white: ['#ffffff', '#f3e3ec', '#e2cbd9'], pink: ['#ffc2da', '#ff9cc4', '#ee7dac'], rose: ['#ff9cc4', '#f77fb0', '#dc6096'],
  wood: ['#e9b98d', '#d29a6b', '#b57d52'], dark: ['#b98261', '#9c6849', '#7f5238'], mint: ['#c9f5dc', '#9ce3bd', '#75caa0'],
  cream: ['#fff6e6', '#f7e3c8', '#e8cda9'], lilac: ['#e5d4ff', '#cbb2f3', '#ae92dd'], aqua: ['#d5f6f4', '#a9e5e3', '#82cfce'],
  card: ['#e3bd92', '#cda272', '#b48858'], steel: ['#f5f0f6', '#d9cfdd', '#bdb0c3'], yellow: ['#ffe9a3', '#ffd66b', '#efbb45'],
};
// A box standing at (x, y, z). c is [top, left side, right side].
function box(x, y, w, d, h, c, z = 0) {
  const X = x + w, Y = y + d, Z = z + h;
  return poly([[x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z]], c[1], soft(c[1]))
    + poly([[X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z]], c[2], soft(c[2]))
    + poly([[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], c[0], soft(c[0]));
}
const flat = (x, y, w, d, fill, z = 0) => poly([[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z]], fill, soft(fill));
// Patches on the two back walls: L is the left one (x = 0), R the right one (y = 0).
const onL = (y1, y2, z1, z2, fill) => poly([[0, y1, z1], [0, y2, z1], [0, y2, z2], [0, y1, z2]], fill, soft(fill));
const onR = (x1, x2, z1, z2, fill) => poly([[x1, 0, z1], [x2, 0, z1], [x2, 0, z2], [x1, 0, z2]], fill, soft(fill));
// An oval lying flat, and an upright one.
const oval = (x, y, z, r, fill, extra = '') => { const [a, b] = px(x, y, z); return `<ellipse cx="${a}" cy="${b}" rx="${r * U}" ry="${r * U / 2}" fill="${fill}" ${extra}/>`; };
const dot = (x, y, z, r, fill, extra = '') => { const [a, b] = px(x, y, z); return `<circle cx="${a}" cy="${b}" r="${r}" fill="${fill}" ${extra}/>`; };
const line = (pts, stroke, w) => `<path d="M${pts.map((p) => px(...p).join(' ')).join('L')}" stroke="${stroke}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const at = (x, y, z, inner, s = 1) => { const [a, b] = px(x, y, z); return `<g transform="translate(${a} ${b}) scale(${s})">${inner}</g>`; };
const HEART = 'M0 4C-6-1-4-6 0-3 4-6 6-1 0 4z';
const heart = (x, y, z, fill, s = 1) => at(x, y, z, `<path d="${HEART}" fill="${fill}"/>`, s);
const glow = (x, y, z, r) => dot(x, y, z, r, 'url(#crew-glow)', 'class="lit"');
const leaves = (x, y, z, s = 1) => at(x, y, z, '<path d="M0 0C-3-12-14-16-20-12-17-4-8 0 0 0z" fill="#3aa86a"/><path d="M0 0C3-12 14-16 20-12 17-4 8 0 0 0z" fill="#2f9e62"/><path d="M0 0C-9-10-10-24-3-31 5-24 6-10 0 0z" fill="#6fd889"/><path d="M0 0C-10-3-18-1-20 5-12 8-4 6 0 0z" fill="#5fd08a"/><path d="M0 0C10-3 18-1 20 5 12 8 4 6 0 0z" fill="#4fbf7a"/>', s);
const steam = (x, y, z) => at(x, y, z, '<g class="steam"><path d="M-3 0c-4-5 4-8 0-13M4 1c-4-5 4-8 0-13" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".85"/></g>');

// ---------------------------------------------------------------- the pieces

// layer 0: walls and floors, 1: rugs and things on walls, 2: furniture (drawn back to front by "deep").
const PIECES = [
  // Bedroom (the back corner)
  { id: 'bed', room: 'bedroom', name: 'a snuggly bed', deep: 7, draw: () => box(0.6, 0.6, 0.7, 5.4, 4, C.pink) + box(1.3, 0.8, 6.4, 5, 1.2, C.wood) + box(1.3, 0.8, 6.3, 5, 0.9, C.white, 1.2)
    + box(3.6, 0.7, 4.2, 5.2, 1.1, C.rose, 1.2) + flat(3.6, 0.7, 0.9, 5.2, '#ffe3ef', 2.32) + box(1.6, 1.3, 1.4, 1.8, 0.6, C.white, 2.1) + box(1.6, 3.5, 1.4, 1.8, 0.6, C.cream, 2.1)
    + heart(5.6, 2.2, 2.35, '#fff', 1.1) + heart(6.6, 4.2, 2.35, '#fff', 1.1) + heart(5.3, 4.6, 2.35, '#ffd0e2', 0.9) },
  { id: 'bed-walls', room: 'bedroom', name: 'rosy bedroom wallpaper', layer: 0, draw: () => onL(0, 10, 0, 9.5, '#ffd3e4') + onR(0, 10, 0, 9.5, '#ffe3ee')
    + [1.6, 4.2, 6.8, 9.2].map((k, i) => [2.2, 5, 7.8].map((z) => heart(0, k, z + (i % 2), '#ffb0cd', 0.75) + heart(k, 0, z + (i % 2), '#ffc4da', 0.75)).join('')).join('') },
  { id: 'bed-window', room: 'bedroom', name: 'curtains and fairy lights', layer: 1, draw: () => onR(3.2, 7.2, 4.1, 8.3, '#fff') + onR(3.5, 6.9, 4.4, 8, '#aee4ff') + dot(5.9, 0, 7, 6, '#fff3b0') + line([[5.2, 0, 4.4], [5.2, 0, 8]], '#fff', 2.5)
    + onR(2.6, 3.9, 3.7, 8.6, '#ff9cc4') + onR(6.5, 7.8, 3.7, 8.6, '#ff9cc4') + line([[2.3, 0, 8.7], [8.1, 0, 8.7]], '#b57d52', 3)
    + line([[0, 9.4, 9], [0, 7, 8.1], [0, 4.7, 8.9], [0, 2.3, 8], [0, 0.2, 9]], '#c58aa6', 1.3) + [[8.2, 8.4], [7, 8], [5.8, 8.4], [3.5, 8.3], [2.3, 7.9], [1.2, 8.3]].map(([y, z]) => dot(0, y, z, 7, 'url(#crew-halo)', 'class="twinkle"') + dot(0, y, z, 2.6, '#ffe27a', 'class="twinkle"')).join('') },
  { id: 'bed-rug', room: 'bedroom', name: 'a fluffy rug', layer: 1, draw: () => oval(6.3, 7.7, 0, 2.5, '#fff') + oval(6.3, 7.7, 0.08, 2, '#ffe0ec') + heart(6.3, 7.7, 0.1, '#ff9cc4', 1.6) },
  { id: 'bed-lamp', room: 'bedroom', name: 'a bedside lamp', deep: 8.6, draw: () => box(0.7, 6.8, 1.9, 1.9, 2.1, C.white) + dot(2.6, 7.7, 1.2, 1.8, '#ff7aa8') + glow(1.6, 7.7, 4.2, 34) + line([[1.6, 7.7, 2.1], [1.6, 7.7, 3.4]], '#b57d52', 3) + at(1.6, 7.7, 3.3, '<path d="M-10 0L-6-13H6L10 0z" fill="#ffe08a"/><path d="M1 0V-13H6L10 0z" fill="#ffd05e"/>') },
  { id: 'bed-wardrobe', room: 'bedroom', name: 'a big wardrobe', deep: 9.2, draw: () => box(8, 0.4, 1.7, 3.6, 6.2, C.lilac) + poly([[9.7, 0.8, 0.5], [9.7, 2.1, 0.5], [9.7, 2.1, 5.7], [9.7, 0.8, 5.7]], '#c1a7ec') + poly([[9.7, 2.3, 0.5], [9.7, 3.6, 0.5], [9.7, 3.6, 5.7], [9.7, 2.3, 5.7]], '#c1a7ec') + dot(9.7, 1.95, 3, 1.6, '#fff') + dot(9.7, 2.45, 3, 1.6, '#fff') },

  // Bathroom (the right corner)
  { id: 'bath-walls', room: 'bathroom', name: 'freshly painted bathroom walls', layer: 0, draw: () => onR(10, 20, 0, 9.5, '#cdf3ee') + onR(10, 20, 0, 4, '#fff') + [1.33, 2.66].map((z) => line([[10, 0, z], [20, 0, z]], '#bfe8e6', 1.4)).join('') + [11.4, 12.8, 14.2, 15.6, 17, 18.4].map((x) => line([[x, 0, 0], [x, 0, 4]], '#bfe8e6', 1.4)).join('') + line([[10, 0, 4.1], [20, 0, 4.1]], '#7fd3cc', 3.5) },
  { id: 'bath-tub', room: 'bathroom', name: 'a bubble bath', deep: 17.9, draw: () => box(11.5, 0.6, 6.4, 3.2, 2.2, C.white) + flat(12, 1, 5.4, 2.4, '#9fe6ea', 2.22)
    + [[12.6, 1.6, 8], [13.6, 2.4, 9], [14.6, 1.5, 9], [15.5, 2.5, 8], [16.4, 1.7, 9], [13.1, 2.9, 6]].map(([x, y, r]) => dot(x, y, 2.6, r, '#fff') + dot(x - 0.1, y, 2.9, r * 0.3, '#ffd3e6')).join('')
    + [[13, 1.8], [15, 1.4], [16.4, 2.2]].map(([x, y]) => dot(x, y, 4, 3.6, '#fff', 'class="bubbly" fill-opacity=".45" stroke="#fff" stroke-width="1.2"')).join('') + line([[17.6, 1.2, 2.2], [17.6, 1.2, 4], [16.9, 1.2, 4]], '#cbb2c4', 3.4) },
  { id: 'bath-sink', room: 'bathroom', name: 'a sink and a round mirror', deep: 20.3, draw: () => at(19, 0.1, 6.6, '<ellipse rx="11" ry="15" fill="#ffb3cf"/><ellipse rx="8" ry="12" fill="#e4fbff"/><path d="M-4 4L3-7" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>') + box(18.3, 0.5, 1.4, 1.9, 2.6, C.mint) + box(18.1, 0.4, 1.8, 2.3, 0.5, C.white, 2.6) + oval(19, 1.6, 3.12, 0.55, '#a9e5e3') + line([[18.5, 1.2, 3.1], [18.5, 1.2, 4], [18.9, 1.5, 4]], '#cbb2c4', 2.6) },
  { id: 'bath-mat', room: 'bathroom', name: 'a squishy bath mat', layer: 1, draw: () => flat(14.4, 4.6, 3.8, 2.3, '#ff9cc4') + flat(14.7, 4.9, 3.2, 1.7, '#ffd0e2') },
  { id: 'bath-loo', room: 'bathroom', name: 'a very fancy loo', deep: 18.6, draw: () => box(10.5, 5.4, 1, 2.2, 3, C.white) + box(10.4, 5.3, 1.2, 2.4, 0.35, C.rose, 3) + box(11.5, 6, 1.4, 1, 1.1, C.white) + oval(12.8, 6.5, 1.1, 1.05, '#e2cbd9') + oval(12.8, 6.5, 1.5, 1.15, '#fff') + oval(12.8, 6.5, 1.75, 1.15, '#ff9cc4') + oval(12.8, 6.5, 1.8, 0.75, '#c9f3f5') },
  { id: 'bath-shelf', room: 'bathroom', name: 'fluffy towels and a trailing plant', layer: 1, draw: () => onR(12, 16.4, 5.9, 6.25, '#d29a6b') + onR(12.3, 14, 6.3, 6.8, '#ff9cc4') + onR(12.3, 14, 6.85, 7.35, '#fff') + onR(12.3, 14, 7.4, 7.9, '#ffd66b')
    + onR(14.9, 15.9, 6.3, 7.2, '#ff8f7a') + leaves(15.4, 0, 7.2, 0.55) + line([[15.8, 0, 7], [16.2, 0, 6], [16, 0, 5]], '#4fbf7a', 2.4) + dot(16, 0, 5, 2.6, '#6fd889') + dot(16.2, 0, 5.9, 2.4, '#3aa86a') },

  // Kitchen (the left corner)
  { id: 'kit-counter', room: 'kitchen', name: 'a kitchen worktop and oven', deep: 13.2, draw: () => box(0.4, 13.4, 2.2, 6.2, 2.9, C.mint) + box(0.3, 13.3, 2.5, 6.4, 0.35, C.cream, 2.9)
    + poly([[2.6, 13.8, 0.5], [2.6, 16, 0.5], [2.6, 16, 2.5], [2.6, 13.8, 2.5]], '#fff') + poly([[2.6, 14.1, 0.8], [2.6, 15.7, 0.8], [2.6, 15.7, 1.9], [2.6, 14.1, 1.9]], '#7c4466') + poly([[2.6, 14.4, 0.9], [2.6, 15.4, 0.9], [2.6, 15.4, 1.5], [2.6, 14.4, 1.5]], '#ffb45e', 'class="lit"')
    + line([[2.6, 17.8, 0.4], [2.6, 17.8, 2.6]], '#75caa0', 1.5) + dot(2.6, 17.4, 1.8, 1.8, '#fff') + dot(2.6, 18.2, 1.8, 1.8, '#fff') },
  { id: 'kit-walls', room: 'kitchen', name: 'sunny kitchen walls', layer: 0, draw: () => onL(10, 20, 0, 9.5, '#ffeec2') + [11, 13, 15, 17, 19].map((y) => onL(y - 0.5, y + 0.5, 0, 9.5, '#fff5d9')).join('') },
  { id: 'kit-fridge', room: 'kitchen', name: 'a dreamy pink fridge', deep: 12.9, draw: () => box(0.5, 10.7, 2.4, 2.4, 6.4, C.pink) + line([[2.9, 10.7, 4.2], [2.9, 13.1, 4.2]], '#c95589', 1.8) + line([[2.9, 12.7, 4.6], [2.9, 12.7, 5.6]], '#fff', 3) + line([[2.9, 12.7, 2.6], [2.9, 12.7, 3.8]], '#fff', 3) + heart(2.9, 11.5, 5.3, '#ffe08a', 0.9) },
  { id: 'kit-shelf', room: 'kitchen', name: 'a shelf of cute mugs', layer: 1, draw: () => onL(14, 19.2, 6, 6.35, '#d29a6b') + [[14.6, '#ff9cc4'], [16, '#9ce3bd'], [17.4, '#cbb2f3']].map(([y, c]) => onL(y, y + 0.9, 6.4, 7.4, c) + heart(0, y + 0.45, 6.9, '#fff', 0.5)).join('') + leaves(0, 18.7, 6.4, 0.5) },
  { id: 'kit-kettle', room: 'kitchen', name: 'a whistling kettle', deep: 18.6, needs: 'kit-counter', draw: () => at(1.6, 17.6, 3.25, '<path d="M-10 0q-2-14 10-14T10 0z" fill="#ff7aa8"/><path d="M2-13.8q9 1 8 13.8H4z" fill="#dc6096"/><path d="M9-5l7-6" stroke="#dc6096" stroke-width="4" stroke-linecap="round"/><path d="M-7-12q7-13 14 0" stroke="#7c4466" stroke-width="2.6" fill="none"/>') + steam(1.8, 16.4, 4.6) },
  { id: 'kit-table', room: 'kitchen', name: 'a breakfast table for two', deep: 23.6, draw: () => box(6.1, 12.9, 1.3, 1.3, 1.5, C.rose) + box(6.3, 15.5, 0.5, 0.5, 2.1, C.wood) + oval(6.5, 15.7, 2.1, 1.95, '#d29a6b') + oval(6.5, 15.7, 2.35, 1.95, '#ffe8cf') + oval(6, 15.4, 2.4, 0.6, '#fff') + dot(6, 15.4, 2.6, 4.4, '#ffb45e') + dot(6, 15.4, 2.85, 2, '#ff5d8f') + at(7.2, 15.7, 2.4, '<path d="M-5 0V-8H5V0z" fill="#9ce3bd"/><path d="M5-6q5 2 0 5" stroke="#75caa0" stroke-width="2" fill="none"/>') + box(6.1, 17.4, 1.3, 1.3, 1.5, C.rose) },

  // Living room (the front)
  { id: 'liv-rug', room: 'living', name: 'a big cosy rug', layer: 1, draw: () => oval(15.2, 15.2, 0, 4.4, '#cbb2f3') + oval(15.2, 15.2, 0.05, 3.8, '#fff') + oval(15.2, 15.2, 0.1, 3.3, '#e5d4ff') },
  { id: 'liv-sofa', room: 'living', name: 'a squashy sofa', deep: 26, draw: () => box(11, 11.4, 6, 0.9, 3.1, C.rose) + box(11, 12.3, 6, 1.9, 1.5, C.pink) + box(10.6, 11.4, 0.9, 3, 2.2, C.rose) + box(16.6, 11.4, 0.9, 3, 2.2, C.rose) + line([[14, 12.4, 1.55], [14, 14.2, 1.55], [14, 14.2, 0.2]], '#ee7dac', 1.6) + box(12, 12.4, 1.4, 0.6, 1.3, C.yellow, 1.5) + box(14.9, 12.4, 1.4, 0.6, 1.3, C.mint, 1.5) },
  { id: 'liv-table', room: 'living', name: 'a coffee table with a cake on it', deep: 32.4, draw: () => box(14, 16, 0.4, 0.4, 1.1, C.dark) + box(16.8, 16, 0.4, 0.4, 1.1, C.dark) + box(14, 17.6, 0.4, 0.4, 1.1, C.dark) + box(16.8, 17.6, 0.4, 0.4, 1.1, C.dark) + box(13.8, 15.8, 3.6, 2.4, 0.35, C.wood, 1.1) + oval(15.6, 17, 1.5, 0.85, '#fff') + at(15.6, 17, 1.6, '<path d="M-8 0V-8a8 4 0 0 1 16 0V0a8 4 0 0 1-16 0z" fill="#ffe8cf"/><path d="M-8-8a8 4 0 0 1 16 0v3q-2 4-4 0-2 4-4 0-2 4-4 0-2 3-4 0z" fill="#ff9cc4"/><circle cy="-11" r="3" fill="#ff3f74"/>') },
  { id: 'liv-lamp', room: 'living', name: 'a tall glowing lamp', deep: 31.6, draw: () => glow(18.8, 12.8, 5.8, 46) + oval(18.8, 12.8, 0, 0.7, '#b57d52') + line([[18.8, 12.8, 0], [18.8, 12.8, 5.2]], '#b57d52', 3.4) + at(18.8, 12.8, 5, '<path d="M-14 0L-9-18H9L14 0z" fill="#ffe08a"/><path d="M2 0V-18H9L14 0z" fill="#ffd05e"/>') },
  { id: 'liv-plant', room: 'living', name: 'a happy house plant', deep: 29.9, draw: () => at(11.4, 18.5, 0, '<ellipse cx="2" rx="13" ry="5" fill="#7c4466" opacity=".2"/><path d="M-10-17H10L7 0H-7z" fill="#ff8f7a"/><path d="M2-17H10L7 0H2z" fill="#e87560"/><rect x="-12" y="-20" width="24" height="5" rx="2" fill="#ffb09f"/>') + leaves(11.4, 18.5, 1.6, 1.25) },
  { id: 'liv-cat', room: 'living', name: 'a sleepy cat', deep: 35, draw: () => at(18.6, 16.4, 0, '<ellipse rx="20" ry="10" fill="#ae92dd"/><ellipse cy="-3" rx="17" ry="8" fill="#e5d4ff"/><g class="purr"><path d="M-13-4C-14-16 8-19 12-8 14 0-12 2-13-4z" fill="#ffa24c"/><path d="M-2-14l2 5M3-14l1 5M8-12l0 4" stroke="#e7832e" stroke-width="2" stroke-linecap="round"/><path d="M-16-14l2-7 4 4 4-4 3 7c1 6-3 9-7 9s-7-3-6-9z" fill="#ffb469"/><path d="M-13-11q1.5 1.5 3 0M-7-11q1.5 1.5 3 0" stroke="#3b1830" stroke-width="1.4" fill="none" stroke-linecap="round"/><circle cx="-8.5" cy="-8.5" r="1" fill="#ff5d8f"/><path d="M11-5q9 5-2 7-8 1-12-1" stroke="#ffa24c" stroke-width="4.5" fill="none" stroke-linecap="round"/></g>') },
];
export const TOTAL = PIECES.length;
const byId = Object.fromEntries(PIECES.map((p) => [p.id, p]));
export const pieceName = (id) => byId[id]?.name || '';

// What moves in when a job isn't about one room (or its room is already full):
// something for each room in turn, the most noticeable things first.
const ORDER = ['liv-sofa', 'bed', 'kit-counter', 'bath-tub', 'liv-rug', 'bed-walls', 'kit-walls', 'bath-walls', 'liv-plant', 'kit-fridge', 'bed-window', 'bath-sink',
  'liv-lamp', 'kit-table', 'bed-lamp', 'bath-loo', 'liv-table', 'kit-shelf', 'bed-rug', 'bath-mat', 'liv-cat', 'kit-kettle', 'bed-wardrobe', 'bath-shelf'];
// A room's own pieces. Paint comes first for the bathroom, as that's the job people have there.
const ROOM_ORDER = Object.fromEntries(Object.keys(ROOMS).map((room) => [room, ORDER.filter((id) => byId[id].room === room)]));
ROOM_ORDER.bathroom = ['bath-walls', ...ROOM_ORDER.bathroom.filter((id) => id !== 'bath-walls')];

const finished = (jobs) => jobs.filter((j) => j.done).sort((a, b) => (a.doneAt || '').localeCompare(b.doneAt || '') || String(a.id).localeCompare(String(b.id)));

// The pieces earned so far, in the order they arrived.
export function earned(jobs) {
  const got = new Set();
  const next = (ids) => ids.find((id) => !got.has(id) && (!byId[id].needs || got.has(byId[id].needs)));
  for (const job of finished(jobs)) {
    const id = next(ROOM_ORDER[roomOf(job)] || []) || next(ORDER);
    if (!id) break;
    got.add(id);
  }
  return [...got];
}

// ---------------------------------------------------------------- the picture

const GREY = { wallL: '#e6d9e0', wallR: '#efe5ea' };

// What's there before anything is done: a bare bulb, cracks, cobwebs and moving boxes.
const crackL = (y, z) => line([[0, y, z], [0, y + 0.7, z - 1], [0, y + 0.2, z - 1.7], [0, y + 1, z - 2.8]], '#c9b6c1', 1.8);
const crackR = (x, z) => line([[x, 0, z], [x + 0.6, 0, z - 1], [x + 0.1, 0, z - 1.8], [x + 0.9, 0, z - 2.7]], '#d3c1cb', 1.8);
const cobweb = (inner = '') => `${line([[0, 0, 9.3], [0, 2.4, 9.3]], '#cdbcc6', 1.2)}${line([[0, 0, 9.3], [2.4, 0, 9.3]], '#cdbcc6', 1.2)}${line([[0, 2, 9.2], [0, 0.8, 8], [0, 0, 7.4], [0.8, 0, 8], [2, 0, 9.2]], '#cdbcc6', 1.2)}${line([[0, 0, 9.3], [0, 0.9, 8]], '#cdbcc6', 1.2)}${line([[0, 0, 9.3], [0.9, 0, 8]], '#cdbcc6', 1.2)}${inner}`;
const crate = (x, y, s, z = 0) => box(x, y, s, s, s * 0.85, C.card, z) + flat(x + s * 0.42, y, s * 0.16, s, '#f3dcbd', z + s * 0.85 + 0.03);
// Moving boxes wait in each room until enough of it is furnished.
const CRATES = [
  { deep: 8.5, room: 'bedroom', until: 1, draw: () => crate(3, 3, 2.4) },
  { deep: 24, room: 'bathroom', until: 2, draw: () => crate(16.4, 3.8, 1.9) },
  { deep: 18.5, room: 'kitchen', until: 2, draw: () => crate(3.4, 13.4, 2.2) + crate(3.7, 13.7, 1.5, 1.9) },
  { deep: 33.5, room: 'living', until: 3, draw: () => crate(16.6, 16.6, 2) },
];
// Where the crew stand once they move in, and how many pieces it takes.
const HOUSEMATES = [['pip', 14, 19.2, 0], ['berry', 8.9, 12.2, 4], ['peach', 17.6, 7.8, 8], ['avo', 4.6, 19.2, 13], ['mush', 9, 7.2, 18], ['carrot', 5, 11.6, 24]];
const NAMES = { pip: 'Pip', berry: 'Berry', peach: 'Peachy', avo: 'Ava', mush: 'Button', carrot: 'Chip' };
// Who moves in when the apartment reaches this many pieces, if anyone.
export const newcomer = (count) => NAMES[HOUSEMATES.find(([, , , n]) => n > 0 && n === count)?.[0]] || null;

// have: ids from earned(). fresh: the piece that has just arrived, which pops in.
// label must already be HTML-escaped.
export function apartment({ have = [], fresh = null, cheer = false, label = '' } = {}) {
  const got = new Set(have);
  const inRoom = (room) => PIECES.filter((p) => p.room === room && got.has(p.id)).length;
  const wrap = (p) => `<g class="${p.id === fresh ? 'fresh' : ''}">${p.draw()}</g>`;
  const layer = (n) => PIECES.filter((p) => got.has(p.id) && p.layer === n).map(wrap).join('');
  const boards = (x, y, a, b) => flat(x, y, 10, 10, a) + [2, 4, 6, 8].map((k) => line([[x, y + k], [x + 10, y + k]], b, 1.2)).join('');
  const tiles = (x, y, a, b) => flat(x, y, 10, 10, a) + [0, 1, 2, 3, 4].map((i) => [0, 1, 2, 3, 4].map((j) => ((i + j) % 2 ? poly([[x + i * 2, y + j * 2], [x + i * 2 + 2, y + j * 2], [x + i * 2 + 2, y + j * 2 + 2], [x + i * 2, y + j * 2 + 2]], b) : '')).join('')).join('');
  // Floors brighten up as soon as their room has something in it.
  const lived = (room, nice, bare) => (inRoom(room) ? nice : bare);
  const floors = boards(0, 0, ...lived('bedroom', ['#f7d9b8', '#e8c097'], ['#dccabf', '#cbb6aa'])) + tiles(10, 0, ...lived('bathroom', ['#f2fffd', '#bfece8'], ['#e2dadd', '#d5cbd0']))
    + tiles(0, 10, ...lived('kitchen', ['#fff6e0', '#ffd9a8'], ['#e3d8d3', '#d6c9c3'])) + boards(10, 10, ...lived('living', ['#f3cfa6', '#e2b485'], ['#d8c5b9', '#c7b1a4']));
  const things = PIECES.filter((p) => got.has(p.id) && p.layer === undefined).map((p) => ({ d: p.deep, s: wrap(p) }));
  CRATES.filter((c) => inRoom(c.room) < c.until).forEach((c) => things.push({ d: c.deep, s: c.draw() }));
  // Low walls between the rooms, with gaps to walk through.
  const low = (x, y, w, d) => things.push({ d: x + y + (w + d) / 2, s: box(x, y, w, d, 1.3, C.white) });
  low(9.85, 0, 0.3, 3.8); low(9.85, 3.8, 0.3, 3.8); low(0, 9.85, 4.4, 0.3); low(7.2, 9.85, 5, 0.3); low(15.4, 9.85, 4.6, 0.3); low(9.85, 10.15, 0.3, 2.3); low(9.85, 15.6, 0.3, 4.4);
  HOUSEMATES.filter(([, , , n]) => got.size >= n).forEach(([kind, x, y], i) => {
    const [a, b] = px(x, y);
    const s = 0.4;
    const mood = cheer ? 'cheer' : !got.size ? 'sleep' : 'happy';
    things.push({ d: x + y, s: `<g transform="translate(${(a - 50 * s).toFixed(1)} ${(b - 104 * s).toFixed(1)}) scale(${s})"><ellipse cx="50" cy="104" rx="26" ry="7" fill="#7c4466" opacity=".22"/><g class="mate m${i % 3}">${body(kind, mood)}</g></g>` });
  });
  things.sort((p, q) => p.d - q.d);
  const g = 1.4, e = 20 + g; // grass around the floor
  const rock = (a, b, fill) => poly([a, b, [b[0], b[1], -2.6], [a[0], a[1], -2.6]], fill);
  const [fx, fy] = px(e, e, -2.6), [lx, ly] = px(-g, e, -2.6), [rx, ry] = px(e, -g, -2.6);
  return `<svg class="island apartment" viewBox="8 6 584 450" role="img" aria-label="${label || 'The little apartment'}">
<ellipse cx="300" cy="250" rx="292" ry="215" fill="url(#crew-glow)" opacity="${(0.35 + 0.65 * got.size / TOTAL).toFixed(2)}"/>
<path d="M${lx} ${ly}L${fx} ${fy}L${fx - 14} ${fy + 16}L${lx + 90} ${ly + 40}z" fill="#7c4466"/><path d="M${rx} ${ry}L${fx} ${fy}L${fx - 14} ${fy + 16}L${rx - 84} ${ry + 42}z" fill="#5c2c4c"/>
${rock([-g, e], [e, e], 'url(#crew-sl)')}${rock([e, e], [e, -g], 'url(#crew-sr)')}
${poly([[-g, e, 0], [e, e, 0], [e, e, -0.8], [-g, e, -0.8]], '#3aa86a')}${poly([[e, e, 0], [e, -g, 0], [e, -g, -0.8], [e, e, -0.8]], '#23824f')}
${poly([[-g, -g], [e, -g], [e, e], [-g, e]], 'url(#crew-top)')}
${poly([[0, 20, 0], [20, 20, 0], [20, 20, -0.35], [0, 20, -0.35]], '#d9a7bd')}${poly([[20, 20, 0], [20, 0, 0], [20, 0, -0.35], [20, 20, -0.35]], '#c088a3')}
${floors}
${onL(0, 20, 0, 9.5, GREY.wallL)}${onR(0, 20, 0, 9.5, GREY.wallR)}
${got.has('bed-walls') ? '' : crackL(5.5, 7) + cobweb()}${got.has('kit-walls') ? '' : crackL(16, 8)}${got.has('bath-walls') ? '' : crackR(14, 7.4)}
${layer(0)}
${poly([[0, 20, 9.5], [0, 0, 9.5], [20, 0, 9.5], [20, -0.5, 9.5], [-0.5, -0.5, 9.5], [-0.5, 20, 9.5]], '#fff')}${poly([[-0.5, 20, 0], [0, 20, 0], [0, 20, 9.5], [-0.5, 20, 9.5]], '#ead6e1')}${poly([[20, -0.5, 0], [20, 0, 0], [20, 0, 9.5], [20, -0.5, 9.5]], '#d9bfce')}
${layer(1)}
${things.map((t) => t.s).join('')}
</svg>`;
}

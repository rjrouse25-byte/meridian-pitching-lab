// Illustrated faces for fictional athletes, so the memory trainer can be tested without real photos.
// Each index gives a different mix of skin tone, hair, brows, glasses and other details.

const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#d4a373'];
const HAIR = ['#2b1d0e', '#6b4423', '#c48a3a', '#1a1a1a', '#8a5a2b', '#d9b26f'];
const SHIRT = ['#1f3d5a', '#7a1f2b', '#2f5d3a', '#4a4a4a', '#5a3d7a', '#8a6a1f'];

export function avatarSvg(i: number): string {
  const skin = SKIN[i % SKIN.length];
  const hair = HAIR[(i * 5 + 1) % HAIR.length];
  const shirt = SHIRT[(i * 7 + 2) % SHIRT.length];
  const style = i % 4;
  const glasses = i % 5 === 2;
  const freckles = i % 6 === 4;
  const brows = i % 3;
  const capOn = i % 7 === 3;
  const jaw = 54 + (i % 3) * 4;

  const hairShape = [
    `<path d="M38 70 Q38 30 80 28 Q122 30 122 70 Q112 46 80 46 Q48 46 38 70Z" fill="${hair}"/>`,
    `<path d="M36 74 Q34 26 80 24 Q126 26 124 74 L116 60 Q100 40 80 42 Q56 42 44 60Z" fill="${hair}"/>`,
    `<path d="M40 64 Q44 34 80 32 Q116 34 120 64 Q100 52 80 54 Q60 52 40 64Z" fill="${hair}"/><circle cx="80" cy="30" r="6" fill="${hair}"/>`,
    `<path d="M38 72 Q36 34 64 30 Q80 20 98 30 Q124 34 122 72 Q118 50 98 48 Q80 56 62 48 Q42 50 38 72Z" fill="${hair}"/>`,
  ][style];

  const browY = 70;
  const browPath = [
    `M58 ${browY} L72 ${browY - 2} M88 ${browY - 2} L102 ${browY}`,
    `M58 ${browY} Q65 ${browY - 5} 72 ${browY} M88 ${browY} Q95 ${browY - 5} 102 ${browY}`,
    `M58 ${browY - 2} L72 ${browY} M88 ${browY} L102 ${browY - 2}`,
  ][brows];

  const freckleDots = freckles
    ? [62, 67, 93, 98].map((x, k) => `<circle cx="${x}" cy="${94 + (k % 2) * 3}" r="1.4" fill="#a0522d" opacity=".7"/>`).join('')
    : '';
  const glassesSvg = glasses
    ? `<g fill="none" stroke="#222" stroke-width="2.5"><circle cx="65" cy="82" r="10"/><circle cx="95" cy="82" r="10"/><path d="M75 82 L85 82"/></g>`
    : '';
  const cap = capOn
    ? `<path d="M36 62 Q38 24 80 22 Q122 24 124 62 Z" fill="${shirt}"/><path d="M80 62 L134 62 Q130 70 80 68Z" fill="${shirt}" opacity=".85"/>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="512" height="512">
<rect width="160" height="160" fill="#e9eef3"/>
<path d="M24 160 Q30 124 80 120 Q130 124 136 160Z" fill="${shirt}"/>
<rect x="70" y="104" width="20" height="20" fill="${skin}"/>
<ellipse cx="80" cy="${30 + jaw}" rx="${38 - (i % 2) * 3}" ry="${jaw - 10}" fill="${skin}"/>
<ellipse cx="42" cy="86" rx="6" ry="9" fill="${skin}"/><ellipse cx="118" cy="86" rx="6" ry="9" fill="${skin}"/>
${capOn ? cap : hairShape}
<path d="${browPath}" stroke="${hair === '#d9b26f' ? '#8a6a3a' : hair}" stroke-width="3" stroke-linecap="round" fill="none"/>
<circle cx="65" cy="82" r="3.2" fill="#222"/><circle cx="95" cy="82" r="3.2" fill="#222"/>
${glassesSvg}
<path d="M80 86 Q${76 + (i % 3) * 2} 96 80 98" stroke="#00000040" stroke-width="2" fill="none"/>
<path d="M68 108 Q80 ${112 + (i % 3) * 2} 92 108" stroke="#7a3b2e" stroke-width="2.5" fill="none" stroke-linecap="round"/>
${freckleDots}
</svg>`;
}

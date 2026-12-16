/**
 * 3D-Shaded Realistic Chess Pieces (SVG with multi-stop sculpted lighting,
 * glossy rim highlights, pedestal bases, contact shadows, and crisp borders).
 */

let _gradSeq = 0;

export function renderPieceSvg(type, side, sizeClass = '') {
  const isHost = side === 'host';
  const uid = `p${++_gradSeq}`;

  // White = warm ivory marble with subtle slate-brown shadow; Black = sculpted obsidian ebony with cool specular light
  const bodyStops = isHost
    ? [
        ['0%', '#ffffff'],
        ['28%', '#f5f2eb'],
        ['65%', '#d9d3c7'],
        ['100%', '#9e9585'],
      ]
    : [
        ['0%', '#64748b'],
        ['24%', '#334155'],
        ['58%', '#111827'],
        ['100%', '#030712'],
      ];

  const baseStops = isHost
    ? [
        ['0%', '#faf8f2'],
        ['45%', '#cfc7b7'],
        ['100%', '#7c7467'],
      ]
    : [
        ['0%', '#475569'],
        ['45%', '#1e293b'],
        ['100%', '#020617'],
      ];

  const orbStops = isHost
    ? [
        ['0%', '#ffffff'],
        ['45%', '#ebe6dc'],
        ['100%', '#988e7d'],
      ]
    : [
        ['0%', '#94a3b8'],
        ['35%', '#334155'],
        ['100%', '#020617'],
      ];

  const outline = isHost ? '#292524' : '#e2e8f0';
  const innerLine = isHost ? '#78716c' : '#94a3b8';
  const specular = isHost ? 'rgba(255,255,255,0.92)' : 'rgba(226,232,240,0.48)';
  const shadowFill = 'rgba(0,0,0,0.34)';

  const gBody = `url(#${uid}-b)`;
  const gBase = `url(#${uid}-f)`;
  const gOrb = `url(#${uid}-o)`;

  const stopMarkup = (stops) =>
    stops.map(([off, col]) => `<stop offset="${off}" stop-color="${col}"/>`).join('');

  const defs = `
    <defs>
      <linearGradient id="${uid}-b" x1="15%" y1="10%" x2="88%" y2="85%">
        ${stopMarkup(bodyStops)}
      </linearGradient>
      <linearGradient id="${uid}-f" x1="0%" y1="0%" x2="100%" y2="0%">
        ${stopMarkup(baseStops)}
      </linearGradient>
      <radialGradient id="${uid}-o" cx="35%" cy="30%" r="70%">
        ${stopMarkup(orbStops)}
      </radialGradient>
    </defs>
  `;

  const contactShadow = `<ellipse cx="32" cy="57.5" rx="19" ry="3.8" fill="${shadowFill}"/>`;

  const pedestal = `
    <path d="M16 51.5c0-2.8 7.2-4.5 16-4.5s16 1.7 16 4.5v3c0 2.5-7.2 4-16 4s-16-1.5-16-4v-3z"
          fill="${gBase}" stroke="${outline}" stroke-width="1.9"/>
    <ellipse cx="32" cy="51.2" rx="15.2" ry="3.1" fill="${gBody}" stroke="${outline}" stroke-width="1.1"/>
    <path d="M19 52.8c4.5 1.9 21.5 1.9 26 0" fill="none" stroke="${specular}" stroke-width="1.2" stroke-linecap="round"/>
  `;

  const shapes = {
    // 3D Staunton Pawn: glossy sphere head, turned collar, tapered curved stem, sculpted base
    P: `
      ${contactShadow}
      ${pedestal}
      <path d="M26 30c-1 8-4.5 14-7.5 19.5 4.2 1.8 22.8 1.8 27 0C42.5 44 39 38 38 30H26z"
            fill="${gBody}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <ellipse cx="32" cy="30.2" rx="8.6" ry="2.6" fill="${gBase}" stroke="${outline}" stroke-width="1.6"/>
      <circle cx="32" cy="20.5" r="8.8" fill="${gOrb}" stroke="${outline}" stroke-width="1.9"/>
      <path d="M27.2 16.5a5.5 5.5 0 0 1 5-2.6" fill="none" stroke="${specular}" stroke-width="2" stroke-linecap="round"/>
      <path d="M27 33.5c-1 4.5-2.8 9-4.8 13" fill="none" stroke="${specular}" stroke-width="1.6" stroke-linecap="round" opacity="0.8"/>
    `,

    // 3D Staunton Rook: crenellated turret crown, recessed battlements, tapered masonry shaft
    R: `
      ${contactShadow}
      ${pedestal}
      <path d="M22.5 23.5L20 49.5c4.5 1.7 19.5 1.7 24 0l-2.5-26H22.5z"
            fill="${gBody}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M18 11.5h6.5v5.5h4.5v-5.5h6v5.5h4.5v-5.5H46v10.5l-4.5 3h-19l-4.5-3V11.5z"
            fill="${gBody}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <ellipse cx="32" cy="24.2" rx="10" ry="2.1" fill="${gBase}" stroke="${outline}" stroke-width="1.3"/>
      <path d="M24.8 27.5l-1.4 18" fill="none" stroke="${specular}" stroke-width="1.8" stroke-linecap="round" opacity="0.82"/>
      <rect x="29.5" y="30" width="5" height="9" rx="2.5" fill="${innerLine}" opacity="0.48"/>
      <line x1="19.5" y1="20.5" x2="44.5" y2="20.5" stroke="${innerLine}" stroke-width="1.2"/>
    `,

    // 3D Staunton Knight: sculpted stallion head, curved arched neck, layered mane ridges, snout & ear
    N: `
      ${contactShadow}
      ${pedestal}
      <path d="M19.5 49.5c0-6.5 2-12 5.8-16.8 1.7-2.2 2.4-4 1.6-6-2.4 1.2-5 3.4-7.8 3.6-2.6.2-4.6-1.5-4.3-4 .4-3.6 3.5-8.5 7.2-11.8l4.5-3.4-.5-5.6 5.6 3.6c1.6-.2 3-.1 4.5.3l2.2-3.3 1.4 4.8c5.6 3.2 9.3 10.6 9.5 20.5.2 6.8-.9 13.3-3.2 18.1-4.8 1.8-21.7 1.8-26.5 0z"
            fill="${gBody}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M37 12c5.4 4.5 8 11.5 7.8 20.5-.1 5.5-.9 10.3-2.4 14.3"
            fill="none" stroke="${innerLine}" stroke-width="2.1" stroke-linecap="round"/>
      <path d="M34 15.5c3.5 3.2 5.8 8.2 6.2 14.2M19 25c2.2-3.6 5.5-7.4 9.5-9.8"
            fill="none" stroke="${specular}" stroke-width="1.7" stroke-linecap="round" opacity="0.82"/>
      <path d="M16.5 27.2l2.6-1.5" stroke="${innerLine}" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="25.5" cy="20.2" r="2.1" fill="${outline}"/>
      <circle cx="24.9" cy="19.6" r="0.65" fill="#ffffff"/>
    `,

    // 3D Staunton Bishop: sculpted miter dome, finial bead, angled slit, neck collar & curved stem
    B: `
      ${contactShadow}
      ${pedestal}
      <path d="M25.5 32.5c-1 6.5-4 12-6.5 17 4.2 1.8 21.8 1.8 26 0-2.5-5-5.5-10.5-6.5-17H25.5z"
            fill="${gBody}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <ellipse cx="32" cy="32.2" rx="9.2" ry="2.4" fill="${gBase}" stroke="${outline}" stroke-width="1.5"/>
      <path d="M32 13.2c-7.8 4.4-11.2 11.2-8.2 18.2 2.4 1.6 14 1.6 16.4 0 3-7-.4-13.8-8.2-18.2z"
            fill="${gOrb}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M31 19l6.2 6.2" stroke="${outline}" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="32" cy="9.5" r="3.4" fill="${gOrb}" stroke="${outline}" stroke-width="1.8"/>
      <path d="M26.5 19.5c-2.2 3-2.6 6.8-1.4 9.6" fill="none" stroke="${specular}" stroke-width="1.8" stroke-linecap="round" opacity="0.85"/>
      <path d="M26.8 35.5c-.8 4-2.5 8-4.5 11.5" fill="none" stroke="${specular}" stroke-width="1.5" stroke-linecap="round" opacity="0.75"/>
    `,

    // 3D Staunton Queen: flared 5-point royal coronet, pearled tips, turned waist & fluted robe
    Q: `
      ${contactShadow}
      ${pedestal}
      <path d="M22.5 31.5c-.8 6.5-2.6 12.2-5 18 4.8 1.9 24.2 1.9 29 0-2.4-5.8-4.2-11.5-5-18H22.5z"
            fill="${gBody}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M12.5 17.5l8 12.5 4.2-14.5 7.3 13 7.3-13 4.2 14.5 8-12.5-4.5 14.5c-5.5 2.4-24.5 2.4-30 0l-4.5-14.5z"
            fill="${gBody}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <ellipse cx="32" cy="31.8" rx="11.2" ry="2.6" fill="${gBase}" stroke="${outline}" stroke-width="1.5"/>
      <circle cx="12.2" cy="15.2" r="2.7" fill="${gOrb}" stroke="${outline}" stroke-width="1.6"/>
      <circle cx="23.8" cy="12.4" r="2.7" fill="${gOrb}" stroke="${outline}" stroke-width="1.6"/>
      <circle cx="32" cy="10.2" r="3.1" fill="${gOrb}" stroke="${outline}" stroke-width="1.6"/>
      <circle cx="40.2" cy="12.4" r="2.7" fill="${gOrb}" stroke="${outline}" stroke-width="1.6"/>
      <circle cx="51.8" cy="15.2" r="2.7" fill="${gOrb}" stroke="${outline}" stroke-width="1.6"/>
      <path d="M25.5 35.5c-.6 4.2-1.8 8.4-3.4 11.8" fill="none" stroke="${specular}" stroke-width="1.7" stroke-linecap="round" opacity="0.8"/>
      <ellipse cx="32" cy="28" rx="4.2" ry="2.2" fill="${innerLine}" opacity="0.45"/>
    `,

    // 3D Staunton King: sculpted imperial crown with cross pattée finial, heavy turned collar & regal body
    K: `
      ${contactShadow}
      ${pedestal}
      <path d="M22.5 32c-.8 6.5-2.6 12-5 17.5 4.8 1.9 24.2 1.9 29 0-2.4-5.5-4.2-11-5-17.5H22.5z"
            fill="${gBody}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M29.8 5.2h4.4v3.4h3.5v4h-3.5v3.6h-4.4v-3.6h-3.5v-4h3.5V5.2z"
            fill="${gOrb}" stroke="${outline}" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M16.5 22c2-6 8.5-7 15.5-3.2 7-3.8 13.5-2.8 15.5 3.2l-3.8 10c-5 2.3-18.4 2.3-23.4 0L16.5 22z"
            fill="${gOrb}" stroke="${outline}" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M32 18.8v12.8" stroke="${innerLine}" stroke-width="1.6" stroke-linecap="round"/>
      <ellipse cx="32" cy="32.2" rx="11.2" ry="2.7" fill="${gBase}" stroke="${outline}" stroke-width="1.6"/>
      <path d="M22 22.8c1-2.5 3.2-3.5 6-3" fill="none" stroke="${specular}" stroke-width="1.7" stroke-linecap="round" opacity="0.88"/>
      <path d="M25.5 36c-.6 4-1.8 8-3.4 11.4" fill="none" stroke="${specular}" stroke-width="1.7" stroke-linecap="round" opacity="0.8"/>
    `,
  };

  return `
    <svg viewBox="0 0 64 64" class="chess-piece-svg ${sizeClass}" aria-hidden="true">
      ${defs}
      ${shapes[type] || ''}
    </svg>
  `;
}

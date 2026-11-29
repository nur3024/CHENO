/**
 * Stylized, Casual-Friendly SVG Chess Pieces with high-contrast borders
 * and clean internal glyphs for maximum clarity across colored zones.
 */

export function renderPieceSvg(type, side, sizeClass = '') {
  const isHost = side === 'host';
  const fill = isHost ? '#f8fafc' : '#18181b';
  const stroke = isHost ? '#0f172a' : '#f1f5f9';
  const glyph = isHost ? '#1e293b' : '#e2e8f0';
  const accent = isHost ? '#cbd5e1' : '#3f3f46';

  const paths = {
    // Rook: shield/castle silhouette with clean battlements
    R: `
      <path d="M16 11h6v5h5v-5h7v5h5v-5h6v11l-4 4v21l5 5v5H15v-5l5-5V26l-4-4V11z"
            fill="${fill}" stroke="${stroke}" stroke-width="3.2" stroke-linejoin="round"/>
      <rect x="23" y="29" width="18" height="14" rx="3" fill="${accent}" opacity="0.45"/>
      <path d="M27 43V34a5 5 0 0 1 10 0v9" fill="none" stroke="${glyph}" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="20" y1="25" x2="44" y2="25" stroke="${glyph}" stroke-width="2.4" stroke-linecap="round"/>
    `,
    // Knight: distinct horse head silhouette with mane & eye glyph
    N: `
      <path d="M18 52l2-7c2-6 5-9 9-12-3 0-7 2-10 3-3 1-5-1-5-4 0-4 3-9 7-13l3-4 1-5 6 4c7 1 14 7 16 16 2 8 1 16-2 22l4 5H15l3-5z"
            fill="${fill}" stroke="${stroke}" stroke-width="3.2" stroke-linejoin="round"/>
      <circle cx="27.5" cy="23" r="2.2" fill="${glyph}"/>
      <path d="M35 16c4 4 6 10 6 17M39 22c2 4 3 8 2 13" fill="none" stroke="${glyph}" stroke-width="2.4" stroke-linecap="round"/>
    `,
    // Bishop: sleek miter silhouette with clean cross/slash glyph
    B: `
      <circle cx="32" cy="11" r="4" fill="${fill}" stroke="${stroke}" stroke-width="3"/>
      <path d="M32 15c-9 6-13 15-10 24 1 4 4 7 4 9l-7 5v4h26v-4l-7-5c0-2 3-5 4-9 3-9-1-18-10-24z"
            fill="${fill}" stroke="${stroke}" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M27 27l10 10M35 25l-7 7" stroke="${glyph}" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="23" y1="47" x2="41" y2="47" stroke="${glyph}" stroke-width="2.4" stroke-linecap="round"/>
    `,
    // Queen: bold crown with 5 sharp points & jewel accents
    Q: `
      <path d="M12 22l9 13 6-17 5 15 5-15 6 17 9-13-5 25 4 5v4H13v-4l4-5-5-25z"
            fill="${fill}" stroke="${stroke}" stroke-width="3.2" stroke-linejoin="round"/>
      <circle cx="12" cy="19" r="3" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>
      <circle cx="27" cy="14" r="3" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>
      <circle cx="37" cy="14" r="3" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>
      <circle cx="52" cy="19" r="3" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>
      <circle cx="32" cy="40" r="3.2" fill="${glyph}"/>
      <line x1="20" y1="47" x2="44" y2="47" stroke="${glyph}" stroke-width="2.4" stroke-linecap="round"/>
    `,
    // King: bold crown with cross glyph
    K: `
      <path d="M32 7v11M26.5 12.5h11" stroke="${stroke}" stroke-width="5.6" stroke-linecap="round"/>
      <path d="M32 7v11M26.5 12.5h11" stroke="${fill}" stroke-width="2.8" stroke-linecap="round"/>
      <path d="M14 25c4-5 11-5 15 0 2-3 4-3 6 0 4-5 11-5 15 0l-5 22 4 5v4H15v-4l4-5-5-22z"
            fill="${fill}" stroke="${stroke}" stroke-width="3.2" stroke-linejoin="round"/>
      <path d="M32 28v13M26 34h12" stroke="${glyph}" stroke-width="2.8" stroke-linecap="round"/>
      <line x1="20" y1="47" x2="44" y2="47" stroke="${glyph}" stroke-width="2.4" stroke-linecap="round"/>
    `,
    // Pawn: clean rounded sphere head on tapered base
    P: `
      <circle cx="32" cy="21" r="9.5" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
      <path d="M24 31h16l-3 13 6 7v5H21v-5l6-7-3-13z"
            fill="${fill}" stroke="${stroke}" stroke-width="3.2" stroke-linejoin="round"/>
      <circle cx="29" cy="18.5" r="2.3" fill="${glyph}" opacity="0.55"/>
      <line x1="24" y1="45" x2="40" y2="45" stroke="${glyph}" stroke-width="2.2" stroke-linecap="round"/>
    `,
  };

  return `
    <svg viewBox="0 0 64 64" class="chess-piece-svg ${sizeClass}" aria-hidden="true">
      ${paths[type] || ''}
    </svg>
  `;
}

/**
 * Design tokens.
 *
 * Crate borrows from the record shop itself: a deep bottle-green bin for the
 * background so covers carry the colour, paper-coloured divider cards and
 * text like an inner sleeve, and price-sticker yellow for anything you can
 * press. Scores sit on round stickers, the way prices do on a sleeve.
 */
export const colors = {
  background: '#17211D', // the bin
  surface: '#1F2C26',
  surfaceRaised: '#2A3931',
  border: '#394A41',
  text: '#EFE8D8', // inner-sleeve paper
  textMuted: '#A9B4AA',
  textFaint: '#7A8A82',
  accent: '#F4C430', // price sticker
  accentText: '#1B1A10',
  paper: '#EFE8D8',
  paperText: '#1B211E',
  danger: '#F0705C',
  success: '#93CC8A',
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 40 } as const;
export const radius = { sm: 3, md: 6, lg: 12, pill: 999 } as const;

/**
 * Typefaces, loaded in src/app/_layout.tsx. Each weight is its own family,
 * so styles pick a family and never set fontWeight (that would fake a
 * second bold on top).
 */
export const font = {
  regular: 'Archivo_400Regular',
  semibold: 'Archivo_600SemiBold',
  bold: 'Archivo_700Bold',
  /** Condensed bold, like sleeve spines and bin dividers: titles and numbers. */
  display: 'ArchivoNarrow_700Bold',
} as const;

export const type = {
  display: { fontFamily: font.display, fontSize: 52, lineHeight: 54 },
  title: { fontFamily: font.display, fontSize: 30, lineHeight: 34 },
  heading: { fontFamily: font.bold, fontSize: 17, lineHeight: 23 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22 },
  small: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  label: { fontFamily: font.semibold, fontSize: 13, lineHeight: 18 },
} as const;

/** Content never grows wider than this, so grids stay readable on desktop. */
export const maxContentWidth = 1040;

/**
 * Design tokens.
 *
 * The app itself stays quiet so the album covers are the only loud thing on
 * screen: neutral graphite surfaces, off-white text, faint hairlines. One
 * accent, price-sticker yellow, is kept for the main action on a screen and
 * for finished album scores. Selected things turn off-white, not yellow.
 */
export const colors = {
  background: '#141615',
  surface: '#1C1F1E',
  surfaceRaised: '#282C2A',
  surfaceHover: '#313634',
  border: 'rgba(241, 238, 230, 0.10)',
  borderStrong: 'rgba(241, 238, 230, 0.22)',
  text: '#F1EEE6',
  textMuted: '#ABAEA8',
  textFaint: '#858983',
  accent: '#F4C430',
  accentText: '#1B1A10',
  paper: '#F1EEE6',
  paperText: '#171918',
  danger: '#F0806E',
  success: '#93CC8A',
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 40, xxl: 64 } as const;
export const radius = { sm: 4, md: 8, lg: 12, pill: 999 } as const;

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
export const maxContentWidth = 1160;

/** From this width up, navigation sits in the header instead of along the bottom. */
export const wideFrom = 760;

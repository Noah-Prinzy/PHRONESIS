/**
 * The shadcn preset b5ptCtGbNj (base-sera · mist · emerald), converted from the
 * oklch() values in frontend/web/app/globals.css to hex, because React Native
 * cannot read oklch(). The web app uses globals.css; keep the two in step.
 */
export const colors = {
  light: {
    background: '#ffffff',
    foreground: '#090b0c',
    card: '#ffffff',
    cardForeground: '#090b0c',
    primary: '#007a55',
    primaryForeground: '#ecfdf5',
    secondary: '#f4f4f5',
    secondaryForeground: '#18181b',
    muted: '#f1f3f3',
    mutedForeground: '#67787c',
    accent: '#f1f3f3',
    accentForeground: '#161b1d',
    destructive: '#e7000b',
    border: '#e3e7e8',
    input: '#e3e7e8',
    ring: '#9ca8ab',
    // Emerald for text and his voice line. Light: primary. Dark: the preset's chart-2,
    // because dark primary is too dim to read as text on the dark background.
    brand: '#007a55',
  },
  dark: {
    background: '#090b0c',
    foreground: '#f9fbfb',
    card: '#161b1d',
    cardForeground: '#f9fbfb',
    primary: '#006045',
    primaryForeground: '#ecfdf5',
    secondary: '#27272a',
    secondaryForeground: '#fafafa',
    muted: '#22292b',
    mutedForeground: '#9ca8ab',
    accent: '#22292b',
    accentForeground: '#f9fbfb',
    destructive: '#ff6467',
    border: '#ffffff1a',
    input: '#ffffff26',
    ring: '#67787c',
    brand: '#00bc7d',
  },
} as const

export const fonts = { heading: 'Oxanium', body: 'Raleway' } as const

/** Sera draws square corners; the preset's radius only reaches menus and popovers. */
export const radius = { base: 10, sera: 0 } as const

export type ThemeMode = keyof typeof colors

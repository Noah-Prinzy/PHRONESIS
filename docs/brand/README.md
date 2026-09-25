# Phronesis brand

**Tagline: Your car, understood.**

**Phronesis** (φρόνησις) is Greek for *practical wisdom*: knowing the right thing to do in a real situation. He doesn't recite the manual; he tells you what to do about your car, today.

## The mark: Φ, cut

Φ, the first letter of φρόνησις. For a car it is a wheel on its axle; for him, an eye with its line of sight. The ring is **cut** where the stem passes through it, so the stem reads as one clean line of emerald: the wisdom running through.

Built on a 96-unit grid: ring radius 28 (outer) and 20 (inner), stem 8 wide, cut 4 each side of the stem. It is plain geometry (no masks), so it converts to any format, Android vector icons included.

## The wordmark: PHRΦNESIS

Oxanium SemiBold, tracked +0.18 em, with the O replaced by the cut Φ. The Φ is drawn to the font's own proportions: ring as tall as the capitals (plus overshoot), strokes as thick as its stems, and a stem that reaches above and below the line like a Greek phi. The letters are outlines, so it looks the same everywhere without the font.

## Colour

| | Ring and letters | Stem |
| --- | --- | --- |
| On dark (`#090b0c`) | `#f9fbfb` | Emerald `#00bc7d` (the preset's chart-2) |
| On light (`#ffffff`) | `#090b0c` | Emerald `#007a55` (the preset's primary) |
| One colour | All black, or all white | same |

The stem is the only colour in the logo. Don't recolour the ring, add gradients, glows or shadows, or put the logo on photos.

## Space and size

- **Clear space:** keep one ring width (the Φ's diameter) empty around the mark, and around the wordmark's capitals.
- **Smallest:** mark 16 px; wordmark 80 px wide; lockup 120 px wide.
- **Lockup:** the mark at the wordmark's full height (stem tip to stem tip), then a gap of a third of that height.

## Files

| File | Use |
| --- | --- |
| `svg/mark-on-dark.svg`, `svg/mark-on-light.svg` | The mark in colour |
| `svg/mark-black.svg`, `svg/mark-white.svg` | One-colour mark (print, stamps, embroidery) |
| `svg/wordmark-*.svg`, `svg/lockup-*.svg` | Wordmark and lockup, same variants |
| `svg/icon.svg` | Browser tab icon; follows light and dark on its own |
| `png/app-icon-1024.png` | App icon (iPhone, Expo) |
| `png/android-{foreground,background,monochrome}-1024.png` | Android adaptive icon layers; the mark stays inside the 66/108 safe zone |
| `png/splash-icon-1024.png` | Splash screen, on `#090b0c` |
| `png/apple-icon-180.png`, `png/favicon.ico`, `png/favicon-48.png` | Web |
| `png/lockup-on-{dark,light}-1200.png` | Documents and slides |

In the web app, use `Wordmark` and `Mark` from `frontend/web/components/phronesis/brand.tsx`: letters take the text colour, the stem takes `--brand`.

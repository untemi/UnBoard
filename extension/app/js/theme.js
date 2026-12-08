import { parseHslTriplet } from './utils.js';

export function applyTheme(theme) {
  if (!theme || typeof theme !== 'object') return;
  const root = document.documentElement;

  const bg = parseHslTriplet(theme['background-color']);
  if (bg) {
    root.style.setProperty('--bgh', String(bg.h));
    root.style.setProperty('--bgs', `${bg.s}%`);
    root.style.setProperty('--bgl', `${bg.l}%`);
  }

  const primary = parseHslTriplet(theme['primary-color']);
  if (primary) {
    root.style.setProperty('--color-primary', `hsl(${primary.h}, ${primary.s}%, ${primary.l}%)`);
  }

  const positive = parseHslTriplet(theme['positive-color']);
  if (positive) {
    root.style.setProperty('--color-positive', `hsl(${positive.h}, ${positive.s}%, ${positive.l}%)`);
  }

  const negative = parseHslTriplet(theme['negative-color']);
  if (negative) {
    root.style.setProperty('--color-negative', `hsl(${negative.h}, ${negative.s}%, ${negative.l}%)`);
  }

  if (typeof theme['contrast-multiplier'] === 'number') {
    root.style.setProperty('--cm', String(theme['contrast-multiplier']));
  }

  if (typeof theme['text-saturation-multiplier'] === 'number') {
    root.style.setProperty('--tsm', String(theme['text-saturation-multiplier']));
  }

  const isLight = Boolean(theme.light);
  root.dataset.scheme = isLight ? 'light' : 'dark';
  const metaScheme = document.querySelector('meta[name="color-scheme"]');
  if (metaScheme) {
    metaScheme.setAttribute('content', isLight ? 'light' : 'dark');
  }
}

// The colours of theme.css, for drawing on a canvas: tint('now')
const seen = {};
export const tint = name => seen[name] ??= getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
export const FONT = "'Red Hat Display', Verdana, sans-serif";

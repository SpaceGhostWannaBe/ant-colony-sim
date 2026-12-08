// Digits in the pixel font are hard to read (5 looks like S, 2 like Z, 0 like O).
// 'AntDigits' covers only 0-9 with Atkinson Hyperlegible, a font designed by the
// Braille Institute for low-vision readers. It goes first in every pixel-font stack,
// so numbers switch font everywhere (HTML and canvas) while letters stay pixel art.
import regular from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2?url';
import bold from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff2?url';

export const PIXEL_STACK = 'AntDigits, "Pixelify Sans", monospace';

const DIGITS = 'U+0030-0039';

export function installDigitFont(): Promise<unknown> {
  const css = `
@font-face { font-family: AntDigits; src: url(${regular}) format('woff2'); font-weight: 100 500; unicode-range: ${DIGITS}; size-adjust: 104%; }
@font-face { font-family: AntDigits; src: url(${bold}) format('woff2'); font-weight: 501 900; unicode-range: ${DIGITS}; size-adjust: 104%; }`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  // Canvas text only uses a font once it is loaded.
  return Promise.all([
    document.fonts.load('16px AntDigits', '0123456789'),
    document.fonts.load('600 16px AntDigits', '0123456789'),
  ]).catch(() => undefined);
}

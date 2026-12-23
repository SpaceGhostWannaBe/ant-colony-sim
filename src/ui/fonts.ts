// Two fonts share the work. Pixelify Sans is the pixel-art face for titles and
// buttons; Atkinson Hyperlegible, designed by the Braille Institute for low-vision
// readers, is for everything else.
//
// Some pixel letters are easy to misread (5 looks like S, 2 like Z, 0 like O, and
// C like O). 'AntDigits' is Atkinson for just those characters. It goes first in
// every pixel-font stack, so they switch font everywhere (HTML and canvas).
import regular from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2?url';
import bold from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff2?url';
import pixel from '@fontsource/pixelify-sans/files/pixelify-sans-latin-400-normal.woff2?url';
import pixelBold from '@fontsource/pixelify-sans/files/pixelify-sans-latin-600-normal.woff2?url';

export const PIXEL_STACK = 'AntDigits, "Pixelify Sans", monospace';

const FIXED = 'U+0030-0039, U+0043';

export function installFonts(): Promise<unknown> {
  const css = `
@font-face { font-family: 'Pixelify Sans'; src: url(${pixel}) format('woff2'); font-weight: 400; }
@font-face { font-family: 'Pixelify Sans'; src: url(${pixelBold}) format('woff2'); font-weight: 600; }
@font-face { font-family: 'Atkinson Hyperlegible'; src: url(${regular}) format('woff2'); font-weight: 400; }
@font-face { font-family: 'Atkinson Hyperlegible'; src: url(${bold}) format('woff2'); font-weight: 700; }
@font-face { font-family: AntDigits; src: url(${regular}) format('woff2'); font-weight: 100 500; unicode-range: ${FIXED}; size-adjust: 104%; }
@font-face { font-family: AntDigits; src: url(${bold}) format('woff2'); font-weight: 501 900; unicode-range: ${FIXED}; size-adjust: 104%; }`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  // Canvas text only uses a font once it is loaded.
  return Promise.all([
    document.fonts.load('16px "Pixelify Sans"'),
    document.fonts.load('16px AntDigits', '0123456789C'),
    document.fonts.load('600 16px AntDigits', '0123456789C'),
  ]).catch(() => undefined);
}

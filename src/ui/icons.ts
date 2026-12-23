import { artURL } from '../render/art';
import { iconURL } from '../render/sprites';

// Small pixel pictures for buttons, numbers and lists. The interface uses these
// instead of emoji, which look different on every computer.

const INK: Record<string, string> = {
  d: '#2b1a10', w: '#fff6e3', y: '#f2b134', o: '#a8691c', r: '#b03a12', b: '#8c6b4f', g: '#3f7424',
};

/** A 12 px icon from rows of letters: each letter is a colour in `INK`, anything else is clear. */
function rows(lines: string[]): string {
  return iconURL((p) => lines.forEach((line, y) => [...line].forEach((ch, x) => { if (INK[ch]) p(x, y, INK[ch]); })));
}

const ICONS = {
  egg: () => iconURL((p) => { for (const [x, y] of [[5,3],[6,3],[4,4],[5,4],[6,4],[7,4],[4,5],[5,5],[6,5],[7,5],[4,6],[5,6],[6,6],[7,6],[5,7],[6,7]]) p(x, y, '#f4ecd8'); p(5,4,'#fff'); for (const [x,y] of [[5,2],[6,2],[3,4],[8,4],[3,5],[8,5],[3,6],[8,6],[4,7],[7,7],[5,8],[6,8]]) p(x,y,'#8c6b4f'); }),
  larva: () => iconURL((p) => { for (let x = 2; x < 10; x++) for (let y = 4; y < 8; y++) if (!((x === 2 || x === 9) && (y === 4 || y === 7))) p(x, y, (x % 2) ? '#efe2c2' : '#dccb9f'); for (let x=2;x<10;x++){p(x,3,'#8c6b4f');p(x,8,'#8c6b4f');} p(9,5,'#b07a4a'); }),
  pupa: () => iconURL((p) => { for (let x = 2; x < 10; x++) for (let y = 4; y < 8; y++) p(x, y, '#ead7b4'); for (let x = 7; x < 10; x++) for (let y = 3; y < 8; y++) p(x, y, '#d8bf94'); for (let x=2;x<10;x++){p(x,8,'#8c6b4f');} p(8,4,'#6b4a33'); p(3,8,'#8c6b4f'); p(5,9,'#8c6b4f'); }),
  seed: () => iconURL((p) => { const pts=[[3,6],[4,5],[5,4],[6,4],[7,5],[8,6],[4,6],[5,6],[6,6],[7,6],[5,5],[6,5],[4,7],[5,7],[6,7],[7,7],[5,8],[6,8]]; for (const [x,y] of pts) p(x,y,'#c29a55'); p(5,5,'#e8c77e'); p(6,4,'#e8c77e'); for (const [x,y] of [[2,6],[3,7],[4,8],[5,9],[6,9],[7,8],[8,7],[9,6],[8,5],[7,4],[6,3],[5,3],[4,4],[3,5]]) p(x,y,'#6b4a20'); }),
  depth: () => iconURL((p) => { for (let y = 1; y < 11; y++) p(5, y, '#5a3a22'), p(6, y, '#5a3a22'); for (let i = 0; i < 4; i++) { p(3 + i, 7 + i > 10 ? 10 : 7 + i, '#5a3a22'); p(8 - i, 7 + i > 10 ? 10 : 7 + i, '#5a3a22'); } for (const y of [2,5]) { p(2,y,'#5a3a22'); p(3,y,'#5a3a22'); p(8,y,'#5a3a22'); p(9,y,'#5a3a22'); } }),
  room: () => iconURL((p) => { for (let x = 1; x < 11; x++) for (let y = 3; y < 10; y++) p(x, y, '#c9a878'); for (let x = 2; x < 10; x++) for (let y = 5; y < 9; y++) p(x, y, '#2e1e14'); for (let x=3;x<6;x++) p(x,8,'#e0bb72'); p(7,7,'#9a3a20'); p(8,7,'#9a3a20'); }),
  rest: () => iconURL((p) => { const z=[[6,2],[7,2],[8,2],[8,3],[7,4],[6,5],[6,5],[7,5],[8,5]]; for (const [x,y] of z) p(x,y,'#3b7bd9'); const z2=[[2,6],[3,6],[4,6],[4,7],[3,8],[2,9],[3,9],[4,9]]; for (const [x,y] of z2) p(x,y,'#6a9be6'); }),
  sun: () => iconURL((p) => { for (let x = 3; x < 9; x++) for (let y = 3; y < 9; y++) if (!((x===3||x===8)&&(y===3||y===8))) p(x, y, '#f2b134'); for (const [x,y] of [[5,0],[6,0],[5,11],[6,11],[0,5],[0,6],[11,5],[11,6],[1,1],[10,1],[1,10],[10,10]]) p(x,y,'#f2b134'); }),
  flower: () => iconURL((p) => { for (const [x,y] of [[5,1],[6,1],[3,3],[4,3],[7,3],[8,3],[5,5],[6,5],[4,4],[7,4],[5,2],[6,2],[3,4],[8,4]]) p(x,y,'#e86aa6'); p(5,3,'#f2d034'); p(6,3,'#f2d034'); p(5,4,'#f2d034'); p(6,4,'#f2d034'); for (let y=6;y<11;y++) p(6,y,'#4f8a2e'); p(4,8,'#4f8a2e'); p(5,8,'#4f8a2e'); p(7,9,'#4f8a2e'); }),
  leaf: () => iconURL((p) => { const rows = ['....##..', '...####.', '..######', '.#######', '.######.', '.#####..', '#.###...', '#.......']; rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === '#') p(x + 2, y + 2, x + y === 8 || x === 0 ? '#8c4a1a' : '#d9742b'); })); }),
  snow: () => iconURL((p) => { for (let i = 1; i < 11; i++) { p(i, 6, '#7fb2e6'); p(6, i, '#7fb2e6'); } for (let i=2;i<10;i++){ if (i!==6){ p(i,i,'#a9cdf2'); p(i,12-i,'#a9cdf2'); } } }),
  honeydew: () => iconURL((p) => { for (let y = 2; y < 10; y++) { const w = y < 5 ? y - 2 : y < 8 ? 3 : 2; for (let x = 6 - w; x <= 5 + w; x++) p(x, y, y < 4 ? '#f2c45a' : '#d99a2b'); } p(5, 5, '#fff0b8'); p(5, 6, '#ffe08a'); }),
  prey: () => iconURL((p) => { for (let x = 3; x < 9; x++) for (let y = 4; y < 8; y++) p(x, y, '#5a3d28'); for (const [x, y] of [[2,3],[9,3],[2,8],[9,8],[1,5],[10,5],[4,3],[7,3]]) p(x, y, '#3a2618'); p(4, 5, '#8a6442'); }),
  fungus: () => iconURL((p) => { for (let x = 1; x < 11; x++) for (let y = 3; y < 10; y++) { const v = (x * 7 + y * 13) % 5; if ((x === 1 || x === 10) && (y < 5 || y > 8)) continue; p(x, y, v === 0 ? '#a39b82' : v < 3 ? '#d8d2bf' : '#ece7d6'); } }),
  rain: () => iconURL((p) => { for (let x=2;x<10;x++) for (let y=2;y<6;y++) if (!((x===2||x===9)&&y===2)) p(x,y,'#9aa6b8'); for (const [x,y] of [[3,7],[2,9],[6,7],[5,9],[9,7],[8,9]]) p(x,y,'#3b7bd9'); }),
  // Interface icons (drawn as rows; see `rows`).
  crown: () => rows(['............', '............', '.y...y...y..', '.yy..y..yy..', '.yyy.y.yyy..', '.yyyyyyyyy..', '.yryybyyry..', '.yyyyyyyyy..', '.ooooooooo..', '............']),
  sound: () => rows(['............', '.....d...d..', '....dd....d.', '..dddd..d.d.', '.ddddd...dd.', '.ddddd...dd.', '.ddddd...dd.', '..dddd..d.d.', '....dd....d.', '.....d...d..']),
  mute: () => rows(['............', '.....d......', '....dd......', '..dddd.r..r.', '.ddddd..rr..', '.ddddd..rr..', '.ddddd.r..r.', '..dddd......', '....dd......', '.....d......']),
  book: () => rows(['............', '............', '.ddd...ddd..', 'dwwwd.dwwwd.', 'dwbwwdwwbwd.', 'dwwwwdwwwwd.', 'dwbbwdwbbwd.', 'dwwwwdwwwwd.', 'dddwwdwwddd.', '...ddddd....']),
  notebook: () => rows(['............', '..ddddddddd.', '.drwwwwwwwd.', '..dwbbbbbwd.', '.drwwwwwwwd.', '..dwbbbbwwd.', '.drwwwwwwwd.', '..dwbbbwwwd.', '.drwwwwwwwd.', '..ddddddddd.']),
  folder: () => rows(['............', '............', '.oooo.......', '.oyyyoooooo.', '.oyyyyyyyyo.', '.oyyyyyyyyo.', '.oyyyyyyyyo.', '.oyyyyyyyyo.', '.oooooooooo.', '............']),
  file: () => rows(['............', '..dddddd....', '..dwwwwdd...', '..dwwwwwdd..', '..dwbbwwwd..', '..dwwwwwwd..', '..dwbbbbwd..', '..dwwwwwwd..', '..dwbbbwwd..', '..dddddddd..']),
  save: () => rows(['............', '.....gg.....', '.....gg.....', '.....gg.....', '...gggggg...', '....gggg....', '.....gg.....', '.d........d.', '.d........d.', '.dddddddddd.']),
  print: () => rows(['............', '...dddddd...', '...dwwwwd...', '...dwwwwd...', '.dddddddddd.', '.dooooooood.', '.dooooooyod.', '.dddwwwwddd.', '...dwbbwd...', '...dddddd...']),
  full: () => rows(['............', '.dddd..dddd.', '.d........d.', '.d........d.', '.d........d.', '............', '.d........d.', '.d........d.', '.d........d.', '.dddd..dddd.']),
  warn: () => rows(['............', '.....rr.....', '.....rr.....', '....ryyr....', '....rddr....', '...ryddyr...', '...ryddyr...', '..ryyyyyyr..', '..ryyddyyr..', '.rrrrrrrrrr.']),
  done: () => rows(['............', '.gggggggggg.', '.gwwwwwwwgg.', '.gwwwwwwggg.', '.gwwwwwgggg.', '.gggwwgggwg.', '.ggggggggwg.', '.gwggggwwwg.', '.gwwggwwwwg.', '.gggggggggg.']),
  todo: () => rows(['............', '.dddddddddd.', '.dwwwwwwwwd.', '.dwwwwwwwwd.', '.dwwwwwwwwd.', '.dwwwwwwwwd.', '.dwwwwwwwwd.', '.dwwwwwwwwd.', '.dwwwwwwwwd.', '.dddddddddd.']),
};

/** A UI-kit image for a control, or the pixel SVG fallback if the art is missing. */
export function kitIcon(file: string, fallback: string): string {
  const url = artURL(`ui/${file}.png`);
  return url ? `<img class="kit" alt="" src="${url}" draggable="false">` : fallback;
}

export function svgPlay(): string { return '<svg viewBox="0 0 12 12" shape-rendering="crispEdges"><path d="M3 2h2v1h1v1h1v1h1v1h-1v1h-1v1h-1v1h-2z" fill="#2b1a10"/></svg>'; }
export function svgPause(): string { return '<svg viewBox="0 0 12 12" shape-rendering="crispEdges"><rect x="3" y="2" width="2" height="8" fill="#2b1a10"/><rect x="7" y="2" width="2" height="8" fill="#2b1a10"/></svg>'; }
export function svgRew(): string { return '<svg viewBox="0 0 12 12" shape-rendering="crispEdges"><path d="M5 2h1v8h-1v-1h-1v-1h-1v-1h-1v-2h1v-1h1v-1h1zM10 2h1v8h-1v-1h-1v-1h-1v-1h-1v-2h1v-1h1v-1h1z" fill="#2b1a10"/></svg>'; }
export function svgFf(): string { return '<svg viewBox="0 0 12 12" shape-rendering="crispEdges"><path d="M1 2h1v1h1v1h1v1h1v2h-1v1h-1v1h-1v1h-1zM6 2h1v1h1v1h1v1h1v2h-1v1h-1v1h-1v1h-1z" fill="#2b1a10"/></svg>'; }

export type IconName = keyof typeof ICONS;

const cache = new Map<IconName, string>();
/** The address of an icon's picture, for an <img>. */
export function iconSrc(name: IconName): string {
  let src = cache.get(name);
  if (!src) cache.set(name, (src = ICONS[name]()));
  return src;
}
/** An icon as an <img>, ready to put in a button. It is decoration: the button needs its own words or aria-label. */
export function icon(name: IconName): string {
  return `<img class="ico" alt="" src="${iconSrc(name)}" draggable="false">`;
}

/** Little pictures for the start screen: the same nest in open ground, and in a glass farm on a desk. */
export function homeURL(kind: 'wild' | 'farm'): string {
  const W = 72, H = 36;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const box = (x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const nest = (x: number, y: number) => {
    for (const [dx, dy, w, h] of [[0, 0, 2, 7], [-7, 6, 10, 3], [1, 8, 2, 5], [2, 12, 11, 3], [0, 13, 2, 6], [-10, 18, 12, 3]]) box(x + dx, y + dy, w, h, '#2e1e14');
    for (const [dx, dy] of [[-5, 7], [-2, 7], [5, 13], [9, 13], [-8, 19], [-4, 19]]) box(x + dx, y + dy, 2, 1, '#c93f1d');
  };
  if (kind === 'wild') {
    box(0, 0, W, 12, '#87c7ea');
    box(10, 3, 9, 3, '#efe6d5'); box(13, 2, 4, 1, '#efe6d5');
    box(0, 12, W, H - 12, '#c49a68');
    box(0, 12, W, 2, '#7eab43');
    for (const x of [6, 22, 52, 61, 66]) box(x, 9, 1, 3, '#4f8a2e');
    box(55, 22, 4, 2, '#998375'); box(16, 29, 3, 2, '#998375');
    box(33, 10, 8, 2, '#daac82');
    nest(36, 12);
  } else {
    box(0, 0, W, H, '#c3d8cb');
    box(0, H - 5, W, 5, '#8e5a34'); box(0, H - 5, W, 1, '#b67a48');
    box(12, 1, 48, 31, '#734827');
    box(14, 3, 44, 5, '#cfe9f5');
    box(14, 8, 44, 22, '#dcb98a');
    box(18, 32, 8, 1, '#5b391e'); box(46, 32, 8, 1, '#5b391e');
    nest(36, 8);
    for (const [x, y] of [[17, 4], [18, 4], [16, 5], [17, 5]]) box(x, y, 1, 1, '#ffffff');
  }
  return c.toDataURL();
}

/** The little arrow button that folds a panel down to its title, or opens it again. */
export function setFoldButton(b: HTMLButtonElement, folded: boolean, what: string, key = ''): void {
  b.textContent = folded ? '▾' : '▴';
  b.title = `${folded ? 'Show' : 'Hide'} the ${what}${key}`;
  b.setAttribute('aria-label', `${folded ? 'Show' : 'Hide'} the ${what}`);
  b.setAttribute('aria-expanded', String(!folded));
}

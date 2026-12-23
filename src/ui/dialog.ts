import { esc, h } from './dom';

// Dialogs: one window at a time (a new one replaces the one that is open), plus
// a yes/no question that can sit on top of it. Browser confirm() boxes are
// blocked in some embeds, so questions are asked in the page.

let root: HTMLElement;
let onOpen: () => () => void;

/** `whileOpen` runs when the first dialog opens; what it returns runs when the last one closes. */
export function initDialogs(ui: HTMLElement, whileOpen: () => () => void): void {
  root = ui;
  onOpen = whileOpen;
}

let open: { back: HTMLElement; restore: () => void; returnTo: HTMLElement | null } | null = null;
let questions = 0;

export function dialogOpen(): boolean {
  return !!open;
}

/** A yes/no question is up: keyboard shortcuts wait while it is. */
export function questionOpen(): boolean {
  return questions > 0;
}

/** Keep Tab and Shift+Tab inside a dialog. */
function trapFocus(box: HTMLElement): void {
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = [...box.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter((el) => !el.hidden && el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  });
}

/** Open a dialog. `tabs` goes between the title and the page; `tall` keeps the same height whatever is on the page. */
export function dialog(title: string, body: string, opts: { tabs?: string; tall?: boolean } = {}): HTMLElement {
  const returnTo = open ? open.returnTo : (document.activeElement as HTMLElement | null);
  const restore = open ? open.restore : onOpen();
  open?.back.remove();
  const back = h('div', { class: 'modal-back' });
  const box = h('div', { class: `modal panel${opts.tall ? ' tall' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modaltitle' }, `
    <header><h2 id="modaltitle">${esc(title)}</h2><button class="close" title="Close [Esc]">✕ Close</button></header>
    ${opts.tabs ?? ''}
    <div class="body">${body}</div>`);
  trapFocus(box);
  back.appendChild(box);
  root.appendChild(back);
  open = { back, restore, returnTo };
  const close = box.querySelector<HTMLButtonElement>('.close')!;
  close.onclick = closeDialog;
  back.onclick = (e) => { if (e.target === back) closeDialog(); };
  close.focus();
  return box;
}

/** A message inside the open dialog (a problem with what was just asked for). */
export function dialogNote(text: string): void {
  const body = open?.back.querySelector('.body');
  if (!body) return;
  body.querySelector('.warnbox')?.remove();
  body.prepend(h('p', { class: 'warnbox', role: 'alert' }, esc(text)));
}

export function closeDialog(): void {
  if (!open) return;
  const { back, restore, returnTo } = open;
  open = null;
  back.remove();
  restore();
  if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
}

/** Ask a yes/no question. The safe answer is the strong, focused button, and Escape. */
export function ask(title: string, text: string, yes: string, no: string): Promise<boolean> {
  return new Promise((resolve) => {
    questions++;
    const back = h('div', { class: 'modal-back' }, `<div class="modal panel question" role="alertdialog" aria-modal="true" aria-labelledby="askt" aria-describedby="askd">
      <header><h2 id="askt">${esc(title)}</h2></header><div class="body"><p id="askd">${esc(text)}</p>
      <div class="btns end"><button data-a="yes">${esc(yes)}</button><button data-a="no" class="go">${esc(no)}</button></div></div></div>`);
    const returnTo = document.activeElement as HTMLElement | null;
    root.appendChild(back);
    trapFocus(back.firstElementChild as HTMLElement);
    const done = (v: boolean) => {
      questions--;
      back.remove();
      window.removeEventListener('keydown', onKey, true);
      if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    window.addEventListener('keydown', onKey, true);
    back.querySelector<HTMLButtonElement>('[data-a=yes]')!.onclick = () => done(true);
    const safe = back.querySelector<HTMLButtonElement>('[data-a=no]')!;
    safe.onclick = () => done(false);
    safe.focus();
  });
}

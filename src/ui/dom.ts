// Tiny DOM helpers shared by the interface.

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.innerHTML = html;
  return e;
}

export function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

export function capitalize(s: string): string {
  return s[0].toUpperCase() + s.slice(1);
}

/** "1 day", "3 days". */
export function days(n: number): string {
  return `${n} day${n === 1 ? '' : 's'}`;
}

/** How much bigger the interface is drawn on very large monitors (`--big` in styles.css). */
export function uiScale(): number {
  return Number(getComputedStyle(document.documentElement).getPropertyValue('--big')) || 1;
}

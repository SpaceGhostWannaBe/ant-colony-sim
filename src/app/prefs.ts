// Small choices kept in this browser: the last ants picked, folded panels,
// teacher settings. Storage can be switched off (private windows, some
// embeds); then nothing is remembered and everything else still works.

export function pref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setPref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* not remembered */
  }
}

/** The last choice made on this computer, or the first one in the list. */
export function remembered<T extends string>(key: string, all: readonly T[]): T {
  const v = pref(key) as T | null;
  return v && all.includes(v) ? v : all[0];
}

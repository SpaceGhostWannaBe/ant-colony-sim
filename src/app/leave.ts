// Leaving the simulation: the desktop app quits, and the web version goes back
// to the teacher website. A copy of the file on the computer has nowhere to go
// back to (it may have no internet either), and a page may not close its own
// tab: there the start screen comes back.

/** The teacher website (the web build is served under it, at play/). */
const SITE_URL = 'https://spaceghostwannabe.github.io/ant-colony-sim/';

function siteUrl(): string {
  const { protocol, hostname, pathname, origin } = location;
  // On the teacher site (or a copy of it), go to that site's front page.
  if (/^https?:$/.test(protocol) && hostname.endsWith('.github.io')) {
    const first = pathname.split('/').filter(Boolean)[0];
    return `${origin}/${first ? `${first}/` : ''}`;
  }
  return SITE_URL;
}

/** Leave. False: there is nowhere to go from here, and the page stays open. */
export async function leave(): Promise<boolean> {
  if (/\bElectron\//.test(navigator.userAgent)) { window.close(); return true; }
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  if (location.protocol === 'file:') return false;
  const url = siteUrl();
  try {
    (window.top ?? window).location.href = url;
  } catch {
    // Some embeds do not allow leaving the page: open the site in a new tab instead.
    window.open(url, '_blank', 'noopener');
  }
  return true;
}

// Leaving the simulation: the desktop app quits, a browser goes back to the
// teacher website.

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

export async function leave(): Promise<void> {
  if (/\bElectron\//.test(navigator.userAgent)) { window.close(); return; }
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  const url = siteUrl();
  try {
    (window.top ?? window).location.href = url;
  } catch {
    // Some embeds do not allow leaving the page: open the site in a new tab instead.
    window.open(url, '_blank', 'noopener');
  }
}

/** Shared UI helpers — Keepclip V1 A1.0.0 */
(function (global) {
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return [...(root || document).querySelectorAll(sel)]; }

  function detectPlatform(url) {
    const u = String(url || '').toLowerCase();
    if (/tiktok\.com|vm\.tiktok\.com/.test(u)) return 'tiktok';
    if (/instagram\.com|instagr\.am/.test(u)) return 'instagram';
    if (/threads\.(net|com)/.test(u)) return 'threads';
    if (/youtube\.com|youtu\.be/.test(u)) return 'youtube';
    return 'web';
  }

  function hashRoute() {
    return (location.hash || '#').replace(/^#/, '') || 'home';
  }

  function setActiveTabs() {
    const h = hashRoute().split('_')[0];
    $all('[data-tab]').forEach((a) => {
      const t = a.getAttribute('data-tab');
      a.classList.toggle('on', t === h || t === hashRoute());
    });
  }

  function guardAuth() {
    if (!global.KC.getUser()) {
      location.replace('/start.html#signin');
      return false;
    }
    return true;
  }

  async function fetchMedia(url) {
    const r = await fetch('/api/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    return r.json();
  }

  async function createShare(payload) {
    const r = await fetch('/api/share?action=create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return r.json();
  }

  function dualShare(code) {
    if (!code) return null;
    return {
      vercel: 'https://keepclip.vercel.app/share/' + code,
      duckdns: 'https://keepclip.duckdns.org/share/' + code,
      netlify: 'https://tiktok-integration-website.netlify.app/share/' + code,
      current: location.origin + '/share/' + code,
    };
  }

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }

  function platformBadge(p) {
    const map = { tiktok: 'badge-tt', instagram: 'badge-ig', threads: 'badge-th', youtube: 'badge-yt' };
    return '<span class="badge ' + (map[p] || '') + '">' + esc(p || 'web') + '</span>';
  }

  function renderSavedList(el, items) {
    if (!items.length) {
      el.innerHTML = '<p class="muted">No saves yet. Paste a link in #link.</p>';
      return;
    }
    el.innerHTML =
      '<ul class="list">' +
      items
        .map((it) => {
          const thumb = it.thumb
            ? '<img src="' + esc(it.thumb) + '" alt="" loading="lazy"/>'
            : '<div class="thumb"></div>';
          const viewHash = '#saved_view_' + (it.platform || 'web') + '?id=' + encodeURIComponent(it.id);
          return (
            '<li>' +
            thumb +
            '<div><div><strong>' +
            esc(it.title || it.platform || 'Clip') +
            '</strong></div><div class="fine">' +
            platformBadge(it.platform) +
            ' · ' +
            esc(it.author || '') +
            '</div></div>' +
            '<div class="actions row"><a class="btn" href="' +
            viewHash +
            '">Open</a></div></li>'
          );
        })
        .join('') +
      '</ul>';
  }

  global.KCUI = {
    $, $all, detectPlatform, hashRoute, setActiveTabs, guardAuth,
    fetchMedia, createShare, dualShare, esc, platformBadge, renderSavedList,
  };
})(window);

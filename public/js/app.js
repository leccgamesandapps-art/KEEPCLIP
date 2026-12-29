/** Shared UI helpers — Keepclip V1.0.1 */
(function (global) {
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return [...(root || document).querySelectorAll(sel)]; }

  function detectPlatform(url) {
    const u = String(url || '').toLowerCase();
    if (/tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com/.test(u)) return 'tiktok';
    if (/instagram\.com|instagr\.am/.test(u)) return 'instagram';
    if (/threads\.(net|com)/.test(u)) return 'threads';
    if (/youtube\.com|youtu\.be/.test(u)) return 'youtube';
    return 'web';
  }

  function hashRoute() {
    return (location.hash || '#').replace(/^#/, '') || 'home';
  }

  function setActiveTabs() {
    const raw = hashRoute();
    const base = raw.split('?')[0];
    let tab = base;
    if (base.indexOf('link_view') === 0) tab = 'link';
    if (base.indexOf('saved_view') === 0) tab = 'saved';
    $all('[data-tab]').forEach((a) => {
      a.classList.toggle('on', a.getAttribute('data-tab') === tab);
    });
  }

  /** Fix: stop audio/video when leaving a panel (e.g. play + close → still on #home). */
  function stopAllMedia(root) {
    const scope = root || document;
    $all('video, audio', scope).forEach(function (el) {
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch (e) {}
    });
  }

  function guardAuth() {
    if (!global.KC.getUser()) {
      const next = location.pathname + (location.hash || '');
      location.replace('/start.html#signin?next=' + encodeURIComponent(next));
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

  function mediaBlock(it) {
    const play = it.playUrl || '';
    const thumb = it.thumb || '';
    const images = Array.isArray(it.images) ? it.images : [];
    if (play) {
      return (
        '<video class="preview-media kc-media" controls playsinline preload="metadata"' +
        (thumb ? ' poster="' + esc(thumb) + '"' : '') +
        ' src="' + esc(play) + '"></video>'
      );
    }
    if (images.length) {
      return images
        .map(function (u) {
          return '<img class="preview-media" src="' + esc(u) + '" alt="" loading="lazy"/>';
        })
        .join('');
    }
    if (thumb) {
      return '<img class="preview-media" src="' + esc(thumb) + '" alt="" loading="lazy"/>';
    }
    return '<div class="thumb empty-media">No media file</div>';
  }

  function renderSavedList(el, items) {
    if (!items.length) {
      el.innerHTML = '<p class="muted empty-state">No saves yet. Paste a link in <a href="#link">#link</a>.</p>';
      return;
    }
    el.innerHTML =
      '<ul class="list saved-list">' +
      items
        .map((it) => {
          const plat = it.platform || 'web';
          const thumb = it.thumb
            ? '<img src="' + esc(it.thumb) + '" alt="" loading="lazy"/>'
            : it.playUrl
              ? '<div class="thumb has-video">▶</div>'
              : '<div class="thumb"></div>';
          const viewHash = '#saved_view_' + plat + '?id=' + encodeURIComponent(it.id);
          return (
            '<li class="saved-card">' +
            '<a class="saved-thumb" href="' + viewHash + '">' + thumb + '</a>' +
            '<div class="saved-body">' +
            '<div class="saved-title"><strong>' + esc(it.title || plat || 'Clip') + '</strong></div>' +
            '<div class="fine">' + platformBadge(plat) + (it.playUrl ? ' · video' : '') + '</div>' +
            '<div class="fine">' + esc(it.author || '') + '</div>' +
            '</div>' +
            '<div class="actions row"><a class="btn btn-sm" href="' + viewHash + '">Open</a></div></li>'
          );
        })
        .join('') +
      '</ul>';
  }

  /** Local chat/share stubs (device) for Share → Chat */
  const CHAT_KEY = 'keepclip.chat.v1';
  function loadChat() {
    try {
      return JSON.parse(localStorage.getItem(CHAT_KEY) || '{"threads":[],"friends":[]}');
    } catch (e) {
      return { threads: [], friends: [] };
    }
  }
  function saveChat(data) {
    localStorage.setItem(CHAT_KEY, JSON.stringify(data));
  }
  function shareToChat(payload) {
    const data = loadChat();
    const msg = {
      id: 'm_' + Date.now().toString(36),
      type: 'share',
      code: payload.code || '',
      url: payload.url || '',
      title: payload.title || 'Clip',
      platform: payload.platform || '',
      at: new Date().toISOString(),
      from: (global.KC && KC.getUser() && KC.getUser().displayName) || 'You',
    };
    data.threads = data.threads || [];
    let main = data.threads.find(function (t) { return t.id === 'main'; });
    if (!main) {
      main = { id: 'main', title: 'My shares', messages: [] };
      data.threads.unshift(main);
    }
    main.messages = main.messages || [];
    main.messages.unshift(msg);
    saveChat(data);
    return { ok: true, msg: msg };
  }

  global.KCUI = {
    $, $all, detectPlatform, hashRoute, setActiveTabs, guardAuth, stopAllMedia,
    fetchMedia, createShare, dualShare, esc, platformBadge, renderSavedList, mediaBlock,
    loadChat, saveChat, shareToChat,
  };
})(window);

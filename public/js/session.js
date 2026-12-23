/** Keepclip V1 A1.0.0 — one account, one cloud */
(function (global) {
  const KEY = 'keepclip.v1';
  const LEGACY = ['keepclip.cloud.v3', 'keepclip.cloud.v2'];
  const PRESERVED_IDS = [
    '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
    '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
  ];

  function empty() {
    return { version: 1, sessionUserId: null, accounts: {} };
  }

  function normalizeItem(v) {
    return {
      id: v.id || ('i_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)),
      url: v.url || '',
      platform: (v.platform || 'web').toLowerCase(),
      title: v.title || '',
      author: v.author || '',
      thumb: v.thumb || '',
      mediaType: v.mediaType || 'unknown',
      playUrl: v.playUrl || '',
      images: Array.isArray(v.images) ? v.images : [],
      yourCode: v.yourCode || null,
      shareCode: v.shareCode || null,
      savedAt: v.savedAt || v.createdAt || new Date().toISOString(),
    };
  }

  function hash(pw) {
    let h = 0;
    const s = String(pw);
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return 'h' + Math.abs(h).toString(36);
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const v = JSON.parse(raw);
        if (v && v.version === 1) return v;
      }
      for (const k of LEGACY) {
        const old = localStorage.getItem(k);
        if (!old) continue;
        const p = JSON.parse(old);
        const vault = empty();
        if (p.version === 3 && p.accounts) {
          for (const [, acc] of Object.entries(p.accounts)) {
            if (!acc?.user) continue;
            const id = acc.user.id;
            const c1 = Array.isArray(acc.saved) ? acc.saved : Array.isArray(acc.cloud1) ? acc.cloud1 : [];
            const c2 = Array.isArray(acc.cloud2) ? acc.cloud2 : [];
            vault.accounts[id] = {
              user: {
                id,
                email: acc.user.email || null,
                displayName: acc.user.displayName || acc.user.email || 'User',
                passwordHash: acc.user.passwordHash || null,
                createdAt: acc.user.createdAt || new Date().toISOString(),
              },
              items: [...c1, ...c2].map(normalizeItem),
            };
          }
          if (p.sessionUserId && vault.accounts[p.sessionUserId]) vault.sessionUserId = p.sessionUserId;
          save(vault);
          return vault;
        }
        if (p.user?.id) {
          const id = p.user.id;
          vault.accounts[id] = {
            user: {
              id,
              email: p.user.email || null,
              displayName: p.user.displayName || 'User',
              passwordHash: p.user.passwordHash || null,
              createdAt: p.user.createdAt || new Date().toISOString(),
            },
            items: (p.saved || []).map(normalizeItem),
          };
          vault.sessionUserId = id;
          save(vault);
          return vault;
        }
      }
    } catch (e) {
      console.warn('session load', e);
    }
    return empty();
  }

  function save(vault) {
    localStorage.setItem(KEY, JSON.stringify(vault));
  }

  let vault = load();

  const api = {
    PRESERVED_IDS,
    getUser() {
      if (!vault.sessionUserId) return null;
      return vault.accounts[vault.sessionUserId]?.user || null;
    },
    getSession() {
      if (!vault.sessionUserId) return null;
      return vault.accounts[vault.sessionUserId] || null;
    },
    register(name, email, password) {
      const em = String(email).trim().toLowerCase();
      if (!em || !password || String(password).length < 6) return { ok: false, error: 'Email and password (6+) required' };
      for (const acc of Object.values(vault.accounts)) {
        if (acc.user.email === em) return { ok: false, error: 'Email already registered' };
      }
      const id = 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const user = {
        id,
        email: em,
        displayName: (name || em.split('@')[0]).trim() || 'User',
        passwordHash: hash(password),
        createdAt: new Date().toISOString(),
      };
      vault.accounts[id] = { user, items: [] };
      vault.sessionUserId = id;
      save(vault);
      try {
        fetch('/api/cloud?action=ensure', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: id, email: em, displayName: user.displayName }),
        }).catch(() => {});
      } catch {}
      return { ok: true, user };
    },
    login(email, password) {
      const em = String(email).trim().toLowerCase();
      const ph = hash(password);
      for (const [id, acc] of Object.entries(vault.accounts)) {
        if (acc.user.email === em && acc.user.passwordHash === ph) {
          vault.sessionUserId = id;
          save(vault);
          return { ok: true, user: acc.user };
        }
      }
      return { ok: false, error: 'Wrong email or password' };
    },
    logout() {
      vault.sessionUserId = null;
      save(vault);
    },
    listItems(platform) {
      const s = api.getSession();
      if (!s) return [];
      const all = s.items.slice();
      if (!platform || platform === 'all') return all;
      return all.filter((x) => x.platform === platform);
    },
    saveItem(item) {
      const s = api.getSession();
      if (!s) return { ok: false, error: 'Not logged in' };
      const entry = normalizeItem(item);
      if (s.items.some((x) => x.id === entry.id || (x.url && entry.url && x.url === entry.url))) {
        return { ok: true, item: s.items.find((x) => x.id === entry.id || x.url === entry.url), existed: true };
      }
      s.items.unshift(entry);
      save(vault);
      return { ok: true, item: entry };
    },
    getItem(id) {
      return api.listItems().find((x) => x.id === id) || null;
    },
    updateItem(id, patch) {
      const s = api.getSession();
      if (!s) return null;
      const i = s.items.findIndex((x) => x.id === id);
      if (i < 0) return null;
      s.items[i] = { ...s.items[i], ...patch };
      save(vault);
      return s.items[i];
    },
    removeItem(id) {
      const s = api.getSession();
      if (!s) return;
      s.items = s.items.filter((x) => x.id !== id);
      save(vault);
    },
  };

  global.KC = api;
})(window);

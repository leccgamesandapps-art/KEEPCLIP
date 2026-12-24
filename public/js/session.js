/** Keepclip V1.0.0 — one account, one cloud + Blob transfer */
(function (global) {
  const KEY = 'keepclip.v1';
  const LEGACY = ['keepclip.cloud.v3', 'keepclip.cloud.v2', 'keepclip.v1'];
  const PRESERVED_IDS = [
    '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
    '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
  ];
  const CREATOR_EMAILS = ['leccgamesandapps@gmail.com'];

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
      fromBlob: !!v.fromBlob,
    };
  }

  function hash(pw) {
    let h = 0;
    const s = String(pw);
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return 'h' + Math.abs(h).toString(36);
  }

  function isCreatorEmail(email) {
    return CREATOR_EMAILS.includes(String(email || '').trim().toLowerCase());
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const v = JSON.parse(raw);
        if (v && v.version === 1) return v;
      }
      for (const k of LEGACY) {
        if (k === KEY) continue;
        const old = localStorage.getItem(k);
        if (!old) continue;
        const p = JSON.parse(old);
        const vault = empty();
        if (p.version === 3 && p.accounts) {
          for (const [, acc] of Object.entries(p.accounts)) {
            if (!acc || !acc.user) continue;
            const id = acc.user.id;
            const c1 = Array.isArray(acc.saved) ? acc.saved : Array.isArray(acc.cloud1) ? acc.cloud1 : [];
            const c2 = Array.isArray(acc.cloud2) ? acc.cloud2 : [];
            vault.accounts[id] = {
              user: {
                id,
                email: acc.user.email || null,
                displayName: acc.user.displayName || acc.user.email || 'User',
                passwordHash: acc.user.passwordHash || null,
                role: isCreatorEmail(acc.user.email) ? 'creator' : 'user',
                createdAt: acc.user.createdAt || new Date().toISOString(),
              },
              items: [...c1, ...c2].map(normalizeItem),
            };
          }
          if (p.sessionUserId && vault.accounts[p.sessionUserId]) vault.sessionUserId = p.sessionUserId;
          save(vault);
          return vault;
        }
        if (p.user && p.user.id) {
          const id = p.user.id;
          vault.accounts[id] = {
            user: {
              id,
              email: p.user.email || null,
              displayName: p.user.displayName || 'User',
              passwordHash: p.user.passwordHash || null,
              role: isCreatorEmail(p.user.email) ? 'creator' : 'user',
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
    CREATOR_EMAILS,
    version: '1.0.0',
    getUser() {
      if (!vault.sessionUserId) return null;
      return vault.accounts[vault.sessionUserId]?.user || null;
    },
    getSession() {
      if (!vault.sessionUserId) return null;
      return vault.accounts[vault.sessionUserId] || null;
    },
    isCreator() {
      const u = api.getUser();
      return !!(u && (u.role === 'creator' || isCreatorEmail(u.email)));
    },
    register(name, email, password) {
      const em = String(email).trim().toLowerCase();
      if (!em || !password || String(password).length < 6) {
        return { ok: false, error: 'Email and password (6+) required' };
      }
      for (const acc of Object.values(vault.accounts)) {
        if (acc.user.email === em) return { ok: false, error: 'Email already registered' };
      }
      const id = isCreatorEmail(em)
        ? PRESERVED_IDS[1]
        : 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const user = {
        id,
        email: em,
        displayName: (name || em.split('@')[0]).trim() || 'User',
        passwordHash: hash(password),
        role: isCreatorEmail(em) ? 'creator' : 'user',
        createdAt: new Date().toISOString(),
      };
      vault.accounts[id] = { user, items: (vault.accounts[id] && vault.accounts[id].items) || [] };
      vault.sessionUserId = id;
      save(vault);
      try {
        fetch('/api/cloud?action=ensure', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: id, email: em, displayName: user.displayName }),
        }).catch(function () {});
      } catch (e) {}
      return { ok: true, user };
    },
    login(email, password) {
      const em = String(email).trim().toLowerCase();
      const ph = hash(password);
      for (const [id, acc] of Object.entries(vault.accounts)) {
        if (acc.user.email === em && acc.user.passwordHash === ph) {
          if (isCreatorEmail(em)) {
            acc.user.role = 'creator';
            if (id !== PRESERVED_IDS[1]) {
              const target = PRESERVED_IDS[1];
              vault.accounts[target] = {
                user: Object.assign({}, acc.user, { id: target, role: 'creator' }),
                items: (acc.items || []).slice(),
              };
              vault.sessionUserId = target;
              save(vault);
              return { ok: true, user: vault.accounts[target].user };
            }
          }
          vault.sessionUserId = id;
          save(vault);
          return { ok: true, user: acc.user };
        }
      }
      return { ok: false, error: 'Wrong email or password' };
    },
    setPassword(email, newPassword) {
      const em = String(email).trim().toLowerCase();
      if (!em || !newPassword || String(newPassword).length < 6) {
        return { ok: false, error: 'Email and new password (6+) required' };
      }
      for (const [id, acc] of Object.entries(vault.accounts)) {
        if (acc.user.email === em) {
          acc.user.passwordHash = hash(newPassword);
          if (isCreatorEmail(em)) acc.user.role = 'creator';
          if (isCreatorEmail(em) && id !== PRESERVED_IDS[1]) {
            vault.accounts[PRESERVED_IDS[1]] = {
              user: Object.assign({}, acc.user, { id: PRESERVED_IDS[1], role: 'creator' }),
              items: (acc.items || []).slice(),
            };
            vault.sessionUserId = PRESERVED_IDS[1];
          } else {
            vault.sessionUserId = id;
          }
          save(vault);
          return { ok: true, user: api.getUser(), mode: 'updated' };
        }
      }
      if (isCreatorEmail(em)) {
        const id = PRESERVED_IDS[1];
        const user = {
          id,
          email: em,
          displayName: 'Lance Efi C. Cabotage',
          passwordHash: hash(newPassword),
          role: 'creator',
          createdAt: new Date().toISOString(),
        };
        vault.accounts[id] = { user, items: (vault.accounts[id] && vault.accounts[id].items) || [] };
        vault.sessionUserId = id;
        save(vault);
        try {
          fetch('/api/cloud?action=ensure', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: id, email: em, displayName: user.displayName }),
          }).catch(function () {});
        } catch (e) {}
        return { ok: true, user: user, mode: 'seeded-creator' };
      }
      return { ok: false, error: 'Account not on this device. Sign up, or use creator email to seed.' };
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
      return all.filter(function (x) { return x.platform === platform; });
    },
    saveItem(item) {
      const s = api.getSession();
      if (!s) return { ok: false, error: 'Not logged in' };
      const entry = normalizeItem(item);
      const existing = s.items.find(function (x) {
        return x.id === entry.id || (x.url && entry.url && x.url === entry.url);
      });
      if (existing) {
        const thin = !existing.title || existing.title === 'instagram' || existing.title === 'Clip'
          || existing.title === existing.platform || existing.title === existing.id
          || /^\d{10,}$/.test(String(existing.title));
        let changed = false;
        if (entry.thumb && (!existing.thumb || entry.fromBlob)) { existing.thumb = entry.thumb; changed = true; }
        if (entry.playUrl && !existing.playUrl) { existing.playUrl = entry.playUrl; changed = true; }
        if (entry.url && !existing.url) { existing.url = entry.url; changed = true; }
        if (entry.platform && (existing.platform === 'web' || !existing.platform || entry.fromBlob)) {
          existing.platform = entry.platform; changed = true;
        }
        if (entry.author && !existing.author) { existing.author = entry.author; changed = true; }
        if (entry.title && (thin || entry.fromBlob)) { existing.title = entry.title; changed = true; }
        if (entry.images && entry.images.length) { existing.images = entry.images; changed = true; }
        if (changed) save(vault);
        return { ok: true, item: existing, existed: true };
      }
      s.items.unshift(entry);
      save(vault);
      return { ok: true, item: entry };
    },
    getItem(id) {
      return api.listItems().find(function (x) { return x.id === id; }) || null;
    },
    updateItem(id, patch) {
      const s = api.getSession();
      if (!s) return null;
      const i = s.items.findIndex(function (x) { return x.id === id; });
      if (i < 0) return null;
      s.items[i] = Object.assign({}, s.items[i], patch);
      save(vault);
      return s.items[i];
    },
    removeItem(id) {
      const s = api.getSession();
      if (!s) return;
      s.items = s.items.filter(function (x) { return x.id !== id; });
      save(vault);
    },
    async importCloud(userIdOverride) {
      const u = api.getUser();
      let uid = userIdOverride || (u && u.id) || null;
      if (u && isCreatorEmail(u.email)) uid = PRESERVED_IDS[1];
      if (!uid) uid = PRESERVED_IDS[1];
      if (u) {
        if (!vault.accounts[uid]) {
          vault.accounts[uid] = {
            user: Object.assign({}, u, {
              id: uid,
              role: isCreatorEmail(u.email) ? 'creator' : (u.role || 'user'),
            }),
            items: [],
          };
          if (vault.sessionUserId && vault.sessionUserId !== uid && vault.accounts[vault.sessionUserId]) {
            vault.accounts[uid].items = (vault.accounts[vault.sessionUserId].items || []).slice();
          }
        } else {
          vault.accounts[uid].user = Object.assign({}, vault.accounts[uid].user, {
            email: u.email || vault.accounts[uid].user.email,
            displayName: u.displayName || vault.accounts[uid].user.displayName,
            role: isCreatorEmail(u.email) ? 'creator' : vault.accounts[uid].user.role,
          });
        }
        vault.sessionUserId = uid;
        save(vault);
      }
      try {
        const r = await fetch('/api/cloud?action=transfer&userId=' + encodeURIComponent(uid), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: uid }),
        });
        const j = await r.json();
        if (!j.ok) return { ok: false, error: j.error || 'Transfer failed', added: 0, sources: j.sources };
        let added = 0;
        let enriched = 0;
        (j.items || []).forEach(function (it) {
          const res = api.saveItem(it);
          if (res.ok && !res.existed) added++;
          else if (res.ok && res.existed) enriched++;
        });
        return {
          ok: true,
          added: added,
          enriched: enriched,
          total: (j.items || []).length,
          sources: j.sources,
          user: j.user,
          boundId: uid,
        };
      } catch (e) {
        return { ok: false, error: String(e.message || e), added: 0 };
      }
    },
  };

  global.KC = api;
})(window);

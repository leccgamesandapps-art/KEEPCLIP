/** Keepclip V1.0.0 — user Keepclip ID + separate Admin ID */
(function (global) {
  const KEY = 'keepclip.v1';
  const LEGACY = ['keepclip.cloud.v3', 'keepclip.cloud.v2', 'keepclip.v1'];
  const PRESERVED_IDS = [
    '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
    '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
  ];
  const EMAIL_TO_ID = {
    'leccgamesandapps@gmail.com': '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
    'myhackercocobean@gmail.com': '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
  };
  const CREATOR_EMAILS = ['leccgamesandapps@gmail.com'];
  const ADMIN_KEY = 'keepclip.admin.v1';
  const ADMIN_USERNAME = 'keepclip-admin';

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
      ownerId: v.ownerId || null,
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

  function normalizeLoginId(emailOrUser) {
    return String(emailOrUser || '').trim().toLowerCase();
  }

  function idForEmail(email) {
    const em = normalizeLoginId(email);
    return EMAIL_TO_ID[em] || null;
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
            let id = acc.user.id;
            const mapped = idForEmail(acc.user.email);
            if (mapped) id = mapped;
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
          let id = p.user.id;
          const mapped = idForEmail(p.user.email);
          if (mapped) id = mapped;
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

  function loadAdmin() {
    try {
      const raw = localStorage.getItem(ADMIN_KEY);
      if (!raw) return { session: false, username: ADMIN_USERNAME, passwordHash: null };
      return JSON.parse(raw);
    } catch (e) {
      return { session: false, username: ADMIN_USERNAME, passwordHash: null };
    }
  }
  function saveAdmin(st) {
    localStorage.setItem(ADMIN_KEY, JSON.stringify(st));
  }
  let adminState = loadAdmin();

  function bindAccount(email, displayName, passwordHash) {
    const em = normalizeLoginId(email);
    const id = idForEmail(em) || ('u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    const prev = vault.accounts[id];
    const user = {
      id,
      email: em,
      displayName: displayName || (prev && prev.user && prev.user.displayName) || em.split('@')[0],
      passwordHash: passwordHash || (prev && prev.user && prev.user.passwordHash) || null,
      role: isCreatorEmail(em) ? 'creator' : 'user',
      createdAt: (prev && prev.user && prev.user.createdAt) || new Date().toISOString(),
    };
    vault.accounts[id] = { user, items: (prev && prev.items) || [] };
    vault.sessionUserId = id;
    save(vault);
    try {
      fetch('/api/cloud?action=ensure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: id, email: em, displayName: user.displayName }),
      }).catch(function () {});
    } catch (e) {}
    return user;
  }

  const api = {
    PRESERVED_IDS,
    EMAIL_TO_ID,
    CREATOR_EMAILS,
    ADMIN_USER: ADMIN_USERNAME,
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
    getAdmin() {
      if (!adminState.session) return null;
      return {
        username: adminState.username || ADMIN_USERNAME,
        displayName: 'Keepclip Admin',
        role: 'admin',
      };
    },
    adminLogin(user, password) {
      const u = String(user || '').trim().toLowerCase();
      const pw = String(password || '');
      if (u !== ADMIN_USERNAME) return { ok: false, error: 'Wrong Keepclip Admin ID' };
      if (!pw || pw.length < 6) return { ok: false, error: 'Password required (6+)' };
      const ph = hash(pw);
      if (!adminState.passwordHash) {
        adminState.passwordHash = ph;
        adminState.session = true;
        adminState.username = ADMIN_USERNAME;
        saveAdmin(adminState);
        return { ok: true, seeded: true, admin: api.getAdmin() };
      }
      if (adminState.passwordHash !== ph) return { ok: false, error: 'Wrong admin password' };
      adminState.session = true;
      saveAdmin(adminState);
      return { ok: true, admin: api.getAdmin() };
    },
    adminLogout() {
      adminState.session = false;
      saveAdmin(adminState);
    },
    register(name, email, password) {
      const em = normalizeLoginId(email);
      if (!em || !password || String(password).length < 6) {
        return { ok: false, error: 'Email and password (6+) required' };
      }
      for (const acc of Object.values(vault.accounts)) {
        if (acc.user.email === em) return { ok: false, error: 'Email already registered' };
      }
      const user = bindAccount(em, (name || em.split('@')[0]).trim() || 'User', hash(password));
      api.autoTransferAfterAuth().catch(function () {});
      return { ok: true, user };
    },
    login(email, password) {
      const em = normalizeLoginId(email);
      const ph = hash(password);
      for (const [, acc] of Object.entries(vault.accounts)) {
        if (acc.user.email === em && acc.user.passwordHash === ph) {
          const user = bindAccount(em, acc.user.displayName, ph);
          api.autoTransferAfterAuth().catch(function () {});
          return { ok: true, user };
        }
      }
      return { ok: false, error: 'Wrong email or password' };
    },
    setPassword(email, newPassword) {
      const em = normalizeLoginId(email);
      if (!em || !newPassword || String(newPassword).length < 6) {
        return { ok: false, error: 'Email and new password (6+) required' };
      }
      if (idForEmail(em) || Object.values(vault.accounts).some(function (a) { return a.user.email === em; })) {
        const user = bindAccount(em, em.split('@')[0], hash(newPassword));
        api.autoTransferAfterAuth().catch(function () {});
        return { ok: true, user: user, mode: idForEmail(em) ? 'bound-keepclip-id' : 'updated' };
      }
      // first-time seed for known email on this device
      if (idForEmail(em)) {
        const user = bindAccount(em, em.split('@')[0], hash(newPassword));
        api.autoTransferAfterAuth().catch(function () {});
        return { ok: true, user: user, mode: 'bound-keepclip-id' };
      }
      return { ok: false, error: 'Account not on this device.' };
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
        if (entry.playUrl && (!existing.playUrl || entry.fromBlob)) { existing.playUrl = entry.playUrl; changed = true; }
        if (entry.url && !existing.url) { existing.url = entry.url; changed = true; }
        if (entry.platform && (existing.platform === 'web' || !existing.platform || entry.fromBlob)) {
          existing.platform = entry.platform; changed = true;
        }
        if (entry.author && !existing.author) { existing.author = entry.author; changed = true; }
        if (entry.title && (thin || entry.fromBlob)) { existing.title = entry.title; changed = true; }
        if (entry.images && entry.images.length) { existing.images = entry.images; changed = true; }
        if (entry.savedAt && entry.fromBlob) { existing.savedAt = entry.savedAt; changed = true; }
        if (entry.ownerId) { existing.ownerId = entry.ownerId; changed = true; }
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
      let uid = userIdOverride || null;
      if (!uid && u && u.email) uid = idForEmail(u.email) || u.id;
      if (!uid) uid = PRESERVED_IDS[1];
      if (u && u.email) bindAccount(u.email, u.displayName, u.passwordHash);
      try {
        const r = await fetch('/api/cloud?action=transfer&userId=' + encodeURIComponent(uid), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: uid, email: u && u.email }),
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
          email: j.email,
          range: j.range,
        };
      } catch (e) {
        return { ok: false, error: String(e.message || e), added: 0 };
      }
    },
    async autoTransferAfterAuth() {
      try {
        const u = api.getUser();
        if (!u || !u.email) return { ok: false, skipped: true };
        const mapped = idForEmail(u.email);
        if (!mapped) return { ok: false, skipped: true, reason: 'not-mapped' };
        const before = (api.listItems() || []).length;
        const r = await api.importCloud(mapped);
        const after = (api.listItems() || []).length;
        try {
          localStorage.setItem('keepclip.v1.autoImport.' + mapped, JSON.stringify({
            at: new Date().toISOString(),
            total: r.total || 0,
            added: r.added || 0,
            boundId: mapped,
          }));
        } catch (e) {}
        return Object.assign({ before: before, after: after }, r);
      } catch (e) {
        return { ok: false, error: String(e.message || e) };
      }
    },
  };

  global.KC = api;
})(window);

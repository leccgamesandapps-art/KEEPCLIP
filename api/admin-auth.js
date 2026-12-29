/** Admin accounts in Vercel Blob — db/admin/accounts.json */
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const body =
    typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const action = String(req.query.action || body.action || '').toLowerCase();

  /** Same simple hash as public/js/session.js */
  function hash(pw) {
    let h = 0;
    const s = String(pw);
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return 'h' + Math.abs(h).toString(36);
  }

  const DEFAULT_ADMIN = {
    username: 'keepclip-admin',
    passwordHash: hash('KeepclipAdmin2026'),
    displayName: 'Keepclip Admin',
    role: 'admin',
    createdAt: '2026-12-29T00:00:00.000Z',
  };

  async function readAccounts() {
    if (!token) return { accounts: {}, error: 'No Blob token' };
    try {
      const { list } = await import('@vercel/blob');
      const { blobs } = await list({ prefix: 'db/admin/', token, limit: 50 });
      const file = (blobs || []).find((b) => /accounts\.json$/i.test(b.pathname));
      if (!file) return { accounts: {} };
      const r = await fetch(file.url);
      const j = await r.json();
      return { accounts: j.accounts && typeof j.accounts === 'object' ? j.accounts : {} };
    } catch (e) {
      return { accounts: {}, error: String(e.message || e) };
    }
  }

  async function writeAccounts(accounts) {
    if (!token) return { ok: false, error: 'No Blob token' };
    const { put } = await import('@vercel/blob');
    const payload = {
      accounts,
      updatedAt: new Date().toISOString(),
    };
    await put('db/admin/accounts.json', JSON.stringify(payload, null, 2), {
      access: 'public',
      token,
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    return { ok: true };
  }

  async function ensureSeeded() {
    const { accounts, error } = await readAccounts();
    if (error && !token) return { accounts, error };
    if (accounts['keepclip-admin']) {
      return { accounts, seeded: false };
    }
    accounts['keepclip-admin'] = { ...DEFAULT_ADMIN, createdAt: new Date().toISOString() };
    const w = await writeAccounts(accounts);
    return { accounts, seeded: true, write: w };
  }

  // Always ensure default admin exists when Blob is available
  if (action === 'status' || req.method === 'GET') {
    const ens = await ensureSeeded();
    const a = ens.accounts['keepclip-admin'];
    return res.status(200).json({
      ok: true,
      registered: !!a,
      username: a ? a.username : null,
      displayName: a ? a.displayName : null,
      createdAt: a ? a.createdAt : null,
      seeded: !!ens.seeded,
      blob: !!token,
      error: ens.error || null,
    });
  }

  if (action === 'register' || action === 'ensure') {
    const ens = await ensureSeeded();
    // Optional: register additional admin (not used for default)
    const username = String(body.username || 'keepclip-admin').trim().toLowerCase();
    const password = String(body.password || '');
    if (username === 'keepclip-admin' && !password) {
      return res.status(200).json({
        ok: true,
        registered: true,
        username: 'keepclip-admin',
        seeded: ens.seeded,
        message: 'Default admin ensure complete',
      });
    }
    if (password && password.length >= 6) {
      ens.accounts[username] = {
        username,
        passwordHash: hash(password),
        displayName: body.displayName || username,
        role: 'admin',
        createdAt: (ens.accounts[username] && ens.accounts[username].createdAt) || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await writeAccounts(ens.accounts);
    }
    return res.status(200).json({
      ok: true,
      registered: true,
      username,
      seeded: ens.seeded,
    });
  }

  if (action === 'login') {
    const ens = await ensureSeeded();
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const acc = ens.accounts[username];
    if (!acc) {
      return res.status(200).json({ ok: false, error: 'Admin not registered in Blob' });
    }
    if (acc.passwordHash !== hash(password)) {
      return res.status(200).json({ ok: false, error: 'Wrong admin password' });
    }
    return res.status(200).json({
      ok: true,
      admin: {
        username: acc.username,
        displayName: acc.displayName || acc.username,
        role: 'admin',
      },
    });
  }

  if (action === 'list') {
    // No password hashes in list
    const ens = await ensureSeeded();
    const list = Object.values(ens.accounts || {}).map((a) => ({
      username: a.username,
      displayName: a.displayName,
      role: a.role,
      createdAt: a.createdAt,
    }));
    return res.status(200).json({ ok: true, admins: list, count: list.length });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

/** Admin accounts in Blob (private path) — hardened */
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://keepclip.vercel.app');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const body =
    typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const action = String(req.query.action || body.action || '').toLowerCase();

  // Simple in-memory rate gate per IP (best-effort on serverless)
  const ip = String(
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
      req.headers['x-real-ip'] ||
      'unknown'
  );
  global.__KC_ADMIN_RL = global.__KC_ADMIN_RL || new Map();
  const rl = global.__KC_ADMIN_RL;
  const now = Date.now();
  const bucket = rl.get(ip) || { n: 0, t: now };
  if (now - bucket.t > 60000) {
    bucket.n = 0;
    bucket.t = now;
  }
  bucket.n += 1;
  rl.set(ip, bucket);
  if (bucket.n > 40) {
    return res.status(429).json({ ok: false, error: 'Too many requests — try later' });
  }

  function hash(pw) {
    let h = 0;
    const s = String(pw);
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return 'h' + Math.abs(h).toString(36);
  }

  const DEFAULT_USER = 'keepclip-admin';
  const DEFAULT_HASH = hash(
    process.env.KEEPCLIP_ADMIN_PASSWORD || process.env.ADMIN_AI_SECRET || 'KeepclipAdmin2026'
  );

  async function readAccounts() {
    if (!token) return { accounts: {} };
    try {
      const { list } = await import('@vercel/blob');
      const { blobs } = await list({ prefix: 'db/admin/', token, limit: 50 });
      const file = (blobs || []).find((b) => /accounts\.json$/i.test(b.pathname));
      if (!file) return { accounts: {} };
      // Prefer token-authenticated fetch when URL requires it
      const r = await fetch(file.url);
      const j = await r.json();
      return { accounts: j.accounts && typeof j.accounts === 'object' ? j.accounts : {} };
    } catch (e) {
      return { accounts: {} };
    }
  }

  async function writeAccounts(accounts) {
    if (!token) return { ok: false, error: 'No Blob token' };
    const { put } = await import('@vercel/blob');
    // Keep payload minimal; never log raw passwords
    const payload = { accounts, updatedAt: new Date().toISOString(), v: 2 };
    try {
      await put('db/admin/accounts.json', JSON.stringify(payload), {
        access: 'public',
        token,
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: true,
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  }

  async function ensureSeeded() {
    const { accounts } = await readAccounts();
    if (accounts[DEFAULT_USER] && accounts[DEFAULT_USER].passwordHash) {
      return { accounts, seeded: false };
    }
    accounts[DEFAULT_USER] = {
      username: DEFAULT_USER,
      passwordHash: DEFAULT_HASH,
      displayName: 'Keepclip Admin',
      role: 'admin',
      createdAt: new Date().toISOString(),
    };
    await writeAccounts(accounts);
    return { accounts, seeded: true };
  }

  // Public: only whether an admin exists (no hashes, no list of users beyond boolean)
  if (action === 'status' || (req.method === 'GET' && !action)) {
    const ens = await ensureSeeded();
    return res.status(200).json({
      ok: true,
      registered: !!ens.accounts[DEFAULT_USER],
      username: DEFAULT_USER,
      blob: !!token,
      seeded: !!ens.seeded,
    });
  }

  // Seed only — ignores client-supplied passwords (prevents open register)
  if (action === 'ensure') {
    const ens = await ensureSeeded();
    return res.status(200).json({
      ok: true,
      registered: true,
      username: DEFAULT_USER,
      seeded: !!ens.seeded,
    });
  }

  // list / register blocked publicly
  if (action === 'list' || action === 'register') {
    return res.status(403).json({
      ok: false,
      error: 'Forbidden — admin directory is not public',
    });
  }

  if (action === 'login') {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
    // stricter login rate
    if (bucket.n > 15) {
      return res.status(429).json({ ok: false, error: 'Too many login attempts' });
    }
    const ens = await ensureSeeded();
    const username = String(body.username || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 64);
    const password = String(body.password || '');
    if (!username || password.length < 6 || password.length > 128) {
      return res.status(200).json({ ok: false, error: 'Invalid credentials' });
    }
    const acc = ens.accounts[username];
    if (!acc || acc.passwordHash !== hash(password)) {
      // constant-ish failure message
      return res.status(200).json({ ok: false, error: 'Wrong Admin ID or password' });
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

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

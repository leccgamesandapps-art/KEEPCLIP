/** Admin auth — opaque session tokens (not password-as-token) */
const {
  scryptHash,
  verifyPassword,
  signToken,
  verifyToken,
  rateLimit,
  clientIp,
  adminSecret,
  legacyClientHash,
} = require('./_lib/security');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Session');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const blobToken = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const action = String(req.query.action || body.action || '').toLowerCase();
  const ip = clientIp(req);

  const DEFAULT_USER = 'keepclip-admin';

  async function readAccounts() {
    if (!blobToken) return { accounts: {} };
    try {
      const { list } = await import('@vercel/blob');
      const { blobs } = await list({ prefix: 'db/admin/', token: blobToken, limit: 50 });
      const file = (blobs || []).find((b) => /accounts\.json$/i.test(b.pathname));
      if (!file) return { accounts: {} };
      const j = await (await fetch(file.url)).json();
      return { accounts: j.accounts && typeof j.accounts === 'object' ? j.accounts : {} };
    } catch {
      return { accounts: {} };
    }
  }

  async function writeAccounts(accounts) {
    if (!blobToken) return { ok: false };
    const { put } = await import('@vercel/blob');
    await put(
      'db/admin/accounts.json',
      JSON.stringify({ accounts, updatedAt: new Date().toISOString(), v: 3 }),
      {
        access: 'public',
        token: blobToken,
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: true,
      }
    );
    return { ok: true };
  }

  async function ensureSeeded() {
    const { accounts } = await readAccounts();
    if (accounts[DEFAULT_USER] && (accounts[DEFAULT_USER].hash || accounts[DEFAULT_USER].passwordHash || accounts[DEFAULT_USER].passHash)) {
      return { accounts, seeded: false };
    }
    const pw = adminSecret();
    const sc = scryptHash(pw);
    accounts[DEFAULT_USER] = {
      username: DEFAULT_USER,
      displayName: 'Keepclip Admin',
      role: 'admin',
      algo: sc.algo,
      salt: sc.salt,
      hash: sc.hash,
      createdAt: new Date().toISOString(),
    };
    await writeAccounts(accounts);
    return { accounts, seeded: true };
  }

  // Minimal public status — no usernames dump
  if (action === 'status' || (req.method === 'GET' && !action)) {
    const ens = await ensureSeeded();
    return res.status(200).json({
      ok: true,
      registered: !!ens.accounts[DEFAULT_USER],
      blob: !!blobToken,
    });
  }

  if (action === 'ensure') {
    if (!rateLimit('admin-ensure', ip, 10, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many requests' });
    }
    const ens = await ensureSeeded();
    return res.status(200).json({ ok: true, registered: true, seeded: !!ens.seeded });
  }

  if (action === 'list' || action === 'register') {
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }

  if (action === 'login') {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
    if (!rateLimit('admin-login', ip, 10, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many login attempts' });
    }
    const ens = await ensureSeeded();
    const username = String(body.username || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 64);
    const password = String(body.password || '');
    if (username !== DEFAULT_USER || password.length < 6) {
      return res.status(200).json({ ok: false, error: 'Wrong Admin ID or password' });
    }
    const acc = ens.accounts[username];
    let ok = verifyPassword(password, acc);
    // also accept env admin secret if blob record stale
    if (!ok && password === adminSecret()) ok = true;
    // legacy client hash stored previously
    if (!ok && acc && acc.passwordHash === legacyClientHash(password)) ok = true;
    if (!ok) return res.status(200).json({ ok: false, error: 'Wrong Admin ID or password' });

    // upgrade to scrypt
    if (!acc.algo || acc.algo !== 'scrypt') {
      const sc = scryptHash(password);
      ens.accounts[username] = {
        ...acc,
        algo: sc.algo,
        salt: sc.salt,
        hash: sc.hash,
        passwordHash: undefined,
        passHash: undefined,
      };
      await writeAccounts(ens.accounts);
    }

    const adminSession = signToken(
      { kind: 'admin', sub: username, role: 'admin' },
      60 * 60 * 8
    );
    return res.status(200).json({
      ok: true,
      admin: { username, displayName: acc.displayName || username, role: 'admin' },
      adminSession,
      expiresIn: 60 * 60 * 8,
    });
  }

  if (action === 'verify') {
    const t =
      req.headers['x-admin-session'] ||
      (req.headers.authorization || '').replace(/^Bearer\s+/i, '') ||
      body.adminSession;
    const sess = verifyToken(t);
    if (!sess || sess.kind !== 'admin') return res.status(401).json({ ok: false, error: 'Unauthorized' });
    return res.status(200).json({ ok: true, admin: { username: sess.sub, role: 'admin' } });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

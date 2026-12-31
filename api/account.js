/** Keepclip user accounts — scrypt + signed session tokens */
const crypto = require('crypto');
const {
  scryptHash,
  verifyPassword,
  signToken,
  verifyToken,
  getBearer,
  rateLimit,
  clientIp,
} = require('./_lib/security');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Session-Token');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const action = String(req.query.action || body.action || '').toLowerCase();
  const ip = clientIp(req);

  const EMAIL_TO_ID = {
    'leccgamesandapps@gmail.com': '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
    'myhackercocobean@gmail.com': '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
  };

  function idFor(email) {
    return EMAIL_TO_ID[String(email || '').trim().toLowerCase()] || null;
  }

  async function readJson(path) {
    if (!token) return null;
    const { list } = await import('@vercel/blob');
    const { blobs } = await list({ prefix: path, token, limit: 8 });
    const file = (blobs || []).find(
      (b) => b.pathname === path || b.pathname.endsWith('/' + path.split('/').pop())
    );
    if (!file) return null;
    return await (await fetch(file.url)).json();
  }

  async function writeJson(path, data) {
    if (!token) return { ok: false, error: 'No Blob token' };
    const { put } = await import('@vercel/blob');
    await put(path, JSON.stringify(data), {
      access: 'public',
      token,
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    return { ok: true };
  }

  if (!token) return res.status(503).json({ ok: false, error: 'Storage offline' });

  if (action === 'me') {
    const sess = verifyToken(getBearer(req) || body.sessionToken);
    if (!sess || sess.kind !== 'user') return res.status(401).json({ ok: false, error: 'Unauthorized' });
    return res.status(200).json({
      ok: true,
      accountId: sess.sub,
      email: sess.email || null,
      displayName: sess.name || null,
    });
  }

  if (action === 'register' || action === 'ensure' || action === 'login') {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
    if (!rateLimit('acct', ip, 20, 60000)) {
      return res.status(429).json({ ok: false, error: 'Too many attempts' });
    }

    const email = String(body.email || body.username || '')
      .trim()
      .toLowerCase();
    const password = String(body.password || body.passphrase || '');
    const displayName = String(body.displayName || body.name || email.split('@')[0] || 'User').slice(0, 80);

    if (!email || email.length < 3 || !email.includes('@')) {
      return res.status(400).json({ ok: false, error: 'Valid email required' });
    }
    if (!password || password.length < 6 || password.length > 128) {
      return res.status(400).json({ ok: false, error: 'Password must be 6–128 characters' });
    }

    const mapped = idFor(email);
    let accountId = mapped;
    if (!accountId) {
      const idx = await readJson(`db/accounts/by-email/${encodeURIComponent(email)}.json`);
      if (idx && idx.accountId) accountId = idx.accountId;
    }

    const path = accountId ? `db/accounts/${accountId}.json` : null;
    let existing = path ? await readJson(path) : null;

    if (action === 'login' || (action === 'ensure' && existing)) {
      if (!existing || !verifyPassword(password, existing)) {
        return res.status(401).json({ ok: false, error: 'Wrong email or password' });
      }
      // upgrade weak hash to scrypt on successful login
      if (existing.algo !== 'scrypt') {
        const sc = scryptHash(password);
        existing = {
          ...existing,
          algo: sc.algo,
          salt: sc.salt,
          hash: sc.hash,
          passHash: undefined,
          passwordHash: undefined,
          upgradedAt: new Date().toISOString(),
        };
        await writeJson(`db/accounts/${existing.accountId || accountId}.json`, existing);
      }
      const aid = existing.accountId || accountId;
      const sessionToken = signToken(
        { kind: 'user', sub: aid, email: existing.email || email, name: existing.displayName || displayName },
        60 * 60 * 24 * 14
      );
      return res.status(200).json({
        ok: true,
        accountId: aid,
        email: existing.email || email,
        displayName: existing.displayName || displayName,
        sessionToken,
        expiresIn: 60 * 60 * 24 * 14,
      });
    }

    // register
    if (existing) {
      return res.status(409).json({ ok: false, error: 'Account already exists — log in' });
    }
    accountId = mapped || crypto.randomUUID();
    const sc = scryptHash(password);
    const record = {
      accountId,
      email,
      displayName,
      algo: sc.algo,
      salt: sc.salt,
      hash: sc.hash,
      createdAt: new Date().toISOString(),
    };
    await writeJson(`db/accounts/${accountId}.json`, record);
    await writeJson(`db/accounts/by-email/${encodeURIComponent(email)}.json`, { accountId, email });
    const sessionToken = signToken(
      { kind: 'user', sub: accountId, email, name: displayName },
      60 * 60 * 24 * 14
    );
    return res.status(200).json({
      ok: true,
      accountId,
      email,
      displayName,
      sessionToken,
      seeded: true,
      expiresIn: 60 * 60 * 24 * 14,
    });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

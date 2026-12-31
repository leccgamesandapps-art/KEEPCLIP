/** Server Keepclip ID accounts (previous-style SHA256) — additive to local vault */
const crypto = require('crypto');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const action = String(req.query.action || body.action || '').toLowerCase();

  const EMAIL_TO_ID = {
    'leccgamesandapps@gmail.com': '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
    'myhackercocobean@gmail.com': '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
  };

  function hashPass(email, password) {
    return crypto
      .createHash('sha256')
      .update(String(email).toLowerCase() + ':' + String(password) + ':keepclip')
      .digest('hex');
  }

  function idFor(email) {
    const em = String(email || '').trim().toLowerCase();
    return EMAIL_TO_ID[em] || null;
  }

  async function readUser(path) {
    if (!token) return null;
    const { list } = await import('@vercel/blob');
    const { blobs } = await list({ prefix: path, token, limit: 5 });
    const file = (blobs || []).find((b) => b.pathname === path || b.pathname.endsWith(path));
    if (!file) return null;
    return await (await fetch(file.url)).json();
  }

  async function writeUser(path, data) {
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

  if (!token) {
    return res.status(200).json({ ok: false, error: 'Storage offline' });
  }

  if (action === 'register' || action === 'ensure') {
    const email = String(body.email || body.username || '')
      .trim()
      .toLowerCase();
    const password = String(body.password || body.passphrase || '');
    const displayName = String(body.displayName || body.name || email.split('@')[0] || 'User').slice(0, 80);
    if (!email || email.length < 3) return res.status(400).json({ ok: false, error: 'Email required' });
    if (!password || password.length < 6) {
      return res.status(400).json({ ok: false, error: 'Password must be at least 6 characters' });
    }

    const mapped = idFor(email);
    const accountId = mapped || crypto.randomUUID();
    const path = `db/accounts/${accountId}.json`;
    const existing = await readUser(path);
    const passHash = hashPass(email, password);

    if (existing && existing.passHash) {
      if (existing.passHash !== passHash) {
        return res.status(401).json({ ok: false, error: 'Invalid credentials' });
      }
      return res.status(200).json({
        ok: true,
        accountId: existing.accountId || accountId,
        email: existing.email || email,
        displayName: existing.displayName || displayName,
        createdAt: existing.createdAt,
        mapped: !!mapped,
      });
    }

    const record = {
      accountId,
      email,
      displayName,
      passHash,
      createdAt: new Date().toISOString(),
      role: mapped ? 'creator' : 'user',
    };
    await writeUser(path, record);
    // email index for login lookup
    await writeUser(`db/accounts/by-email/${encodeURIComponent(email)}.json`, {
      accountId,
      email,
    });
    return res.status(200).json({
      ok: true,
      accountId,
      email,
      displayName,
      createdAt: record.createdAt,
      seeded: true,
      mapped: !!mapped,
    });
  }

  if (action === 'login') {
    const email = String(body.email || body.username || '')
      .trim()
      .toLowerCase();
    const password = String(body.password || body.passphrase || '');
    if (!email || !password) return res.status(400).json({ ok: false, error: 'Email and password required' });

    let accountId = idFor(email);
    if (!accountId) {
      const idx = await readUser(`db/accounts/by-email/${encodeURIComponent(email)}.json`);
      if (idx && idx.accountId) accountId = idx.accountId;
    }
    if (!accountId) {
      return res.status(401).json({ ok: false, error: 'Wrong email or password' });
    }
    const existing = await readUser(`db/accounts/${accountId}.json`);
    if (!existing || existing.passHash !== hashPass(email, password)) {
      // also try email field mismatch on mapped accounts with stored email
      if (!existing || existing.passHash !== hashPass(existing.email || email, password)) {
        return res.status(401).json({ ok: false, error: 'Wrong email or password' });
      }
    }
    return res.status(200).json({
      ok: true,
      accountId: existing.accountId || accountId,
      email: existing.email || email,
      displayName: existing.displayName || email.split('@')[0],
      role: existing.role || 'user',
    });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

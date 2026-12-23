module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();
  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const action = String(req.query.action || '').toLowerCase();
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const userId = String(body.userId || req.query.userId || '').trim();

  if (action === 'ensure' || action === 'identity') {
    if (!userId) return res.status(400).json({ ok: false, error: 'userId required' });
    if (!token) {
      return res.status(200).json({ ok: true, created: false, user: { userId, cloud: 'local' } });
    }
    const { list, put } = require('@vercel/blob');
    const listed = await list({ prefix: `db/users/${userId}.json`, token });
    if (listed.blobs[0]?.url) {
      const data = await (await fetch(listed.blobs[0].url)).json();
      return res.status(200).json({ ok: true, created: false, user: data });
    }
    const user = {
      userId,
      email: body.email || null,
      displayName: body.displayName || null,
      createdAt: new Date().toISOString(),
      version: 'V1 A1.0.0',
    };
    await put(`db/users/${userId}.json`, JSON.stringify(user), {
      access: 'public',
      contentType: 'application/json',
      token,
      addRandomSuffix: false,
    });
    return res.status(200).json({ ok: true, created: true, user });
  }

  if (action === 'preserved') {
    return res.status(200).json({
      ok: true,
      ids: [
        '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
        '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
      ],
    });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

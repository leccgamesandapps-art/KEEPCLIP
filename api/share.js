const { list, put } = require('@vercel/blob');

function code() {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

function shareUrlsFor(req, c) {
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const current = host ? `${proto}://${host}/share/${c}` : null;
  return {
    current,
    vercel: `https://keepclip.vercel.app/share/${c}`,
    duckdns: `https://keepclip.duckdns.org/share/${c}`,
    netlify: `https://tiktok-integration-website.netlify.app/share/${c}`,
  };
}

function safeUrl(u) {
  const s = String(u || '').trim().slice(0, 2000);
  if (!/^https:\/\//i.test(s)) return '';
  // block javascript: and data:
  if (/^(javascript|data|vbscript):/i.test(s)) return '';
  return s;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://keepclip.vercel.app');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const action = String(req.query.action || '').toLowerCase();
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

  const ip = String(
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown'
  );
  global.__KC_SHARE_RL = global.__KC_SHARE_RL || new Map();
  const rl = global.__KC_SHARE_RL;
  const now = Date.now();
  const b = rl.get(ip) || { n: 0, t: now };
  if (now - b.t > 60000) {
    b.n = 0;
    b.t = now;
  }
  b.n += 1;
  rl.set(ip, b);

  if (action === 'public' || action === 'get') {
    const c = String(req.query.code || body.code || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 24);
    if (!c) return res.status(400).json({ ok: false, error: 'code required' });
    if (!token) return res.status(200).json({ ok: false, error: 'Storage offline' });
    const listed = await list({ prefix: `db/shares/${c}.json`, token });
    if (!listed.blobs[0]?.url) return res.status(404).json({ ok: false, error: 'Not found' });
    const share = await (await fetch(listed.blobs[0].url)).json();
    return res.status(200).json({
      ok: true,
      share: {
        code: share.code,
        title: share.title,
        platform: share.platform,
        url: share.url,
        thumb: share.thumb,
        author: share.author,
        mediaType: share.mediaType,
      },
    });
  }

  if (action === 'create') {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
    if (b.n > 20) return res.status(429).json({ ok: false, error: 'Rate limit — slow down' });
    const url = safeUrl(body.url);
    if (!url) {
      return res.status(400).json({ ok: false, error: 'Valid https url required' });
    }
    const c = code();
    const share = {
      code: c,
      yourCode: c,
      url,
      platform: String(body.platform || 'web').slice(0, 32),
      title: String(body.title || '').slice(0, 200),
      author: String(body.author || '').slice(0, 120),
      thumb: safeUrl(body.thumb) || String(body.thumb || '').slice(0, 500),
      mediaType: String(body.mediaType || 'unknown').slice(0, 32),
      playUrl: safeUrl(body.playUrl),
      userId: body.userId ? String(body.userId).slice(0, 80) : null,
      createdAt: new Date().toISOString(),
    };
    const urls = shareUrlsFor(req, c);
    if (token) {
      await put(`db/shares/${c}.json`, JSON.stringify(share), {
        access: 'public',
        contentType: 'application/json',
        token,
        addRandomSuffix: false,
        allowOverwrite: false,
      });
    }
    return res.status(200).json({ ok: true, code: c, yourCode: c, share, urls });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

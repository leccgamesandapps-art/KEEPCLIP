const { list, put } = require('@vercel/blob');

function code() {
  return Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6);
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

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const action = String(req.query.action || body.action || '').toLowerCase();

  // —— original public lookup (kept) + extra: also accept action=get ——
  if (action === 'public' || action === 'get') {
    const c = String(req.query.code || body.code || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    if (!c) return res.status(400).json({ ok: false, error: 'code required' });
    if (!token) return res.status(200).json({ ok: false, error: 'Storage offline' });
    const listed = await list({ prefix: `db/shares/${c}.json`, token });
    if (!listed.blobs[0] || !listed.blobs[0].url) {
      return res.status(404).json({ ok: false, error: 'Not found' });
    }
    const share = await (await fetch(listed.blobs[0].url)).json();
    const urls = shareUrlsFor(req, share.code || c);
    // original shape + extras (urls) — nothing removed
    return res.status(200).json({
      ok: true,
      share,
      urls,
      // flat fields so older share.html still works
      code: share.code,
      yourCode: share.yourCode || share.code,
      url: share.url,
      platform: share.platform,
      title: share.title,
      author: share.author,
      thumb: share.thumb,
      playUrl: share.playUrl,
      mediaType: share.mediaType,
      images: share.images || [],
    });
  }

  // —— original create (kept) + store playUrl/images if present ——
  if (action === 'create') {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
    const c = code();
    const share = {
      code: c,
      yourCode: c,
      url: body.url || '',
      platform: body.platform || 'web',
      title: body.title || '',
      author: body.author || '',
      thumb: body.thumb || '',
      mediaType: body.mediaType || 'unknown',
      playUrl: body.playUrl || '',
      images: Array.isArray(body.images) ? body.images : [],
      userId: body.userId || null,
      createdAt: new Date().toISOString(),
    };
    const urls = shareUrlsFor(req, c);
    if (token) {
      await put(`db/shares/${c}.json`, JSON.stringify(share), {
        access: 'public',
        contentType: 'application/json',
        token,
        addRandomSuffix: false,
      });
    }
    return res.status(200).json({
      ok: true,
      code: c,
      yourCode: c,
      share,
      urls,
    });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

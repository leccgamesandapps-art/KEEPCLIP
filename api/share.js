const crypto = require('crypto');
const { list, put } = require('@vercel/blob');

/** YourCode like previous: KC + hex (extend, not remove) */
function makeYourCode() {
  return 'KC' + crypto.randomBytes(4).toString('hex').toUpperCase();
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

  if (action === 'public' || action === 'get') {
    const c = String(req.query.code || body.code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!c) return res.status(400).json({ ok: false, error: 'code required' });
    if (!token) return res.status(200).json({ ok: false, error: 'Storage offline' });
    // try new path and legacy lowercase path
    const prefixes = [`db/shares/${c}.json`, `db/shares/${c.toLowerCase()}.json`, `shares/${c}.json`];
    let share = null;
    for (const path of prefixes) {
      const listed = await list({ prefix: path, token, limit: 5 });
      const blob = listed.blobs && listed.blobs.find((b) => b.pathname === path || b.pathname.endsWith(path.split('/').pop()));
      if (blob && blob.url) {
        share = await (await fetch(blob.url)).json();
        break;
      }
    }
    if (!share) return res.status(404).json({ ok: false, error: 'Not found' });
    const code = share.code || share.yourCode || c;
    const urls = shareUrlsFor(req, code);
    return res.status(200).json({
      ok: true,
      share,
      urls,
      code,
      yourCode: share.yourCode || code,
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

  if (action === 'create') {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
    const c = makeYourCode();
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
      // index by user for "my shares" (additive)
      if (share.userId) {
        try {
          const idxPath = `db/shares/by-user/${share.userId}.json`;
          let idx = { userId: share.userId, codes: [] };
          const listed = await list({ prefix: idxPath, token, limit: 3 });
          const blob = listed.blobs && listed.blobs[0];
          if (blob) idx = await (await fetch(blob.url)).json();
          idx.codes = Array.isArray(idx.codes) ? idx.codes : [];
          if (idx.codes.indexOf(c) < 0) idx.codes.unshift(c);
          idx.codes = idx.codes.slice(0, 100);
          idx.updatedAt = new Date().toISOString();
          await put(idxPath, JSON.stringify(idx), {
            access: 'public',
            contentType: 'application/json',
            token,
            addRandomSuffix: false,
            allowOverwrite: true,
          });
        } catch (e) {}
      }
    }
    return res.status(200).json({ ok: true, code: c, yourCode: c, share, urls });
  }

  // Additive: list my share codes
  if (action === 'mine') {
    const userId = String(body.userId || req.query.userId || '').trim();
    if (!userId) return res.status(400).json({ ok: false, error: 'userId required' });
    if (!token) return res.status(200).json({ ok: true, codes: [] });
    const idxPath = `db/shares/by-user/${userId}.json`;
    const listed = await list({ prefix: idxPath, token, limit: 3 });
    if (!listed.blobs || !listed.blobs[0]) return res.status(200).json({ ok: true, codes: [] });
    const idx = await (await fetch(listed.blobs[0].url)).json();
    return res.status(200).json({ ok: true, codes: idx.codes || [], updatedAt: idx.updatedAt || null });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

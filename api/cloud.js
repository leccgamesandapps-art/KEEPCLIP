module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const action = String(req.query.action || '').toLowerCase();
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const userId = String(body.userId || req.query.userId || '').trim();

  const PRESERVED = [
    '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
    '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
  ];

  if (action === 'ensure' || action === 'identity') {
    if (!userId) return res.status(400).json({ ok: false, error: 'userId required' });
    if (!token) {
      return res.status(200).json({ ok: true, created: false, user: { userId, cloud: 'local' } });
    }
    const { list, put } = require('@vercel/blob');
    const listed = await list({ prefix: `db/users/${userId}.json`, token });
    if (listed.blobs[0] && listed.blobs[0].url) {
      const data = await (await fetch(listed.blobs[0].url)).json();
      return res.status(200).json({ ok: true, created: false, user: data });
    }
    const user = {
      userId,
      email: body.email || null,
      displayName: body.displayName || null,
      createdAt: new Date().toISOString(),
      version: 'V1.0.0',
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
    return res.status(200).json({ ok: true, ids: PRESERVED });
  }

  /** Load library index from Blob for an ownerId (userId or cloudId_s1 / s2). */
  async function loadOwnerLibrary(ownerId) {
    if (!token || !ownerId) return { ownerId, items: [], count: 0 };
    const { list } = require('@vercel/blob');
    const out = [];
    try {
      const listedIdx = await list({ prefix: `users/${ownerId}/index.json`, token });
      const idxBlob = (listedIdx.blobs || []).find(function (b) {
        return b.pathname && b.pathname.endsWith('index.json');
      });
      if (idxBlob && idxBlob.url) {
        const data = await (await fetch(idxBlob.url)).json();
        const items = (data && data.items) || {};
        for (const [vid, item] of Object.entries(items)) {
          const meta = (item && item.meta) || {};
          const files = (item && item.files) || {};
          const thumb =
            files.cover ||
            files['cover.jpg'] ||
            files['cover.webp'] ||
            files['cover.png'] ||
            files.img_0 ||
            meta.thumb ||
            meta.coverUrl ||
            '';
          const play =
            files.video ||
            files['video.mp4'] ||
            meta.playUrl ||
            meta.downloadUrl ||
            '';
          out.push({
            id: String(vid),
            url: meta.url || meta.permalink || meta.sourceUrl || '',
            platform: String(meta.platform || meta.source || 'web').toLowerCase(),
            title: meta.title || meta.desc || meta.description || String(vid),
            author: meta.author || meta.authorName || meta.username || '',
            thumb: thumb,
            mediaType: meta.mediaType || (play ? 'video' : thumb ? 'image' : 'unknown'),
            playUrl: play,
            images: Array.isArray(meta.images) ? meta.images : [],
            yourCode: meta.yourCode || null,
            shareCode: meta.shareCode || null,
            savedAt: (item && item.updatedAt) || meta.savedAt || new Date().toISOString(),
            ownerId: ownerId,
            fromBlob: true,
          });
        }
      }
    } catch (e) {
      console.warn('loadOwnerLibrary', ownerId, e && e.message);
    }
    return { ownerId, items: out, count: out.length };
  }

  /** Transfer: pull cloud libraries for a Keepclip user (both server cloud ids + userId). */
  if (action === 'transfer' || action === 'library') {
    if (!token) {
      return res.status(200).json({ ok: false, error: 'Blob token missing', items: [] });
    }
    const { list } = require('@vercel/blob');
    let user = null;
    const uid = userId || String(req.query.ownerId || '').trim();
    if (uid) {
      try {
        const listed = await list({ prefix: `db/users/${uid}.json`, token });
        if (listed.blobs[0] && listed.blobs[0].url) {
          user = await (await fetch(listed.blobs[0].url)).json();
        }
      } catch (e) {}
    }

    const owners = [];
    if (uid) owners.push(uid);
    if (user && user.cloudId_s1) owners.push(user.cloudId_s1);
    if (user && user.cloudId_s2) owners.push(user.cloudId_s2);
    // also try known cloud ids from identity for creator account
    if (uid === '27e4886e-e9cf-4e7d-8640-a08b81b5be86') {
      owners.push('kc1_sesf3ej84w', 'kc2_wcp7j6ex5x');
    }
    const unique = [...new Set(owners.filter(Boolean))];

    const merged = [];
    const seen = new Set();
    const sources = [];
    for (const oid of unique) {
      const lib = await loadOwnerLibrary(oid);
      sources.push({ ownerId: oid, count: lib.count });
      for (const it of lib.items) {
        const key = (it.url || '') + '|' + it.id;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(it);
      }
    }

    return res.status(200).json({
      ok: true,
      userId: uid || null,
      user: user,
      sources: sources,
      count: merged.length,
      items: merged,
    });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

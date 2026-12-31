module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Session-Token');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const action = String(req.query.action || '').toLowerCase();
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const userId = String(body.userId || req.query.userId || '').trim();

  let sessionUser = null;
  try {
    const { verifyToken, getBearer } = require('./_lib/security');
    sessionUser = verifyToken(getBearer(req) || body.sessionToken);
  } catch (e) {}
  function requireOwner(uid) {
    if (!uid) return { ok: false, error: 'userId required', status: 400 };
    if (!sessionUser || sessionUser.kind !== 'user') {
      return { ok: false, error: 'Session required', status: 401 };
    }
    if (String(sessionUser.sub) !== String(uid)) {
      return { ok: false, error: 'Forbidden — ownership mismatch', status: 403 };
    }
    return { ok: true };
  }

  const PRESERVED = [
    '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
    '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
  ];

  const EMAIL_TO_ID = {
    'leccgamesandapps@gmail.com': '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
    'myhackercocobean@gmail.com': '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
  };

  function pickFile(files, names) {
    if (!files) return '';
    for (const n of names) {
      if (files[n]) return files[n];
    }
    return '';
  }

  function inferPlatformAndUrl(vid, meta, files) {
    const m = meta || {};
    let platform = String(m.platform || m.source || '').toLowerCase();
    let url = m.url || m.permalink || m.sourceUrl || m.link || '';
    const id = String(vid || m.videoId || '');

    if (!platform) {
      if (/^\d{15,}$/.test(id)) platform = 'tiktok';
      else if (/^[A-Za-z0-9_-]{8,14}$/.test(id) && !/^\d+$/.test(id)) platform = 'instagram';
      else if (files && (files.img_0 || files['img_0.jpg'])) platform = 'instagram';
      else if (files && (files.video || files['video.mp4'])) platform = 'tiktok';
      else platform = 'web';
    }

    if (!url && id) {
      if (platform === 'tiktok') url = 'https://www.tiktok.com/@/video/' + id;
      else if (platform === 'instagram') {
        const hasVideo = !!(files && (files.video || files['video.mp4']));
        url = hasVideo
          ? 'https://www.instagram.com/reel/' + id + '/'
          : 'https://www.instagram.com/p/' + id + '/';
      } else if (platform === 'youtube') url = 'https://www.youtube.com/watch?v=' + id;
      else if (platform === 'threads') url = 'https://www.threads.net/@/post/' + id;
    }

    const title =
      m.title || m.caption || m.desc || m.description ||
      (platform + ' ' + id).trim();
    const author = m.author || m.authorName || m.username || '';

    return { platform, url, title, author };
  }

  if (action === 'ensure' || action === 'identity') {
    if (!userId) return res.status(400).json({ ok: false, error: 'userId required' });
    {
      const gate = requireOwner(userId);
      if (!gate.ok) return res.status(gate.status || 401).json({ ok: false, error: gate.error });
    }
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
      email: body.email ? String(body.email).trim().toLowerCase() : null,
      displayName: body.displayName || null,
      createdAt: new Date().toISOString(),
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
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }

  async function loadOwnerLibrary(ownerId) {
    const out = [];
    if (!token || !ownerId) return { ownerId, items: out, count: 0 };
    const { list } = require('@vercel/blob');
    try {
      const listedIdx = await list({ prefix: `users/${ownerId}/index.json`, token });
      const idxBlob = (listedIdx.blobs || []).find(function (b) {
        return b.pathname === `users/${ownerId}/index.json`;
      });
      if (!idxBlob) return { ownerId, items: out, count: 0 };
      const index = await (await fetch(idxBlob.url)).json();
      const items = Array.isArray(index.items) ? index.items : Array.isArray(index) ? index : [];
      for (const item of items) {
        const vid = item.id || item.videoId || item.key;
        if (!vid) continue;
        const meta = item.meta || item || {};
        const files = item.files || {};
        const inferred = inferPlatformAndUrl(vid, meta, files);
        const play = pickFile(files, ['video.mp4', 'video', 'play.mp4']);
        const thumb = pickFile(files, ['cover.webp', 'cover.jpg', 'cover.png', 'thumb.webp', 'thumb.jpg']) || meta.thumb || '';
        const images = [];
        for (let i = 0; i < 20; i++) {
          const u = pickFile(files, ['img_' + i + '.webp', 'img_' + i + '.jpg', 'img_' + i + '.png', 'img_' + i]);
          if (u) images.push(u);
        }
        out.push({
          id: String(vid),
          url: inferred.url,
          platform: inferred.platform,
          title: inferred.title,
          author: inferred.author,
          thumb: thumb,
          mediaType: meta.mediaType || (play ? 'video' : images.length ? 'carousel' : thumb ? 'image' : 'unknown'),
          playUrl: play,
          images: images,
          yourCode: meta.yourCode || null,
          shareCode: meta.shareCode || null,
          savedAt: (item && item.updatedAt) || meta.savedAt || new Date().toISOString(),
          ownerId: ownerId,
          fromBlob: true,
          files: files,
        });
      }
    } catch (e) {
      console.warn('loadOwnerLibrary', ownerId, e && e.message);
    }
    return { ownerId, items: out, count: out.length };
  }

  if (action === 'transfer' || action === 'library') {
    let _uid = userId || String(req.query.ownerId || '').trim();
    if (!_uid && body.email) {
      const em = String(body.email).trim().toLowerCase();
      if (EMAIL_TO_ID[em]) _uid = EMAIL_TO_ID[em];
    }
    {
      const gate = requireOwner(_uid);
      if (!gate.ok) return res.status(gate.status || 401).json({ ok: false, error: gate.error });
    }
    if (!token) {
      return res.status(200).json({ ok: false, error: 'No Blob token', items: [] });
    }
    const lib = await loadOwnerLibrary(_uid);
    return res.status(200).json({
      ok: true,
      userId: _uid || null,
      items: lib.items,
      count: lib.count,
    });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

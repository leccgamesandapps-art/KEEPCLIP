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

  /** Fixed email → Keepclip ID map (from previous repo / password manager accounts). */
  const EMAIL_TO_ID = {
    'leccgamesandapps@gmail.com': '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
    'myhackercocobean@gmail.com': '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
  };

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
      (platform === 'instagram' ? 'Instagram ' + id : null) ||
      (platform === 'tiktok' ? 'TikTok ' + id : null) ||
      id;

    const author = m.author || m.authorName || m.username || '';

    return { platform, url, title, author };
  }

  if (action === 'ensure' || action === 'identity') {
    if (!userId) return res.status(400).json({ ok: false, error: 'userId required' });
    if (!token) {
      return res.status(200).json({ ok: true, created: false, user: { userId, cloud: 'local' } });
    }
    const { list, put } = require('@vercel/blob');
    const listed = await list({ prefix: `db/users/${userId}.json`, token });
    if (listed.blobs[0] && listed.blobs[0].url) {
      const data = await (await fetch(listed.blobs[0].url)).json();
      let changed = false;
      if (body.email && !data.email) {
        data.email = String(body.email).trim().toLowerCase();
        changed = true;
      }
      if (body.displayName && !data.displayName) {
        data.displayName = body.displayName;
        changed = true;
      }
      // known map fill
      for (const [em, id] of Object.entries(EMAIL_TO_ID)) {
        if (id === userId && !data.email) {
          data.email = em;
          changed = true;
        }
      }
      if (changed) {
        await put(`db/users/${userId}.json`, JSON.stringify(data), {
          access: 'public',
          contentType: 'application/json',
          token,
          addRandomSuffix: false,
        });
      }
      return res.status(200).json({ ok: true, created: false, user: data, patched: changed });
    }
    const mappedEmail =
      (body.email && String(body.email).trim().toLowerCase()) ||
      Object.keys(EMAIL_TO_ID).find(function (em) { return EMAIL_TO_ID[em] === userId; }) ||
      null;
    const user = {
      userId,
      email: mappedEmail,
      displayName: body.displayName || (mappedEmail ? mappedEmail.split('@')[0] : null),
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
    return res.status(200).json({
      ok: true,
      ids: PRESERVED,
      accounts: [
        {
          userId: '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
          email: 'leccgamesandapps@gmail.com',
        },
        {
          userId: '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
          email: 'myhackercocobean@gmail.com',
        },
      ],
    });
  }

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
          const inferred = inferPlatformAndUrl(vid, meta, files);
          const thumb =
            files.cover ||
            files['cover.jpg'] ||
            files['cover.webp'] ||
            files['cover.png'] ||
            files.img_0 ||
            files['img_0.jpg'] ||
            meta.thumb ||
            meta.coverUrl ||
            '';
          const play =
            files.video ||
            files['video.mp4'] ||
            meta.playUrl ||
            meta.downloadUrl ||
            '';
          const images = [];
          for (let i = 0; i < 20; i++) {
            const u = files['img_' + i] || files['img_' + i + '.jpg'] || files['img_' + i + '.webp'];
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
          });
        }
      }
    } catch (e) {
      console.warn('loadOwnerLibrary', ownerId, e && e.message);
    }
    return { ownerId, items: out, count: out.length };
  }

  if (action === 'transfer' || action === 'library') {
    if (!token) {
      return res.status(200).json({ ok: false, error: 'Blob token missing', items: [] });
    }
    const { list } = require('@vercel/blob');
    let uid = userId || String(req.query.ownerId || '').trim();
    const email = String(body.email || req.query.email || '').trim().toLowerCase();
    if (!uid && email && EMAIL_TO_ID[email]) uid = EMAIL_TO_ID[email];

    let user = null;
    if (uid) {
      try {
        const listed = await list({ prefix: `db/users/${uid}.json`, token });
        if (listed.blobs[0] && listed.blobs[0].url) {
          user = await (await fetch(listed.blobs[0].url)).json();
        }
      } catch (e) {}
    }
    if (user && !user.email && EMAIL_TO_ID) {
      for (const [em, id] of Object.entries(EMAIL_TO_ID)) {
        if (id === uid) user.email = em;
      }
    }

    const owners = [];
    if (uid) owners.push(uid);
    if (user && user.cloudId_s1) owners.push(user.cloudId_s1);
    if (user && user.cloudId_s2) owners.push(user.cloudId_s2);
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
        const key = it.id || ((it.url || '') + '|' + it.thumb);
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(it);
      }
    }

    // sort newest first by savedAt
    merged.sort(function (a, b) {
      return String(b.savedAt || '').localeCompare(String(a.savedAt || ''));
    });

    return res.status(200).json({
      ok: true,
      userId: uid || null,
      email: (user && user.email) || email || null,
      user: user,
      sources: sources,
      count: merged.length,
      items: merged,
      range: merged.length
        ? { earliest: merged[merged.length - 1].savedAt, latest: merged[0].savedAt }
        : null,
    });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

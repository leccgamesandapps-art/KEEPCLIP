/** Admin AI — requires admin session token (not password) */
const { verifyToken, rateLimit, clientIp } = require('./_lib/security');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Session');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const ip = clientIp(req);
  if (!rateLimit('admin-ai', ip, 30, 60000)) {
    return res.status(429).json({ ok: false, error: 'Rate limit' });
  }

  const raw =
    req.headers['x-admin-session'] ||
    (req.headers.authorization || '').replace(/^Bearer\s+/i, '') ||
    body.adminSession ||
    '';
  // Reject password-looking tokens reused from old clients: require signed session
  const sess = verifyToken(String(raw));
  if (!sess || sess.kind !== 'admin') {
    return res.status(401).json({ ok: false, error: 'Admin session required — unlock again' });
  }

  const blobToken = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const message = String(body.message || '').trim().slice(0, 2000);

  async function readBugs() {
    if (!blobToken) return { bugs: [], count: 0 };
    try {
      const { list } = await import('@vercel/blob');
      const { blobs } = await list({ prefix: 'db/bugs/', token: blobToken, limit: 50 });
      const file = (blobs || []).find((b) => /log\.json$/i.test(b.pathname));
      if (!file) return { bugs: [], count: 0 };
      const j = await (await fetch(file.url)).json();
      const bugs = Array.isArray(j.bugs) ? j.bugs : [];
      return { bugs, count: bugs.length, updatedAt: j.updatedAt || null };
    } catch (e) {
      return { bugs: [], count: 0 };
    }
  }

  const bugPack = await readBugs();
  const recent = (bugPack.bugs || []).slice(0, 15);
  const byKind = {};
  recent.forEach((b) => {
    byKind[b.kind || 'error'] = (byKind[b.kind || 'error'] || 0) + 1;
  });

  const snapshot = {
    bugCount: bugPack.count,
    updatedAt: bugPack.updatedAt,
    byKind,
    recent: recent.map((b) => ({
      kind: b.kind,
      severity: b.severity,
      message: String(b.message || '').slice(0, 100),
      page: b.page,
      hash: b.hash,
      aiNote: b.aiNote,
    })),
  };

  const t = message.toLowerCase();
  let reply;
  if (/user|account|mapped/.test(t)) {
    reply =
      'Mapped library IDs remain for cloud recovery only. Authorization is session-based; client role flags are not trusted.';
  } else if (/bug|error|probe|summary|status|monitor|health/.test(t) || !t) {
    reply =
      'Bug Detector snapshot: ' +
      snapshot.bugCount +
      ' rows. Kinds: ' +
      JSON.stringify(snapshot.byKind) +
      '. Updated: ' +
      (snapshot.updatedAt || '—') +
      (snapshot.recent[0]
        ? '\nLatest: [' + snapshot.recent[0].kind + '] ' + snapshot.recent[0].message
        : '');
  } else {
    reply = 'Admin AI online (session ok). Ask summary, bugs, or users. Query: ' + message.slice(0, 120);
  }

  return res.status(200).json({
    ok: true,
    reply,
    engine: 'admin-rules',
    snapshot: { bugCount: snapshot.bugCount, updatedAt: snapshot.updatedAt, byKind: snapshot.byKind },
  });
};

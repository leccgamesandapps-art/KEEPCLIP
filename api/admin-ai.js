/** Admin AI — monitor bugs & users. Requires X-Admin-Token matching admin unlock secret. */
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Token');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });

  const body =
    typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

  // Same family of secrets as Bug Lab / optional dedicated admin AI gate
  const adminGate =
    process.env.ADMIN_AI_SECRET ||
    process.env.BUG_LAB_SECRET ||
    process.env.KEEPCLIP_ADMIN_PASSWORD ||
    'KeepclipAdmin2026';

  const token = String(
    req.headers['x-admin-token'] || body.adminToken || ''
  ).trim();

  // Accept admin password or bug-lab secret (creators)
  const allowed = [adminGate, process.env.BUG_LAB_SECRET, 'KeepclipAdmin2026', 'KeepclipBugLab2026']
    .filter(Boolean)
    .map(String);
  if (!allowed.includes(token)) {
    return res.status(401).json({ ok: false, error: 'Admin AI locked — unlock admin first' });
  }

  const blobToken = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const message = String(body.message || '').trim().slice(0, 2000);
  const history = Array.isArray(body.history) ? body.history.slice(-12) : [];

  async function readBugs() {
    if (!blobToken) return { bugs: [], count: 0 };
    try {
      const { list } = await import('@vercel/blob');
      const { blobs } = await list({ prefix: 'db/bugs/', token: blobToken, limit: 50 });
      const file = (blobs || []).find((b) => /log\.json$/i.test(b.pathname));
      if (!file) return { bugs: [], count: 0 };
      const r = await fetch(file.url);
      const j = await r.json();
      const bugs = Array.isArray(j.bugs) ? j.bugs : [];
      return { bugs, count: bugs.length, updatedAt: j.updatedAt || null };
    } catch (e) {
      return { bugs: [], count: 0, error: String(e.message || e) };
    }
  }

  const MAPPED = {
    'leccgamesandapps@gmail.com': '27e4886e-e9cf-4e7d-8640-a08b81b5be86',
    'myhackercocobean@gmail.com': '1daf4af3-b4e8-45c3-8349-4b1b342908e0',
  };

  const bugPack = await readBugs();
  const recent = (bugPack.bugs || []).slice(0, 25);
  const byKind = {};
  const byPage = {};
  recent.forEach((b) => {
    byKind[b.kind || 'error'] = (byKind[b.kind || 'error'] || 0) + 1;
    const p = (b.page || '/') + (b.hash || '');
    byPage[p] = (byPage[p] || 0) + 1;
  });

  const snapshot = {
    bugCount: bugPack.count,
    updatedAt: bugPack.updatedAt,
    byKind,
    topPages: Object.entries(byPage)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8),
    recent: recent.slice(0, 8).map((b) => ({
      kind: b.kind,
      severity: b.severity,
      message: String(b.message || '').slice(0, 120),
      page: b.page,
      hash: b.hash,
      aiNote: b.aiNote,
      reportedAt: b.reportedAt,
      email: b.email || '',
    })),
    mappedUsers: Object.keys(MAPPED),
    mappedCount: Object.keys(MAPPED).length,
  };

  function ruleReply(q) {
    const t = q.toLowerCase();
    if (!t) {
      return (
        'Admin AI online. I monitor Bug Detector L2 and mapped Keepclip users.\n\n' +
        'Try: "bugs", "errors", "users", "dashboard", "summary", or describe an issue.'
      );
    }
    if (/user|account|mapped|cloud id/.test(t)) {
      return (
        'Mapped Keepclip IDs (' +
        snapshot.mappedCount +
        '):\n' +
        snapshot.mappedUsers.map((e) => '· ' + e + ' → ' + MAPPED[e]).join('\n') +
        '\n\nUser sessions report into Bug Lab when signed in. Full account vaults stay on-device + Blob paths users/{id}/.'
      );
    }
    if (/summary|status|monitor|overview|health/.test(t)) {
      return (
        'Status snapshot\n' +
        '· Bug reports stored: ' +
        snapshot.bugCount +
        '\n· Log updated: ' +
        (snapshot.updatedAt || '—') +
        '\n· Kinds: ' +
        JSON.stringify(snapshot.byKind) +
        '\n· Top pages: ' +
        (snapshot.topPages.map(([p, n]) => p + ' (' + n + ')').join(', ') || 'none') +
        '\n· Mapped users: ' +
        snapshot.mappedCount
      );
    }
    if (/bug|error|probe|api|media|detector|lab/.test(t)) {
      if (!snapshot.recent.length) {
        return 'No bug reports in Blob yet. Detector is live on pages; open the site as a user to generate traffic, then ask again.';
      }
      const lines = snapshot.recent.map(
        (b, i) =>
          i +
          1 +
          '. [' +
          (b.kind || '?') +
          '/' +
          (b.severity || '') +
          '] ' +
          (b.page || '') +
          (b.hash || '') +
          ' — ' +
          (b.message || '') +
          (b.aiNote ? ' · AI: ' + b.aiNote : '')
      );
      return 'Latest Bug Detector signals:\n' + lines.join('\n');
    }
    if (/dashboard|games|chat|route|html/.test(t)) {
      return (
        'Surface map\n' +
        '· dashboard.html — #home #link #saved #settings (Saved & Share)\n' +
        '· games.html — #main #*_play #friends #leaderboard\n' +
        '· chat.html — #main #chat #friends\n' +
        '· admin.html — #lock #dashboard #AI (this chat)\n' +
        '· bug-lab — secret monitor UI\n\n' +
        'Top hit pages from bugs: ' +
        (snapshot.topPages.map(([p]) => p).join(', ') || 'none yet')
      );
    }
    return (
      'Admin AI received: "' +
      q.slice(0, 200) +
      '"\n\nLive: ' +
      snapshot.bugCount +
      ' bug rows, ' +
      snapshot.mappedCount +
      ' mapped users.\n' +
      'Ask for "summary", "bugs", or "users" for structured monitors.'
    );
  }

  let reply = ruleReply(message);
  let engine = 'admin-rules';

  // Optional: xAI / OpenAI if key present
  const xai = process.env.XAI_API_KEY || process.env.GROK_API_KEY;
  const oai = process.env.OPENAI_API_KEY;
  if ((xai || oai) && message) {
    try {
      const endpoint = xai
        ? 'https://api.x.ai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
      const key = xai || oai;
      const model = xai ? 'grok-2-latest' : 'gpt-4o-mini';
      const sys =
        'You are Keepclip Administrator AI. Only help site creators. ' +
        'Use the JSON snapshot of bugs and mapped users. Be concise. Never invent credentials.';
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + key,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: sys },
            {
              role: 'user',
              content:
                'Snapshot:\n' +
                JSON.stringify(snapshot).slice(0, 6000) +
                '\n\nAdmin question: ' +
                message,
            },
          ],
          temperature: 0.3,
          max_tokens: 600,
        }),
      });
      if (r.ok) {
        const j = await r.json();
        const text = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (text) {
          reply = text;
          engine = xai ? 'xai' : 'openai';
        }
      }
    } catch (e) {
      /* keep rule reply */
    }
  }

  return res.status(200).json({
    ok: true,
    reply,
    engine,
    snapshot: {
      bugCount: snapshot.bugCount,
      updatedAt: snapshot.updatedAt,
      byKind: snapshot.byKind,
      mappedCount: snapshot.mappedCount,
    },
  });
};

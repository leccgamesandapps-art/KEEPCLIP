/** Keepclip bug lab — store / list client reports (admin only read). */
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Bug-Lab-Key');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.CLOUD_READ_WRITE_TOKEN || process.env.BLOB_READ_WRITE_TOKEN;
  const labKey =
    process.env.BUG_LAB_SECRET ||
    process.env.KEEPCLIP_ADMIN_PASSWORD ||
    'KeepclipBugLab2026';

  const body =
    typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const action = String(req.query.action || body.action || '').toLowerCase();

  function okKey(key) {
    return String(key || '').trim() === String(labKey).trim();
  }

  async function readLog() {
    if (!token) return { bugs: [], updatedAt: null };
    try {
      const { list } = await import('@vercel/blob');
      const { blobs } = await list({ prefix: 'db/bugs/', token, limit: 200 });
      const file = (blobs || []).find((b) => /log\.json$/i.test(b.pathname));
      if (!file) return { bugs: [], updatedAt: null };
      const r = await fetch(file.url);
      const j = await r.json();
      return { bugs: Array.isArray(j.bugs) ? j.bugs : [], updatedAt: j.updatedAt || null };
    } catch (e) {
      return { bugs: [], updatedAt: null, readError: String(e.message || e) };
    }
  }

  async function writeLog(bugs) {
    if (!token) return { ok: false, error: 'No Blob token' };
    const { put } = await import('@vercel/blob');
    const payload = {
      bugs: bugs.slice(0, 500),
      updatedAt: new Date().toISOString(),
    };
    await put('db/bugs/log.json', JSON.stringify(payload, null, 2), {
      access: 'public',
      token,
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    return { ok: true, count: payload.bugs.length };
  }

  // Anyone can report (POST report) — rate limited lightly by client
  if (req.method === 'POST' && (action === 'report' || !action)) {
    const report = {
      id: 'bug_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      startedAt: body.startedAt || new Date().toISOString(),
      reportedAt: new Date().toISOString(),
      message: String(body.message || 'Unknown error').slice(0, 500),
      stack: String(body.stack || '').slice(0, 2000),
      source: String(body.source || '').slice(0, 200),
      line: body.line || null,
      col: body.col || null,
      page: String(body.page || '').slice(0, 300),
      hash: String(body.hash || '').slice(0, 80),
      userAgent: String(body.userAgent || '').slice(0, 250),
      userId: String(body.userId || '').slice(0, 80),
      email: String(body.email || '').slice(0, 120),
      kind: String(body.kind || 'error').slice(0, 40),
      severity: String(body.severity || 'error').slice(0, 20),
      aiNote: String(body.aiNote || '').slice(0, 400),
    };

    // Simple AI-style classification (server-side heuristics)
    const msg = (report.message + ' ' + report.stack).toLowerCase();
    if (!report.aiNote) {
      if (/media|video|play|audio/.test(msg)) report.aiNote = 'Likely media playback / stop-all-media issue';
      else if (/fetch|network|failed to fetch|cors/.test(msg)) report.aiNote = 'Likely network or API fetch failure';
      else if (/tiktok|instagram|threads|youtube|oembed/.test(msg)) report.aiNote = 'Likely platform link / preview fetch';
      else if (/password|login|session|auth/.test(msg)) report.aiNote = 'Likely auth / session flow';
      else if (/undefined|null is not|cannot read/.test(msg)) report.aiNote = 'Likely JS null/undefined access';
      else report.aiNote = 'General client exception — review stack';
    }

    try {
      const log = await readLog();
      const bugs = log.bugs || [];
      // de-dupe same message+page within 2 min
      const recent = bugs.find(
        (b) =>
          b.message === report.message &&
          b.page === report.page &&
          Date.now() - new Date(b.reportedAt).getTime() < 120000
      );
      if (recent) {
        return res.status(200).json({ ok: true, deduped: true, id: recent.id });
      }
      bugs.unshift(report);
      const w = await writeLog(bugs);
      if (!w.ok) {
        return res.status(200).json({ ok: true, stored: false, localOnly: true, report, note: w.error });
      }
      return res.status(200).json({ ok: true, id: report.id, aiNote: report.aiNote });
    } catch (e) {
      return res.status(200).json({
        ok: false,
        error: String(e.message || e).slice(0, 160),
        report,
      });
    }
  }

  // List / clear require lab key
  const key = req.headers['x-bug-lab-key'] || body.key || req.query.key;
  if (!okKey(key)) {
    return res.status(401).json({ ok: false, error: 'Secret lab key required' });
  }

  if (req.method === 'GET' || action === 'list') {
    const log = await readLog();
    return res.status(200).json({ ok: true, ...log, count: (log.bugs || []).length });
  }

  if (action === 'clear') {
    await writeLog([]);
    return res.status(200).json({ ok: true, cleared: true });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action' });
};

/** Keepclip AI Bug Detector — runs for signed-in users; reports to /api/bugs */
(function (global) {
  if (global.__KC_BUG_DETECTOR__) return;
  global.__KC_BUG_DETECTOR__ = true;

  var QUEUE_KEY = 'keepclip.bugs.queue.v1';
  var LAST_KEY = 'keepclip.bugs.lastsent.v1';
  var startedAt = new Date().toISOString();

  function userMeta() {
    try {
      var u = global.KC && KC.getUser && KC.getUser();
      return {
        userId: (u && u.id) || '',
        email: (u && u.email) || '',
      };
    } catch (e) {
      return { userId: '', email: '' };
    }
  }

  function classify(message, stack) {
    var msg = String(message || '') + ' ' + String(stack || '');
    msg = msg.toLowerCase();
    if (/media|video|play|audio|pause/.test(msg)) return { severity: 'warn', aiNote: 'Media playback path' };
    if (/failed to fetch|networkerror|cors|load failed/.test(msg)) return { severity: 'error', aiNote: 'Network / API' };
    if (/tiktok|instagram|threads|youtube/.test(msg)) return { severity: 'warn', aiNote: 'Platform fetch' };
    if (/password|login|session|auth|vault/.test(msg)) return { severity: 'error', aiNote: 'Auth / session' };
    if (/undefined|null is not|cannot read property|is not a function/.test(msg)) return { severity: 'error', aiNote: 'JS runtime null/type' };
    return { severity: 'error', aiNote: 'General client error' };
  }

  function enqueue(report) {
    try {
      var q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      q.unshift(report);
      localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(0, 40)));
    } catch (e) {}
  }

  function send(report) {
    enqueue(report);
    var now = Date.now();
    try {
      var last = +localStorage.getItem(LAST_KEY) || 0;
      if (now - last < 3000) return; // throttle bursts
      localStorage.setItem(LAST_KEY, String(now));
    } catch (e) {}

    fetch('/api/bugs?action=report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
      keepalive: true,
    }).catch(function () {});
  }

  function report(kind, message, extra) {
    extra = extra || {};
    var meta = userMeta();
    var cls = classify(message, extra.stack);
    send({
      kind: kind || 'error',
      message: String(message || 'error').slice(0, 500),
      stack: String(extra.stack || '').slice(0, 2000),
      source: extra.source || '',
      line: extra.line || null,
      col: extra.col || null,
      page: location.pathname || '',
      hash: location.hash || '',
      userAgent: navigator.userAgent || '',
      userId: meta.userId,
      email: meta.email,
      startedAt: startedAt,
      severity: cls.severity,
      aiNote: cls.aiNote,
    });
  }

  global.KCBug = {
    report: report,
    startedAt: startedAt,
    flushQueue: function () {
      try {
        var q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
        q.slice(0, 10).forEach(function (r) {
          fetch('/api/bugs?action=report', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(r),
            keepalive: true,
          }).catch(function () {});
        });
      } catch (e) {}
    },
  };

  global.addEventListener('error', function (ev) {
    report('error', ev.message || 'window.error', {
      stack: (ev.error && ev.error.stack) || '',
      source: ev.filename || '',
      line: ev.lineno,
      col: ev.colno,
    });
  });

  global.addEventListener('unhandledrejection', function (ev) {
    var reason = ev.reason;
    var msg = reason && reason.message ? reason.message : String(reason || 'rejection');
    var stack = reason && reason.stack ? reason.stack : '';
    report('unhandledrejection', msg, { stack: stack });
  });

  // Light health ping once after login pages load
  function healthPing() {
    try {
      if (!(global.KC && KC.getUser && KC.getUser())) return;
      report('health', 'session-ok ' + location.pathname, { stack: '' });
    } catch (e) {
      report('health', 'health-failed', { stack: String(e) });
    }
  }

  if (document.readyState === 'complete') setTimeout(healthPing, 800);
  else global.addEventListener('load', function () { setTimeout(healthPing, 800); });
})(window);

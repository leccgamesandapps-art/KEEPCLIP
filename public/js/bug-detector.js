/** Keepclip AI Bug Detector L2 — all HTML routes, JS, assets, API */
(function (global) {
  if (global.__KC_BUG_DETECTOR_L2__) return;
  global.__KC_BUG_DETECTOR_L2__ = true;
  global.__KC_BUG_DETECTOR__ = true;

  var QUEUE_KEY = 'keepclip.bugs.queue.v1';
  var LAST_KEY = 'keepclip.bugs.lastsent.v1';
  var DEDUPE_KEY = 'keepclip.bugs.dedupe.v1';
  var startedAt = new Date().toISOString();
  var sessionId = 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  var lastHash = location.hash || '';
  var lastPath = location.pathname || '';

  function userMeta() {
    try {
      var u = global.KC && KC.getUser && KC.getUser();
      return { userId: (u && u.id) || '', email: (u && u.email) || '', displayName: (u && u.displayName) || '' };
    } catch (e) {
      return { userId: '', email: '', displayName: '' };
    }
  }

  function routeContext() {
    return {
      page: location.pathname || '',
      hash: location.hash || '',
      href: String(location.href || '').slice(0, 400),
      referrer: String(document.referrer || '').slice(0, 200),
      lastHash: lastHash,
      lastPath: lastPath,
      title: document.title || '',
    };
  }

  function classify(message, stack, kind, ctx) {
    var msg = (String(message || '') + ' ' + String(stack || '') + ' ' + String(kind || '')).toLowerCase();
    var page = ((ctx && ctx.page) || '').toLowerCase();
    var hash = ((ctx && ctx.hash) || '').toLowerCase();

    if (/bug-detector|kcbug/.test(msg)) return { severity: 'info', aiNote: 'Internal detector noise' };
    if (/media|video|audio|pause|playurl|preview-media|stopallmedia/.test(msg))
      return { severity: 'warn', aiNote: 'Media playback — check stopAllMedia / video element on ' + (hash || page) };
    if (/failed to fetch|networkerror|load failed|cors|net::|503|502|500/.test(msg))
      return { severity: 'error', aiNote: 'Network/API failure — check /api/* and Blob token' };
    if (/\/api\/fetch|tiktok|instagram|threads|youtube|oembed|tikwm/.test(msg))
      return { severity: 'warn', aiNote: 'Link preview / platform fetch' };
    if (/\/api\/share|yourcode|sharecode/.test(msg))
      return { severity: 'warn', aiNote: 'Share / YourCode path' };
    if (/\/api\/cloud|importcloud|blob/.test(msg))
      return { severity: 'error', aiNote: 'Cloud / Blob library sync' };
    if (/password|login|session|auth|vault|signin|register/.test(msg))
      return { severity: 'error', aiNote: 'Auth / session / vault' };
    if (/dashboard/.test(page) && /#home|#link|#saved|#settings/.test(hash))
      return { severity: 'error', aiNote: 'Dashboard route bug at ' + hash };
    if (/games\.html/.test(page))
      return { severity: 'warn', aiNote: 'Games page / route issue ' + hash };
    if (/chat\.html/.test(page))
      return { severity: 'warn', aiNote: 'Chat page / friends issue ' + hash };
    if (/script error|syntaxerror|unexpected token/.test(msg))
      return { severity: 'error', aiNote: 'JS syntax or cross-origin script error' };
    if (/undefined|null is not|cannot read|is not a function|referenceerror|typeerror/.test(msg))
      return { severity: 'error', aiNote: 'JS runtime null/type error in ' + (page || 'unknown') };
    if (/stylesheet|css|favicon|resource/.test(msg))
      return { severity: 'warn', aiNote: 'Asset load failure (CSS/image/script)' };
    if (kind === 'probe')
      return { severity: 'warn', aiNote: 'Route probe failed — missing expected UI for ' + hash };
    if (kind === 'health')
      return { severity: 'info', aiNote: 'Session health ping' };
    return { severity: 'error', aiNote: 'General client exception — ' + (page || '') + ' ' + (hash || '') };
  }

  function dedupeHit(sig) {
    try {
      var m = JSON.parse(localStorage.getItem(DEDUPE_KEY) || '{}');
      var now = Date.now();
      Object.keys(m).forEach(function (k) { if (now - m[k] > 120000) delete m[k]; });
      if (m[sig] && now - m[sig] < 60000) {
        localStorage.setItem(DEDUPE_KEY, JSON.stringify(m));
        return true;
      }
      m[sig] = now;
      localStorage.setItem(DEDUPE_KEY, JSON.stringify(m));
    } catch (e) {}
    return false;
  }

  function enqueue(report) {
    try {
      var q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      q.unshift(report);
      localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(0, 50)));
    } catch (e) {}
  }

  function post(report) {
    enqueue(report);
    try {
      var last = +localStorage.getItem(LAST_KEY) || 0;
      if (Date.now() - last < 1500) return;
      localStorage.setItem(LAST_KEY, String(Date.now()));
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
    var ctx = routeContext();
    var meta = userMeta();
    var cls = classify(message, extra.stack, kind, ctx);
    if (cls.severity === 'info' && kind === 'health') {
      // still send occasional health but lighter dedupe
    }
    var sig = [kind, String(message).slice(0, 80), ctx.page, ctx.hash].join('|');
    if (kind !== 'health' && dedupeHit(sig)) return;

    post({
      kind: kind || 'error',
      message: String(message || 'error').slice(0, 500),
      stack: String(extra.stack || '').slice(0, 2500),
      source: String(extra.source || '').slice(0, 300),
      line: extra.line != null ? extra.line : null,
      col: extra.col != null ? extra.col : null,
      page: ctx.page,
      hash: ctx.hash,
      href: ctx.href,
      lastHash: ctx.lastHash,
      lastPath: ctx.lastPath,
      title: ctx.title,
      userAgent: navigator.userAgent || '',
      userId: meta.userId,
      email: meta.email,
      displayName: meta.displayName,
      sessionId: sessionId,
      startedAt: startedAt,
      severity: cls.severity,
      aiNote: cls.aiNote,
      fileHint: extra.fileHint || guessFile(ctx.page, extra.source),
    });
  }

  function guessFile(page, source) {
    if (source && /\.js/.test(source)) return source;
    var map = {
      '/dashboard.html': 'dashboard.html + public/js/app.js + session.js',
      '/dashboard': 'dashboard.html + public/js/app.js + session.js',
      '/games.html': 'games.html',
      '/games': 'games.html',
      '/chat.html': 'chat.html + app.js',
      '/chat': 'chat.html + app.js',
      '/start.html': 'start.html + session.js',
      '/start': 'start.html + session.js',
      '/admin.html': 'admin.html + session.js',
      '/share.html': 'share.html',
      '/docs.html': 'docs.html',
      '/discord.html': 'discord.html',
      '/bug-lab.html': 'bug-lab.html',
      '/': 'index.html',
    };
    return map[page] || page || 'unknown';
  }

  global.KCBug = {
    report: report,
    startedAt: startedAt,
    sessionId: sessionId,
    probe: probeCurrentRoute,
    flushQueue: function () {
      try {
        var q = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
        q.slice(0, 15).forEach(function (r) {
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

  // —— global error hooks ——
  global.addEventListener('error', function (ev) {
    // Resource load errors (script/img/link)
    if (ev.target && (ev.target.tagName === 'SCRIPT' || ev.target.tagName === 'LINK' || ev.target.tagName === 'IMG')) {
      var src = ev.target.src || ev.target.href || '';
      report('resource', 'Failed to load ' + (ev.target.tagName || '') + ' ' + src, {
        source: src,
        fileHint: src,
        stack: '',
      });
      return;
    }
    report('error', ev.message || 'window.error', {
      stack: (ev.error && ev.error.stack) || '',
      source: ev.filename || '',
      line: ev.lineno,
      col: ev.colno,
      fileHint: ev.filename || '',
    });
  }, true);

  global.addEventListener('unhandledrejection', function (ev) {
    var reason = ev.reason;
    var msg = reason && reason.message ? reason.message : String(reason || 'rejection');
    var stack = reason && reason.stack ? reason.stack : '';
    report('unhandledrejection', msg, { stack: stack });
  });

  // Wrap fetch to catch API failures
  if (global.fetch && !global.__KC_FETCH_WRAPPED__) {
    global.__KC_FETCH_WRAPPED__ = true;
    var _fetch = global.fetch.bind(global);
    global.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      return _fetch(input, init).then(function (res) {
        if (!res.ok && /\/api\//.test(url)) {
          report('api', 'API ' + res.status + ' ' + url, {
            stack: 'HTTP ' + res.status,
            source: url,
            fileHint: url,
          });
        }
        return res;
      }).catch(function (err) {
        report('api', 'API fetch failed ' + url + ' · ' + (err && err.message), {
          stack: (err && err.stack) || '',
          source: url,
          fileHint: url,
        });
        throw err;
      });
    };
  }

  // Console.error bridge
  if (global.console && console.error && !console.__KC_ERR_WRAPPED__) {
    console.__KC_ERR_WRAPPED__ = true;
    var _err = console.error.bind(console);
    console.error = function () {
      try {
        var args = Array.prototype.slice.call(arguments);
        var text = args.map(function (a) {
          try { return typeof a === 'string' ? a : JSON.stringify(a); } catch (e) { return String(a); }
        }).join(' ').slice(0, 500);
        if (text && !/KCBug|bug-detector/.test(text)) report('console', text, { stack: '' });
      } catch (e) {}
      return _err.apply(console, arguments);
    };
  }

  // Route change tracking + probes
  function onRouteChange() {
    var ctx = routeContext();
    lastHash = ctx.hash;
    lastPath = ctx.page;
    setTimeout(probeCurrentRoute, 400);
  }

  function probeCurrentRoute() {
    var path = location.pathname || '';
    var hash = (location.hash || '#').replace(/^#/, '').split('?')[0] || '';
    var missing = [];

    function need(sel, label) {
      if (!document.querySelector(sel)) missing.push(label || sel);
    }

    if (/dashboard/.test(path)) {
      need('#mainNav', 'dashboard nav');
      if (!hash || hash === 'home') need('#panel-home', 'panel-home');
      if (hash === 'link') need('#panel-link', 'panel-link');
      if (hash.indexOf('link_view') === 0) need('#panel-link_view', 'panel-link_view');
      if (hash === 'saved') need('#panel-saved', 'panel-saved');
      if (hash.indexOf('saved_view') === 0) need('#panel-saved_view', 'panel-saved_view');
      if (hash === 'settings') need('#panel-settings', 'panel-settings');
    }
    if (/games/.test(path)) {
      need('#panel-main, .dash, .wrap', 'games shell');
    }
    if (/chat/.test(path)) {
      if (!hash || hash === 'main') need('#panel-main', 'chat main');
      if (hash === 'chat') need('#panel-chat', 'panel-chat');
      if (hash === 'friends') need('#panel-friends', 'panel-friends');
    }
    if (/start/.test(path)) {
      need('form, .card, .wrap', 'start shell');
    }

    // Broken empty media while on preview with play attempt markers
    try {
      var vids = document.querySelectorAll('video.kc-media, video.preview-media');
      vids.forEach(function (v) {
        if (v.error) {
          report('media', 'Video element error code ' + (v.error && v.error.code), {
            stack: v.currentSrc || v.src || '',
            fileHint: 'dashboard media',
          });
        }
      });
    } catch (e) {}

    if (missing.length) {
      report('probe', 'Missing UI on ' + path + '#' + hash + ': ' + missing.join(', '), {
        stack: missing.join('\n'),
        fileHint: guessFile(path, ''),
      });
    }
  }

  global.addEventListener('hashchange', onRouteChange);
  global.addEventListener('popstate', onRouteChange);

  // Soft periodic scan while page is open (every 45s)
  setInterval(function () {
    if (document.hidden) return;
    probeCurrentRoute();
  }, 45000);

  function healthPing() {
    try {
      var meta = userMeta();
      report('health', 'ok ' + (location.pathname || '/') + ' ' + (location.hash || '') + (meta.email ? ' user' : ' guest'), {
        stack: 'sessionId=' + sessionId,
      });
      probeCurrentRoute();
    } catch (e) {
      report('health', 'health-failed', { stack: String(e) });
    }
  }

  if (document.readyState === 'complete') setTimeout(healthPing, 600);
  else global.addEventListener('load', function () { setTimeout(healthPing, 600); });
})(window);

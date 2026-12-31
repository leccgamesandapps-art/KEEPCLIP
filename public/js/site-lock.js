/** Additive site lock — previous-style passcode gate (does not remove app features) */
(function (global) {
  if (global.__KC_SITE_LOCK__) return;
  global.__KC_SITE_LOCK__ = true;

  var KEY = 'keepclip.site.unlocked.v1';
  // Same family as earlier request; can override later via meta tag
  var PASS = 'accessWEBKeepclip26';

  // Skip lock on admin / bug-lab (separate gates)
  var path = (location.pathname || '').toLowerCase();
  if (/admin\.html|bug-lab|api\//.test(path)) return;

  try {
    if (sessionStorage.getItem(KEY) === '1') return;
  } catch (e) {}

  function unlock(ok) {
    if (!ok) return;
    try {
      sessionStorage.setItem(KEY, '1');
    } catch (e) {}
    var ov = document.getElementById('kc-site-lock');
    if (ov) ov.remove();
  }

  function build() {
    if (document.getElementById('kc-site-lock')) return;
    var ov = document.createElement('div');
    ov.id = 'kc-site-lock';
    ov.setAttribute(
      'style',
      'position:fixed;inset:0;z-index:99999;background:rgba(20,16,12,.92);display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,sans-serif'
    );
    ov.innerHTML =
      '<div style="max-width:400px;width:100%;background:#f7efe4;border-radius:20px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.35)">' +
      '<p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.06em;color:#a65">KEEPCLIP LOCK</p>' +
      '<h2 style="margin:0 0 10px;font-size:1.25rem;color:#1a120c">This public site is locked</h2>' +
      '<p style="margin:0 0 14px;color:#5a4a40;font-size:.9rem;line-height:1.45">Several issues were fixed — enter passcode to continue. Refresh locks again (session).</p>' +
      '<input id="kc-lock-input" type="password" placeholder="Passcode" style="width:100%;padding:12px 14px;border-radius:12px;border:1px solid #e0d0c0;margin-bottom:10px;box-sizing:border-box"/>' +
      '<button id="kc-lock-btn" type="button" style="width:100%;padding:12px;border:0;border-radius:12px;background:#e56b1f;color:#fff;font-weight:700;cursor:pointer">Unlock</button>' +
      '<p id="kc-lock-err" style="display:none;color:#c44;font-size:.85rem;margin:10px 0 0"></p>' +
      '</div>';
    document.documentElement.appendChild(ov);
    function tryUnlock() {
      var v = (document.getElementById('kc-lock-input') || {}).value || '';
      var err = document.getElementById('kc-lock-err');
      if (v === PASS) {
        unlock(true);
      } else if (err) {
        err.style.display = 'block';
        err.textContent = 'Wrong passcode';
      }
    }
    document.getElementById('kc-lock-btn').addEventListener('click', tryUnlock);
    document.getElementById('kc-lock-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') tryUnlock();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else {
    build();
  }
})(window);

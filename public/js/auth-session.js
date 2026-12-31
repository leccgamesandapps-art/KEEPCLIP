/** Client helper for server-issued session tokens */
(function (global) {
  var KEY = 'keepclip.sessionToken.v1';
  var ADMIN_KEY = 'keepclip.adminSession.v1';

  function getSessionToken() {
    try {
      return sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || '';
    } catch (e) {
      return '';
    }
  }
  function setSessionToken(t, persist) {
    try {
      sessionStorage.setItem(KEY, t || '');
      if (persist) localStorage.setItem(KEY, t || '');
    } catch (e) {}
  }
  function clearSessionToken() {
    try {
      sessionStorage.removeItem(KEY);
      localStorage.removeItem(KEY);
    } catch (e) {}
  }
  function getAdminSession() {
    try {
      return sessionStorage.getItem(ADMIN_KEY) || '';
    } catch (e) {
      return '';
    }
  }
  function setAdminSession(t) {
    try {
      sessionStorage.setItem(ADMIN_KEY, t || '');
    } catch (e) {}
  }
  function clearAdminSession() {
    try {
      sessionStorage.removeItem(ADMIN_KEY);
    } catch (e) {}
  }
  function authHeaders() {
    var h = { 'Content-Type': 'application/json' };
    var t = getSessionToken();
    if (t) {
      h['Authorization'] = 'Bearer ' + t;
      h['X-Session-Token'] = t;
    }
    return h;
  }
  function adminHeaders() {
    var h = { 'Content-Type': 'application/json' };
    var t = getAdminSession();
    if (t) {
      h['Authorization'] = 'Bearer ' + t;
      h['X-Admin-Session'] = t;
    }
    return h;
  }

  global.KCAuth = {
    getSessionToken: getSessionToken,
    setSessionToken: setSessionToken,
    clearSessionToken: clearSessionToken,
    getAdminSession: getAdminSession,
    setAdminSession: setAdminSession,
    clearAdminSession: clearAdminSession,
    authHeaders: authHeaders,
    adminHeaders: adminHeaders,
  };
})(window);

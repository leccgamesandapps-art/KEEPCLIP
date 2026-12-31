/** Shared auth helpers — scrypt + HMAC sessions */
const crypto = require('crypto');

function secret() {
  return (
    process.env.SESSION_SECRET ||
    process.env.BUG_LAB_SECRET ||
    process.env.KEEPCLIP_ADMIN_PASSWORD ||
    'keepclip-dev-session-change-me'
  );
}

function adminSecret() {
  return (
    process.env.ADMIN_AI_SECRET ||
    process.env.BUG_LAB_SECRET ||
    process.env.KEEPCLIP_ADMIN_PASSWORD ||
    'KeepclipAdmin2026'
  );
}

/** Legacy SHA256 (previous + early KEEPCLIP) — for upgrade path only */
function legacySha256(email, password) {
  return crypto
    .createHash('sha256')
    .update(String(email).toLowerCase() + ':' + String(password) + ':keepclip')
    .digest('hex');
}

/** Client session.js weak hash — upgrade path */
function legacyClientHash(password) {
  let h = 0;
  const s = String(password);
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return 'h' + Math.abs(h).toString(36);
}

function scryptHash(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), s, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  return { algo: 'scrypt', salt: s, hash };
}

function verifyPassword(password, record) {
  if (!record) return false;
  // scrypt
  if (record.algo === 'scrypt' && record.salt && record.hash) {
    const h = crypto.scryptSync(String(password), record.salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(record.hash, 'hex'));
    } catch {
      return false;
    }
  }
  // legacy fields
  if (record.passHash && /^[a-f0-9]{64}$/i.test(record.passHash)) {
    const email = record.email || '';
    return record.passHash === legacySha256(email, password);
  }
  if (record.passwordHash && String(record.passwordHash).startsWith('h')) {
    return record.passwordHash === legacyClientHash(password);
  }
  if (record.passHash && String(record.passHash).startsWith('h')) {
    return record.passHash === legacyClientHash(password);
  }
  return false;
}

function signToken(payload, ttlSec) {
  const body = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + (ttlSec || 60 * 60 * 24 * 7),
    iat: Math.floor(Date.now() / 1000),
  };
  const data = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret()).update(data).digest('base64url');
  return data + '.' + sig;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || token.indexOf('.') < 0) return null;
  const [data, sig] = token.split('.');
  const expect = crypto.createHmac('sha256', secret()).update(data).digest('base64url');
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  } catch {
    return null;
  }
  try {
    const body = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!body.exp || body.exp < Math.floor(Date.now() / 1000)) return null;
    return body;
  } catch {
    return null;
  }
}

function getBearer(req) {
  const h = req.headers['authorization'] || req.headers['Authorization'] || '';
  const m = String(h).match(/^Bearer\s+(.+)$/i);
  if (m) return m[1].trim();
  return (
    req.headers['x-session-token'] ||
    (req.body && req.body.sessionToken) ||
    (req.query && req.query.sessionToken) ||
    null
  );
}

function rateLimit(mapName, ip, limit, windowMs) {
  global.__KC_RL = global.__KC_RL || {};
  const maps = global.__KC_RL;
  maps[mapName] = maps[mapName] || new Map();
  const map = maps[mapName];
  const now = Date.now();
  const b = map.get(ip) || { n: 0, t: now };
  if (now - b.t > windowMs) {
    b.n = 0;
    b.t = now;
  }
  b.n += 1;
  map.set(ip, b);
  return b.n <= limit;
}

function clientIp(req) {
  return String(
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
      req.headers['x-real-ip'] ||
      'unknown'
  );
}

module.exports = {
  secret,
  adminSecret,
  scryptHash,
  verifyPassword,
  legacySha256,
  signToken,
  verifyToken,
  getBearer,
  rateLimit,
  clientIp,
};

const nacl = require('tweetnacl');

function hexToUint8(hex) {
  const matches = String(hex || '').match(/.{1,2}/g) || [];
  return new Uint8Array(matches.map((b) => parseInt(b, 16)));
}

function verify(signature, timestamp, body, publicKeyHex) {
  try {
    const msg = Buffer.from(timestamp + body);
    const sig = hexToUint8(signature);
    const key = hexToUint8(publicKeyHex);
    return nacl.sign.detached.verify(msg, sig, key);
  } catch {
    return false;
  }
}

function reply(content) {
  return { type: 4, data: { content, flags: 64 } };
}

module.exports = async function handler(req, res) {
  if (req.method === 'GET') return res.status(200).send('Keepclip interactions OK');

  const signature = req.headers['x-signature-ed25519'];
  const timestamp = req.headers['x-signature-timestamp'];
  const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});

  const keys = [
    process.env.DISCORD_PUBLIC_KEY,
    process.env.DISCORD_PUBLIC_KEY_BOT2,
    process.env.DISCORD_PUBLIC_KEY2,
  ].filter(Boolean);

  let ok = false;
  for (const k of keys) {
    if (verify(signature, timestamp, rawBody, k)) { ok = true; break; }
  }
  if (!ok && keys.length) return res.status(401).send('invalid request signature');

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  if (body.type === 1) return res.status(200).json({ type: 1 });

  if (body.type === 2) {
    const name = body.data?.name;
    const sub = body.data?.options?.[0];
    const subName = sub?.name;
    const opts = sub?.options || body.data?.options || [];
    const get = (n) => opts.find((o) => o.name === n)?.value;

    if (name === 'keepclip') {
      if (subName === 'help' || !subName) {
        return res.status(200).json(reply(
          '**Keepclip**\n`/keepclip connect` · `verify` · `disconnect` · `share` · `help`\nShare uses YourCode from dashboard.'
        ));
      }
      if (subName === 'connect') {
        return res.status(200).json(reply('Open Keepclip → Settings → Discord. Connect with your account, then use `/keepclip share`.'));
      }
      if (subName === 'verify') {
        return res.status(200).json(reply('Verification: log in on the site, then share a YourCode with `/keepclip share yourcode:`.'));
      }
      if (subName === 'disconnect') {
        return res.status(200).json(reply('Disconnected locally. Remove bot role or leave server if needed.'));
      }
      if (subName === 'share') {
        const code = get('yourcode') || get('code');
        if (!code) return res.status(200).json(reply('Usage: `/keepclip share yourcode:<YourCode>`'));
        const base = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://keepclip.vercel.app';
        return res.status(200).json(reply(`Shared clip: ${base}/share/${String(code).toLowerCase()}`));
      }
    }

    if (name === 'fanselect') {
      const t = get('type') || sub?.value;
      if (t === 'xscc') return res.status(200).json(reply('Fan role **xscc** selected.'));
      return res.status(200).json(reply('Use `/fanselect type:xscc`'));
    }

    return res.status(200).json(reply('Unknown command. Try `/keepclip help`.'));
  }

  return res.status(200).json({ type: 1 });
};

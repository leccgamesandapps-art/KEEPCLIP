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

function reply(content, ephemeral) {
  return {
    type: 4,
    data: {
      content: String(content).slice(0, 2000),
      flags: ephemeral === false ? 0 : 64,
    },
  };
}

function publicReply(content) {
  return reply(content, false);
}

function baseUrl() {
  if (process.env.KEEPCLIP_PUBLIC_URL) return process.env.KEEPCLIP_PUBLIC_URL.replace(/\/$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/\/$/, '');
  }
  if (process.env.VERCEL_URL) return 'https://' + process.env.VERCEL_URL.replace(/\/$/, '');
  return 'https://keepclip.vercel.app';
}

/** bot: 'media' | 'stacker' | 'any' */
module.exports = async function handler(req, res) {
  const bot = String((req.query && req.query.bot) || 'any').toLowerCase();

  if (req.method === 'GET') {
    return res.status(200).send(
      'Keepclip interactions OK · bot=' + bot + ' · ' + new Date().toISOString()
    );
  }

  const signature = req.headers['x-signature-ed25519'];
  const timestamp = req.headers['x-signature-timestamp'];
  const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});

  // Resolve public keys per bot (support all env name variants on Vercel)
  let keys = [];
  if (bot === 'media' || bot === 'bot1' || bot === 'keepclip') {
    keys = [process.env.DISCORD_PUBLIC_KEY, process.env.DISCORD_PUBLIC_KEY1].filter(Boolean);
  } else if (bot === 'stacker' || bot === 'bot2') {
    keys = [
      process.env.DISCORD_PUBLIC_KEY_BOT2,
      process.env.DISCORD_PUBLIC_KEY2,
      process.env.DISCORD_PUBLIC_KEY_STACKER,
    ].filter(Boolean);
  } else {
    keys = [
      process.env.DISCORD_PUBLIC_KEY,
      process.env.DISCORD_PUBLIC_KEY_BOT2,
      process.env.DISCORD_PUBLIC_KEY2,
    ].filter(Boolean);
  }

  let ok = false;
  for (const k of keys) {
    if (verify(signature, timestamp, rawBody, k)) {
      ok = true;
      break;
    }
  }
  if (!ok && keys.length) return res.status(401).send('invalid request signature');

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

  // PING
  if (body.type === 1) return res.status(200).json({ type: 1 });

  // APPLICATION_COMMAND
  if (body.type === 2) {
    const name = body.data && body.data.name;
    const sub = body.data && body.data.options && body.data.options[0];
    const subName = sub && sub.name;
    const opts = (sub && sub.options) || (body.data && body.data.options) || [];
    const get = function (n) {
      const o = opts.find(function (x) {
        return x.name === n;
      });
      return o && o.value;
    };

    const guildOk =
      !process.env.DISCORD_GUILD_ID ||
      String(body.guild_id || '') === String(process.env.DISCORD_GUILD_ID);

    // —— Bot1 Keepclip: media + share ——
    if (name === 'keepclip') {
      if (subName === 'help' || !subName) {
        return res.status(200).json(
          reply(
            '**Keepclip (Bot1 · Media)**\n' +
              '`/keepclip connect` — link site account\n' +
              '`/keepclip verify` — check connection tips\n' +
              '`/keepclip disconnect` — disconnect tips\n' +
              '`/keepclip share yourcode:<code>` — post share link (all platforms)\n' +
              '`/keepclip help` — this message\n' +
              'Site: ' +
              baseUrl()
          )
        );
      }
      if (subName === 'connect') {
        return res.status(200).json(
          reply(
            'Open **' +
              baseUrl() +
              '/dashboard.html#discord** · sign in with Keepclip ID · then use `/keepclip share yourcode:…`'
          )
        );
      }
      if (subName === 'verify') {
        return res.status(200).json(
          reply(
            '1) Log in on ' +
              baseUrl() +
              '\n2) Save a clip · Share · copy **YourCode**\n3) `/keepclip share yourcode:<YourCode>`'
          )
        );
      }
      if (subName === 'disconnect') {
        return res.status(200).json(
          reply('Site session is separate from Discord. Log out on the website if needed. Bot stays in this server until kicked.')
        );
      }
      if (subName === 'share') {
        if (!guildOk) {
          return res.status(200).json(reply('This bot only serves the configured Keepclip Discord server.'));
        }
        const code = get('yourcode') || get('code');
        if (!code) {
          return res.status(200).json(reply('Usage: `/keepclip share yourcode:<YourCode>`'));
        }
        const c = String(code).trim().toLowerCase();
        const url = baseUrl() + '/share/' + encodeURIComponent(c);
        return res.status(200).json(
          publicReply('**Keepclip share** · `' + c + '`\n' + url + '\n_Mirrors: Vercel · DuckDNS · Netlify when configured_')
        );
      }
    }

    // —— Bot2 Stacker: admin / roles ——
    if (name === 'stacker' || name === 'keepclip-stacker') {
      if (subName === 'help' || !subName) {
        return res.status(200).json(
          reply(
            '**Keepclip(Stacker) · Bot2 Admin**\n' +
              '`/stacker help`\n' +
              '`/stacker status` — guild / bot status\n' +
              '`/stacker roles` — role tools overview\n' +
              '`/fanselect type:xscc` — claim fan role label'
          )
        );
      }
      if (subName === 'status') {
        return res.status(200).json(
          reply(
            '**Stacker status**\nGuild: `' +
              (body.guild_id || 'dm') +
              '`\nConfigured guild: `' +
              (process.env.DISCORD_GUILD_ID || 'not set') +
              '`\nSite: ' +
              baseUrl()
          )
        );
      }
      if (subName === 'roles') {
        return res.status(200).json(
          reply(
            '**Roles**\nUse `/fanselect type:xscc` for fan pick.\nServer mods assign real Discord roles in Server Settings.\nStacker marks intent; full auto-role needs bot Manage Roles + role IDs in env later.'
          )
        );
      }
    }

    if (name === 'fanselect') {
      const t = get('type') || (sub && sub.value);
      if (t === 'xscc') {
        return res.status(200).json(
          publicReply('Fan role preference **xscc** recorded for <@' + (body.member && body.member.user ? body.member.user.id : body.user && body.user.id) + '>. Mods can assign the matching role.')
        );
      }
      return res.status(200).json(reply('Use `/fanselect type:xscc`'));
    }

    return res.status(200).json(reply('Unknown command. Try `/keepclip help` or `/stacker help`.'));
  }

  return res.status(200).json({ type: 1 });
};

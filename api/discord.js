const BOT1_COMMANDS = [
  {
    name: 'keepclip',
    description: 'Keepclip media & share (Bot1)',
    options: [
      { type: 1, name: 'connect', description: 'How to connect Keepclip account' },
      { type: 1, name: 'verify', description: 'Verify / how to share' },
      { type: 1, name: 'disconnect', description: 'Disconnect tips' },
      {
        type: 1,
        name: 'share',
        description: 'Post a saved clip by YourCode (all platforms)',
        options: [{ type: 3, name: 'yourcode', description: 'YourCode from dashboard', required: true }],
      },
      { type: 1, name: 'help', description: 'List Keepclip commands' },
    ],
  },
];

const BOT2_COMMANDS = [
  {
    name: 'stacker',
    description: 'Keepclip Stacker admin (Bot2)',
    options: [
      { type: 1, name: 'help', description: 'Stacker help' },
      { type: 1, name: 'status', description: 'Bot / guild status' },
      { type: 1, name: 'roles', description: 'Roles overview' },
    ],
  },
  {
    name: 'fanselect',
    description: 'Claim a fan role preference',
    options: [
      {
        type: 3,
        name: 'type',
        description: 'Role type',
        required: true,
        choices: [{ name: 'xscc', value: 'xscc' }],
      },
    ],
  },
];

function authorized(req) {
  const h = req.headers.authorization || '';
  const secret =
    process.env.DISCORD_BOT_API_SECRET ||
    process.env.DISCORD_BOT_TOKEN ||
    process.env.DISCORD_BOT_TOKEN2;
  if (!secret) return false;
  return h === 'Bearer ' + secret || h === 'Bot ' + secret;
}

async function putCommands(clientId, token, guildId, commands) {
  const url =
    'https://discord.com/api/v10/applications/' + clientId + '/guilds/' + guildId + '/commands';
  const r = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: 'Bot ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  const data = await r.json().catch(function () {
    return {};
  });
  return { ok: r.ok, status: r.status, data: data };
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const action = String(req.query.action || '').toLowerCase();

  if (action === 'status') {
    return res.status(200).json({
      ok: true,
      version: '1.0.0',
      bots: {
        bot1: {
          name: 'Keepclip',
          endpoint: '/api/bot1',
          aliases: ['/api/keepclip-bot1', '/api/interactions?bot=media'],
          commands: ['keepclip'],
        },
        bot2: {
          name: 'Keepclip(Stacker)',
          endpoint: '/api/bot2',
          aliases: ['/api/keepclip-bot2', '/api/interactions?bot=stacker'],
          commands: ['stacker', 'fanselect'],
        },
      },
      envPresent: {
        DISCORD_PUBLIC_KEY: !!process.env.DISCORD_PUBLIC_KEY,
        DISCORD_PUBLIC_KEY2: !!(process.env.DISCORD_PUBLIC_KEY2 || process.env.DISCORD_PUBLIC_KEY_BOT2),
        DISCORD_BOT_TOKEN: !!process.env.DISCORD_BOT_TOKEN,
        DISCORD_BOT_TOKEN2: !!process.env.DISCORD_BOT_TOKEN2,
        DISCORD_CLIENT_ID: !!process.env.DISCORD_CLIENT_ID,
        DISCORD_CLIENT_ID2: !!process.env.DISCORD_CLIENT_ID2,
        DISCORD_GUILD_ID: !!process.env.DISCORD_GUILD_ID,
      },
    });
  }

  if (action === 'register' && req.method === 'POST') {
    if (!authorized(req)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized — Bearer DISCORD_BOT_API_SECRET or bot token' });
    }
    const guild = process.env.DISCORD_GUILD_ID;
    if (!guild) return res.status(400).json({ ok: false, error: 'Missing DISCORD_GUILD_ID' });

    const which = String(req.query.bot || 'both').toLowerCase();
    const results = {};

    if (which === '1' || which === 'bot1' || which === 'both') {
      const id = process.env.DISCORD_CLIENT_ID;
      const token = process.env.DISCORD_BOT_TOKEN;
      if (!id || !token) results.bot1 = { ok: false, error: 'Missing DISCORD_CLIENT_ID or DISCORD_BOT_TOKEN' };
      else results.bot1 = await putCommands(id, token, guild, BOT1_COMMANDS);
    }
    if (which === '2' || which === 'bot2' || which === 'both') {
      const id2 = process.env.DISCORD_CLIENT_ID2 || process.env.DISCORD_CLIENT_ID_BOT2;
      const token2 = process.env.DISCORD_BOT_TOKEN2 || process.env.DISCORD_BOT_TOKEN_BOT2;
      if (!id2 || !token2) results.bot2 = { ok: false, error: 'Missing DISCORD_CLIENT_ID2 or DISCORD_BOT_TOKEN2' };
      else results.bot2 = await putCommands(id2, token2, guild, BOT2_COMMANDS);
    }

    const ok = Object.values(results).every(function (r) {
      return r && r.ok;
    });
    return res.status(ok ? 200 : 207).json({ ok: ok, results: results });
  }

  return res.status(400).json({ ok: false, error: 'Use ?action=status or ?action=register' });
};

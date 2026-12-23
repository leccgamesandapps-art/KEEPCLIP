const COMMANDS = [
  {
    name: 'keepclip',
    description: 'Keepclip archive commands',
    options: [
      { type: 1, name: 'connect', description: 'Connect Keepclip account' },
      { type: 1, name: 'verify', description: 'Verify connection' },
      { type: 1, name: 'disconnect', description: 'Disconnect Keepclip' },
      {
        type: 1,
        name: 'share',
        description: 'Post a saved clip by YourCode (all platforms)',
        options: [
          { type: 3, name: 'yourcode', description: 'YourCode from dashboard', required: true },
        ],
      },
      { type: 1, name: 'help', description: 'List Keepclip commands' },
    ],
  },
  {
    name: 'fanselect',
    description: 'Claim a fan role',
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
  const secret = process.env.DISCORD_BOT_API_SECRET || process.env.DISCORD_BOT_TOKEN;
  if (!secret) return false;
  return h === `Bearer ${secret}` || h === `Bot ${secret}`;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const action = String(req.query.action || '').toLowerCase();

  if (action === 'register' && req.method === 'POST') {
    if (!authorized(req)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
    const id = process.env.DISCORD_CLIENT_ID;
    const token = process.env.DISCORD_BOT_TOKEN;
    const guild = process.env.DISCORD_GUILD_ID;
    if (!id || !token || !guild) {
      return res.status(400).json({ ok: false, error: 'Missing CLIENT_ID, TOKEN, or GUILD_ID' });
    }
    const url = `https://discord.com/api/v10/applications/${id}/guilds/${guild}/commands`;
    const r = await fetch(url, {
      method: 'PUT',
      headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(COMMANDS),
    });
    const data = await r.json().catch(() => ({}));
    return res.status(r.ok ? 200 : r.status).json({ ok: r.ok, data });
  }

  if (action === 'status') {
    return res.status(200).json({
      ok: true,
      version: 'V1 A1.0.0',
      commands: ['keepclip', 'fanselect'],
      share: 'combined (no yt_share)',
    });
  }

  return res.status(400).json({ ok: false, error: 'Use ?action=register or status' });
};

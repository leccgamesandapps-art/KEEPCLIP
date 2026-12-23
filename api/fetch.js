module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const url = String(body.url || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ ok: false, error: 'Valid https URL required' });
  }

  let platform = 'web';
  if (/tiktok\.com|vm\.tiktok\.com/i.test(url)) platform = 'tiktok';
  else if (/instagram\.com|instagr\.am/i.test(url)) platform = 'instagram';
  else if (/threads\.(net|com)/i.test(url)) platform = 'threads';
  else if (/youtube\.com|youtu\.be/i.test(url)) platform = 'youtube';

  try {
    if (platform === 'youtube') {
      const oe = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url));
      if (oe.ok) {
        const j = await oe.json();
        return res.status(200).json({
          ok: true, platform, url,
          title: j.title || '', author: j.author_name || '',
          thumb: j.thumbnail_url || '', mediaType: 'video', playUrl: '', images: [],
        });
      }
    }

    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Keepclip/1.0; +https://keepclip.vercel.app)',
        Accept: 'text/html',
      },
      redirect: 'follow',
    });
    const html = await r.text();
    const og = (prop) => {
      const re = new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
      const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${prop}["']`, 'i');
      const m = html.match(re) || html.match(re2);
      return m ? m[1] : '';
    };
    const title = og('og:title') || '';
    const thumb = og('og:image') || '';
    const desc = og('og:description') || '';
    const video = og('og:video') || og('og:video:url') || '';

    return res.status(200).json({
      ok: true, platform, url,
      title: title || desc.slice(0, 120),
      author: '',
      thumb,
      mediaType: video ? 'video' : thumb ? 'image' : 'unknown',
      playUrl: video,
      images: thumb ? [thumb] : [],
      note: platform === 'instagram' || platform === 'threads'
        ? 'Public meta only — private posts cannot be fetched.'
        : undefined,
    });
  } catch (e) {
    return res.status(200).json({
      ok: false,
      error: 'Could not fetch media: ' + (e.message || String(e)).slice(0, 120),
      platform, url,
    });
  }
};

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'POST only' });
  }

  const body =
    typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  let url = String(body.url || req.query.url || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ ok: false, error: 'Valid https URL required' });
  }

  const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36';

  function detectPlatform(u) {
    const s = String(u).toLowerCase();
    if (/tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com/.test(s)) return 'tiktok';
    if (/instagram\.com|instagr\.am/.test(s)) return 'instagram';
    if (/threads\.(net|com)/.test(s)) return 'threads';
    if (/youtube\.com|youtu\.be/.test(s)) return 'youtube';
    return 'web';
  }

  async function resolveRedirects(u) {
    try {
      const r = await fetch(u, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': UA, Accept: 'text/html' },
      });
      return r.url || u;
    } catch {
      return u;
    }
  }

  function ogFromHtml(html, prop) {
    const esc = prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
      '<meta[^>]+(?:property|name)=["\']' + esc + '["\'][^>]+content=["\']([^"\']+)["\']',
      'i'
    );
    const re2 = new RegExp(
      '<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']' + esc + '["\']',
      'i'
    );
    const m = html.match(re) || html.match(re2);
    return m ? m[1].replace(/&amp;/g, '&') : '';
  }

  async function scrapeOg(u) {
    const r = await fetch(u, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
    });
    const html = await r.text();
    const title = ogFromHtml(html, 'og:title') || ogFromHtml(html, 'twitter:title');
    const thumb =
      ogFromHtml(html, 'og:image') ||
      ogFromHtml(html, 'og:image:secure_url') ||
      ogFromHtml(html, 'twitter:image');
    const desc = ogFromHtml(html, 'og:description') || ogFromHtml(html, 'description');
    const video =
      ogFromHtml(html, 'og:video') ||
      ogFromHtml(html, 'og:video:url') ||
      ogFromHtml(html, 'og:video:secure_url');
    const author =
      ogFromHtml(html, 'og:site_name') ||
      (html.match(/"author"\s*:\s*"([^"]+)"/i) || [])[1] ||
      '';
    return {
      finalUrl: r.url || u,
      title: title || (desc || '').slice(0, 140),
      thumb,
      desc,
      video,
      author,
    };
  }

  async function fetchTikTok(u) {
    // Primary: tikwm (works for vt/vm short links)
    try {
      const api =
        'https://www.tikwm.com/api/?url=' + encodeURIComponent(u) + '&hd=1';
      const r = await fetch(api, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
      });
      const j = await r.json();
      if (j && j.code === 0 && j.data) {
        const d = j.data;
        const author =
          (d.author && (d.author.unique_id || d.author.nickname)) ||
          d.author ||
          '';
        const thumb = d.cover || d.origin_cover || d.ai_dynamic_cover || '';
        const play = d.play || d.hdplay || d.wmplay || '';
        return {
          ok: true,
          platform: 'tiktok',
          url: u,
          title: d.title || d.content_desc || 'TikTok video',
          author: String(author || ''),
          thumb,
          mediaType: 'video',
          playUrl: play,
          images: thumb ? [thumb] : [],
          id: d.id || null,
          source: 'tikwm',
        };
      }
    } catch (e) {
      /* fall through */
    }

    // Fallback: resolve + oembed / og
    const finalUrl = await resolveRedirects(u);
    try {
      const oe = await fetch(
        'https://www.tiktok.com/oembed?url=' + encodeURIComponent(finalUrl),
        { headers: { 'User-Agent': UA } }
      );
      if (oe.ok) {
        const j = await oe.json();
        if (j.title || j.thumbnail_url || j.html) {
          return {
            ok: true,
            platform: 'tiktok',
            url: finalUrl,
            title: j.title || 'TikTok video',
            author: j.author_name || j.author_unique_id || '',
            thumb: j.thumbnail_url || '',
            mediaType: 'video',
            playUrl: '',
            images: j.thumbnail_url ? [j.thumbnail_url] : [],
            embedHtml: j.html || '',
            source: 'oembed',
          };
        }
      }
    } catch (e) {}

    const og = await scrapeOg(finalUrl);
    return {
      ok: true,
      platform: 'tiktok',
      url: og.finalUrl || finalUrl,
      title: og.title || 'TikTok',
      author: og.author || '',
      thumb: og.thumb || '',
      mediaType: og.video || og.thumb ? 'video' : 'unknown',
      playUrl: og.video || '',
      images: og.thumb ? [og.thumb] : [],
      source: 'og',
    };
  }

  async function fetchYouTube(u) {
    const oe = await fetch(
      'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(u),
      { headers: { 'User-Agent': UA } }
    );
    if (oe.ok) {
      const j = await oe.json();
      return {
        ok: true,
        platform: 'youtube',
        url: u,
        title: j.title || '',
        author: j.author_name || '',
        thumb: j.thumbnail_url || '',
        mediaType: 'video',
        playUrl: '',
        images: j.thumbnail_url ? [j.thumbnail_url] : [],
        source: 'oembed',
      };
    }
    const og = await scrapeOg(u);
    return {
      ok: !!(og.title || og.thumb),
      platform: 'youtube',
      url: u,
      title: og.title || 'YouTube',
      author: og.author || '',
      thumb: og.thumb || '',
      mediaType: 'video',
      playUrl: '',
      images: og.thumb ? [og.thumb] : [],
      source: 'og',
      error: og.title || og.thumb ? undefined : 'YouTube meta unavailable',
    };
  }

  async function fetchInstagramOrThreads(u, platform) {
    // Instagram oembed often needs token; try page OG with browser UA first
    const finalUrl = await resolveRedirects(u);
    try {
      const oeUrl =
        platform === 'instagram'
          ? 'https://www.instagram.com/api/v1/oembed/?url=' + encodeURIComponent(finalUrl)
          : null;
      if (oeUrl) {
        const oe = await fetch(oeUrl, { headers: { 'User-Agent': UA } });
        if (oe.ok) {
          const j = await oe.json();
          if (j.thumbnail_url || j.title) {
            return {
              ok: true,
              platform,
              url: finalUrl,
              title: j.title || platform,
              author: j.author_name || '',
              thumb: j.thumbnail_url || '',
              mediaType: 'image',
              playUrl: '',
              images: j.thumbnail_url ? [j.thumbnail_url] : [],
              source: 'oembed',
            };
          }
        }
      }
    } catch (e) {}

    const og = await scrapeOg(finalUrl);
    const hasMedia = !!(og.thumb || og.video || og.title);
    return {
      ok: hasMedia,
      platform,
      url: og.finalUrl || finalUrl,
      title: og.title || platform,
      author: og.author || '',
      thumb: og.thumb || '',
      mediaType: og.video ? 'video' : og.thumb ? 'image' : 'unknown',
      playUrl: og.video || '',
      images: og.thumb ? [og.thumb] : [],
      source: 'og',
      note: hasMedia
        ? undefined
        : 'Public meta only — login walls or private posts cannot be fetched.',
      error: hasMedia ? undefined : 'No public preview for this link',
    };
  }

  try {
    // Normalize short hosts into detection
    let platform = detectPlatform(url);
    if (platform === 'web') {
      url = await resolveRedirects(url);
      platform = detectPlatform(url);
    }

    if (platform === 'tiktok') {
      const out = await fetchTikTok(url);
      return res.status(200).json(out);
    }
    if (platform === 'youtube') {
      const out = await fetchYouTube(url);
      return res.status(200).json(out);
    }
    if (platform === 'instagram' || platform === 'threads') {
      const out = await fetchInstagramOrThreads(url, platform);
      return res.status(200).json(out);
    }

    const og = await scrapeOg(url);
    return res.status(200).json({
      ok: !!(og.title || og.thumb),
      platform: 'web',
      url: og.finalUrl || url,
      title: og.title || '',
      author: og.author || '',
      thumb: og.thumb || '',
      mediaType: og.video ? 'video' : og.thumb ? 'image' : 'unknown',
      playUrl: og.video || '',
      images: og.thumb ? [og.thumb] : [],
      source: 'og',
    });
  } catch (e) {
    return res.status(200).json({
      ok: false,
      error: 'Could not fetch media: ' + String(e.message || e).slice(0, 160),
      platform: detectPlatform(url),
      url,
    });
  }
};

import QRCode from 'qrcode';
import { STANDARD_GENRES, classifyTrack } from '../src/genres.js';

const REPO_SLUG = process.env.HEARFREE_GITHUB_REPO || 'rwegww/hearfree';
const RELEASE_TAG = process.env.HEARFREE_RELEASE_TAG || 'media-store';
const OWNER_NAME = process.env.HEARFREE_OWNER_NAME || 'Nguyễn Thanh Tiền';

let catalogCache = { tracks: [], fetchedAt: 0 };

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : {};
}

async function fetchCloudCatalog(force = false) {
  const now = Date.now();
  if (!force && now - catalogCache.fetchedAt < 15000) {
    return catalogCache.tracks;
  }
  const catalogUrl = `https://github.com/${REPO_SLUG}/releases/download/${RELEASE_TAG}/catalog.json?t=${now}`;
  try {
    const res = await fetch(catalogUrl, { redirect: 'follow' });
    if (res.ok) {
      const data = await res.json();
      const tracks = Array.isArray(data) ? data : (Array.isArray(data?.tracks) ? data.tracks : []);
      catalogCache = { tracks, fetchedAt: now };
      return tracks;
    }
  } catch {
    // No catalog synced yet
  }
  catalogCache = { tracks: [], fetchedAt: now };
  return [];
}

function mapAudiusTrack(item) {
  const id = String(item?.id || '');
  if (!id) return null;
  const title = String(item.title || 'Không rõ tiêu đề').trim();
  const artist = String(item.user?.name || item.user?.handle || 'Nghệ sĩ Audius').trim();
  const artwork = item.artwork?.['480x480'] || item.artwork?.['150x150'] || '/icons/default-cover.png?v=2';
  const rawGenre = String(item.genre || '').trim();
  const genre = classifyTrack({ title, artist, album: item.mood || '', rawGenre });
  return {
    id: `audius_${id}`,
    videoId: `audius_${id}`,
    url: `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=HearFree`,
    streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=HearFree`,
    coverUrl: artwork,
    thumbnail: artwork,
    title,
    artist,
    album: rawGenre || 'HearFree Online',
    folder: 'Online 24/7',
    genre,
    duration: Number.isFinite(item.duration) ? item.duration : 0,
    extractor: 'Audius 24/7',
    directPlayable: true,
    hasCover: true
  };
}

async function searchAudius(query, limit = 15) {
  const clean = String(query || '').trim();
  if (!clean) {
    throw new Error('Vui lòng nhập tên bài hát hoặc ca sĩ');
  }
  const url = `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(clean)}&app_name=HearFree`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Không kết nối được nguồn nhạc online (HTTP ${res.status})`);
  }
  const json = await res.json();
  const list = Array.isArray(json?.data) ? json.data : [];
  return list.slice(0, limit).map(mapAudiusTrack).filter(Boolean);
}

function buildCloudRadioQueries(genre) {
  const map = {
    'Rap / Hip-Hop': ['hip hop rap chill', 'rap beat', 'underground hip hop'],
    'Nhạc Buồn / Tâm Trạng': ['sad lofi piano', 'emotional chill ballad', 'melancholy'],
    'V-Pop / Nhạc Trẻ': ['vietnam pop', 'vpop chill', 'asian pop'],
    'Lo-Fi / Chill': ['lofi chill', 'chillhop study beats', 'ambient chill'],
    'Remix / EDM': ['edm remix', 'deep house', 'electronic dance'],
    'Indie / Acoustic': ['indie acoustic', 'acoustic guitar', 'indie chill'],
    'US-UK / Pop': ['pop hit', 'r&b pop', 'chill pop'],
    'Bolero / Trữ Tình': ['acoustic ballad', 'bolero guitar', 'chill guitar']
  };
  return map[genre] || ['lofi chill', 'pop chill'];
}

export default async function handler(req, res) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'hearfree.vercel.app';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const origin = `${proto}://${host}`;
  const urlObj = new URL(req.url || '/', origin);
  const pathname = urlObj.pathname;

  if (pathname === '/api/status' && req.method === 'GET') {
    const tracks = await fetchCloudCatalog();
    const publicUrl = `${origin}/hearfree`;
    return sendJson(res, 200, {
      authRequired: false,
      authenticated: true,
      cloudMode: true,
      repoSlug: REPO_SLUG,
      ownerName: OWNER_NAME,
      publicUrl,
      tunnelStatus: 'online',
      lanUrls: [publicUrl],
      port: 443,
      trackCount: tracks.length,
      musicDirs: [`Cloud GitHub (${REPO_SLUG})`],
      secureContext: true
    });
  }

  if (pathname === '/api/tracks' && req.method === 'GET') {
    const tracks = await fetchCloudCatalog();
    return sendJson(res, 200, { tracks });
  }

  if (pathname === '/api/rescan' && req.method === 'POST') {
    const tracks = await fetchCloudCatalog(true);
    return sendJson(res, 200, { ok: true, trackCount: tracks.length, tracks });
  }

  if (pathname === '/api/genres' && req.method === 'GET') {
    return sendJson(res, 200, { genres: STANDARD_GENRES });
  }

  if (pathname === '/api/qrcode' && req.method === 'GET') {
    const targetUrl = urlObj.searchParams.get('url') || `${origin}/hearfree`;
    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' }
    });
    return sendJson(res, 200, { url: targetUrl, svg });
  }

  if (pathname === '/api/online/jobs' && req.method === 'GET') {
    return sendJson(res, 200, {
      tools: { ready: true, cloudMode: true },
      jobs: []
    });
  }

  if (pathname === '/api/online/search' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const results = await searchAudius(body.query, 15);
      return sendJson(res, 200, { results });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/radio/prepare' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const genre = String(body.genre || 'Lo-Fi / Chill').trim();
      const excluded = new Set(Array.isArray(body.excludeVideoIds) ? body.excludeVideoIds : []);
      const queries = buildCloudRadioQueries(genre);

      let chosen = null;
      for (const q of queries) {
        const candidates = await searchAudius(q, 15);
        const filtered = candidates.filter((c) => !excluded.has(c.videoId) && c.duration >= 45 && c.duration <= 900);
        const pool = filtered.length ? filtered : candidates.filter((c) => !excluded.has(c.videoId));
        if (pool.length > 0) {
          chosen = pool[Math.floor(Math.random() * Math.min(5, pool.length))];
          break;
        }
      }
      if (!chosen) {
        return sendJson(res, 404, { error: `Không tìm thấy bài tương tự loại "${genre}"` });
      }
      return sendJson(res, 200, {
        track: {
          ...chosen,
          id: `radio_${chosen.videoId}`,
          isRadio: true,
          genre,
          album: `Radio Online · ${genre}`
        }
      });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/playlists' && req.method === 'GET') {
    return sendJson(res, 200, { playlists: [] });
  }
  if (pathname === '/api/favorites' && req.method === 'GET') {
    return sendJson(res, 200, { favorites: [] });
  }
  if (pathname === '/api/favorites/toggle' && req.method === 'POST') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, { liked: true, trackId: body.trackId, cloudLocalOnly: true });
  }
  if (pathname.startsWith('/api/tracks/') && pathname.endsWith('/genre') && req.method === 'PUT') {
    const body = await readJsonBody(req);
    const id = pathname.slice('/api/tracks/'.length, -'/genre'.length);
    return sendJson(res, 200, { ok: true, id, genre: body.genre, cloudLocalOnly: true });
  }
  if (pathname === '/api/settings' && req.method === 'GET') {
    return sendJson(res, 200, {
      port: 443,
      ownerName: OWNER_NAME,
      musicDirs: [`Cloud GitHub (${REPO_SLUG})`],
      hasPin: false,
      cloudMode: true
    });
  }
  if (pathname === '/api/settings' && req.method === 'PUT') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, {
      ok: true,
      ownerName: body.ownerName || OWNER_NAME,
      musicDirs: [`Cloud GitHub (${REPO_SLUG})`],
      hasPin: false,
      trackCount: (await fetchCloudCatalog()).length
    });
  }

  return sendJson(res, 404, { error: 'API endpoint không tồn tại trên Cloud' });
}

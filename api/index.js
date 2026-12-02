import QRCode from 'qrcode';
import { STANDARD_GENRES, classifyTrack } from '../src/genres.js';

const MEDIA_REPO = process.env.HEARFREE_MEDIA_REPO || 'rwegww/hearfree-media';
const RELEASE_TAG = process.env.HEARFREE_RELEASE_TAG || 'media-store';
const GITHUB_TOKEN = process.env.HEARFREE_GITHUB_TOKEN || '';
const OWNER_NAME = process.env.HEARFREE_OWNER_NAME || 'Nguyễn Thanh Tiền';
const UNLOCK_PASS = process.env.HEARFREE_UNLOCK_PASS || '210114';
const PREVIEW_LIMIT = 10;

let catalogCache = { tracks: [], fetchedAt: 0 };

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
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

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function isUnlocked(req, urlObj) {
  if (!UNLOCK_PASS) return true;
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ') && auth.slice(7).trim() === UNLOCK_PASS) {
    return true;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.hearfree_unlock === UNLOCK_PASS) {
    return true;
  }
  if (urlObj.searchParams.get('pass') === UNLOCK_PASS) {
    return true;
  }
  return false;
}

async function fetchCloudCatalog(force = false) {
  const now = Date.now();
  if (!force && now - catalogCache.fetchedAt < 20000 && catalogCache.tracks.length > 0) {
    return catalogCache.tracks;
  }

  try {
    if (GITHUB_TOKEN) {
      const releaseRes = await fetch(`https://api.github.com/repos/${MEDIA_REPO}/releases/tags/${RELEASE_TAG}`, {
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'HearFree-Vercel'
        }
      });
      if (releaseRes.ok) {
        const release = await releaseRes.json();
        const catalogAsset = (release.assets || []).find((a) => a.name === 'catalog.json');
        if (catalogAsset) {
          const fileRes = await fetch(`https://api.github.com/repos/${MEDIA_REPO}/releases/assets/${catalogAsset.id}`, {
            headers: {
              Authorization: `Bearer ${GITHUB_TOKEN}`,
              Accept: 'application/octet-stream',
              'User-Agent': 'HearFree-Vercel'
            }
          });
          if (fileRes.ok) {
            const data = await fileRes.json();
            const tracks = Array.isArray(data?.tracks) ? data.tracks : [];
            catalogCache = { tracks, fetchedAt: now };
            return tracks;
          }
        }
      }
    } else {
      const publicUrl = `https://github.com/${MEDIA_REPO}/releases/download/${RELEASE_TAG}/catalog.json?t=${now}`;
      const res = await fetch(publicUrl, { redirect: 'follow' });
      if (res.ok) {
        const data = await res.json();
        const tracks = Array.isArray(data?.tracks) ? data.tracks : [];
        catalogCache = { tracks, fetchedAt: now };
        return tracks;
      }
    }
  } catch {
    // fallback to existing cache if transient error
  }
  return catalogCache.tracks;
}

function getVisibleTracks(allTracks, unlocked) {
  if (unlocked) return allTracks;
  return allTracks.slice(0, PREVIEW_LIMIT);
}

const signedUrlCache = new Map();
const MAX_STREAM_CHUNK = 2 * 1024 * 1024; // 2 MB per chunk (well below Vercel 4.5 MB limit)

async function resolvePrivateAssetSignedUrl(assetId, force = false) {
  if (!GITHUB_TOKEN) return null;
  const cached = signedUrlCache.get(assetId);
  if (!force && cached && Date.now() - cached.at < 180000) {
    return cached.url;
  }
  const res = await fetch(`https://api.github.com/repos/${MEDIA_REPO}/releases/assets/${encodeURIComponent(assetId)}`, {
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: 'application/octet-stream',
      'User-Agent': 'HearFree-Vercel'
    },
    redirect: 'manual'
  });
  const location = res.headers.get('location');
  if (location) {
    signedUrlCache.set(assetId, { url: location, at: Date.now() });
    return location;
  }
  return null;
}

function parseRangeHeader(rangeHeader, fileSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) {
    return null;
  }
  const spec = rangeHeader.slice(6).split(',')[0].trim();
  const dashIdx = spec.indexOf('-');
  if (dashIdx === -1) return { invalid: true };

  const startStr = spec.slice(0, dashIdx).trim();
  const endStr = spec.slice(dashIdx + 1).trim();

  let start;
  let end;
  if (startStr === '') {
    const suffixLen = Number(endStr);
    if (!Number.isInteger(suffixLen) || suffixLen <= 0) return { invalid: true };
    start = Math.max(0, fileSize - suffixLen);
    end = fileSize - 1;
  } else {
    start = Number(startStr);
    end = endStr === '' ? fileSize - 1 : Number(endStr);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0) {
      return { invalid: true };
    }
    if (end >= fileSize) end = fileSize - 1;
  }

  if (start >= fileSize || start > end) {
    return { invalid: true };
  }
  if (end - start + 1 > MAX_STREAM_CHUNK) {
    end = start + MAX_STREAM_CHUNK - 1;
  }
  return { start, end };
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
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'playms.vercel.app';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const origin = `${proto}://${host}`;
  const urlObj = new URL(req.url || '/', origin);
  const pathname = urlObj.pathname;
  const unlocked = isUnlocked(req, urlObj);

  if (pathname === '/api/status' && req.method === 'GET') {
    const allTracks = await fetchCloudCatalog();
    const visibleTracks = getVisibleTracks(allTracks, unlocked);
    const publicUrl = `${origin}/hearfree`;
    return sendJson(res, 200, {
      authRequired: false,
      authenticated: true,
      unlockRequired: true,
      unlocked,
      previewLimit: PREVIEW_LIMIT,
      totalTrackCount: allTracks.length,
      trackCount: visibleTracks.length,
      cloudMode: true,
      repoSlug: MEDIA_REPO,
      ownerName: OWNER_NAME,
      publicUrl,
      tunnelStatus: 'online',
      lanUrls: [publicUrl],
      port: 443,
      musicDirs: [`Kho riêng tư (${MEDIA_REPO})`],
      secureContext: true
    });
  }

  if (pathname === '/api/unlock' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const submitted = String(body.pass || '').trim();
      if (submitted !== UNLOCK_PASS) {
        return sendJson(res, 401, { error: 'Mật khẩu không đúng' });
      }
      const allTracks = await fetchCloudCatalog();
      return sendJson(
        res,
        200,
        {
          ok: true,
          unlocked: true,
          totalTrackCount: allTracks.length,
          tracks: allTracks
        },
        {
          'Set-Cookie': `hearfree_unlock=${encodeURIComponent(UNLOCK_PASS)}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=2592000`
        }
      );
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/lock' && req.method === 'POST') {
    const allTracks = await fetchCloudCatalog();
    return sendJson(
      res,
      200,
      {
        ok: true,
        unlocked: false,
        totalTrackCount: allTracks.length,
        tracks: getVisibleTracks(allTracks, false)
      },
      {
        'Set-Cookie': 'hearfree_unlock=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0'
      }
    );
  }

  if (pathname === '/api/tracks' && req.method === 'GET') {
    const allTracks = await fetchCloudCatalog();
    return sendJson(res, 200, {
      unlocked,
      totalTrackCount: allTracks.length,
      tracks: getVisibleTracks(allTracks, unlocked)
    });
  }

  if (pathname === '/api/rescan' && req.method === 'POST') {
    const allTracks = await fetchCloudCatalog(true);
    const visible = getVisibleTracks(allTracks, unlocked);
    return sendJson(res, 200, {
      ok: true,
      unlocked,
      totalTrackCount: allTracks.length,
      trackCount: visible.length,
      tracks: visible
    });
  }

  if (pathname.startsWith('/api/cloud-stream/') && (req.method === 'GET' || req.method === 'HEAD')) {
    const raw = pathname.slice('/api/cloud-stream/'.length);
    const assetId = raw.replace(/\.[^.]+$/, '');
    const allTracks = await fetchCloudCatalog();
    const visible = getVisibleTracks(allTracks, unlocked);
    const matchedTrack = visible.find((t) => String(t.audioAssetId) === assetId);
    if (!matchedTrack) {
      return sendJson(res, 403, { error: 'Bài hát đang bị khóa. Nhập mật khẩu để mở khóa danh sách.' });
    }
    let signedUrl = await resolvePrivateAssetSignedUrl(assetId);
    if (!signedUrl) {
      return sendJson(res, 404, { error: 'Không lấy được luồng phát nhạc' });
    }

    let totalSize = Number(matchedTrack.size) || 0;
    if (!totalSize) {
      const headProbe = await fetch(signedUrl, { method: 'HEAD' });
      totalSize = Number(headProbe.headers.get('content-length')) || 0;
    }

    const mimeType = matchedTrack.mimeType || 'audio/mp4';
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'no-transform');

    if (req.method === 'HEAD') {
      res.statusCode = 200;
      if (totalSize > 0) res.setHeader('Content-Length', totalSize);
      res.end();
      return;
    }

    let start = 0;
    let end = totalSize > 0 ? Math.min(totalSize - 1, MAX_STREAM_CHUNK - 1) : MAX_STREAM_CHUNK - 1;
    if (req.headers.range && totalSize > 0) {
      const parsed = parseRangeHeader(req.headers.range, totalSize);
      if (parsed?.invalid) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.end();
        return;
      }
      if (parsed) {
        start = parsed.start;
        end = parsed.end;
      }
    }

    let upstream = await fetch(signedUrl, { headers: { Range: `bytes=${start}-${end}` } });
    if (upstream.status === 403 || upstream.status === 410) {
      signedUrl = await resolvePrivateAssetSignedUrl(assetId, true);
      if (signedUrl) {
        upstream = await fetch(signedUrl, { headers: { Range: `bytes=${start}-${end}` } });
      }
    }
    if (!upstream.ok && upstream.status !== 206) {
      return sendJson(res, 502, { error: 'Không tải được dữ liệu âm thanh' });
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    const upstreamRange = upstream.headers.get('content-range');
    res.statusCode = 206;
    res.setHeader('Content-Range', upstreamRange || `bytes ${start}-${start + buf.length - 1}/${totalSize}`);
    res.setHeader('Content-Length', buf.length);
    res.end(buf);
    return;
  }

  if (pathname.startsWith('/api/cloud-cover/') && req.method === 'GET') {
    const assetId = pathname.slice('/api/cloud-cover/'.length).replace(/\.[^.]+$/, '');
    const allTracks = await fetchCloudCatalog();
    const visible = getVisibleTracks(allTracks, unlocked);
    const allowed = visible.some((t) => String(t.coverAssetId) === assetId);
    if (!allowed) {
      res.statusCode = 302;
      res.setHeader('Location', '/icons/default-cover.png?v=2');
      res.end();
      return;
    }
    const signedUrl = await resolvePrivateAssetSignedUrl(assetId);
    res.statusCode = 302;
    res.setHeader('Location', signedUrl || '/icons/default-cover.png?v=2');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.end();
    return;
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
      musicDirs: [`Kho riêng tư (${MEDIA_REPO})`],
      hasPin: false,
      cloudMode: true
    });
  }
  if (pathname === '/api/settings' && req.method === 'PUT') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, {
      ok: true,
      ownerName: body.ownerName || OWNER_NAME,
      musicDirs: [`Kho riêng tư (${MEDIA_REPO})`],
      hasPin: false,
      trackCount: getVisibleTracks(await fetchCloudCatalog(), unlocked).length
    });
  }

  return sendJson(res, 404, { error: 'API endpoint không tồn tại trên Cloud' });
}

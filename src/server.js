import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import QRCode from 'qrcode';
import { DEFAULT_MUSIC_DIR, PUBLIC_DIR, getConfig, loadConfig, saveConfig } from './config.js';
import { enqueueDownload, ensureYtDlp, getToolsStatus, listDownloadJobs, searchOnline } from './downloader.js';
import { STANDARD_GENRES } from './genres.js';
import { getIconPng } from './icons.js';
import { createPlaylist, deletePlaylist, listFavorites, listPlaylists, toggleFavorite, updatePlaylist } from './playlists.js';
import { fetchRadioCover, getRadioTrackFile, prepareSimilarRadioTrack, saveRadioTrackToLibrary } from './radio.js';
import { ensureInitialSampleMusic } from './sample-audio.js';
import { AUDIO_MIME_TYPES, getPublicTracks, getTrackById, getTrackCover, scanLibrary, updateTrackGenre } from './scanner.js';
import { getTunnelState, startPublicTunnel } from './tunnel.js';

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function getLanUrls(port) {
  const urls = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${port}/hearfree`);
      }
    }
  }
  return urls;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

function isAuthenticated(req, urlObj) {
  const { accessPin } = getConfig();
  if (!accessPin) return true;

  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ') && authHeader.slice(7).trim() === accessPin) {
    return true;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.playms_pin === accessPin) {
    return true;
  }
  const queryPin = urlObj.searchParams.get('pin');
  if (queryPin === accessPin) {
    return true;
  }
  return false;
}

const UNLOCK_PASS = process.env.HEARFREE_UNLOCK_PASS || '210114';
const PREVIEW_LIMIT = 10;

function isListUnlocked(req, urlObj) {
  if (!UNLOCK_PASS) return true;
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.hearfree_unlock === UNLOCK_PASS) return true;
  if (urlObj.searchParams.get('pass') === UNLOCK_PASS) return true;
  return false;
}

function getVisibleTracksList(allTracks, unlocked) {
  return unlocked ? allTracks : allTracks.slice(0, PREVIEW_LIMIT);
}

async function readJsonBody(req, maxBytes = 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('Payload too large');
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : {};
}

/**
 * Parses an HTTP Range header (`bytes=start-end`) into inclusive byte bounds.
 */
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
    // Suffix byte range: bytes=-500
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
    if (end >= fileSize) {
      end = fileSize - 1;
    }
  }

  if (start >= fileSize || start > end) {
    return { invalid: true };
  }
  return { start, end };
}

/**
 * Streams an audio file with full HTTP 206 Partial Content & HEAD support required by iOS CoreMedia.
 */
async function streamFileWithRanges(req, res, fullPath, mimeType) {
  let stat;
  try {
    stat = await fs.stat(fullPath);
  } catch {
    return sendJson(res, 404, { error: 'File nhạc không còn tồn tại trên máy' });
  }

  const fileSize = stat.size;
  const baseHeaders = {
    'Accept-Ranges': 'bytes',
    'Content-Type': mimeType,
    'Cache-Control': 'no-transform',
    'X-Accel-Buffering': 'no'
  };

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const range = parseRangeHeader(rangeHeader, fileSize);
    if (range?.invalid) {
      res.writeHead(416, {
        ...baseHeaders,
        'Content-Range': `bytes */${fileSize}`
      });
      res.end();
      return;
    }

    if (range) {
      const { start, end } = range;
      const chunkLength = end - start + 1;
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': chunkLength
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fsSync.createReadStream(fullPath, { start, end });
      const cleanup = () => {
        if (!stream.destroyed) stream.destroy();
      };
      req.on('close', cleanup);
      res.on('close', cleanup);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    ...baseHeaders,
    'Content-Length': fileSize
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fsSync.createReadStream(fullPath);
  const cleanup = () => {
    if (!stream.destroyed) stream.destroy();
  };
  req.on('close', cleanup);
  res.on('close', cleanup);
  stream.on('error', () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
}

async function handleStream(req, res, idWithExt) {
  const track = getTrackById(idWithExt);
  if (!track) {
    return sendJson(res, 404, { error: 'Không tìm thấy bài hát' });
  }
  return streamFileWithRanges(req, res, track.fullPath, track.mimeType);
}

async function handleUpload(req, res) {
  const rawHeaderName = req.headers['x-file-name'];
  if (!rawHeaderName) {
    return sendJson(res, 400, { error: 'Thiếu header X-File-Name' });
  }
  let decodedName;
  try {
    decodedName = decodeURIComponent(String(rawHeaderName));
  } catch {
    decodedName = String(rawHeaderName);
  }
  const safeBaseName = path.basename(decodedName).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const ext = path.extname(safeBaseName).toLowerCase();
  if (!AUDIO_MIME_TYPES[ext]) {
    return sendJson(res, 400, {
      error: `Định dạng không hỗ trợ (${ext || 'không rõ'}). Hỗ trợ: ${Object.keys(AUDIO_MIME_TYPES).join(', ')}`
    });
  }

  const config = getConfig();
  const targetDir = config.musicDirs[0] || DEFAULT_MUSIC_DIR;
  await fs.mkdir(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, safeBaseName);

  const maxUploadBytes = 250 * 1024 * 1024; // 250MB
  let received = 0;
  const writeStream = fsSync.createWriteStream(targetPath);

  try {
    await new Promise((resolve, reject) => {
      req.on('data', (chunk) => {
        received += chunk.length;
        if (received > maxUploadBytes) {
          req.destroy(new Error('File vượt quá giới hạn 250MB'));
          return;
        }
        if (!writeStream.write(chunk)) {
          req.pause();
          writeStream.once('drain', () => req.resume());
        }
      });
      req.on('end', () => writeStream.end(resolve));
      req.on('error', reject);
      writeStream.on('error', reject);
    });
  } catch (err) {
    writeStream.destroy();
    await fs.rm(targetPath, { force: true }).catch(() => { });
    return sendJson(res, 400, { error: err.message || 'Lỗi tải file lên' });
  }

  const tracks = await scanLibrary();
  return sendJson(res, 201, {
    ok: true,
    fileName: safeBaseName,
    trackCount: tracks.length,
    tracks: getPublicTracks()
  });
}

async function serveStatic(req, res, pathname) {
  if (pathname.startsWith('/icons/')) {
    const iconName = pathname.slice('/icons/'.length);
    const buf = getIconPng(iconName);
    if (buf) {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': buf.length,
        'Cache-Control': 'public, max-age=86400'
      });
      res.end(buf);
      return;
    }
  }

  if (pathname === '/' || pathname === '/index.html') {
    res.writeHead(302, { Location: '/hearfree' });
    res.end();
    return;
  }

  const isHearFreeIndex = pathname === '/hearfree' || pathname === '/hearfree/' || pathname === '/hearfree.html';
  const cleanRel = isHearFreeIndex ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, cleanRel);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let data;
  try {
    data = await fs.readFile(resolved);
  } catch {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  const mime = STATIC_MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = cleanRel === 'sw.js' ? 'no-cache, no-store, must-revalidate' : 'public, max-age=300';

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': data.length,
    'Cache-Control': cacheControl
  });
  res.end(data);
}

async function handleRequest(req, res) {
  const host = req.headers.host || 'localhost';
  const urlObj = new URL(req.url || '/', `http://${host}`);
  const pathname = urlObj.pathname;

  if (pathname === '/api/status' && req.method === 'GET') {
    const config = getConfig();
    const authed = isAuthenticated(req, urlObj);
    const lanUrls = getLanUrls(config.port);
    const proto = req.headers['x-forwarded-proto'] || 'http';
    const isSecure = proto === 'https' || host.startsWith('localhost') || host.startsWith('127.0.0.1');
    const tunnel = getTunnelState();
    const unlocked = isListUnlocked(req, urlObj);
    const allTracks = getPublicTracks();
    const visibleTracks = getVisibleTracksList(allTracks, unlocked);
    return sendJson(res, 200, {
      authRequired: Boolean(config.accessPin),
      authenticated: authed,
      unlockRequired: true,
      unlocked,
      previewLimit: PREVIEW_LIMIT,
      totalTrackCount: allTracks.length,
      ownerName: config.ownerName,
      publicUrl: tunnel.publicUrl,
      tunnelStatus: tunnel.status,
      lanUrls,
      port: config.port,
      trackCount: visibleTracks.length,
      musicDirs: authed ? config.musicDirs : [],
      secureContext: isSecure
    });
  }

  if (pathname === '/api/auth' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const { accessPin } = getConfig();
      const submitted = String(body.pin || '').trim();
      if (!accessPin || submitted === accessPin) {
        const cookieVal = encodeURIComponent(accessPin);
        return sendJson(
          res,
          200,
          { ok: true, pin: accessPin },
          { 'Set-Cookie': `playms_pin=${cookieVal}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` }
        );
      }
      return sendJson(res, 401, { error: 'Mã PIN không đúng' });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname.startsWith('/api/')) {
    if (!isAuthenticated(req, urlObj)) {
      return sendJson(res, 401, { error: 'Yêu cầu mã PIN để truy cập' });
    }

    const unlocked = isListUnlocked(req, urlObj);

    if (pathname === '/api/unlock' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        if (String(body.pass || '').trim() !== UNLOCK_PASS) {
          return sendJson(res, 401, { error: 'Mật khẩu không đúng' });
        }
        const allTracks = getPublicTracks();
        return sendJson(
          res,
          200,
          { ok: true, unlocked: true, totalTrackCount: allTracks.length, tracks: allTracks },
          { 'Set-Cookie': `hearfree_unlock=${encodeURIComponent(UNLOCK_PASS)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` }
        );
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname === '/api/lock' && req.method === 'POST') {
      const allTracks = getPublicTracks();
      return sendJson(
        res,
        200,
        { ok: true, unlocked: false, totalTrackCount: allTracks.length, tracks: getVisibleTracksList(allTracks, false) },
        { 'Set-Cookie': 'hearfree_unlock=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' }
      );
    }

    if (pathname === '/api/tracks' && req.method === 'GET') {
      const allTracks = getPublicTracks();
      return sendJson(res, 200, {
        unlocked,
        totalTrackCount: allTracks.length,
        tracks: getVisibleTracksList(allTracks, unlocked)
      });
    }

    if (pathname === '/api/rescan' && req.method === 'POST') {
      await scanLibrary();
      const allTracks = getPublicTracks();
      const visible = getVisibleTracksList(allTracks, unlocked);
      return sendJson(res, 200, { ok: true, unlocked, totalTrackCount: allTracks.length, trackCount: visible.length, tracks: visible });
    }

    if (pathname.startsWith('/api/stream/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const idWithExt = pathname.slice('/api/stream/'.length);
      if (!unlocked) {
        const cleanId = idWithExt.replace(/\.[^.]+$/, '');
        const allowed = getVisibleTracksList(getPublicTracks(), false).some((t) => t.id === cleanId);
        if (!allowed) {
          return sendJson(res, 403, { error: 'Bài hát đang bị khóa. Nhập mật khẩu để mở khóa danh sách.' });
        }
      }
      return handleStream(req, res, idWithExt);
    }

    if (pathname.startsWith('/api/cover/') && req.method === 'GET') {
      const id = pathname.slice('/api/cover/'.length);
      const track = getTrackById(id);
      const cover = await getTrackCover(track);
      if (cover) {
        res.writeHead(200, {
          'Content-Type': cover.mimeType,
          'Content-Length': cover.data.length,
          'Cache-Control': 'public, max-age=86400'
        });
        res.end(cover.data);
        return;
      }
      const fallback = getIconPng('default-cover.png');
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': fallback.length,
        'Cache-Control': 'public, max-age=86400'
      });
      res.end(fallback);
      return;
    }

    if (pathname === '/api/upload' && req.method === 'POST') {
      return handleUpload(req, res);
    }

    if (pathname === '/api/playlists' && req.method === 'GET') {
      const playlists = await listPlaylists();
      return sendJson(res, 200, { playlists });
    }

    if (pathname === '/api/playlists' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const playlist = await createPlaylist(body.name, body.trackIds);
        return sendJson(res, 201, { playlist });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname.startsWith('/api/playlists/') && req.method === 'PUT') {
      try {
        const id = pathname.slice('/api/playlists/'.length);
        const body = await readJsonBody(req);
        const updated = await updatePlaylist(id, body);
        if (!updated) return sendJson(res, 404, { error: 'Không tìm thấy playlist' });
        return sendJson(res, 200, { playlist: updated });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname.startsWith('/api/playlists/') && req.method === 'DELETE') {
      const id = pathname.slice('/api/playlists/'.length);
      const ok = await deletePlaylist(id);
      if (!ok) return sendJson(res, 404, { error: 'Không tìm thấy playlist' });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/favorites' && req.method === 'GET') {
      const favorites = await listFavorites();
      return sendJson(res, 200, { favorites });
    }

    if (pathname === '/api/favorites/toggle' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const result = await toggleFavorite(body.trackId);
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname === '/api/settings' && req.method === 'GET') {
      const config = getConfig();
      return sendJson(res, 200, {
        port: config.port,
        ownerName: config.ownerName,
        musicDirs: config.musicDirs,
        hasPin: Boolean(config.accessPin)
      });
    }

    if (pathname === '/api/settings' && req.method === 'PUT') {
      try {
        const body = await readJsonBody(req);
        const current = getConfig();
        let nextDirs = current.musicDirs;

        if (Array.isArray(body.musicDirs)) {
          const validated = [];
          for (const rawDir of body.musicDirs) {
            const resolved = path.resolve(String(rawDir).trim());
            if (!resolved) continue;
            let stat;
            try {
              stat = await fs.stat(resolved);
            } catch {
              return sendJson(res, 400, { error: `Thư mục không tồn tại trên máy tính: ${resolved}` });
            }
            if (!stat.isDirectory()) {
              return sendJson(res, 400, { error: `Đường dẫn không phải thư mục: ${resolved}` });
            }
            validated.push(resolved);
          }
          if (validated.length === 0) {
            return sendJson(res, 400, { error: 'Cần ít nhất 1 thư mục nhạc hợp lệ' });
          }
          nextDirs = validated;
        }

        const nextPin = typeof body.accessPin === 'string' ? body.accessPin.trim() : current.accessPin;
        const nextOwner = typeof body.ownerName === 'string' && body.ownerName.trim()
          ? body.ownerName.trim()
          : current.ownerName;
        const saved = await saveConfig({ ...current, musicDirs: nextDirs, accessPin: nextPin, ownerName: nextOwner });
        await scanLibrary();
        const tracks = getPublicTracks();
        const cookieVal = encodeURIComponent(saved.accessPin);
        return sendJson(
          res,
          200,
          {
            ok: true,
            ownerName: saved.ownerName,
            musicDirs: saved.musicDirs,
            hasPin: Boolean(saved.accessPin),
            trackCount: tracks.length,
            tracks
          },
          saved.accessPin
            ? { 'Set-Cookie': `playms_pin=${cookieVal}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` }
            : {}
        );
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname === '/api/qrcode' && req.method === 'GET') {
      const targetUrl =
        urlObj.searchParams.get('url') ||
        getTunnelState().publicUrl ||
        getLanUrls(getConfig().port)[0] ||
        `http://localhost:${getConfig().port}/hearfree`;
      const svg = await QRCode.toString(targetUrl, {
        type: 'svg',
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' }
      });
      return sendJson(res, 200, { url: targetUrl, svg });
    }

    if (pathname === '/api/online/jobs' && req.method === 'GET') {
      return sendJson(res, 200, {
        tools: getToolsStatus(),
        jobs: listDownloadJobs()
      });
    }

    if (pathname === '/api/online/setup' && req.method === 'POST') {
      try {
        await ensureYtDlp();
        return sendJson(res, 200, { ok: true, tools: getToolsStatus() });
      } catch (err) {
        return sendJson(res, 500, { error: err.message, tools: getToolsStatus() });
      }
    }

    if (pathname === '/api/online/search' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const results = await searchOnline(body.query, body.source || 'youtube');
        return sendJson(res, 200, { results });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname === '/api/online/download' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const job = enqueueDownload({
          url: body.url,
          title: body.title,
          artist: body.artist,
          thumbnail: body.thumbnail
        });
        return sendJson(res, 202, { job });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname === '/api/genres' && req.method === 'GET') {
      return sendJson(res, 200, { genres: STANDARD_GENRES });
    }

    if (pathname.startsWith('/api/tracks/') && pathname.endsWith('/genre') && req.method === 'PUT') {
      try {
        const id = pathname.slice('/api/tracks/'.length, -'/genre'.length);
        const body = await readJsonBody(req);
        const updated = await updateTrackGenre(id, body.genre);
        if (!updated) {
          return sendJson(res, 404, { error: 'Không tìm thấy bài hát' });
        }
        return sendJson(res, 200, { ok: true, track: updated, tracks: getPublicTracks() });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname === '/api/radio/prepare' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const track = await prepareSimilarRadioTrack({
          genre: body.genre,
          seedTrackId: body.seedTrackId,
          excludeVideoIds: body.excludeVideoIds
        });
        return sendJson(res, 200, { track });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname.startsWith('/api/radio/stream/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const idWithExt = pathname.slice('/api/radio/stream/'.length);
      const file = getRadioTrackFile(idWithExt);
      if (!file) {
        return sendJson(res, 404, { error: 'Không tìm thấy file radio' });
      }
      return streamFileWithRanges(req, res, file.fullPath, file.mimeType);
    }

    if (pathname.startsWith('/api/radio/cover/') && req.method === 'GET') {
      const videoId = pathname.slice('/api/radio/cover/'.length);
      const cover = await fetchRadioCover(videoId);
      if (cover) {
        res.writeHead(200, {
          'Content-Type': cover.mimeType,
          'Content-Length': cover.data.length,
          'Cache-Control': 'public, max-age=86400'
        });
        res.end(cover.data);
        return;
      }
      const fallback = getIconPng('default-cover.png');
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': fallback.length,
        'Cache-Control': 'public, max-age=86400'
      });
      res.end(fallback);
      return;
    }

    if (pathname === '/api/radio/save' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const savedTrack = await saveRadioTrackToLibrary(body.videoId, body.genre);
        return sendJson(res, 201, { ok: true, track: savedTrack, tracks: getPublicTracks() });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    return sendJson(res, 404, { error: 'API endpoint không tồn tại' });
  }

  return serveStatic(req, res, pathname);
}

async function start() {
  const config = await loadConfig();
  const createdDemo = await ensureInitialSampleMusic(DEFAULT_MUSIC_DIR);
  const tracks = await scanLibrary();

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      console.error('[server] Unhandled error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Lỗi máy chủ nội bộ' });
      } else {
        res.end();
      }
    });
  });

  server.on('error', async (err) => {
    if (err.code === 'EADDRINUSE') {
      try {
        const res = await fetch(`http://127.0.0.1:${config.port}/api/status`);
        if (res.ok) {
          const st = await res.json();
          console.log('');
          console.log(`HearFree dang chay san tren cong ${config.port}:`);
          console.log(`  Local PC  : http://localhost:${config.port}/hearfree`);
          if (st.publicUrl) {
            console.log(`  Internet  : ${st.publicUrl}`);
          }
          if (Array.isArray(st.lanUrls)) {
            for (const u of st.lanUrls) console.log(`  iPhone LAN: ${u}`);
          }
          console.log('');
          process.exit(0);
        }
      } catch {
        // another service is using the port
      }
      console.error(`Cong ${config.port} dang duoc su dung boi ung dung khac. Hay dong ung dung do hoac doi PORT.`);
      process.exit(1);
    }
    throw err;
  });

  server.listen(config.port, '0.0.0.0', () => {
    // Pre-provision yt-dlp & Cloudflare public HTTPS tunnel in background
    ensureYtDlp().catch((err) => {
      console.warn('[downloader] Background yt-dlp setup warning:', err.message);
    });
    startPublicTunnel(config.port);
    const lanUrls = getLanUrls(config.port);
    console.log('');
    console.log('==========================================================');
    console.log('  HearFree - O day khong co quang cao (iOS Music Server)');
    console.log('==========================================================');
    console.log(`  Chu so huu: ${config.ownerName}`);
    console.log(`  Local PC  : http://localhost:${config.port}/hearfree`);
    if (lanUrls.length > 0) {
      for (const u of lanUrls) {
        console.log(`  iPhone   : ${u}  (cung Wi-Fi)`);
      }
    } else {
      console.log('  iPhone   : Khong phat hien duoc IP LAN');
    }
    console.log(`  Thu muc  : ${config.musicDirs.join(', ')}`);
    console.log(`  Bai hat  : ${tracks.length} bai${createdDemo ? ' (da tao 2 bai demo de thu ngay)' : ''}`);
    console.log('==========================================================');
    console.log('');
  });
}

start();


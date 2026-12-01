import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, DEFAULT_MUSIC_DIR, getConfig } from './config.js';
import { ensureYtDlp, resolveFfmpegPath, searchOnline } from './downloader.js';
import { buildSimilarSearchQueries, cleanYoutubeTitle, setTrackGenreOverride } from './genres.js';
import { getDownloadedVideoIds, getPublicTracks, makeTrackId, scanLibrary } from './scanner.js';

const RADIO_CACHE_DIR = path.join(DATA_DIR, 'radio-cache');
const MAX_CACHED_RADIO_FILES = 8;

const radioTracks = new Map();
const coverCache = new Map();
const recentRadioIds = [];
const inflightByKey = new Map();

function sanitizeVideoId(raw) {
  const clean = String(raw || '')
    .replace(/^radio_/, '')
    .replace(/\.[^.]+$/, '')
    .trim();
  if (!/^[A-Za-z0-9_-]{6,24}$/.test(clean)) {
    return '';
  }
  return clean;
}

function sanitizeFilenamePart(str, fallback = 'Unknown') {
  const clean = String(str || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  return clean || fallback;
}

async function pruneRadioCache(keepVideoId) {
  try {
    const entries = await fs.readdir(RADIO_CACHE_DIR, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.m4a')) continue;
      const fullPath = path.join(RADIO_CACHE_DIR, entry.name);
      const stat = await fs.stat(fullPath).catch(() => null);
      if (stat) {
        files.push({ name: entry.name, fullPath, mtimeMs: stat.mtimeMs });
      }
    }
    if (files.length <= MAX_CACHED_RADIO_FILES) return;
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const item of files.slice(MAX_CACHED_RADIO_FILES)) {
      if (keepVideoId && item.name === `${keepVideoId}.m4a`) continue;
      await fs.rm(item.fullPath, { force: true }).catch(() => {});
    }
  } catch {
    // ignore cleanup error
  }
}

function isBadCandidateTitle(title) {
  return /\b(karaoke|beat chuẩn|beat goc|reaction|react to|teaser|trailer|shorts|#shorts|hướng dẫn|cover guitar)\b/i.test(
    String(title || '')
  );
}

function downloadRadioM4a(ytDlpPath, ffmpegPath, url, videoId) {
  const outPath = path.join(RADIO_CACHE_DIR, `${videoId}.m4a`);
  if (fsSync.existsSync(outPath)) {
    return Promise.resolve(outPath);
  }

  return new Promise((resolve, reject) => {
    const args = [
      '--no-playlist',
      '--no-simulate',
      '--js-runtimes', 'node',
      '--ffmpeg-location', ffmpegPath,
      '-f', 'bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio/best',
      '-x',
      '--audio-format', 'm4a',
      '--audio-quality', '0',
      '--embed-metadata',
      '-P', RADIO_CACHE_DIR,
      '-o', `${videoId}.%(ext)s`,
      '--',
      url
    ];

    const child = spawn(ytDlpPath, args, {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      windowsHide: true
    });

    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Tải nhạc tương tự quá thời gian chờ'));
    }, 90000);

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && fsSync.existsSync(outPath)) {
        resolve(outPath);
      } else {
        const msg = stderr
          .split(/\r?\n/)
          .find((l) => l.includes('ERROR:'))
          ?.replace(/^.*ERROR:\s*/, '')
          .trim();
        reject(new Error(msg || `Không tải được bài radio (mã ${code})`));
      }
    });
  });
}

async function prepareSimilarRadioTrackInternal({ genre, seedTrackId, excludeVideoIds = [] }) {
  const ytDlpPath = await ensureYtDlp();
  const ffmpegPath = resolveFfmpegPath();
  if (!ffmpegPath) {
    throw new Error('Không tìm thấy ffmpeg để phát nhạc radio online');
  }
  await fs.mkdir(RADIO_CACHE_DIR, { recursive: true });

  const allTracks = getPublicTracks();
  const seedTrack = seedTrackId ? allTracks.find((t) => t.id === seedTrackId) : null;
  const effectiveGenre = String(genre || seedTrack?.genre || 'V-Pop / Nhạc Trẻ').trim();

  const excluded = new Set([
    ...getDownloadedVideoIds(),
    ...recentRadioIds,
    ...(Array.isArray(excludeVideoIds) ? excludeVideoIds.map(sanitizeVideoId).filter(Boolean) : [])
  ]);

  const queries = buildSimilarSearchQueries(effectiveGenre, seedTrack);
  let chosen = null;

  for (const q of queries.slice(0, 3)) {
    let candidates = [];
    try {
      candidates = await searchOnline(q, 'youtube', 15);
    } catch {
      continue;
    }

    const baseFiltered = candidates.filter((c) => {
      const vid = sanitizeVideoId(c.id);
      if (!vid || excluded.has(vid)) return false;
      if (isBadCandidateTitle(c.title)) return false;
      return true;
    });

    let pool = baseFiltered.filter((c) => c.duration >= 75 && c.duration <= 540);
    if (pool.length === 0) {
      pool = baseFiltered.filter((c) => c.duration >= 45 && c.duration <= 900);
    }
    if (pool.length === 0) {
      pool = baseFiltered;
    }

    if (pool.length > 0) {
      const topPool = pool.slice(0, 5);
      chosen = topPool[Math.floor(Math.random() * topPool.length)];
      break;
    }
  }

  if (!chosen) {
    throw new Error(`Không tìm thấy bài mới cùng loại "${effectiveGenre}" trên mạng`);
  }

  const videoId = sanitizeVideoId(chosen.id);
  await downloadRadioM4a(ytDlpPath, ffmpegPath, chosen.url, videoId);

  recentRadioIds.push(videoId);
  if (recentRadioIds.length > 40) {
    recentRadioIds.shift();
  }
  await pruneRadioCache(videoId);

  const trackObj = {
    id: `radio_${videoId}`,
    videoId,
    isRadio: true,
    sourceUrl: chosen.url,
    ext: '.m4a',
    mimeType: 'audio/mp4',
    streamUrl: `/api/radio/stream/${videoId}.m4a`,
    coverUrl: `/api/radio/cover/${videoId}`,
    thumbnail: chosen.thumbnail,
    title: cleanYoutubeTitle(chosen.title) || chosen.title,
    artist: chosen.artist || 'Radio Online',
    album: `Radio Online · ${effectiveGenre}`,
    folder: 'Radio Online',
    genre: effectiveGenre,
    duration: chosen.duration || 0,
    hasCover: true
  };

  radioTracks.set(videoId, trackObj);
  return trackObj;
}

/**
 * Searches & pre-fetches a single unseen similar-genre track into the rolling radio cache.
 */
export async function prepareSimilarRadioTrack(params) {
  const key = `${params.genre || ''}|${params.seedTrackId || ''}|${(params.excludeVideoIds || []).join(',')}`;
  if (inflightByKey.has(key)) {
    return inflightByKey.get(key);
  }
  const promise = prepareSimilarRadioTrackInternal(params).finally(() => {
    inflightByKey.delete(key);
  });
  inflightByKey.set(key, promise);
  return promise;
}

export function getRadioTrackFile(idWithExt) {
  const videoId = sanitizeVideoId(idWithExt);
  if (!videoId) return null;
  const fullPath = path.join(RADIO_CACHE_DIR, `${videoId}.m4a`);
  if (!fsSync.existsSync(fullPath)) return null;
  return { fullPath, mimeType: 'audio/mp4' };
}

export async function fetchRadioCover(rawVideoId) {
  const videoId = sanitizeVideoId(rawVideoId);
  if (!videoId) return null;
  if (coverCache.has(videoId)) {
    return coverCache.get(videoId);
  }

  const meta = radioTracks.get(videoId);
  const candidates = [
    meta?.thumbnail,
    `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`
  ].filter(Boolean);

  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const data = Buffer.from(await res.arrayBuffer());
      const mimeType = res.headers.get('content-type') || 'image/jpeg';
      const entry = { data, mimeType };
      coverCache.set(videoId, entry);
      if (coverCache.size > 20) {
        const oldestKey = coverCache.keys().next().value;
        coverCache.delete(oldestKey);
      }
      return entry;
    } catch {
      // try next url
    }
  }
  return null;
}

/**
 * Saves a cached radio track permanently into the user's primary music directory.
 */
export async function saveRadioTrackToLibrary(rawVideoId, genreOverride = '') {
  const videoId = sanitizeVideoId(rawVideoId);
  if (!videoId) {
    throw new Error('Mã bài hát radio không hợp lệ');
  }
  const srcPath = path.join(RADIO_CACHE_DIR, `${videoId}.m4a`);
  if (!fsSync.existsSync(srcPath)) {
    throw new Error('File nhạc radio không còn trong bộ nhớ tạm');
  }

  const meta = radioTracks.get(videoId);
  const safeArtist = sanitizeFilenamePart(meta?.artist, 'Radio');
  const safeTitle = sanitizeFilenamePart(meta?.title, videoId);
  const destDir = getConfig().musicDirs[0] || DEFAULT_MUSIC_DIR;
  await fs.mkdir(destDir, { recursive: true });

  const destPath = path.resolve(path.join(destDir, `${safeArtist} - ${safeTitle} [${videoId}].m4a`));
  await fs.copyFile(srcPath, destPath);

  const effectiveGenre = String(genreOverride || meta?.genre || '').trim();
  const trackId = makeTrackId(destPath);
  if (effectiveGenre) {
    await setTrackGenreOverride(trackId, effectiveGenre);
  }

  await scanLibrary();
  const savedTrack = getPublicTracks().find((t) => t.id === trackId) || null;
  return savedTrack;
}


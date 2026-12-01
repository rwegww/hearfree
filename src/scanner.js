import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import { DATA_DIR, getConfig } from './config.js';
import { classifyTrack, loadGenreOverrides, setTrackGenreOverride } from './genres.js';

const CACHE_PATH = path.join(DATA_DIR, 'library-cache.json');

export const AUDIO_MIME_TYPES = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus'
};

const COVER_FILENAMES = ['cover.jpg', 'cover.jpeg', 'cover.png', 'cover.webp', 'folder.jpg', 'folder.png'];

let tracksList = [];
let tracksById = new Map();

export function makeTrackId(fullPath) {
  return crypto.createHash('sha1').update(fullPath).digest('hex').slice(0, 16);
}

function parseFilenameFallback(filePath) {
  const base = path.basename(filePath, path.extname(filePath));
  const clean = base
    .replace(/^\d+[\s._-]+/, '')
    .replace(/\s*\[[A-Za-z0-9_-]{5,20}\]$/, '')
    .trim() || base;
  const parts = clean.split(' - ');
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim() || 'Không rõ nghệ sĩ',
      title: parts.slice(1).join(' - ').trim() || clean
    };
  }
  return {
    artist: 'Không rõ nghệ sĩ',
    title: clean
  };
}

async function loadCache() {
  try {
    const raw = await fs.readFile(CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function saveCache(cache) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(CACHE_PATH, JSON.stringify(cache, null, 2), 'utf8');
}

async function collectAudioFiles(dirPath, rootDir, out) {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    console.warn(`[scanner] Cannot read directory ${dirPath}:`, err.message);
    return;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      await collectAudioFiles(fullPath, rootDir, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (AUDIO_MIME_TYPES[ext]) {
        const relDir = path.relative(rootDir, dirPath);
        const folder = relDir ? relDir.replace(/\\/g, '/') : path.basename(rootDir);
        out.push({ fullPath, ext, folder });
      }
    }
  }
}

async function hasSiblingCover(dirPath) {
  for (const name of COVER_FILENAMES) {
    try {
      await fs.access(path.join(dirPath, name));
      return true;
    } catch {
      // continue
    }
  }
  return false;
}

function extractVideoId(filePath) {
  const m = path.basename(filePath).match(/\[([A-Za-z0-9_-]{6,15})\]\.[^.]+$/);
  return m ? m[1] : '';
}

/**
 * Scans all configured music directories and refreshes the in-memory track index.
 */
export async function scanLibrary() {
  await loadGenreOverrides();
  const { musicDirs } = getConfig();
  const prevCache = await loadCache();
  const nextCache = {};
  const foundFiles = [];
  const seenPaths = new Set();

  for (const rootDir of musicDirs) {
    const batch = [];
    await collectAudioFiles(rootDir, rootDir, batch);
    for (const item of batch) {
      const resolved = path.resolve(item.fullPath);
      if (!seenPaths.has(resolved)) {
        seenPaths.add(resolved);
        foundFiles.push({ ...item, fullPath: resolved });
      }
    }
  }

  const nextTracks = [];
  for (const item of foundFiles) {
    let stat;
    try {
      stat = await fs.stat(item.fullPath);
    } catch {
      continue;
    }

    const cached = prevCache[item.fullPath];
    if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
      const sourceVideoId = cached.sourceVideoId || extractVideoId(item.fullPath);
      const genre = classifyTrack({ ...cached, folder: item.folder });
      const updated = { ...cached, folder: item.folder, sourceVideoId, genre };
      nextTracks.push(updated);
      nextCache[item.fullPath] = updated;
      continue;
    }

    const fallback = parseFilenameFallback(item.fullPath);
    let title = fallback.title;
    let artist = fallback.artist;
    let album = item.folder || 'Thư viện cá nhân';
    let rawGenre = '';
    let duration = 0;
    let hasCover = false;

    try {
      const meta = await parseFile(item.fullPath, { duration: true, skipCovers: false });
      const common = meta.common || {};
      if (common.title && String(common.title).trim()) {
        title = String(common.title).trim();
      }
      if (common.artist && String(common.artist).trim()) {
        artist = String(common.artist).trim();
      }
      if (common.album && String(common.album).trim()) {
        album = String(common.album).trim();
      }
      if (Array.isArray(common.genre) && common.genre[0]) {
        rawGenre = String(common.genre[0]).trim();
      }
      if (meta.format && Number.isFinite(meta.format.duration)) {
        duration = meta.format.duration;
      }
      if (Array.isArray(common.picture) && common.picture.length > 0) {
        hasCover = true;
      }
    } catch (err) {
      console.warn(`[scanner] Metadata parse fallback for ${path.basename(item.fullPath)}:`, err.message);
    }

    if (!hasCover) {
      hasCover = await hasSiblingCover(path.dirname(item.fullPath));
    }

    const id = makeTrackId(item.fullPath);
    const sourceVideoId = extractVideoId(item.fullPath);
    const genre = classifyTrack({
      id,
      title,
      artist,
      album,
      folder: item.folder,
      rawGenre
    });

    const track = {
      id,
      fullPath: item.fullPath,
      ext: item.ext,
      mimeType: AUDIO_MIME_TYPES[item.ext] || 'application/octet-stream',
      title,
      artist,
      album,
      folder: item.folder,
      rawGenre,
      genre,
      sourceVideoId,
      duration,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      hasCover
    };
    nextTracks.push(track);
    nextCache[item.fullPath] = track;
  }

  nextTracks.sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }));
  tracksList = nextTracks;
  tracksById = new Map(nextTracks.map((t) => [t.id, t]));
  await saveCache(nextCache);

  return nextTracks;
}

export function getPublicTracks() {
  return tracksList.map((t) => ({
    id: t.id,
    ext: t.ext,
    streamUrl: `/api/stream/${t.id}${t.ext}`,
    coverUrl: t.hasCover ? `/api/cover/${t.id}` : '/icons/default-cover.png',
    title: t.title,
    artist: t.artist,
    album: t.album,
    folder: t.folder,
    genre: t.genre || 'Khác',
    sourceVideoId: t.sourceVideoId || '',
    duration: t.duration,
    size: t.size,
    mimeType: t.mimeType,
    hasCover: t.hasCover
  }));
}

export function getDownloadedVideoIds() {
  const ids = new Set();
  for (const t of tracksList) {
    if (t.sourceVideoId) ids.add(t.sourceVideoId);
  }
  return ids;
}

export async function updateTrackGenre(id, newGenre) {
  const track = tracksById.get(id);
  if (!track) return null;
  const saved = await setTrackGenreOverride(id, newGenre);
  track.genre = saved || classifyTrack(track);
  const cache = await loadCache();
  if (cache[track.fullPath]) {
    cache[track.fullPath].genre = track.genre;
    await saveCache(cache);
  }
  return getPublicTracks().find((t) => t.id === id) || null;
}

export function getTrackById(rawId) {
  const id = String(rawId || '').replace(/\.[^.]+$/, '');
  return tracksById.get(id) || null;
}

/**
 * Extracts embedded cover art or sibling cover image for a track.
 */
export async function getTrackCover(track) {
  if (!track) return null;
  try {
    const meta = await parseFile(track.fullPath, { duration: false, skipCovers: false });
    const pic = meta.common?.picture?.[0];
    if (pic && pic.data) {
      return {
        data: Buffer.from(pic.data),
        mimeType: pic.format || 'image/jpeg'
      };
    }
  } catch {
    // fallback to sibling image
  }

  const dir = path.dirname(track.fullPath);
  for (const name of COVER_FILENAMES) {
    const candidate = path.join(dir, name);
    try {
      const data = await fs.readFile(candidate);
      const ext = path.extname(name).toLowerCase();
      const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      return { data, mimeType };
    } catch {
      // continue
    }
  }
  return null;
}


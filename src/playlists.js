import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const PLAYLISTS_PATH = path.join(DATA_DIR, 'playlists.json');
const FAVORITES_PATH = path.join(DATA_DIR, 'favorites.json');

async function readAll() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(PLAYLISTS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn('[playlists] Failed to read playlists.json:', err.message);
    }
    return [];
  }
}

async function writeAll(list) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(PLAYLISTS_PATH, JSON.stringify(list, null, 2), 'utf8');
}

export async function listPlaylists() {
  return readAll();
}

export async function createPlaylist(name, trackIds = []) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Tên playlist không được để trống');
  }
  const list = await readAll();
  const playlist = {
    id: crypto.randomBytes(6).toString('hex'),
    name: cleanName,
    trackIds: Array.isArray(trackIds) ? Array.from(new Set(trackIds.map(String))) : [],
    createdAt: new Date().toISOString()
  };
  list.push(playlist);
  await writeAll(list);
  return playlist;
}

export async function updatePlaylist(id, patch) {
  const list = await readAll();
  const idx = list.findIndex((p) => p.id === id);
  if (idx === -1) return null;

  const current = list[idx];
  const next = {
    ...current,
    name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : current.name,
    trackIds: Array.isArray(patch.trackIds)
      ? Array.from(new Set(patch.trackIds.map(String)))
      : current.trackIds,
    updatedAt: new Date().toISOString()
  };
  list[idx] = next;
  await writeAll(list);
  return next;
}

export async function deletePlaylist(id) {
  const list = await readAll();
  const next = list.filter((p) => p.id !== id);
  if (next.length === list.length) return false;
  await writeAll(next);
  return true;
}

export async function listFavorites() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(FAVORITES_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function toggleFavorite(trackId) {
  const cleanId = String(trackId || '').trim();
  if (!cleanId) {
    throw new Error('Thiếu mã bài hát');
  }
  const list = await listFavorites();
  const exists = list.includes(cleanId);
  const next = exists ? list.filter((id) => id !== cleanId) : [cleanId, ...list];
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(FAVORITES_PATH, JSON.stringify(next, null, 2), 'utf8');
  return { liked: !exists, favorites: next };
}


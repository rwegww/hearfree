import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const DEFAULT_MUSIC_DIR = path.join(ROOT_DIR, 'music');
export const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

const DEFAULT_CONFIG = {
  port: 3000,
  musicDirs: [DEFAULT_MUSIC_DIR],
  accessPin: '',
  ownerName: 'Nguyễn Thanh Tiền'
};

let cachedConfig = null;

/**
 * Ensures the data directory exists and loads config.json.
 */
export async function loadConfig() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    cachedConfig = {
      port: Number(process.env.PORT) || Number(parsed.port) || 3000,
      musicDirs: Array.isArray(parsed.musicDirs) && parsed.musicDirs.length > 0
        ? parsed.musicDirs.map((d) => path.resolve(String(d)))
        : [DEFAULT_MUSIC_DIR],
      accessPin: typeof parsed.accessPin === 'string' ? parsed.accessPin : '',
      ownerName: typeof parsed.ownerName === 'string' && parsed.ownerName.trim()
        ? parsed.ownerName.trim()
        : DEFAULT_CONFIG.ownerName
    };
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.warn('[config] Failed to parse config.json, resetting to defaults:', err.message);
    }
    cachedConfig = { ...DEFAULT_CONFIG };
    await saveConfig(cachedConfig);
  }
  return cachedConfig;
}

/**
 * Persists configuration to data/config.json.
 */
export async function saveConfig(nextConfig) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const normalized = {
    port: Number(nextConfig.port) || 3000,
    musicDirs: Array.from(
      new Set(
        (nextConfig.musicDirs || [DEFAULT_MUSIC_DIR])
          .map((d) => String(d).trim())
          .filter(Boolean)
          .map((d) => path.resolve(d))
      )
    ),
    accessPin: typeof nextConfig.accessPin === 'string' ? nextConfig.accessPin.trim() : '',
    ownerName: typeof nextConfig.ownerName === 'string' && nextConfig.ownerName.trim()
      ? nextConfig.ownerName.trim()
      : DEFAULT_CONFIG.ownerName
  };
  if (normalized.musicDirs.length === 0) {
    normalized.musicDirs = [DEFAULT_MUSIC_DIR];
  }
  cachedConfig = normalized;
  await fs.writeFile(CONFIG_PATH, JSON.stringify(normalized, null, 2), 'utf8');
  return cachedConfig;
}

export function getConfig() {
  return cachedConfig || { ...DEFAULT_CONFIG };
}

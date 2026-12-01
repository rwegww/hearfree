import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import ffmpegStatic from 'ffmpeg-static';
import { DEFAULT_MUSIC_DIR, ROOT_DIR, getConfig } from './config.js';
import { getPublicTracks, makeTrackId, scanLibrary } from './scanner.js';

const BIN_DIR = path.join(ROOT_DIR, 'bin');
const YTDLP_FILENAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const LOCAL_YTDLP_PATH = path.join(BIN_DIR, YTDLP_FILENAME);
const YTDLP_DOWNLOAD_URL = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${YTDLP_FILENAME}`;

let resolvedYtDlp = null;
let setupPromise = null;
let lastToolError = null;

const jobs = [];
const MAX_JOBS = 25;
const MAX_CONCURRENT = 2;
let activeDownloads = 0;

export function resolveFfmpegPath() {
  if (ffmpegStatic && fsSync.existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }
  const probe = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (probe.status === 0) return 'ffmpeg';
  return null;
}

function findExistingYtDlp() {
  if (resolvedYtDlp && fsSync.existsSync(resolvedYtDlp)) {
    return resolvedYtDlp;
  }
  if (fsSync.existsSync(LOCAL_YTDLP_PATH)) {
    resolvedYtDlp = LOCAL_YTDLP_PATH;
    return resolvedYtDlp;
  }
  const probe = spawnSync('yt-dlp', ['--version'], { stdio: 'ignore' });
  if (probe.status === 0) {
    resolvedYtDlp = 'yt-dlp';
    return resolvedYtDlp;
  }
  return null;
}

/**
 * Ensures yt-dlp binary is present locally or on PATH; downloads from GitHub Releases if absent.
 */
export async function ensureYtDlp() {
  const existing = findExistingYtDlp();
  if (existing) {
    lastToolError = null;
    return existing;
  }
  if (setupPromise) return setupPromise;

  setupPromise = (async () => {
    try {
      lastToolError = null;
      await fs.mkdir(BIN_DIR, { recursive: true });
      const tmpPath = `${LOCAL_YTDLP_PATH}.tmp`;
      console.log(`[downloader] Downloading ${YTDLP_FILENAME} from GitHub Releases...`);
      const res = await fetch(YTDLP_DOWNLOAD_URL, { redirect: 'follow' });
      if (!res.ok || !res.body) {
        throw new Error(`Không tải được yt-dlp (HTTP ${res.status})`);
      }
      await pipeline(Readable.fromWeb(res.body), fsSync.createWriteStream(tmpPath));
      if (process.platform !== 'win32') {
        await fs.chmod(tmpPath, 0o755);
      }
      await fs.rename(tmpPath, LOCAL_YTDLP_PATH);
      resolvedYtDlp = LOCAL_YTDLP_PATH;
      console.log(`[downloader] yt-dlp ready at ${LOCAL_YTDLP_PATH}`);
      return resolvedYtDlp;
    } catch (err) {
      lastToolError = err.message;
      throw err;
    } finally {
      setupPromise = null;
    }
  })();

  return setupPromise;
}

export function getToolsStatus() {
  const ytDlpPath = findExistingYtDlp();
  const ffmpegPath = resolveFfmpegPath();
  return {
    ready: Boolean(ytDlpPath && ffmpegPath),
    installing: Boolean(setupPromise),
    ytDlpPath,
    ffmpegPath,
    lastError: lastToolError
  };
}

function pickBestThumbnail(entry) {
  if (entry.thumbnail && typeof entry.thumbnail === 'string') {
    return entry.thumbnail;
  }
  if (Array.isArray(entry.thumbnails) && entry.thumbnails.length > 0) {
    const httpsOnes = entry.thumbnails.filter((t) => t?.url && t.url.startsWith('http'));
    const chosen = httpsOnes[httpsOnes.length - 1] || entry.thumbnails[entry.thumbnails.length - 1];
    if (chosen?.url) return chosen.url;
  }
  return '';
}

function runCommandJson(cmd, args, timeoutMs = 40000) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Tìm kiếm quá thời gian chờ'));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        const cleanErr = stderr
          .split(/\r?\n/)
          .filter((l) => l.includes('ERROR:'))
          .join(' ')
          .replace(/^ERROR:\s*/, '')
          .trim();
        reject(new Error(cleanErr || `yt-dlp lỗi (mã ${code})`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (err) {
        reject(new Error('Không đọc được kết quả JSON từ yt-dlp'));
      }
    });
  });
}

/**
 * Searches YouTube, SoundCloud, or inspects a direct media URL (Bandcamp/YouTube/SoundCloud).
 */
export async function searchOnline(rawQuery, source = 'youtube', limit = 12) {
  const query = String(rawQuery || '').trim();
  if (!query) {
    throw new Error('Vui lòng nhập tên bài hát hoặc dán link');
  }

  const ytDlpPath = await ensureYtDlp();
  const isUrl = /^https?:\/\//i.test(query);

  let target = query;
  let args;
  if (isUrl || source === 'url') {
    if (!isUrl) {
      throw new Error('Link phải bắt đầu bằng http:// hoặc https://');
    }
    args = [
      '--js-runtimes', 'node',
      '--flat-playlist',
      '--dump-single-json',
      '--no-warnings',
      '--skip-download',
      '--',
      target
    ];
  } else if (source === 'soundcloud') {
    target = `scsearch${Math.min(limit, 8)}:${query}`;
    args = [
      '--js-runtimes', 'node',
      '--dump-single-json',
      '--no-warnings',
      '--skip-download',
      target
    ];
  } else {
    target = `ytsearch${limit}:${query}`;
    args = [
      '--js-runtimes', 'node',
      '--flat-playlist',
      '--dump-single-json',
      '--no-warnings',
      '--skip-download',
      target
    ];
  }

  const data = await runCommandJson(ytDlpPath, args);
  const rawEntries = Array.isArray(data?.entries) ? data.entries.filter(Boolean) : [data];

  return rawEntries.slice(0, limit).map((entry) => {
    const ie = entry.ie_key || entry.extractor_key || data?.extractor_key || source;
    let itemUrl = entry.webpage_url || (typeof entry.url === 'string' && entry.url.startsWith('http') ? entry.url : '');
    if (!itemUrl && entry.id && /youtube/i.test(String(ie))) {
      itemUrl = `https://www.youtube.com/watch?v=${entry.id}`;
    }
    if (!itemUrl && isUrl) {
      itemUrl = query;
    }

    return {
      id: entry.id || crypto.randomBytes(4).toString('hex'),
      url: itemUrl,
      title: entry.title || 'Không rõ tiêu đề',
      artist: entry.artist || entry.uploader || entry.channel || data?.uploader || 'Không rõ nghệ sĩ',
      duration: Number.isFinite(entry.duration) ? entry.duration : 0,
      thumbnail: pickBestThumbnail(entry) || pickBestThumbnail(data || {}),
      extractor: String(ie || source)
    };
  }).filter((item) => Boolean(item.url));
}

function cleanErrorMessage(stderrText) {
  const errLine = stderrText
    .split(/\r?\n/)
    .find((l) => l.includes('ERROR:'));
  if (errLine) {
    return errLine.replace(/^.*ERROR:\s*/, '').trim();
  }
  const lastLine = stderrText.trim().split(/\r?\n/).pop();
  return lastLine || 'Tải xuống thất bại';
}

function processQueue() {
  while (activeDownloads < MAX_CONCURRENT) {
    const nextJob = jobs.find((j) => j.status === 'queued');
    if (!nextJob) break;
    activeDownloads += 1;
    runDownloadJob(nextJob)
      .catch(() => {})
      .finally(() => {
        activeDownloads -= 1;
        processQueue();
      });
  }
}

async function runDownloadJob(job) {
  try {
    job.status = 'downloading';
    job.stageText = 'Đang chuẩn bị công cụ...';
    const ytDlpPath = await ensureYtDlp();
    const ffmpegPath = resolveFfmpegPath();
    if (!ffmpegPath) {
      throw new Error('Không tìm thấy ffmpeg để tách nhạc M4A');
    }

    const config = getConfig();
    const targetDir = config.musicDirs[0] || DEFAULT_MUSIC_DIR;
    await fs.mkdir(targetDir, { recursive: true });

    const args = [
      '--no-playlist',
      '--no-simulate',
      '--newline',
      '--js-runtimes', 'node',
      '--ffmpeg-location', ffmpegPath,
      '-f', 'bestaudio[ext=m4a]/bestaudio/best',
      '-x',
      '--audio-format', 'm4a',
      '--audio-quality', '0',
      '--convert-thumbnails', 'jpg',
      '--embed-thumbnail',
      '--embed-metadata',
      '--windows-filenames',
      '-P', targetDir,
      '-o', '%(artist,uploader,channel|Unknown)s - %(title).120B [%(id)s].%(ext)s',
      '--progress-template', 'download:PROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
      '--print', 'after_move:FINAL_PATH|%(filepath)s',
      '--',
      job.url
    ];

    job.stageText = 'Đang kết nối nguồn nhạc...';

    let finalFilePath = '';
    let stderrBuf = '';

    await new Promise((resolve, reject) => {
      const child = spawn(ytDlpPath, args, {
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
        windowsHide: true
      });

      let lineRemainder = '';
      const handleChunk = (chunk) => {
        const text = lineRemainder + chunk.toString('utf8');
        const lines = text.split(/\r?\n/);
        lineRemainder = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          if (line.startsWith('PROG|')) {
            const [, pctStr, speedStr, etaStr] = line.split('|');
            const pct = parseFloat(String(pctStr || '').replace('%', '').trim());
            if (Number.isFinite(pct)) {
              job.progress = Math.max(0, Math.min(99, Math.round(pct)));
            }
            job.speed = speedStr && speedStr !== 'NA' ? speedStr.trim() : '';
            job.eta = etaStr && etaStr !== 'NA' ? etaStr.trim() : '';
            job.status = 'downloading';
            job.stageText = `Đang tải âm thanh (${job.progress}%)...`;
          } else if (line.startsWith('FINAL_PATH|')) {
            finalFilePath = line.slice('FINAL_PATH|'.length).trim();
          } else if (
            line.includes('[ExtractAudio]') ||
            line.includes('[Metadata]') ||
            line.includes('[EmbedThumbnail]')
          ) {
            job.status = 'processing';
            job.progress = 99;
            job.stageText = 'Đang tách M4A & nhúng ảnh bìa...';
          }
        }
      };

      child.stdout.on('data', handleChunk);
      child.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString('utf8');
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (lineRemainder.startsWith('FINAL_PATH|')) {
          finalFilePath = lineRemainder.slice('FINAL_PATH|'.length).trim();
        }
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(cleanErrorMessage(stderrBuf)));
        }
      });
    });

    job.stageText = 'Đang cập nhật thư viện...';
    await scanLibrary();
    const publicTracks = getPublicTracks();
    let matched = null;
    if (finalFilePath) {
      const id = makeTrackId(path.resolve(finalFilePath));
      matched = publicTracks.find((t) => t.id === id) || null;
    }

    job.status = 'completed';
    job.progress = 100;
    job.stageText = 'Đã lưu vào thư viện';
    job.track = matched;
  } catch (err) {
    job.status = 'failed';
    job.error = err.message || 'Tải xuống thất bại';
    job.stageText = 'Thất bại';
  }
}

/**
 * Queues a track download and starts background processing.
 */
export function enqueueDownload({ url, title, artist, thumbnail }) {
  const cleanUrl = String(url || '').trim();
  if (!/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Link tải nhạc không hợp lệ');
  }

  const job = {
    id: crypto.randomBytes(6).toString('hex'),
    url: cleanUrl,
    title: String(title || 'Bài hát mới').trim(),
    artist: String(artist || 'Không rõ nghệ sĩ').trim(),
    thumbnail: String(thumbnail || '').trim(),
    status: 'queued',
    progress: 0,
    speed: '',
    eta: '',
    stageText: 'Đang chờ tải...',
    error: null,
    track: null,
    createdAt: new Date().toISOString()
  };

  jobs.unshift(job);
  if (jobs.length > MAX_JOBS) {
    jobs.length = MAX_JOBS;
  }
  processQueue();
  return job;
}

export function listDownloadJobs() {
  return jobs;
}


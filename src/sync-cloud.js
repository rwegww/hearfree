import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from './config.js';
import { getPublicTracks, getTrackById, getTrackCover, scanLibrary } from './scanner.js';

const REPO_SLUG = process.env.HEARFREE_MEDIA_REPO || 'rwegww/hearfree-media';
const RELEASE_TAG = process.env.HEARFREE_RELEASE_TAG || 'media-store';

function runGh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function ensurePrivateMediaRepo() {
  try {
    runGh(['repo', 'view', REPO_SLUG, '--json', 'name,isPrivate']);
  } catch {
    console.log(`[sync] Creating private media repository ${REPO_SLUG}...`);
    runGh(['repo', 'create', REPO_SLUG, '--private', '--description', 'Private audio library for HearFree']);
    // Create an initial commit if empty so releases can be created
    const tmpRepo = path.join(os.tmpdir(), `hearfree-init-${Date.now()}`);
    execFileSync('git', ['init', '-b', 'main', tmpRepo], { stdio: 'ignore' });
    execFileSync('git', ['-C', tmpRepo, 'commit', '--allow-empty', '-m', 'Init private media store'], { stdio: 'ignore' });
    execFileSync('git', ['-C', tmpRepo, 'remote', 'add', 'origin', `https://github.com/${REPO_SLUG}.git`], { stdio: 'ignore' });
    execFileSync('git', ['-C', tmpRepo, 'push', '-u', 'origin', 'main'], { stdio: 'ignore' });
  }
}

function getReleaseAssetsMap() {
  try {
    const out = runGh(['release', 'view', RELEASE_TAG, '--repo', REPO_SLUG, '--json', 'assets']);
    const parsed = JSON.parse(out);
    const map = new Map();
    for (const a of (parsed.assets || [])) {
      map.set(a.name, a.id || a.databaseId || '');
    }
    return map;
  } catch {
    console.log(`[sync] Creating GitHub Release "${RELEASE_TAG}" on ${REPO_SLUG}...`);
    runGh([
      'release', 'create', RELEASE_TAG,
      '--repo', REPO_SLUG,
      '--title', 'HearFree Private Media Store',
      '--notes', 'Private audio catalog for HearFree'
    ]);
    return new Map();
  }
}

function getReleaseAssetsApiMap() {
  const out = runGh(['api', `repos/${REPO_SLUG}/releases/tags/${RELEASE_TAG}`]);
  const parsed = JSON.parse(out);
  const map = new Map();
  for (const a of (parsed.assets || [])) {
    map.set(a.name, a.id);
  }
  return map;
}

async function sync() {
  await loadConfig();
  await scanLibrary();
  const publicTracks = getPublicTracks();
  console.log(`[sync] Da quet duoc ${publicTracks.length} bai hat trong thu muc PC.`);

  ensurePrivateMediaRepo();
  const existingAssets = getReleaseAssetsMap();
  const stageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hearfree-sync-'));
  const toUpload = [];
  const pendingTracks = [];

  try {
    for (const pt of publicTracks) {
      const fullTrack = getTrackById(pt.id);
      if (!fullTrack) continue;

      const audioAssetName = `${pt.id}${pt.ext}`;
      if (!existingAssets.has(audioAssetName)) {
        const stagedAudio = path.join(stageDir, audioAssetName);
        await fs.copyFile(fullTrack.fullPath, stagedAudio);
        toUpload.push(stagedAudio);
      }

      let coverAssetName = '';
      if (pt.hasCover) {
        const cover = await getTrackCover(fullTrack);
        if (cover) {
          const coverExt = cover.mimeType.includes('png') ? '.png' : '.jpg';
          coverAssetName = `${pt.id}${coverExt}`;
          if (!existingAssets.has(coverAssetName)) {
            const stagedCover = path.join(stageDir, coverAssetName);
            await fs.writeFile(stagedCover, cover.data);
            toUpload.push(stagedCover);
          }
        }
      }

      pendingTracks.push({ pt, audioAssetName, coverAssetName });
    }

    if (toUpload.length > 0) {
      console.log(`[sync] Dang tai len ${toUpload.length} file moi vao kho private ${REPO_SLUG}...`);
      for (let i = 0; i < toUpload.length; i += 6) {
        const batch = toUpload.slice(i, i + 6);
        runGh(['release', 'upload', RELEASE_TAG, '--repo', REPO_SLUG, '--clobber', ...batch]);
        console.log(`[sync] Da tai xong ${Math.min(i + 6, toUpload.length)}/${toUpload.length} file...`);
      }
    } else {
      console.log('[sync] Khong co file nhac moi nao can tai len.');
    }

    const assetIds = getReleaseAssetsApiMap();
    const catalog = pendingTracks.map(({ pt, audioAssetName, coverAssetName }) => {
      const audioAssetId = assetIds.get(audioAssetName);
      const coverAssetId = coverAssetName ? assetIds.get(coverAssetName) : null;
      return {
        ...pt,
        audioAssetId,
        coverAssetId,
        streamUrl: audioAssetId ? `/api/cloud-stream/${audioAssetId}${pt.ext}` : pt.streamUrl,
        coverUrl: coverAssetId ? `/api/cloud-cover/${coverAssetId}` : '/icons/default-cover.png?v=2'
      };
    });

    const catalogPath = path.join(stageDir, 'catalog.json');
    await fs.writeFile(catalogPath, JSON.stringify({ updatedAt: new Date().toISOString(), tracks: catalog }, null, 2), 'utf8');
    runGh(['release', 'upload', RELEASE_TAG, '--repo', REPO_SLUG, '--clobber', catalogPath]);
    console.log(`[sync] Hoan tat! Da dong bo ${catalog.length} bai hat len kho private ${REPO_SLUG}.`);
  } finally {
    await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

sync().catch((err) => {
  console.error('[sync] Loi dong bo:', err.stderr || err.message);
  process.exit(1);
});

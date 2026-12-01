import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from './config.js';
import { getPublicTracks, getTrackById, getTrackCover, scanLibrary } from './scanner.js';

const REPO_SLUG = process.env.HEARFREE_GITHUB_REPO || 'rwegww/hearfree';
const RELEASE_TAG = process.env.HEARFREE_RELEASE_TAG || 'media-store';

function runGh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function getExistingReleaseAssets() {
  try {
    const out = runGh(['release', 'view', RELEASE_TAG, '--repo', REPO_SLUG, '--json', 'assets']);
    const parsed = JSON.parse(out);
    return new Set((parsed.assets || []).map((a) => a.name));
  } catch {
    console.log(`[sync] Creating GitHub Release "${RELEASE_TAG}" on ${REPO_SLUG}...`);
    runGh([
      'release', 'create', RELEASE_TAG,
      '--repo', REPO_SLUG,
      '--title', 'HearFree Media Store',
      '--notes', 'Kho nhac ca nhan dong bo len Cloud 24/7 cho HearFree'
    ]);
    return new Set();
  }
}

async function sync() {
  await loadConfig();
  await scanLibrary();
  const publicTracks = getPublicTracks();
  console.log(`[sync] Da quet duoc ${publicTracks.length} bai hat trong thu muc PC.`);

  const existingAssets = getExistingReleaseAssets();
  const stageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hearfree-sync-'));
  const toUpload = [];
  const catalog = [];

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

      let coverUrl = '/icons/default-cover.png?v=2';
      if (pt.hasCover) {
        const cover = await getTrackCover(fullTrack);
        if (cover) {
          const coverExt = cover.mimeType.includes('png') ? '.png' : '.jpg';
          const coverAssetName = `${pt.id}${coverExt}`;
          if (!existingAssets.has(coverAssetName)) {
            const stagedCover = path.join(stageDir, coverAssetName);
            await fs.writeFile(stagedCover, cover.data);
            toUpload.push(stagedCover);
          }
          coverUrl = `https://github.com/${REPO_SLUG}/releases/download/${RELEASE_TAG}/${coverAssetName}`;
        }
      }

      catalog.push({
        ...pt,
        streamUrl: `https://github.com/${REPO_SLUG}/releases/download/${RELEASE_TAG}/${audioAssetName}`,
        coverUrl
      });
    }

    if (toUpload.length > 0) {
      console.log(`[sync] Dang tai len ${toUpload.length} file moi (nhac & anh bia)...`);
      // Upload in batches of 8 to keep CLI command length safe
      for (let i = 0; i < toUpload.length; i += 8) {
        const batch = toUpload.slice(i, i + 8);
        runGh(['release', 'upload', RELEASE_TAG, '--repo', REPO_SLUG, '--clobber', ...batch]);
      }
    } else {
      console.log('[sync] Khong co file nhac moi nao can tai len.');
    }

    const catalogPath = path.join(stageDir, 'catalog.json');
    await fs.writeFile(catalogPath, JSON.stringify({ updatedAt: new Date().toISOString(), tracks: catalog }, null, 2), 'utf8');
    runGh(['release', 'upload', RELEASE_TAG, '--repo', REPO_SLUG, '--clobber', catalogPath]);
    console.log(`[sync] Hoan tat! Da dong bo ${catalog.length} bai hat len Cloud 24/7.`);
  } finally {
    await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

sync().catch((err) => {
  console.error('[sync] Loi dong bo:', err.stderr || err.message);
  process.exit(1);
});

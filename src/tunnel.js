import { spawn, spawnSync } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ROOT_DIR } from './config.js';

const BIN_DIR = path.join(ROOT_DIR, 'bin');
const CLOUDFLARED_NAME = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
const LOCAL_CLOUDFLARED_PATH = path.join(BIN_DIR, CLOUDFLARED_NAME);

function getCloudflaredDownloadUrl() {
  if (process.platform === 'win32') {
    const file = process.arch === 'arm64' ? 'cloudflared-windows-arm64.exe' : 'cloudflared-windows-amd64.exe';
    return `https://github.com/cloudflare/cloudflared/releases/latest/download/${file}`;
  }
  if (process.platform === 'darwin') {
    return `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-${process.arch === 'arm64' ? 'arm64' : 'amd64'}.tgz`;
  }
  return `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${process.arch === 'arm64' ? 'arm64' : 'amd64'}`;
}

const tunnelState = {
  status: 'idle', // 'idle' | 'starting' | 'online' | 'error'
  publicOrigin: '',
  publicUrl: '',
  error: ''
};

let tunnelChild = null;
let cleanupBound = false;

function findExistingCloudflared() {
  if (fsSync.existsSync(LOCAL_CLOUDFLARED_PATH)) {
    return LOCAL_CLOUDFLARED_PATH;
  }
  const probe = spawnSync('cloudflared', ['--version'], { stdio: 'ignore' });
  if (probe.status === 0) {
    return 'cloudflared';
  }
  return null;
}

async function ensureCloudflared() {
  const existing = findExistingCloudflared();
  if (existing) return existing;

  await fs.mkdir(BIN_DIR, { recursive: true });
  const tmpPath = `${LOCAL_CLOUDFLARED_PATH}.tmp`;
  const url = getCloudflaredDownloadUrl();
  console.log(`[tunnel] Dang tai ${CLOUDFLARED_NAME} de mo link HTTPS cong khai...`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Khong tai duoc cloudflared (HTTP ${res.status})`);
  }
  await pipeline(Readable.fromWeb(res.body), fsSync.createWriteStream(tmpPath));
  if (process.platform !== 'win32') {
    await fs.chmod(tmpPath, 0o755);
  }
  await fs.rename(tmpPath, LOCAL_CLOUDFLARED_PATH);
  return LOCAL_CLOUDFLARED_PATH;
}

function stopTunnel() {
  if (tunnelChild && !tunnelChild.killed) {
    tunnelChild.kill();
  }
}

/**
 * Starts a public Cloudflare Quick Tunnel over HTTPS pointing to the local HTTP port.
 */
export async function startPublicTunnel(port) {
  if (process.env.NO_TUNNEL === '1') {
    return;
  }
  if (tunnelChild) return;

  if (!cleanupBound) {
    cleanupBound = true;
    process.on('exit', stopTunnel);
    process.on('SIGINT', () => {
      stopTunnel();
      process.exit(0);
    });
    process.on('SIGTERM', () => {
      stopTunnel();
      process.exit(0);
    });
  }

  try {
    tunnelState.status = 'starting';
    tunnelState.error = '';
    const binPath = await ensureCloudflared();

    const child = spawn(
      binPath,
      ['tunnel', '--url', `http://127.0.0.1:${port}`, '--protocol', 'http2', '--no-autoupdate'],
      { windowsHide: true }
    );
    tunnelChild = child;

    const handleLog = (chunk) => {
      const text = chunk.toString('utf8');
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match && !tunnelState.publicOrigin) {
        tunnelState.publicOrigin = match[0];
        tunnelState.publicUrl = `${match[0]}/hearfree`;
        tunnelState.status = 'online';
        console.log('');
        console.log('==========================================================');
        console.log(`  LINK INTERNET (HTTPS): ${tunnelState.publicUrl}`);
        console.log('  Mo link nay tren iPhone (4G/5G/Wi-Fi) de nghe khong quang cao!');
        console.log('==========================================================');
        console.log('');
      }
    };

    child.stdout.on('data', handleLog);
    child.stderr.on('data', handleLog);
    child.on('error', (err) => {
      tunnelState.status = 'error';
      tunnelState.error = err.message;
    });
    child.on('close', (code) => {
      tunnelChild = null;
      if (tunnelState.status !== 'online' || code !== 0) {
        tunnelState.status = 'error';
        tunnelState.error = `cloudflared da dung (ma ${code})`;
      }
    });
  } catch (err) {
    tunnelState.status = 'error';
    tunnelState.error = err.message;
    console.warn('[tunnel] Khong mo duoc HTTPS tunnel:', err.message);
  }
}

export function getTunnelState() {
  return { ...tunnelState };
}


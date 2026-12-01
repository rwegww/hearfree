import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Creates a valid stereo 44.1kHz 16-bit PCM WAV file playing warm ambient chords.
 */
function buildChordWavBuffer(chords, durationSec = 16) {
  const sampleRate = 44100;
  const numChannels = 2;
  const bitsPerSample = 16;
  const totalSamples = sampleRate * durationSec;
  const dataSize = totalSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // AudioFormat = PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const chordDuration = durationSec / chords.length;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.min(chords.length - 1, Math.floor(t / chordDuration));
    const localT = t - chordIdx * chordDuration;
    const freqs = chords[chordIdx];

    // Smooth envelope per chord + fade-in/out on track ends
    const chordEnv = Math.min(1, localT / 0.35) * Math.min(1, (chordDuration - localT) / 0.45);
    const trackEnv = Math.min(1, t / 0.5) * Math.min(1, (durationSec - t) / 0.8);
    const env = chordEnv * trackEnv;

    let left = 0;
    let right = 0;
    for (let fIdx = 0; fIdx < freqs.length; fIdx++) {
      const f = freqs[fIdx];
      const wave = Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t);
      const pan = (fIdx / Math.max(1, freqs.length - 1)) * 0.4 - 0.2;
      left += wave * (0.5 - pan);
      right += wave * (0.5 + pan);
    }

    const scale = (0.22 / freqs.length) * env;
    const sL = Math.max(-1, Math.min(1, left * scale));
    const sR = Math.max(-1, Math.min(1, right * scale));

    const offset = 44 + i * 4;
    buffer.writeInt16LE(Math.round(sL * 32767), offset);
    buffer.writeInt16LE(Math.round(sR * 32767), offset + 2);
  }

  return buffer;
}

/**
 * Generates 2 short demo tracks ONLY when the default music directory doesn't exist yet.
 */
export async function ensureInitialSampleMusic(defaultMusicDir) {
  try {
    await fs.access(defaultMusicDir);
    return false;
  } catch {
    // Directory does not exist yet: create it with 2 gentle demo tracks
    await fs.mkdir(defaultMusicDir, { recursive: true });
    const track1 = buildChordWavBuffer([
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 349.23], // Fmaj7
      [196.0, 246.94, 293.66, 392.0]   // G6
    ]);
    const track2 = buildChordWavBuffer([
      [293.66, 349.23, 440.0, 523.25], // Dm7
      [196.0, 246.94, 293.66, 349.23], // G7
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 440.0]   // Am
    ]);

    await fs.writeFile(path.join(defaultMusicDir, '01 - Midnight Lo-Fi Demo.wav'), track1);
    await fs.writeFile(path.join(defaultMusicDir, '02 - Rainy Window Demo.wav'), track2);
    return true;
  }
}


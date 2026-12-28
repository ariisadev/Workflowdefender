// Measure local files without touching the source audio. FFmpeg is only needed to prepare metadata.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../../music/', import.meta.url));
const sidecar = join(folder, 'tracks.json');
let metadata = {};
try {
  metadata = JSON.parse(readFileSync(sidecar, 'utf8'));
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new Error('Expected a metadata object');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

let measured = 0;
for (const entry of readdirSync(folder, { withFileTypes: true })) {
  if (!entry.isFile() || !/\.(mp3|ogg|wav)$/i.test(entry.name)) continue;
  const result = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-nostats', '-protocol_whitelist', 'file,pipe',
    '-i', join(folder, entry.name), '-map', '0:a:0',
    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'],
  { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
  if (result.error) throw result.error;
  const report = result.stderr.match(/\{[^{}]*"input_i"[^{}]*\}/)?.[0];
  const { input_i, input_tp } = report && result.status === 0 ? JSON.parse(report) : {};
  const level = Number(input_i), peak = Number(input_tp);
  if (!Number.isFinite(level) || !Number.isFinite(peak)) {
    console.warn(`${entry.name}: no finite loudness measurement`);
    continue;
  }
  // Constant gain toward -16 LUFS, capped to preserve true-peak headroom.
  const gainDb = Math.round(Math.max(-40, Math.min(4, -16 - level, -1.5 - peak)) * 100) / 100;
  metadata[entry.name] = { ...metadata[entry.name], gainDb };
  console.log(`${entry.name}: ${level} LUFS, ${gainDb} dB playback gain`);
  measured++;
}

if (measured) {
  const temp = `${sidecar}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(metadata, null, 2) + '\n', { flag: 'wx' });
  renameSync(temp, sidecar);
} else console.log('No usable local audio to measure.');

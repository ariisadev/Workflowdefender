import { readdir, readFile } from 'node:fs/promises';
import { defineConfig, type Plugin } from 'vite';
import { isAudioFile } from './src/music.ts';

/** Dev server only: lists what is in music/, with optional titles from music/tracks.json. Builds never see it. */
const localMusic = (): Plugin => ({
  name: 'local-music',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__music', async (_req, res) => {
      const dir = `${server.config.root}/music`;
      const files = await readdir(dir).catch(() => [] as string[]);
      let meta: Record<string, object> = {};
      try { meta = JSON.parse(await readFile(`${dir}/tracks.json`, 'utf8')); } catch { /* optional */ }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(files.filter(isAudioFile).map((file) => ({ ...meta?.[file], file }))));
    });
  },
});

export default defineConfig({ plugins: [localMusic()] });

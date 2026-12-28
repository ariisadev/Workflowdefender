# Local music

Use your own full-length audio files. MP3 (320 kbps when offered), OGG, and WAV are supported. The game reads duration from the actual file. Known basenames supply display credits for both development files and browser imports.

| Recommended filename | Display credit |
|---|---|
| `why-so-serious-phonk.mp3` | GavinZBeats — Jonkler: Why So Serious (Aggressive Joker Phonk Remix) |
| `freedom-dive-extended.mp3` | xi — FREEDOM DiVE (Extended) |
| `flamewall.mp3` | Camellia — Flamewall |
| `universal-collapse.mp3` | DM DOKURO — Universal Collapse |
| `oshama-scramble-uncut-edition.mp3` | t+pazolite — Oshama Scramble! (Uncut Edition) |
| `the-cyber-grind.mp3` | Meganeko — The Cyber Grind |
| `sonic-blaster.mp3` | F-777 — Sonic Blaster |
| `exit-this-earths-atomosphere.mp3` | Camellia — Exit This Earth's Atomosphere |
| `why-so-serious.mp3` | Hans Zimmer & James Newton Howard — Why So Serious?, reserved for the Jonkler by default |

See [soundtrack sources](../docs/soundtrack-sources.md) for version links. Use the phonk filename for the specific GavinZBeats remix. The older `freedom-dive.mp3` name still works. Other files named `Artist - Title.ext` get credits from their filename.

## Load tracks and level their volume

- During development, copy the files into this directory and reload the page.
- On Vercel, use **Music → Import Files**. Audio stays in the browser's IndexedDB. Use the standard controls to preview, shuffle, sequence, or loop tracks.
- To measure files with FFmpeg, run `node tools/music/measure.mjs` from the repository root. This adds constant playback gain to `music/tracks.json` without rewriting or compressing the audio. It targets -16 LUFS and caps gain for true-peak headroom. It leaves unsupported or silent audio alone.
- You can add title and artist overrides in the same file. On Vercel, select `tracks.json` together with the audio to import those overrides and gains.

```json
{ "my song.ogg": { "title": "My Song", "artist": "Me", "gainDb": -3.2 } }
```

**Music → Jonkler** assigns his encounter track, and **Jonkler Starts At** sets its start and loop point. The gameplay song resumes from its previous position after the fight. If no encounter track is available, the game plays a sound effect and continues the gameplay song.

Audio and metadata under `music/` are Git-ignored and stay outside production builds.

## Public soundtrack

The default public catalogue is the CC0 playlist in `public/soundtrack/`. Its track credits and source links are in the [README](../README.md). To replace that catalogue, host licensed audio and its `tracks.json` in the same folder on HTTPS storage you control. Use plain filenames as keys and an empty object for any track without overrides.

Set `VITE_SOUNDTRACK_MANIFEST_URL` to that manifest's HTTPS URL in the Vercel project, then redeploy. The storage must allow cross-origin requests for both the manifest and the audio from the game origin. Browsers load playback directly from that storage. Leave the variable unset to use the bundled CC0 catalogue. An entry with `"encounter": true` supplies the default boss track when the original cue is unavailable. Players can still choose another track or turn boss music off.

Only list files you have permission to publish. The original film-score cue is a separate track from the GavinZBeats remix. Keep it as a local import unless you have permission to publish that cue too.

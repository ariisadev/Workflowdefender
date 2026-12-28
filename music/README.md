# Local music

Put your own audio files here (`.mp3`, `.ogg` or `.wav`). `npm run dev` lists whatever is in this
folder; reload the page after adding one. Known names get their titles filled in:

| File | Used as |
|------|---------|
| `freedom-dive.mp3` | gameplay track |
| `why-so-serious.mp3` | the Jonkler's encounter music, reserved for him by default |
| `why-so-serious-phonk.mp3` | gameplay track, "Why So Serious? - Phonk Remix" |

Other files named `Artist - Title.ext` get the artist and title from the name. To set them yourself,
add `tracks.json` here:

```json
{ "my song.ogg": { "title": "My Song", "artist": "Me" } }
```

- `npm run build` never copies this folder into `dist/`. In a built game, use MUSIC → IMPORT FILES;
  imports are kept in that browser (IndexedDB) and never uploaded.
- MUSIC → JONKLER picks which track is the boss music, or none. JONKLER STARTS AT skips the intro.
  Without a usable boss track he gets a sound effect and the normal music carries on.
- Everything in this folder except this file is ignored by Git. Do not commit or publish the tracks.

# Game-reusable high-energy tracks (metadata only)

Research for the Overclocked update. **No audio was fetched or downloaded.** Every entry below is
metadata read from the official source page (or, where noted, a search summary that could not be
confirmed on the page). Before a track goes into the game, open its source page, confirm the license
shown there, and download it yourself into a local folder.

Status key: **verified** = source page read directly; **search-only** = license/metadata from a search
summary, check the page before use; **conflict** = sources disagree on the license.

## Candidates

| Artist | Title | Source (official) | License (as shown) | Attribution | Metadata | Suggested use | Status |
|---|---|---|---|---|---|---|---|
| SRG774 | High-Energy Adventure Theme | https://opengameart.org/content/high-energy-adventure-theme | CC0 (public domain) | Not required; credit appreciated | OGG, 130 BPM, full theme about 3:30, plus intro, extended intro and outro stems | Gameplay | **verified** |
| cynicmusic | Hyperflight Racing | https://opengameart.org/content/hyperflight-racing | CC0 | Not required. The uploader asks to be contacted about game use and offers a shoutout; this is a courtesy request, not a listed license condition | WAV, tags: trance, racing, high energy. A commenter notes the action fades out early, so it may need extending or looping | Menu or early gameplay | **verified** |
| Kevin MacLeod (incompetech.com) | Cipher | https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100844&Search=Search | CC BY 4.0 per the search summary of the official page; some older mirrors say CC BY 3.0 | Required: "Cipher" Kevin MacLeod (incompetech.com), Licensed under Creative Commons: By Attribution 4.0, with the license link. Copy the exact credit from the page | Electronica, 3:51, 150 BPM, bright and driving; ISRC USUAN1100844 | Menu or gameplay candidate | **search-only**, license version conflict. Read the page's credit panel before use |
| Kevin MacLeod (incompetech.com) | Raving Energy (faster), song 5030 | https://incompetech.com/music/royalty-free/music.html (find by title) | CC BY 4.0 on several podcast pages; CC BY 3.0 on freemusicbg | Required | Fast, high-energy | Boss candidate | **conflict**, not verified on the official page |
| Kevin MacLeod (incompetech.com) | Raving Energy, song 5029 | https://filmmusic.io/standard-license (license terms) | Filmmusic.io standard license (paid, no attribution) per an itch.io credit page | Not required under the standard license | Original of the track above | Menu or gameplay candidate | **search-only**. Paid route; do not assume free |
| Pixabay (contributors vary) | Any game/action track | https://pixabay.com/service/license-summary/ | Pixabay Content License: use without attribution; may modify; may not sell or distribute the content standalone | Not required (credit appreciated) | No specific track chosen yet | Research source | **verified** for license terms, **not verified** for games: the summary does not mention video games. Content ID-registered tracks may be blocked on some platforms (third-party guide, not on the official page). Pick a track and check its page |

Notes:
- The Incompetech catalogue's track pages render from JavaScript; the fetched page showed only the
  site shell, so track-level values above come from search results. Check each one in a browser.
- Free-license tracks that need attribution must be credited in the game's credits screen.
- Do not use Non-Commercial (NC) licenses if the game is sold or monetised.

## Local-only protected references (never commit, never ship)

These are the energy references the user keeps locally. They are copyrighted and must not be copied
into the repo, the build, or shared. Names come from `src/music.ts` (`KNOWN`).

| File | Credited as | Notes |
|---|---|---|
| `freedom-dive.mp3` | xi, "FREEDOM DiVE" | Gameplay reference. Copyrighted |
| `why-so-serious.mp3` | Hans Zimmer & James Newton Howard, "Why So Serious?" | Jonkler encounter reference. Copyrighted |
| `why-so-serious-phonk.mp3` | "UNKNOWN ARTIST", "Why So Serious? - Phonk Remix" | Copyright and origin unknown. Treat as protected |

Audio in `music/` remains Git-ignored and excluded from production builds.

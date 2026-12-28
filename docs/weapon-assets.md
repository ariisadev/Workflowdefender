# Weapon asset inventory and reusable alternatives

Scope: read-only. Nothing was extracted, copied, downloaded, or modified. Only directory listings, file names, and file-type counts were examined. No VPK was opened.

## 1. Local Counter-Strike assets (inventory only)

- Install: `~/.local/share/Steam/steamapps/common/Counter-Strike Global Offensive/`
- Steam manifest `appmanifest_730.acf`: app name **"Counter-Strike 2"**, installdir "Counter-Strike Global Offensive", buildid 27459479. The install is CS2, not CS:GO.
- Layout: `game/` (bin, core, csgo, csgo_addons, csgo_community_addons, csgo_core, csgo_imported, csgo_lv, `cs2.sh`), `content/` (core, csgo, csgo_addons), plus `thirdpartylegalnotices.txt` and `asd.cfg`.
- Packaging: most game assets are in VPK archives (e.g. `game/csgo/pak01_000.vpk` through `pak01_008.vpk`, about 741 VPK files in total). Loose files are mostly PNG (~2,245), TGA (~391), and compiled `.cache-7`, `.iic`, and `.vmat` files.
- Weapon and hand models: no loose `.mdl` or `.vmdl_c` files were found. Weapon and hand models are packed inside VPKs, so they could not be identified by name without opening the archives, which was out of scope.
- Blender: `/usr/bin/blender`, version 5.3.1 (Arch package 17:5.3.1-2, Licenses: GPL-2.0+, GPL-3.0+, plus several permissive licenses). A separate Steam-library folder `steamapps/common/Blender/5.2` also exists. Blender's bundled asset license (`/usr/share/blender/5.3/datafiles/assets/LICENSE`) is CC0 1.0.

## 2. Permissions for the Counter-Strike assets

Conclusion: **no permission to reuse CS2 weapon, knife, or hand models.** Local possession does not grant any rights to reuse them.

- Steam Subscriber Agreement (https://store.steampowered.com/subscriber_agreement/), Section 2:
  - Subsection A: the license is "a non-exclusive license and right, to use the Content and Services for your personal, non-commercial use." It states "The Content and Services are licensed, not sold."
  - Subsection G: you may not "copy … reproduce, publish, distribute, translate", "reverse engineer, derive source code from, modify, disassemble, decompile, create derivative works based on", or "exploit the Content and Services or any of its parts for any commercial purpose." The agreement also bars removing proprietary notices and transferring reproductions.
  - Subsection G does not use the word "extract". The closest language is the derivative-works and reverse-engineering ban.
  - Section 1B and Section 11 incorporate game-specific "Subscription Terms" and "App-Specific Terms" by reference. Those were not checked here. Any CS2-specific EULA or workshop terms could add rules.
- Valve Site Terms of Use (https://www.valvesoftware.com/en/legal/site-terms-of-use) also bar copying, modifying, and creating derivative works from "Materials". That page covers the website, not game content, so it is supporting context only.
- Valve's CS2 workshop and modding policies were not located in this check. Valve's own tooling and workshop may permit some content creation, but that is a separate question from reusing Valve's shipped models.

Practical rule for this repo: do not use, port, or derive from CS2 models or textures. Use the alternatives below instead.

## 3. Verified alternatives

Every entry was checked on its download or product page. Entries are split by what was actually verified.

### Hands / arms (CC0, rigged)

| Asset | License (verified) | Rigged | Formats | Source |
|---|---|---|---|---|
| PSX First Person Arms (Drillimpact) | CC0 1.0 ("released under CC0 (Public Domain)") | Yes: "Arms Rig with Animation" with relax, push, jab, grab, finger_gun, knife animations | FBX, GLB, Blend | https://drillimpact.itch.io/psx-first-person-arms-free |
| Hands Rigged (SparrowHawk, BlendSwap #22269) | CC0 1.0 | Yes: per-finger control bones (thumb excluded); mesh on a separate layer from armature | Blender 2.7x (.blend); no textures | https://blendswap.com/blend/22269 |

### Pistol

No CC0 rigged pistol was verified in this pass. Verified rigged pistols are CC-BY, which requires attribution:

| Asset | License (verified) | Rigged | Source |
|---|---|---|---|
| Simple rigged low-poly pistol (kwadwoamissah, BlendSwap #28833) | CC-BY 4.0 | Stated ("simple rigged low poly pistol"); no bone detail given | https://blendswap.com/blend/28833 |

Not yet verified, excluded from the recommendation:
- Sketchfab "Gun Rig" (CGTiger): listed as CC-BY per search snippet.
- Sketchfab "[FREE] Rigged Semi-Auto Pistol G17" (NIXO): listed as CC-BY per search snippet.
- Sketchfab "FPS pistol animations" (Cransh) and "Firearms_Kit 1.0 (CC0)" (britdawgmasterfunk): license not verified; the Firearms Kit note says Sketchfab forces the Attribution flag, so its CC0 status is unreliable.

### Butterfly knife

No CC0 rigged butterfly knife was verified:

| Asset | License (verified) | Rigged | Source |
|---|---|---|---|
| Butterfly Knife (Balisong) (Fenrirson, BlendSwap #10109) | CC-BY 4.0 | Yes: "Rigged and animated"; unfold animation and vertical flip | https://blendswap.com/blend/10109 |

A BlendSwap "Butterfly Knife" by MinZ3 was reported as CC0 in a search snippet. Its page could not be confirmed (the URL I checked was Fenrirson's page). Rigging and license are unverified, so it is excluded.

## 4. Recommendation

1. **Hands/arms:** use the PSX First Person Arms (CC0, rigged, with FBX/GLB/Blend). The SparrowHawk hands are a second CC0 option if only hands are needed.
2. **Pistol:** no CC0 rigged option verified. Options are (a) accept CC-BY 4.0 on the BlendSwap #28833 pistol with attribution, or (b) model a simple pistol in Blender from scratch. Option (b) avoids license obligations.
3. **Butterfly knife:** no CC0 rigged option verified. Options are CC-BY 4.0 (Fenrirson #10109, attribution required) or rig a knife from scratch.
4. Record the license and author for every asset used, and keep the attribution text in the repo if CC-BY is chosen.

## 5. Not checked / limits

- No CS2 EULA or game-specific terms beyond the Steam Subscriber Agreement were read.
- Only the listed pages were opened. Search-snippet licenses (Sketchfab, TurboSquid, CGTrader) were not confirmed and are excluded.
- Nothing was downloaded or tested in Blender.
- Several BlendSwap assets are old (Blender 2.6x–2.9x). Check compatibility with Blender 5.3 before use.

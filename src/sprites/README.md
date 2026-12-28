# Replacing sprites

Drop a PNG, WebP or GIF (first frame only) in this folder with one of these names. No code changes needed.
Anything missing keeps its built-in placeholder. Files that fail to load are reported in the console and skipped.

## Subagents
Full body, facing the player, transparent background, cropped tightly, **feet on the bottom edge**, centred.
Recommended: 64x96 up to 256x384 px (about 2:3).

| File | Shown |
|---|---|
| `haiku.png`, `sonnet.png`, `opus.png` | normal |
| `haiku-close.png`, `sonnet-close.png`, `opus-close.png` | optional: surprised, when very close, hit or about to attack |
| `haiku-enraged.png`, `sonnet-enraged.png`, `opus-enraged.png` | optional: after you ignored their prompt. Without it, your normal picture is tinted red |

| `jonkler.png` | the Jonkler miniboss |
| `jonkler-close.png` | optional: the Jonkler up close, hit or attacking |

Aim for the same proportions in all versions of one subagent. World height is `ENEMIES[kind].height` in `../config.ts`.

## HUD
| File | Shown |
|---|---|
| `acceleration-logo.png` (or `.webp`, `.gif`, first frame) | replaces the starburst in the ACCELERATING / HYPER panel. Transparent background; fitted into 90x40 game pixels, aspect ratio kept |

## Weapons
Side view with the **muzzle pointing left**, muzzle tip near the top-left corner, transparent background.
Recommended: 128x80 up to 256x160 px. The game tilts the picture and adds the muzzle flash at the top-left.

| File | Shown |
|---|---|
| `weapon-pistol.png`, `weapon-shotgun.png`, `weapon-smg.png`, `weapon-revolver.png`, `weapon-machinegun.png` | in the player's hand |
| the same with `-fire`, e.g. `weapon-smg-fire.png` | optional: while firing |

`weapon.png` and `weapon-fire.png` from the first version still work and mean the pistol.

## Knives
Point **left**, grip on the right, transparent background, square-ish (64x64 to 256x256 px). Cosmetic only. In play a hand holds the picture about three quarters of the way across, and drop-in art does not fold. Drop-in weapon pictures are drawn without hands.

| File | Replaces |
|---|---|
| `knife-<model>.png` | that model in every skin. Models: `default`, `butterfly`, `karambit`, `bayonet`, `m9`, `flip`, `daggers`, `talon` |
| `knife-<model>-<skin>.png` | one model and skin |
| `skin-<skin>.png` | the blade texture of a skin. Skins: `steel`, `fade`, `crimson`, `blackout`, `blue`, `ultraviolet`, `damascus`, `marble`, `neon`, `rgb`, `overflow`, `pirate` |

## Pickups and projectiles
Square, transparent background, centred. Recommended: 32x32 up to 128x128 px.

| File | Shown |
|---|---|
| `pickup-ammo.png` | ammunition |
| `pickup-tokens.png` | health |
| `pickup-fastmode.png`, `pickup-sudo.png` | power-ups |
| `pickup-dangerous.png` | the legendary `--dangerously-skip-permissions` |
| `pickup-shotgun.png`, `pickup-smg.png`, `pickup-revolver.png`, `pickup-machinegun.png` | weapons on the map. Without it, your `weapon-*.png` is used. These may be wide |
| `shot.png` | the question a sonnet throws at you |

Shared artwork can use `subagent-normal.png` and `subagent-panic.png` with the same full-body alignment as the model-specific sprites. The game still scales each subagent type independently. Use a roughly square transparent `subagent-portrait.png` for the results screen. The default portrait is procedural. Obtain the artist's distribution permission before publishing supplied art.

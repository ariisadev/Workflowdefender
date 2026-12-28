# Weapon sprite pipeline

Blender renders each weapon into transparent sprite sheets offline; the game only draws images.
Asset permissions and candidate rigs: [docs/weapon-assets.md](../../docs/weapon-assets.md).

```sh
blender -b --factory-startup --disable-autoexec --offline-mode -P tools/weapons/render.py -- pistol
blender -b --factory-startup --disable-autoexec --offline-mode -P tools/weapons/render.py -- butterfly
```

| Where | What | Shipped |
|---|---|---|
| `src/weapons/<name>/` | renders of the original models in `poc_models.py` | yes |
| `local-assets/weapons/<name>/` | your renders of models you may use but not redistribute | never: git-ignored, loaded by `npm run dev` only |

`<name>` is a weapon (`pistol`, `shotgun`, ...) or knife model (`butterfly`, `karambit`, ...). A local atlas replaces
the committed one. A weapon with no atlas keeps its drawn art, and so does one with drop-in art in `src/sprites/`.

Options: `--clips idle,attack` (quick preview), `--scale`, `--samples`, `--out`.

## Another model (rigged .blend)

Keep the source file under `local-assets/`. In it, set up:

- a scene camera framing the view (300x230 aspect; copy the numbers from `studio()` to match the built-in lighting and lens);
- timeline markers `idle`, `equip`, `attack`, `reload`, `inspect` (and `attack2` to alternate swings), each clip running
  from its marker to the next one. Only `idle` is required; a knife needs no `reload`;
- optionally an object named `muzzle` (places the muzzle flash), and materials named `skin` (takes the knife finish).

```sh
blender -b --factory-startup --disable-autoexec --offline-mode -P tools/weapons/render.py -- butterfly --blend local-assets/my-knife.blend
```

It is written to `local-assets/weapons/butterfly/`. Scripts inside the .blend are not run. For CC-BY assets, credit the
author wherever you show or share the renders.

## Skins

Knife finishes are painted at run time through the mask sheet of `skin` materials, so all of them work from one render.
For a skin that needs its own materials or textures, render it separately:

- `--colors skin.json` (`{"skin": "#c8102e", "glove": "#222222"}`) with `--out local-assets/weapons/butterfly-crimson`.

A local `<model>-<skin>` atlas wins over the painted finish.

## Timing

Frame counts only set smoothness. The game stretches each clip over its own swing, shot, reload, equip or inspect time,
so power-ups that speed up attacks never cut an animation short.

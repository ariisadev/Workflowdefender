# Overclocked engineering ledger

- Baseline is the existing TypeScript/Vite raycaster. The three locally supplied character files are untracked and stay outside commits.
- Opus owns simulation, seeded streams, challenge lifecycle and map work. Sonnet owns viewmodels, art and animation tests. Haiku owns soundtrack licensing research. Codex owns the menu, records, integration and qualification.
- The initial Chromium input smoke covered starting, moving, jumping, firing, pressing reload and pausing. It does not establish combat feel or visual quality.
- A speedrun record is keyed by version, category, permission mode and seed. Invalid attempts are discarded. Failed attempts count without replacing a completion time. The focused record test passed.
- Viewmodel timing will use the actual cooldown set by the attack, so Fast Mode and legendary attacks start their visuals at phase zero.

## Qualification

- Simulation and integration: `4d60a37`. All six categories completed by scripted inputs. Seeded outcomes matched across 30, 60, 120 and 240 Hz in Node. Browser engines have not been compared for deterministic replay.
- Viewmodels: `e7c4202`. Shared keyframes and actual attack timing are used for gameplay and knife previews. Representative before/after screenshots were captured. The collection is not exhaustive. Sonnet measured roughly 1–2 ms per viewmodel draw.
- Independent Opus review found record overwrite, pagination and HUD issues. The follow-up isolates settings writes, reloads records before updating, adds record pagination, and marks runs unranked after accumulated simulation time loss.
- Chromium input smoke opened SPEEDRUN, selected ANY%, started the course and paused. This does not substitute for an unassisted route completion or hands-on balance pass.
- Final check, 111 tests and production build passed. No audio is included in the output. Local supplied art is still untracked and may be included in a local build, so do not distribute that build.
- Remaining scope: ghost replays, new Jonkler phases, loudness normalization, broader licensed soundtrack selection, exhaustive captures, and human tuning of combat and hard-mode Boss Rush.

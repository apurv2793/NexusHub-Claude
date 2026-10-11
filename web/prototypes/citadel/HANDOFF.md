# Handoff: NexusHub — The Citadel (3D + Pixel)

## Overview
The Citadel is a game-like home screen for NexusHub (agent-debate orchestration). The workspace is a living fantasy world: **agents are heroes, debates are quests fought as duels in an arena, panels are guild halls, machines are smithies/furnaces, trophies are verdicts.** Every old Studio / Control Room feature has a physical place in the world (see `prototypes/nexus-map.js` and `Mapping Board.dc.html`).

Two renderings of the same product, sharing one HUD and one data layer:
1. **Citadel v2 (3D)** — painterly RTS look (Age of Mythology / Warcraft III), hex-tile realm, rigged CC0 characters with skeletal animation, two camera compositions: *Tower close-up* (1A) and *Wider realm* (1B).
2. **Citadel Pixel (2.5D)** — Dead Cells–style side-on cross-section of a six-floor tower + arena, pixel art with dynamic light map. Lighter-weight fallback / alternative.

## About the Design Files
The files in `prototypes/` are **design references built in HTML** — working prototypes that show intended look, motion and behaviour. They are not production code to ship. Recreate them in the target codebase (the NexusHub `web/` app — React/Vite/TS per `github.md`) using its patterns. Recommended stack:
- 3D: **three.js via @react-three/fiber + drei** (`useGLTF`, `useAnimations`, `SkeletonUtils.clone`), instanced meshes for terrain.
- Pixel: a single `<canvas>` render loop in a React component (no library needed), sprite sheets as PNG.
- HUD: React components using the **MANIFOLD design system** (tokens in `_ds/.../tokens/*.css`; `Button`, `StatusChip` from the DS bundle).
- Data: reuse `nx.js` semantics (`nx.get/post/stream`) against `/api/v1` (docs/FRONTEND-API.md).

To view the prototypes: serve `prototypes/` with any static server (`npx serve prototypes`) and open the `.dc.html` files. They run on sample fixtures; writes are answered as "practice".

## Fidelity
**High-fidelity** for HUD (exact colors/type/spacing below) and for behaviour/choreography/timings. **Mid-fidelity** for world art: 3D uses KayKit CC0 packs (final-quality placeholders); pixel heroes are procedurally generated placeholders meant to be replaced by real 96×96 sprite sheets.

---

## Screens / Views

### Shared HUD (both versions)
Full-viewport world canvas behind; HUD overlays with `pointer-events: none` except on panels.

**Top spine** — full width, `padding: 8px 16px`, `background: rgba(var(--rgb-s1), .84)`, `backdrop-filter: blur(2px)`, `border-bottom: 1px solid var(--b1)`, flex-wrap, gap `8px 18px`.
- Brand: `⬡ NEXUSHUB` (JetBrains Mono 12/700, tracking .14em, `var(--ot)`) + `The Citadel` (Cinzel 16/700, tracking .06em, `var(--go)`).
- View switch (segmented): container `padding 2px; radius 8px; bg rgba(0,0,0,.35); border 1px var(--b1)`. Buttons 26px tall, `padding 0 10px`, radius 6, mono 10/700 tracking .08em. Id prefix (`1A`, `1B`, `1`, `2`) in `var(--go)`. Active: `bg rgba(var(--rgb-go),.14)`, `border rgba(var(--rgb-go),.45)`, ink `var(--tx)`; inactive ink `var(--tx3)`. 3D: `1A TOWER CLOSE-UP`, `1B WIDER REALM`. Pixel: `1 3D CITADEL`, `2 PIXEL · 2.5D`.
- Stats (mono 10, tracking .08em; label `var(--tx3)`, value 12/700): `MACHINES n/n` (gn), `SERVERS on/total` (am if any offline else gn), `GPU x.x GB` (am, from `/system/monitor.summary.totalVramUsedMb`), `TROPHIES n` (go).
- Right: clock `DAWN · 05:46 AM` (phase: <5 NIGHT, <7.5 DAWN, <17 DAY, <19.5 DUSK, else NIGHT); `GFX AUTO · HIGH` (3D quality tier) or `GFX 701×437` (pixel internal res); DS `Button` ghost/sm/mono `LEGEND` (variant `secondary` when on) and `♪ SOUND ON/OFF`; links `PIXEL ↗ / 3D ↗`, `V1 ↗`, `MAP BOARD ↗` (mono 10, `var(--go)`).

**Party roster** (top-left, below spine, 228px wide, padding 10, radius 12, `bg rgba(var(--rgb-s1),.88)`, border `var(--b1)`, `box-shadow: var(--shadow-panel)`). Header `PARTY` + party name (mono 9/700, tracking .14em, `var(--tx3)`). Rows: grid `22px 1fr`, padding `7px 8px`, radius 8; hover `bg rgba(255,255,255,.05)` + border `var(--b2)`. Swatch 22×22 radius 6 agent color with `inset 0 -4px 0 rgba(0,0,0,.28)`. Name Cinzel 13/700; class mono 9 (`☠ ` prefix for undead). HP bar 4px, radius 2, track `rgba(0,0,0,.5)`, fill gn >50 / am >25 / fail, `transition: width .35s`. Click → focus camera + open Hero panel.

**Quest card** (top-right, `width: min(420px, 100vw-28px)`, padding 14, radius 12, `bg rgba(var(--rgb-s1),.92)`, border `var(--b2)`). Contents:
- `StatusChip` (variant `pending` + pulse while live; `ok/warn/fail` at verdict) label `REPLAY · FINISHED` etc.; round line mono 10 `ROUND 1/2 · TURN 1/4`.
- Title Cinzel 15/600, `var(--gold-100)`.
- **Team HP bar** label `DISAGREEMENT · TEAM HP` (mono 9/700, `var(--fail)`) + `86 / 100`; bar 12px, radius 3, track `rgba(0,0,0,.55)`, border `var(--b2)`, fill `linear-gradient(90deg,#b3261e,#f87171)`, `transition: width .5s cubic-bezier(.4,0,.2,1)`. Under it: source line (`var(--tx3)`) + `AGREEMENT 14%` (gn, 700).
- Dialogue box (shown during a turn): padding `10px 12px`, radius 8, `bg rgba(0,0,0,.42)`, border `var(--b1)`, min-height 72. Speaker `Name · Class` Cinzel 12/700 in agent color; text 13/1.45 typed out at **46 chars/s** with a blip sound every 6 chars.
- Controls: DS `Button` ghost/sm/mono — `❚❚ PAUSE`/`▶ RESUME`, `SPEED 1×/2×`, `⏭ NEXT` (skips talk), `✕ END`.

**Needs-you button** (above quest card): `! {Name} needs your answer`, Cinzel 14/700, gold border, `box-shadow: var(--shadow-gold)`. Opens Answer panel.

**Orb dock** (bottom centre, `width: min(940px, 100vw-28px)`, padding `12px 16px`, radius 14, grid `auto 1fr`, gap 14). Orb 50px: radial `#f0feff → #22d3ee → #0e7490 → #082f3a`, glow `0 0 22px rgba(34,211,238,.55)`; idle pulse 3.4s, talking pulse .55s; rotating gold ring (6s linear). Click = spoken status sentence. Last 2 narration lines (13/1.4). Command input 34px (mono `›` prompt in cyan). Chips (24px pill, mono 10): `START A QUEST`, `WATCH A QUEST`, `LAST ANSWER`, `THE FORGE`, `FREE GPU MEMORY`.

**Side panel** (right drawer, `width: min(440px,100vw)`, full height, `bg rgba(var(--rgb-s1),.97)`, `border-left 1px var(--b2)`). Header: kicker mono 9/700 tracking .16em gold; title Cinzel 21/700 `var(--gold-100)`; ✕ 30×30. Body padding `16px 18px 24px`, gap 16. Kinds:
- **Guild** (panel/template): rows Heroes, Banner, Rounds, Needs agreement of; list TROPHIES WON (or OTHER GUILDS); "SEND THEM ON A QUEST" textarea + `Practice run (no model calls)` checkbox + primary `Start the quest` → `POST /templates/:id/instantiate`.
- **Trophy** (verdict): gold-tinted card (verdict word Cinzel 20 in verdict color, score mono 18, `MEASURED BY …`, summary, writtenBy, vote chips); rows per round; buttons `Replay the quest` (primary), `▲ Useful` / `▼ Not` (`POST /workflows/:id/rating`), `Export .md`.
- **Machine** (smithy): heat bar (`linear-gradient(90deg,#c2410c,#fbbf24)`), rows Status/Ping/Model server/Max models, list ANVILS · MODELS LOADED NOW, danger `Bank the fire · free GPU memory` → confirm modal → `POST /tailscale/nodes/:id/purge-vram`.
- **Hero** (agent): system prompt excerpt, rows Class·Race, Role, Model, Model server, Stamina.
- **Answer** (needs you): their questions list, textarea, `Send answer` / `Skip` → `POST /workflows/:id/respond`.
- **Floor/building**: roof = provider statuses; guild = all guilds; forge = machines; messenger = request/batch counts + published APIs; gate = version/sign-in/last saved; workshop = upcoming tools (`NEXT BUILD`).
- Every panel ends with `WAS IN THE OLD UI` (cyan) listing old feature · origin · what · API calls (from `nexus-map.js`).

**Hover tooltip** (260px, follows cursor +18/+14, clamped): title Cinzel 14 gold, sub 12, `WAS · …` mono 9 cyan. Hovered building also shows a gold hex ring (3D) / 1px gold box (pixel).

**Verdict banner** (centre, top 26%): Cinzel 44/700 in verdict color + `85% · MEASURED BY LAYA REFEREE` mono 12. Verdict colors: reached `var(--gn)`, partial `var(--am)`, impasse `var(--fail)`.

**Confirm modal**: 420px, border `rgba(var(--rgb-fail),.4)`, title Cinzel 18 fail, ghost Cancel + danger CTA.

**Loading**: centred "The Citadel" Cinzel 26 gold, 3px progress bar, mono status `PAINTING THE LAND · 64%`.

### View A — Citadel v2 (3D)
- **Renderer**: WebGL, ACES filmic tone mapping, sRGB output, PCF soft shadows, FOV 36, CSS `filter: saturate(1.08) contrast(1.04)` + radial vignette overlay.
- **World**: hex grid radius 9 (axial coords; tile size measured from `hex_grass` bbox — pointy-top, S≈1.155). Water lake where `dist≥4 && q≥1 && r≥2`. Rings: d≥8 mountains (north) / tree hills; d 6–7 forests & rocks; d 5 sparse trees; inner village. All static props are **InstancedMesh per glTF sub-mesh**. ~1100 instanced grass tufts with wind vertex shader; dirt-path ribbons (canvas texture) along hero routes; sand-disk arena (r = 2.45·S) with wooden fence ring, 4 braziers, tent, weapon rack, target, flags.
- **Placement (axial q,r)**: Castle/Oracle Keep (0,0) with floating emissive orb + cyan point light; Guild halls (barracks blue/red/green/yellow) at (-4..-1, 3) facing south; hall fronts / hero homes on row r=4; Smithies (blacksmith) at (1,-3),(2,-3),(0,-3) one per machine; Mine (2,-4); Workshop (lumbermill + scaffolding) (-2,-1),(-3,-1); Messenger tower (-4,1) + market (-5,2); Gate (0,4); Windmill (2,1); Arena centre (4,-2).
- **Hero route**: home → street (q,4) → gate (0,4) → (0,3) → (0,2) → (1,1) → (2,0) → arena entrance (3,-1) → slot (ring at 0.58·arena radius).
- **Camera**: orbit rig (target, yaw, pitch, dist) with exponential smoothing `k = 1 - e^(-4.2·dt)`. Presets — Tower: target ≈ 0.35·castle + 0.3·arena + 0.35·hall row, yaw .3, pitch .66, dist 14·S. Realm: yaw .72, pitch 1.0, dist 27·S. During a duel: dist 7.5·S (tower) / 13·S (realm). Fog near/far 16/52·S (tower), 30/80·S (realm). Inputs: WASD/arrows pan, Q/E rotate, R/F zoom, wheel zoom (×1.1 steps, clamp 3.2–40·S), left-drag pan, right/shift-drag orbit, 1/2 switch views, Esc closes panels. Subtle breathing (pitch ±0.012) and impact shake.
- **Time-of-day lighting** (local clock, keyframes at 0, 5, 6.5, 8.5, 12, 16.5, 18.6, 20, 24h) drives sun color/intensity, hemisphere sky/ground, sky-dome gradient + sun disc, fog color, stars; at night a moon light from the opposite side, brighter forge/arena lights. Values in `SKY` constant of the prototype.
- **Auto quality**: tiers ULTRA/HIGH/MEDIUM/LOW/MIN = pixel ratio 2/1.5/1/0.8/0.65, shadow map 2048/2048/1024/1024/off. Every 2s: avg frame >26ms → drop a tier (3s cooldown); <13ms for 3 windows → raise.

### View B — Citadel Pixel (2.5D)
- **World (px)**: ground y=640; floor height 112; tower interior x 96–512, walls 16px; arena x 680–1300; world 1440 wide. Floors bottom→top: Gatehouse, Messenger Post, The Forge (3 furnaces at x 168/272/376), Workshop, Guild Halls (banners at x 150/240/330/420, chests beneath), Oracle Observatory (+ roof orb on pedestal). Stairs alternate sides (`stair(k)` in `pixel-world.js`). Arena has bleachers with crowd, palisades, 4 braziers, 3 banners.
- **Rendering**: internal canvas = viewport / zoom with `image-rendering: pixelated`; zoom levels 1, 1.5, 2, 3 (integer-ish scales). Layers: sky gradient → stars/sun/moon → 3 parallax mountain silhouettes (factors .12/.28/.5) → clouds → pre-painted static world → animated dressing (flames, furnace fire, orb, waving banners, doves) → heroes (96×96 frames, feet at y=88) → particles.
- **2.5D lighting**: light-map canvas filled with outdoor ambient + darker tower-interior ambient (time-of-day), each light added as radial gradient (`lighter`), composited with `multiply`, then additive glow cores + additive particles. Lights: wall torches, furnaces (radius 60 + heat·90), orb (150), braziers (120), staff gems, projectiles, impact flashes.
- **Text in world**: Silkscreen 8px with 1px dark outline (names, HP bars 28×3, damage numbers 8/16px, legend plaques).
- **Camera**: follows party; WASD pan, wheel steps zoom, drag pan. Overview = whole tower+arena at zoom 1; duels at zoom 2.

---

## Interactions & Behavior

### Quest replay (both)
1. `startReplay(debate)`: party = first 4 agents; classes assigned (orchestrator/validator/arbiter/coordinator/referee/judge → Mage, else deterministic hash through Knight, Bone knight, Barbarian, Rogue, Bone rogue, Ranger, Bone squire, Lich — unique per party). Heroes **run** the route to arena slots (camera follows centroid). Horn SFX; battle drums start.
2. **Damage plan** (`plan()`): Team HP starts at 100. End of each round targets `100 − roundConsensusScore` (if measured) else linear toward `100 − finalScore`; last round snaps to `100 − finalScore`. Each round's delta is split across its turns weighted by `0.55 + hash(content)·0.9`, integer-rounded with carry. Negative values = disagreement rose.
3. **Turn**: speaker = turn.agentId; target = previous speaker (else healthiest other). Melee runs to 0.5·S (3D) / 30px (pixel) from target; ranged (Mage/Lich bolt, Ranger arrow) stays and fires a projectile (0.3s). Attack clip; **contact at 42% (melee) / 50% (ranged) of clip**.
4. **Impact**:
   - dmg < 4 → target **Block**, blue sparks, "BLOCK"/"−n", 50ms hit-stop.
   - dmg ≥ 4 → target HP −= `round(dmg·2.2 + 8)`; floating `−n` (gold; red + bigger if ≥12); 40+2·dmg gold sparks; hit-stop `0.07 + min(0.08, dmg·0.004)`s (time ×0.05); camera shake; clash SFX; Hit_A/Hit_B.
   - dmg < 0 (rebuttal) → target parries (Block_Attack), 0.25s later attacker staggers, attacker HP −= `−dmg·2 + 6`, purple `+n DISCORD`, team HP rises.
   - HP ≤ 0 → **knock-back**: Death_B (held), slide back (S·2.6/s for .35s), 0.6s slow-mo (×0.35), dust, "KNOCKED BACK"; after 1.7s **Lie_StandUp**, HP = 70.
5. Talk phase: dialogue types out (duration `min(8, 2.6 + len·0.026)` s); then attacker returns to slot.
6. Round end: narration with round score + source; 2.4s pause; heroes +25 HP. If a clarification exists for the round → "!" over the asking hero, Needs-you button, quest pauses until Send/Skip.
7. Verdict: banner; `reached` → all Cheer (loop) + 3.2s fireworks + fanfare; `partial` → half cheer; `impasse` → alert SFX. After 4.5s heroes walk home; the debate's trophy chest glows 6s; narration points to it.

### Idle life
Heroes idle at their guild hall; every 6–14s play Interact/Cheer/Use_Item/PickUp (3D) or cheer (pixel). Forge smoke/embers scale with machine heat (loadedGb / memoryGb). Windmill turns; clouds drift (realm view only in 3D).

### Orb commands (`runCmd`)
`help` · `tower` / `realm` · `legend` · `watch|replay|arena` · `free|purge|bank` · `forge|machine|gpu|model` · `answer|needs` · `trophy|verdict` · `guild|panel|template` · `workshop|canvas|advisor` · `messenger|api|queue|batch` · `gate|settings|sign` · `keep|oracle|status|orb`. Anything else = a new question → opens the current guild with the question prefilled.

### Motion tokens (HUD)
120/200/320ms, `cubic-bezier(.4,0,.2,1)`; bars animate width .35–.6s. No bounce on HUD.

### Sound (WebAudio, synthesized — replace with real audio later if desired)
Starts on first pointer gesture (browser policy). Master 0.55; music bus 0.32 with 2.6s convolution reverb. Music: 8-chord D-minor progression (Dm Bb F C Dm Gm A A), 6.4s/bar, detuned saw pads through lowpass, sub drone, timpani on chord change, harp arpeggio. Battle: drum pattern every 1.33s while a quest is live. Ambience: wind (bandpassed noise + LFO), birds by day, crickets by night. SFX: clash, block, whoosh, cast, knock, horn, fanfare, alert, blip, tick, chime, pop. Sound toggle persisted.

## State Management
- **Data** (fetched once, then refresh/stream in production): `/system/health`, `/system/monitor`, `/providers`, `/workflows` (+ `/workflows/:id` details), `/templates`, `/orchestrator/requests`, `/orchestrator/batches`, `/tailscale/nodes`, `/fleet/load`, `/published-apis`, `/services/overview`, `/auth/status`. Derived: `done` (debates with consensusReport), `halls` (top 4 templates by trophies), `machines` (first 3).
- **UI state**: `view` (tower|realm), `sound`, `legend` (persisted in localStorage `nx-citadel-v2` / `nx-citadel-pixel`), `hover`, `panel {kind,key,ref}`, `confirm`, `narr[]` (last 2), `cmd`, `qText`, `ansText`, `dryRun`, `quest` (HUD view-model), `needs`, `verdict`, `rating{}`, `roster[]`, `tier`.
- **Sim state (outside React)**: heroes (pos, facing, path, anim, lock, hp, down/riseAt), quest director `{phase: depart|ready|turn|roundPause|needs|verdict|return, ri, ti, cur, plan, discord, paused, speed}`, particles, projectiles, timers, camera goal/current, hit-stop/slow-mo/shake. Keep this in refs / a store; push only HUD-relevant changes to React.
- Live mode: replace replay with `nx.stream(id)` events mapped onto the same turn pipeline.

## Design Tokens
From MANIFOLD DS (`_ds/.../tokens/colors.css` etc.) — use the variables, not hex:
- Surfaces `--bg #08080f`, `--s1 #0f0f1a`, `--s2 #161624`, `--s3 #1e1e30`; borders `--b1/--b2/--b3`; text `--tx/--tx2/--tx3`.
- Accents `--go #d4a843` (gold), `--ot` purple, `--gn #4ade80`, `--am #fbbf24`, `--fail #f87171`, `--cy #06b6d4`, `--opr-blue #60a5fa`; tints via `rgba(var(--rgb-*), α)`.
- Effects `--shadow-panel`, `--shadow-gold`; radii 4/6/8/12/14/999.
- Type: **JetBrains Mono** for chrome labels (9–12px, uppercase, tracking .06–.16em), **Inter** body (12–13px), **Cinzel** (fantasy display: 11–44px, 600–700) for names/titles — the "hybrid" layer. Pixel world text: **Silkscreen** 8/16px.
- Guild banner colors: blue `--opr-blue`, red `--fail`, green `--gn`, yellow `--go` (3D buildings use KayKit blue/red/green/yellow variants).
- World-only (scene, not UI) colors live in the prototypes (`SKY`, `SKY2`, pixel palettes) and may use raw hex.

## Assets
- **3D (CC0, Kay Lousberg / KayKit)** — loaded at runtime from jsDelivr; vendor them into the repo for production:
  - Characters: `KayKit-Character-Pack-Adventures-1.0` (Knight, Barbarian, Mage, Rogue, Rogue_Hooded .glb — 76 clips each) and `KayKit-Character-Pack-Skeletons-1.0` (Skeleton_Warrior/Mage/Rogue/Minion .glb — 95 clips). Accessory meshes are toggled per class (`keep` regex in `CLS`); cape/hat materials tinted by `agent.avatarColor`.
  - World: `KayKit-Medieval-Hexagon-Pack-1.0` (tiles, buildings, nature, props, clouds); `KayKit-Dungeon-Remastered-1.0` (`chest_gold.glb` trophies).
  - Clips used: Idle, 2H_Melee_Idle, Walking_A, Running_A, 1H/2H/Dualwield/Unarmed attacks, Spellcast_Shoot/Long, 1H_Ranged_Shoot, Block, Block_Hit, Block_Attack, Hit_A/B, Death_A/B, Lie_StandUp, Cheer, Interact, Use_Item, PickUp.
- **Pixel**: `pixel-sprites.js` generates placeholder sheets. **Real sheets go at `sprites/<class>.png`** — 96×96 frames, 6 columns × 9 rows, rows: idle(4), walk(6), run(6), attack(6), hit(2), block(2), down(4), rise(4), cheer(4); facing right; feet at y=88. Classes: knight, barbarian, mage, rogue, ranger, skwarrior, skmage, skrogue, skminion.
- Fonts: Inter, JetBrains Mono (DS), Cinzel, Silkscreen (Google Fonts).
- No other imagery; orb/particles/lighting are procedural.

## Files (in `prototypes/`)
- `Citadel v2.dc.html` — 3D version (template = HUD markup with inline styles; script = engine, director, audio, panels).
- `Citadel Pixel.dc.html` — pixel version (same HUD; canvas engine).
- `pixel-sprites.js` — procedural 96×96 hero sheet generator + `loadSheet()` for real art.
- `pixel-world.js` — pixel world constants (floors, stairs, furnaces, banners) and static painter.
- `nexus-map.js` — old feature → world location map (drives "WAS IN THE OLD UI" + tooltips).
- `Mapping Board.dc.html` — the full mapping across all four planned worlds (Tower, Realm Map, Ship Slice, Iso Deck).
- `web/prototypes/_shared/nx.js`, `.../sample/fixtures.js` — data layer + sample data.
- `_ds/` — MANIFOLD tokens + component bundle; `support.js` — prototype runtime only (not needed in the app).

## Suggested implementation order
1. Data hooks over `/api/v1` + the director as a pure TS module (plan → turns → impacts), unit-testable.
2. HUD components with DS tokens (spine, roster, quest card, dock, side panel kinds, confirm, tooltip).
3. 3D scene: terrain instancing → buildings/picks → heroes (useGLTF + clone + mixer) → camera rig → lighting by time → particles → auto quality.
4. Pixel renderer as an alternative `<CitadelPixel />` behind the same props, swappable via the view switch.
5. Live streaming, real audio assets, real sprite sheets.

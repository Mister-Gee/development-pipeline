# Design: games and 3D scenes

How to specify a game or a 3D scene so it does not come out as flat boxes under default
lighting, or coloured rectangles that slide linearly. `ui-designer` reads this when the
platform is `game`. A project's existing art direction, engine version and render setup
outrank everything here.

## Decide first

- **An art direction in one line**, with one reference the user would recognise, and the
  target: desktop browser, mobile browser, or both. Mobile halves what you can afford.
- **Name the engine and its version** as the project's dependency file states it, in the
  Platform line. Engines here change fast and what a writer remembers is often out of date
  (see **Version traps**). For a new project, name the engine only and write "version:
  as installed"; you cannot look up the current release, so don't guess one. Either way,
  add a Design Check that new code uses the names of the installed version.
- **Where the assets come from.** Use what the repo has. If it has none, design for
  generated assets (see **Assets**), or ask: never assume a download.
- **A frame budget**: 60 frames a second on the target device, and the numbers under
  **Budgets** that keep it.

## How to write it in DESIGN.md

- Each scene, level view, HUD and menu is an `S-` entry, like a screen. A scene's Layout
  says what is in it, the camera, and the light; its States cover loading, paused, won,
  lost and, where it applies, a lost graphics context.
- Add a `## Rendering` table (3D) or a `## Look` table (2D): one row per setting or
  technique, with its value and its cost. Each row names the scene it belongs to, or `all`.
- Add a `## Feel` table (2D and 3D games; not a 3D scene on a website): one row per player action or event, with the feedback it gets.
- Write a Design Check for every row, worded so a reviewer can confirm it from code
  ("Tone mapping is set in exactly one place", "A hit freezes the action for 60ms").
- A reviewer cannot see the scene. Say in Out of Scope that the look itself needs a person
  or a screenshot to confirm, and keep checks to what code can show.

## 3D scenes

### Baseline — specify all of these for every scene (cheap)

| Setting | What to specify |
|---------|-----------------|
| Colour | output in sRGB; colour textures tagged sRGB, data textures (normal, roughness, ambient occlusion) left linear |
| Tone mapping | one filmic tone-mapping step (ACES, or a neutral curve when colours are saturated), applied once, with a stated exposure |
| Environment light | an environment map, so physically based materials have something to reflect; a generated room environment needs no download |
| Key light | one directional light that casts shadows, plus a low fill from the sky |
| Shadows | filtered soft shadows, shadow camera fitted tightly to the play area, bias tuned; map 1024–2048 on desktop, 512–1024 on mobile |
| Materials | physically based materials with roughness that varies across a surface; no pure white, pure black or fully saturated base colours |
| Contact shading | ambient occlusion, baked into textures or screen-space at half resolution |
| Atmosphere | distance fog in the colour of the background or sky |
| Glow | bloom with a high threshold (0.8–1.0), so only emissive things glow; emissive strength above 1 |
| Edges | antialiasing: multisample without post-processing, a post antialiasing pass last when there is post-processing |
| Resolution | device pixel ratio capped at 2 (1.5 on mobile) |
| Repetition | many copies of one object are instanced, each with seeded variation in scale, rotation and tint |

### Opt-in — one row each in Rendering, with the reason; none by default

| Technique | What it adds | Cost | Cheaper stand-in |
|-----------|--------------|------|------------------|
| Normal and roughness maps | fine surface detail and varied shine | low | — (use them) |
| Procedural noise | breaks up flat colour, drives variation | low when baked to a texture | — |
| Fresnel rim light | a lit edge on silhouettes | low | — ; use on a few hero objects, not everything |
| Colour grading | one mood across the image, after tone mapping | low | — |
| Planar reflection | mirror floors, still water | high: the scene is drawn twice | blurred low-resolution reflection, or an environment map |
| Subsurface scattering | light through skin, leaves, wax | high with real transmission | a back-light term in the material |
| Water caustics | moving light on a sea bed | high when computed | a scrolling caustic texture multiplied into the surface |
| God rays | shafts of light | medium to high; avoid on mobile | additive transparent cones |
| Volumetric fog | fog with depth and light in it | high when ray-marched | height fog in the material |
| Depth of field, screen-space reflection | camera and surface realism | high | leave out |

Post-processing effects are merged into as few passes as the engine allows. Grading comes
after tone mapping. An effect that cannot be seen when toggled is removed.

### Budgets

- Draw calls: under about 100 on mobile; hundreds, not thousands, on desktop.
- Under about 100,000 vertices on screen on mobile.
- At most three dynamic lights; one of them casts shadows. A point light's shadow costs six
  renders.
- Textures at most 2048px, compressed where the stack supports it.

## 2D games

### Look

- **One palette of 16–32 colours**, named in Tokens, and nothing outside it. Never the
  default named colours.
- **One pixel size.** Every sprite is drawn at the same texel density and scaled by whole
  numbers only; nearest-neighbour filtering and pixel rounding are switched on in the
  engine's configuration (name the setting). Smooth vector art is the alternative: choose
  one and say which.
- Shapes are shaded, not flat: a highlight band, a shadow band, and a consistent outline
  weight. A soft shadow under anything that stands on the ground.
- Depth from at least three parallax layers where the camera scrolls.
- Light: additive glow sprites are cheap; engine lighting on normal-mapped sprites costs
  more, and lit and unlit objects should be grouped. Bloom, vignette and screen-curvature
  filters are opt-in: they blur text and cost frames on mobile.
- Text in a bitmap or pixel font at whole-number sizes, not the default sans.

### Feel — a row for every action and event

| Feedback | What to specify |
|----------|-----------------|
| Movement | acceleration and deceleration curves, never constant-speed starts and stops; all tweens eased, none linear |
| Squash and stretch | on jump, land and impact: roughly 10–30%, keeping the volume |
| Impact | a flash on the thing hit for a frame or two, particles at the contact point, knock-back |
| Hit-stop | the action freezes for a few frames (30–100ms) on a heavy hit; inputs and timers must survive it |
| Screen shake | a "trauma" value from 0 to 1, raised by each impact and decaying about 0.8 a second; shake is trauma squared, applied as a small offset and a very small rotation from smooth noise; sized to the view (a few pixels at 320×180) |
| Camera | follows with smoothing and a little look-ahead in the direction of travel |
| Forgiveness | a jump still works about 100ms after leaving a ledge, and one pressed about 100ms early fires on landing; hold-to-jump-higher |
| Sound | a sound for every action and impact, with slight random pitch; audio starts only after the player's first input |
| Permanence | debris, marks and bodies stay for a while |

The numbers above are starting points from practice, not rules: state the ones you choose.

### Performance

- Sprites come from texture atlases so they draw in batches; mixing blend modes, filters
  and lit with unlit objects breaks batches.
- Simulation runs on a fixed timestep, with long frames clamped, so speed does not depend
  on frame rate.
- Filters and masks are expensive: apply them to a layer, not to each sprite.

## Every game

- Title, pause and game-over (or win) screens, each an `S-` entry with its copy.
- Settings: separate volume for music and effects, and a switch that turns off screen
  shake and flashes. That switch defaults to on when the system asks for reduced motion.
- Nothing essential shown by colour alone; text and HUD at high contrast over the scene;
  no rapid flashing.
- Controls are shown on screen at the start, and work with keyboard and with touch when
  mobile is a target.

## Assets

- No downloads by default. Draw shapes and shade them in code, then turn them into
  textures; generate surface textures from layered noise on a canvas and derive the normal
  map from the height; use a generated room environment for reflections; generate sound
  effects in code.
- If the design needs real assets, name the source and its licence and ask before adding
  it. Sources reported as public-domain (CC0): Poly Haven (environment maps, textures,
  models), ambientCG, Kenney, Quaternius. Check the licence on each pack's own page; some
  model sites require credit.

## Version traps

Names change between major versions, and writers often reach for the old ones. Add a check that new code uses the installed version's names. Known
at the time of writing — confirm against the project's installed version:

- **three.js (around r182–r188):** the soft shadow-map type, the screen-space ambient
  occlusion passes, the second water and refractor add-ons and the old clock were
  deprecated or removed; the newer renderer uses a node-based pipeline in place of the
  classic effect composer and shader patching. State which renderer the project uses.
- **Phaser 3 → 4:** effects moved from `preFX`/`postFX` to filters that must be enabled;
  the fill-tint call used for hit flashes changed; lighting is switched on per object;
  bitmap masks, generated-texture helpers and some geometry types were removed; pixel
  rounding is no longer on by default.
- **PixiJS 7 → 8:** the application is initialised asynchronously; graphics are drawn then
  filled; assets are loaded before textures are made; scale-mode constants became strings;
  particles have their own container and type.
- **Kaboom → KAPLAY:** the package was renamed; the next major removes several helpers.

When the project uses another engine (Babylon.js, PlayCanvas, Godot, Unity), specify the
same baseline in that engine's terms: its environment and tone-mapping settings, its
standard physically based material, its shadow and ambient-occlusion options, its glow or
bloom, and its instancing.

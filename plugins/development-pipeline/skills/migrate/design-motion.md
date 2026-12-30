# Design: motion and micro-interactions

How to specify motion so it gets built well, and a catalogue of named patterns. `ui-designer`
reads this with the checklist. An existing product's motion conventions outrank it.

## Rules

**When not to animate** (decide this first)
- No motion without a purpose you can state: it shows where something came from or went,
  confirms an action, or keeps the user's place.
- Nothing on actions started by a keyboard shortcut, and nothing on things used many times
  a day (a command menu, row hover in a dense table, tab switching in a tool).
- Product screens get functional motion only. Decorative patterns belong to marketing
  surfaces, where they are seen rarely.
- **At most three named patterns on one screen, and one attention-seeking one.** A screen
  where everything moves is as generic as one where nothing does.
- **State feedback is not counted as an animation** and needs no row in the Motion table:
  a colour, border, background or opacity change of 200ms or less on hover, focus, press
  or disabled, and loading indicators (a spinner, a skeleton, a progress bar).
- If the surface a pattern needs is not in the design (no avatars, no carousel, no theme
  switch), don't add the surface to use the pattern.

**Timing and easing**
- Feedback on a control: 150–250ms, and never over 300ms for anything the user waits on.
  Things that travel or are drawn (a sheet, a toast, a drawn tick): up to 450ms. A change
  of the whole view (a page, a theme): up to 600ms. Marketing moments may run longer.
- Entering and leaving use an ease-out curve, such as `cubic-bezier(0.22, 1, 0.36, 1)`.
  Never ease-in for something the user is waiting on. Never linear, except for a
  continuous spinner or a text-decode.
- Things the user drags or flicks use a spring, so they can be interrupted mid-move.
- Feedback starts within 100ms of the input.
- Stagger: 20ms per letter, 60–100ms per line or item, and no more than about six items.

**What to animate**
- Only position, scale, rotation and opacity (`transform`, `opacity`). The one accepted
  exception is collapsing a row's height when it is removed.
- Never "all properties". Name the properties.
- Press feedback: scale to 0.97. Things never grow from nothing: enter from about 0.95
  scale with opacity, not from 0.
- A popover, menu or tooltip grows from the control that opened it.
- Hover effects only where a pointer can hover; touch gets a press state.
- Any motion must be interruptible: a new input reverses or replaces it at once.

**Accessibility**
- Every animation has a reduced-motion alternative, stated in the design: usually a short
  opacity change or no motion. No library does this for you.
- Every drag or swipe has a button or keyboard way to do the same thing.
- Anything that loops for more than five seconds can be paused.
- Text that animates (decode, odometer, roll) exposes its final value to assistive
  technology at once.

## How to write it in DESIGN.md

Give each screen that has motion a row per pattern in a `## Motion` table:

| Screen | Pattern | Where | Trigger | Duration and easing | Reduced motion |
|--------|---------|-------|---------|---------------------|----------------|
| S-02 | Delete collapse | invoice row | delete confirmed | 250ms ease-out | row removed at once |

Use the names below so the planner and writers read the same thing, and add a Design Check
for each row ("Deleting a row fades it and closes the gap in 250ms; with reduced motion the
row disappears at once").

## Catalogue

"Product" patterns are safe in working screens. "Marketing" patterns are for landing pages
and other rarely seen surfaces. "Pointer only" patterns need a touch alternative or are
left out on touch.

### Product

| Pattern | What the user sees | Trigger | How it is built | Timing |
|---------|--------------------|---------|-----------------|--------|
| Selection hop | One highlight pill slides between tabs, chips or segments | select | shared-layout (first/last position) animation of a single element | spring or 250ms |
| To sent | A button's label changes in place to a tick or "Sent", width fixed | action succeeds | cross-fade of label and icon with a small scale; button width fixed | 150–250ms |
| Plus to cross | A plus icon turns 45° to become a close icon | toggle | rotation | 200ms |
| Checkmark draw | A ring fills, then the tick is drawn | task completes | stroke drawn along a vector path | 300–450ms |
| Delete collapse | A row fades, then the gap closes | delete confirmed | opacity, then row height to zero | 250–300ms |
| Toast stack | New notices stack; older ones shrink behind; at most three; hover spreads them | event | per-index offset and scale | about 400ms |
| Number odometer | Digits roll to a new value | value changes | stacked digit columns moved vertically; fixed-width numerals | spring |
| Swipe action | A row slides to reveal an action about 88px wide | drag | drag on one axis with a snap point; the action is a real button | spring |
| Drag lift | A dragged item rises with a shadow and slight tilt; the list parts | drag | scale and shadow on the item, position animation on its siblings | spring |
| Carousel depth | Side slides are smaller and dimmer than the centre one | drag or arrows | scale and opacity by distance from centre | spring |
| Avatar fan out | Stacked avatars spread and show names | hover, focus or tap | per-item horizontal offset with a small stagger | spring |
| Dark mode wipe | The new theme is revealed by an expanding circle or a wipe | theme switch | a view transition clipped by a growing shape | 400–600ms; costly, cut it first if it stutters |

### Marketing

| Pattern | What the user sees | Trigger | How it is built | Timing |
|---------|--------------------|---------|-----------------|--------|
| Arrow relay (pointer only) | A link's arrow leaves on one side and a copy enters from the other | hover | two arrows in a clipped box, moved horizontally | 250–400ms ease-out |
| Letter roll (pointer only) | A label slides up and a copy rolls in from below | hover | duplicated text moved vertically, 20ms per letter | about 500ms |
| Square fill (pointer only) | A button's background fills from an edge or a small square | hover | a scaled or clipped layer behind the label | 300–600ms |
| Tracing line | A line travels round a card's border | hover or in view | stroke drawn along the border path | 600ms–1s |
| Lift and tilt (pointer only) | A card rises and tilts toward the pointer | pointer move | perspective and rotation from pointer position, spring back | spring |
| Brackets (pointer only) | Corner brackets close in on an image | hover | four corner marks moved inward | 200–300ms |
| Pen underline | A hand-drawn underline draws itself | in view or hover | stroke drawn along a vector path | 450–800ms |
| Cursor ring (pointer only) | A ring follows the pointer with a slight lag | pointer move | position with a spring; real pointers only | spring |
| Text decode | Random characters settle into the text left to right | on first view | characters swapped per frame; real text exposed to assistive technology | 550–900ms |

## Libraries

Most patterns above need no library: transitions, the platform's view-transition and
layout-animation features are enough. **Use a library only when it is already a dependency
of the project, or it is named on the `LIBRARIES:` line of your dispatch** (the user's
pre-approved list). Anything else is a question for the user.

| Name on the `LIBRARIES:` line | What it gives | Works with |
|-------------------------------|---------------|------------|
| `motion` | springs, layout and exit animation, gestures | React, Vue, plain JS |
| `animejs` | timelines, path drawing, text splitting, scroll | any web stack |
| `motion-primitives` | copy-in components: text roll, text scramble, border trail, tilt, cursor, animated background | React + Tailwind + `motion` |
| `kokonut-ui` | copy-in components from a shadcn registry (free tier only) | React + Tailwind v4 + shadcn |
| `watermelon-ui` | copy-in components and blocks via the shadcn CLI | React + Tailwind |
| `bklit-ui` | animated charts only | React + Tailwind v4 |
| `number-flow` | number odometer | React, Vue, Svelte |
| `sonner` | toast stack | React |

A component taken from one of these is restyled to this design's tokens. An effect that
people recognise from the library's home page (a shimmer button, a beam, an aurora
background) is a tell: don't specify it.

Other platforms use what they ship with: React Native — Reanimated and Gesture Handler;
SwiftUI — springs, matched geometry, numeric text transitions, swipe actions; Compose —
animated visibility, animated content, swipe-to-dismiss; Flutter — implicit animations,
`Hero`, `Dismissible`; desktop web shells — the web tools above.

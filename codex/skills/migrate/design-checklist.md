# Design checklist

The floor every design in this pipeline must meet, on any platform. `ui-designer` reads it
before designing; installed design skills add taste and depth on top of it.

## Every platform

**Hierarchy**
- One primary action per screen, visually the strongest thing on it. Secondary actions are
  quieter; destructive actions are separated from the primary one and confirmed.
- The most important content sits where reading starts. Group related things; separate
  unrelated things with space before lines or boxes.

**Type**
- One type family, or two when the second is a display face with a stated job. A scale of at most six sizes; never
  a size that isn't on the scale.
- Body text at least 16px on web, 17pt on iOS, 16sp on Android, 13–14px on dense desktop
  tools. Line length around 45–75 characters for reading text.

**Space**
- One spacing scale (for example 4, 8, 12, 16, 24, 32, 48). Every gap and padding is a step
  on it. Spacing inside a group is smaller than spacing between groups.

**Colour**
- Colours have roles (surface, text, muted text, border, primary, danger, success, warning),
  and the design names the role, not the hex value.
- Text contrast at least 4.5:1; large text and the shapes of controls at least 3:1.
- Nothing is conveyed by colour alone: pair it with an icon, a label or a shape.
- If the product has a dark theme, every new colour has a dark value.

**States** — design all that apply to each screen and each control
- Screen: default, loading, empty, error, success, offline, permission denied, partial data.
- Control: default, hover (pointer devices), focus, pressed, disabled, loading, invalid.
- Loading under about a second shows nothing new; longer shows a skeleton or spinner in
  place; long work shows progress and can be cancelled.
- Empty states say what belongs here and offer the action that fills it.
- Errors say what happened in plain words, where, and how to recover. They never blame the
  user and never show a raw code alone.

**Forms**
- A visible label for every field (a placeholder is not a label). Mark the optional fields,
  not the required ones, when most are required.
- Validate when the user leaves a field or submits, not on every keystroke. Put the message
  beside the field. Keep what the user typed after an error.
- The submit control says what it does ("Create invoice"), not "Submit".

**Copy**
- Sentence case. Verbs on buttons. The same word for the same thing everywhere.
- Numbers, dates and currency in the user's locale. Truncate with an ellipsis and offer the
  full value.

**Motion**
- Motion explains a change; it is never decoration that delays the user. 150–250ms for small
  transitions, up to about 450ms for large ones.
- A reduced-motion alternative for every animation.

**Accessibility**
- Every control has a name; icon-only controls have a label for assistive technology.
- Everything works without a pointer; focus is always visible and moves in reading order.
- State changes that matter (errors, results loading, toasts) are announced.
- Text can grow to 200% without content being cut off.

## Web

- Design from the narrowest supported width up. Say what changes at each breakpoint: what
  stacks, what collapses, what hides.
- Targets at least 24×24 CSS px, 44×44 for primary touch actions.
- Links look like links; buttons look like buttons. Never remove the focus outline without
  replacing it.
- Use the platform's elements (a real button, select, dialog) before custom widgets.
- No layout shift when content loads: reserve the space.

## Mobile

- Touch targets at least 44×44 pt on iOS and 48×48 dp on Android, with space between them.
- Primary actions within thumb reach; destructive actions out of the easy zone.
- Respect safe areas, the notch, the home indicator and the keyboard: say what moves when
  the keyboard opens.
- Use the platform's navigation: tab bar and back-swipe on iOS, bottom navigation and the
  system back action on Android. Don't port one platform's pattern to the other.
- Support the system text size setting and both orientations, or state that one is locked.
- Say what works offline and what the user sees when the network drops.

## Desktop

- Windows resize: give the minimum size and say what each region does as the window grows.
- Every frequent action has a keyboard shortcut that follows the operating system's
  conventions (Ctrl on Windows and Linux, Cmd on macOS). Menus list them.
- Hover, right-click context menus, drag and drop, and multi-select where users expect them.
- Dense is acceptable; cramped is not. Keep targets at least 24×24 px.
- Follow the host system for window controls, dialogs, file pickers and light or dark theme.

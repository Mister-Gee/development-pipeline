# Design: avoiding the generic look

Interfaces written by coding agents drift to one recognisable look. This file lists what
gives it away and what to do in its place. `ui-designer` reads it with the checklist.

**Where it applies.** New products, new marketing or landing surfaces, and anything the
design step is free to style. **An existing design system outranks every rule here:** if the
product already uses Inter, a purple brand colour or card grids, that is the product, not a
finding. Never restyle existing screens to satisfy this file.

**How to use it.** Decide first, in the Direction section, what this product should feel
like and name one existing product or one real reference it sits near. Then for every rule
below that applies to the screens you design, write a Design Check (`D-0N (all)`), worded
so a reviewer can answer yes or no from the code. Rules you don't turn into checks are not
checked.

---

## Decide before you style

- **Pick the palette, the type and the assets before the layout.** A neutral ramp with a
  slight tint, text in three roles (strong, body, muted), and one accent. State each as a
  token.
- **One memorable element per surface**, chosen on purpose (a type treatment, a real
  photograph, a diagram of the product, one motion moment). Everything else is quiet.
- **Structure follows the content**, not a template. Write what the page has to say, in
  order, then give each part the layout it needs. A hero, three features, testimonials and
  a call to action is a template; use only the parts this product has content for.

## The tells, and what to do instead

**Type**
- A default sans (Inter, Roboto, Arial, Open Sans, Poppins, Lato, a system stack) chosen
  for headings without a reason. → Use the body face at a deliberate weight and size, or
  add one display face that suits the product and say why in the Direction. Never more
  than two families.
- Small tracked ALL-CAPS labels above headings. → Drop the label, or write it in sentence
  case at body size.
- One word of a headline in italics, another colour or a gradient. → One plain headline.
- Gradient-filled text. → Solid text in a text token.
- Weights above 600, and more than three weights in use. → 400 and 500, 600 for headings.

**Colour**
- A purple-to-blue or indigo gradient, or any gradient used as a brand. → One accent
  colour, used for the primary action and for selection.
- Coloured glows, blurred blobs and orbs behind content, neon borders. → A flat surface;
  borders in the text colour at low opacity.
- Glass panels (blurred translucent cards) as the default surface. → Solid surfaces;
  translucency only for something that floats over moving content.
- Cream background, serif headings and a terracotta accent, chosen by default. → It is the
  second generic look. Use it only when the Direction argues for it.
- Grey text on a coloured background. → A text token checked at 4.5:1 on that colour.

**Layout**
- Three (or four) identical cards, each an icon above a heading above two lines. → A list,
  a comparison, a real screenshot with callouts, or prose — whatever the content is.
- A card inside a card. → One level of container; group with space and a hairline.
- Everything centred. → Left-align headings longer than a few words and all reading text.
- `01 / 02 / 03` numbers on things that are not steps. → No numbers.
- Badges, pills and status dots that carry no information. → Remove them.
- A coloured stripe down one side of a card. → Remove it.
- Every corner the same large radius. → One radius scale; an inner radius is the outer
  radius minus the padding between them.
- Spacing that is not on the scale (`13px`, `mt-[22px]`). → A step on the scale.

**Imagery and icons**
- Emoji used as icons. → One icon set, one size, one stroke weight.
- An icon in a tinted rounded square above every heading. → No icon, or one that carries
  meaning the heading doesn't.
- A drawn browser or phone frame around a mock-up, empty gradient boxes where images go,
  generated illustration. → A real screenshot of the product, a photograph the user
  supplies, or nothing. If an image is needed and none exists, ask; never invent one.

**Copy**
- Hype words: seamless, effortless, unlock, unleash, supercharge, elevate, revolutionise,
  cutting-edge, next-generation, blazing fast. → Say what the product does, in plain words.
- Invented proof: user counts, ratings, testimonials, customer logos, awards. → **Never
  invent any of these.** Use only what the spec or the user supplies; otherwise leave the
  section out.
- Exclamation marks, and an arrow glued to every link. → Neither.
- Headlines that could sit on any product's page. → Name the thing and who it is for.
- Buttons that say "Get started", "Learn more", "Submit". → The action: "Create invoice".

**Components and behaviour**
- A lift, scale or glow on every card on hover. → Hover feedback only on things that can
  be clicked, and small (a border or background step).
- Everything fading up as it scrolls into view. → No scroll animation, or one moment.
- `transition: all`, bouncing or pulsing loops. → See `design-motion.md`.
- A focus outline removed and not replaced. → A visible focus style on every control.

**Trust and footers**
- A contact or sign-up form that shows "Sent" with nothing behind it. → A form only when
  the spec says where submissions go. Otherwise an email link the user's mail app opens.
- A newsletter box as the last section by habit. → Only when sign-ups are the page's job.
- Links to pages that don't exist (Privacy, Terms, Careers). → Link only what exists. When
  the product collects personal data and has no privacy page, raise it as a question.
- A stock "© year Company. All rights reserved." → The real legal name, or nothing.

## Don't swap one template for another

Removing the tells and adding grain, a bento grid or a brutalist border is the same mistake.
When a rule here removes something, the default replacement is nothing: more space, clearer
type, real content.

## Standing checks for a new product or marketing surface

Add these to Design Checks, reworded for the design at hand:

- No invented metrics, testimonials, ratings or customer logos anywhere.
- Every form submits to something named in the spec; otherwise it is an email link.
- Every colour and font in new UI comes from a token in this design.
- The headline, one sentence of support and the primary action are visible without
  scrolling at the smallest and the largest supported width.
- One primary action per screen and at most one secondary beside it.
- No emoji as icons; all icons from the one set named in Components.

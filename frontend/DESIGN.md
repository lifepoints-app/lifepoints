# LifePoints Design System

This file describes the design of the LifePoints app as it is built. **The code is the source of truth**: values live in the token files below, and if this file and the code disagree, the code wins and this file must be fixed. `src/constants/designDocCoverage.test.js` fails when a token is missing here or its value in a table differs from the code (function values such as `Curve` and `glow(color)` are checked by name only).

## 1. Principles

- **Dark only.** There is one theme: deep navy surfaces with a vertical gradient, thin light borders and a little glass. There is no light mode.
- **One accent.** Mint (`accent`) is the fixed brand color for CTAs, active states, progress and links. There is no second accent color.
- **Rounded and soft.** Buttons, badges, chips and avatars are pills or circles; cards, inputs, sheets and modals use a 20 px radius.
- **Tokens, not values.** Components read colors through `useAppTheme()` (`src/hooks/useAppTheme.js`), and every other design value through the constants below. `useAppTheme()` returns `Colors` today; it stays the single entry point so that color themes (planned for V1.1) can hook in there.

### Product rules

1. The app must never look like a survey or market-research app.
2. Monetization and ads must never be aggressive, flashing or intrusive.

## 2. Token files

| File | Exports | Content |
|---|---|---|
| `src/constants/Colors.js` | `Colors` | All colors, by role |
| `src/constants/Typography.js` | `Typography`, `FontFamily` | Type scale and Inter weights |
| `src/constants/Spacing.js` | `Spacing` | Spacing scale |
| `src/constants/Radius.js` | `Radius` | Corner radii |
| `src/constants/Shadows.js` | `Shadows` | Shadows as `boxShadow` strings |
| `src/constants/Motion.js` | `Duration`, `Curve`, `Spring`, `Press` | Animation durations, easing, springs, press feedback |

Helpers: `addOpacity`, `getContrastRatio`, `ensureContrast` in `src/utils/colorHelpers.js`.

## 3. Color

### 3.1 Roles

| Token | Value | Role |
|---|---|---|
| `background` | `rgb(15, 23, 41)` | Screen background (top of the gradient), toolbar, modals, sheets, popup menu |
| `backgroundBottom` | `rgb(18, 18, 18)` | Bottom of the screen gradient (`ScreenWrapper`) |
| `surface` | `rgb(26, 34, 53)` | Cards (at 60 % opacity), avatar background |
| `surfaceRaised` | `rgb(36, 53, 82)` | Card border (70 %), raised surfaces, progress tracks |
| `glass` | `rgba(255, 255, 255, 0.05)` | Secondary button, inputs, glass surfaces, highlight press state |
| `text` | `rgb(248, 250, 252)` | Default text and icons, text on photos and scrims |
| `textMuted` | `rgba(248, 250, 252, 0.5)` | Captions, placeholders, disabled text, ghost button |
| `textOnAccent` | `rgb(15, 23, 41)` | Text and icons on accent surfaces |
| `accent` | `rgb(47, 196, 146)` | The only accent: CTAs, active tabs, focus and selected borders, progress, links |
| `success` | `rgb(0, 240, 160)` | Success states (password rules, success screens, support status dot). Its own role, not an alias of `accent` |
| `error` | `rgb(255, 90, 90)` | Errors, validation, destructive actions, unread dot |
| `gold` | `#FFD700` | Levels and rewards |
| `border` | `rgba(255, 255, 255, 0.08)` | Dividers, outline badges, disabled button fill |
| `borderStrong` | `rgba(255, 255, 255, 0.1)` | Input border |
| `shadow` | `rgb(0, 0, 0)` | Base color for all shadows (opacity via `addOpacity`) |
| `scrim` | `rgba(0, 0, 0, 0.5)` | Behind modals |
| `scrimSheet` | `rgba(0, 0, 0, 0.3)` | Behind bottom sheets |
| `scrimStrong` | `rgba(0, 0, 0, 0.8)` | Behind the level-up modal |
| `overlay` | `rgba(0, 0, 0, 0.4)` | Background of controls on photos (`AppIconButton`) |

Derived tints use `addOpacity(token, alpha)`, for example the selected card (`accent` 10 %), the focused input (`accent` 5 %) or the input error state (`error` 5 %).

### 3.2 Rules

- No color literals outside `Colors.js` (`noHardcodedColors.test.js`).
- Data palettes are not theme colors and are exempt: level tiers (`src/constants/Progression.js`).
- Text on an accent surface is always `textOnAccent`, never white (white on mint is 2.1:1).
- Contrast (WCAG AA, 4.5:1) is tested in `Colors.test.js`: `text`, `textMuted`, `accent`, `success`, `error` and `gold` on both `background` and `surface`, plus `textOnAccent` on `accent`. A new text color role needs a contrast test.

## 4. Typography

Font: **Inter** only, loaded in `src/app/_layout.jsx` in three weights (`FontFamily`):

| Key | Font |
|---|---|
| `regular` | `Inter-Regular` |
| `semiBold` | `Inter-SemiBold` |
| `bold` | `Inter-Bold` |

Scale (`Typography`), used through `<AppText type="…">`:

| Type | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | 40 / 48 | Bold | Level-up number, large avatar initials |
| `h1` | 32 / 40 | Bold | Screen titles, countdowns |
| `h2` | 22 / 28 | Bold | Section and card headlines |
| `title` | 18 / 24 | SemiBold | List and card titles |
| `body` | 16 / 22 | Regular | Default text, buttons `md`/`lg` |
| `bodySmall` | 14 / 20 | Regular | Secondary text, menu items |
| `caption` | 13 / 18 | Regular, `textMuted` | Meta info, badges (bold, uppercase, letter spacing 0.5) |
| `small` | 12 / 16 | Regular | Buttons `sm`, chart labels |

Rules:

- Text always goes through `AppText`. `bold` switches to Inter-Bold; the weight otherwise comes from the scale.
- Never set `fontSize`, `lineHeight`, `fontWeight` or `fontFamily` inline (`noInlineTypography.test.js`). `fontWeight` does not work with custom fonts on Android. The only exceptions are emoji sizes used as illustrations.
- An unknown `type` falls back to `body` and warns in dev builds.
- `h1`, `h2` and `title` are announced as headings to screen readers.

## 5. Spacing and layout

`Spacing` is an 8 px grid:

| Token | Value | Use |
|---|---|---|
| `xs` | 4 | Icon next to text |
| `sm` | 8 | Text to text |
| `md` | 16 | Card padding, screen side margins |
| `lg` | 24 | Between sections |
| `xl` | 32 | Large gaps |

- Set section spacing with `gap` on the parent, not with margins inside each section.
- Screens are wrapped in `ScreenWrapper` with a fixed `variant` (`SCREEN_VARIANTS`); no per-screen padding or toolbar flags:

| Variant | Toolbar | Side margin | Top | Bottom |
|---|---|---|---|---|
| `tab` | yes | 16 | below toolbar | above navbar |
| `list` | yes | 0 | safe area | none |
| `stack` | yes | 16 | below toolbar | safe area |
| `plain` | no | 16 | safe area | safe area |
| `immersive` | no | 0 | safe area | safe area |

- Every screen has a vertical gradient from `background` to `backgroundBottom`.
- Tabs with a segment switch use `SegmentedTabScreen`; image-hero detail pages use `DetailScreen` (handles loading and not-found).
- There is no column grid and there are no breakpoints.

## 6. Shape

| Token | Value | Use |
|---|---|---|
| `xs` | 4 | Small clips (number animation) |
| `sm` | 8 | Icon boxes, checkbox, skeleton |
| `md` | 12 | Popup menu |
| `lg` | 20 | Cards, inputs, sheets (top corners), modals |
| `full` | 9999 | Buttons, badges, chips, avatars, navbar, every circle |

Circles and pills always use `Radius.full`, never half the size. No raw radius values (`noRawDesignValues.test.js`).

## 7. Depth

Layers from back to front: screen gradient → card (`surface` 60 %, border `surfaceRaised` 70 %, `Shadows.card`) → glass surfaces (`glass`) → sheet or modal (`background` on a scrim).

| Shadow | Value | Use |
|---|---|---|
| `card` | `-2px 0px 5px` black 20 % | Cards and inputs (side offset is intended) |
| `raised` | `0px 2px 5px` black 30 % | Toolbar, sticky headers, rows above content |
| `floating` | `0px 8px 20px` black 40 % | Navbar, popup menu |
| `sheet` | `0px -6px 10px` black 60 % | Bottom sheet (casts upward) |

- Scrims: `scrim` (modal), `scrimSheet` (bottom sheet), `scrimStrong` (level-up), `overlay` (controls on photos).
- Real blur (`expo-blur`) is used only in the navbar and in `AppInput` with the `blur` prop. Modals, sheets, the popup menu and the toolbar are opaque `background`.

## 8. Components

All primitives live in `src/components/ui/` and are imported via `@/components/ui/...`.

### Pressables

Everything pressable goes through one of four building blocks, so press feedback is the same everywhere (`noRawPressables.test.js`). Only these and `BaseBottomSheet` (its scrim) use `Pressable` directly. Nothing pressable may sit inside something pressable (`noNestedPressables.test.js`): on web it becomes a `<button>` inside a `<button>`.

| Building block | Feedback |
|---|---|
| `AppButton` | Scale to `Press.scaleButton` with `Spring.pressIn`/`pressOut` |
| `BaseCard` (with `onPress`) | `Press.cardOpacity` and scale `Press.scaleCard` |
| `AppIconButton` | Circle on `overlay`; Android ripple, elsewhere `Press.opacity`; disabled `Press.disabledOpacity` |
| `AppPressable` | `feedback="opacity"` (default, `Press.opacity`: rows, links, icons, avatars), `"highlight"` (`glass` background: settings rows), `"none"` (modal backgrounds, surfaces with their own animation) |

### AppButton

Pill (`Radius.full`). Sizes: `sm` (text `small`, padding 6/12, icon-only 32 px with hitSlop 8), `md` (text `body`, padding 10/16, icon-only 42 px), `lg` (text `body`, padding 16/32, icon-only 52 px), `xl` (like `lg`, icon-only 64 px: the next button in "create post"). Props: `title`, `icon`, `iconPosition`, `loading`, `disabled`, `fullWidth`.

| Variant | Look | Use |
|---|---|---|
| `primary` | Accent gradient (100 → 75 %, diagonal), `textOnAccent` | The main CTA of a screen |
| `secondary` | `glass`, `text` | Secondary actions |
| `outline` | 1 px `accent` border, `accent` text | Alternative actions |
| `ghost` | Transparent, `textMuted` | Low-priority actions |
| `link` | Transparent, `accent` text | Inline links (login, reset, section header) |
| `danger` | 1 px `error` border, `text` | Destructive actions (delete account) |

Disabled: `border` fill, `textMuted` text, 70 % opacity. Icon-only buttons need an `accessibilityLabel` (dev warning).

### Other primitives

| Component | Look |
|---|---|
| `BaseCard` | `Radius.lg`, `surface` 60 %, border `surfaceRaised` 70 %, `Shadows.card`, padding `md`; `isSelected` = `accent` border + `accent` 10 % |
| `AppInput` | `Radius.lg`, `glass`, border `borderStrong`, `Shadows.card`; focus = `accent` border + `accent` 5 %; error = `error` border + `error` 5 %; optional `label`, `icon`, `rightIcon`, character counter, `blur` |
| `AppBadge` | Pill, `caption` bold uppercase; variants `glass` (default: `background`, `border`, `accent` text), `primary` (`accent`, `textOnAccent`), `outline` (`border`, `textMuted`) |
| `AppModal` | `background`, `Radius.lg`, 80 % width, on `scrim`, fade (none with Reduce Motion) |
| `BaseBottomSheet` | `background`, top corners `Radius.lg`, max 80 % height, `Shadows.sheet`, drag handle 40×4 in `textMuted`, on `scrimSheet` |
| `AppPopupMenu` | `background`, `border`, `Radius.md`, `Shadows.floating`, items in `bodySmall` |
| `Avatar` | Circle on `surface`, sizes `small` 36, `medium` 40, `big` 120; initials in `accent` |
| `AppSkeleton` | `surfaceRaised` fill pulsing to `Pulse.dimOpacity` (one cycle = `Duration.pulse`, Reanimated), static with Reduce Motion |
| `LpLoadingAnimation` | Start loader (`StartupLoader` in the root layout, only on app start, appears after `Duration.loaderDelay`; once visible it always plays the drawing to the end at normal speed (never accelerated), then fades out; blocks touches meanwhile). Full-screen or section loader: the real LP logo (with shading and depth) is revealed along its ribbon like a streamer (L, then P), then pulses gently (`Duration.pulse`, opacity only, −15 %; no scaling, it makes the masked SVG jitter) until the loading ends; static finished logo with Reduce Motion. Prop `size` (default 96) |

Further primitives: `AppText`, `AppCheckbox`, `AppImage`, `AppLoadingSpinner`, `EmptyView`, `HistoryCard`, `SectionHeader`, `ScreenTitle`, `Separator`, `SelectableOptionCard`, `CategoryButtons`, `LpPoints`, `LpLogo`, `LpLoadingAnimation`, `AnimatedLpReward`, `BackButton`, `CloseButton`, `ConfirmableIcon`.

## 9. Global elements

### Toolbar (`src/components/layout/Toolbar.jsx`)

- Opaque `background` with `Shadows.raised`, fixed at the top above the safe area.
- Left: LP balance (`LpPoints`) on main tabs, otherwise a back button.
- Center: the logo image (`lifepointsLogo.png`, max 110 px wide).
- Right: settings on the profile tab, "create post" (`add`) on the other main tabs, otherwise empty.
- On `/home` it hides while scrolling down.

### Navbar (`Navbar.jsx`, `NavbarItem.jsx`)

- Floating pill, 20 px from the sides, 65 px high, `Radius.full`, `BlurView` (intensity 80) with glass gradients from `addOpacity(text|shadow)`, `Shadows.floating`.
- Four tabs: Home, Tasks, Social, Profile. Icons 26 px; active = filled + `accent`, inactive = outline + `text`.
- Tap: light haptic and a pop to 1.15 (`Duration.fast` twice), skipped with Reduce Motion.
- Unread dot: 8 px in `error` on the profile tab.

## 10. Icons and images

- Icons go through `Icon` (`src/components/icons/Icon.jsx`) and `IconMap` on Remix Icon. `outline` switches between `-line` and `-fill`. Default size 24, color `text`. Unknown names fall back to an Ionicons help icon and warn.
- A pressable `Icon` gets hitSlop 15 and needs an `accessibilityLabel` (dev warning).
- Images go through `AppImage` (expo-image). Without `alt` an image is decorative and hidden from screen readers; content images need `alt`.

## 11. Motion and haptics

`Duration` (ms):

| Token | Value | Use |
|---|---|---|
| `instant` | 100 | Show double-tap heart |
| `fast` | 150 | Navbar pop |
| `short` | 200 | Hide heart |
| `medium` | 250 | Close sheet |
| `normal` | 300 | Fades, flip, password rules |
| `slow` | 350 | LP reward flight |
| `hold` | 400 | Hold time of the double-tap heart |
| `rewardDelay` | 800 | Pause before the LP reward flight |
| `pulse` | 1500 | Skeleton pulse, LP loader pulse |
| `progress` | 1800 | Level bar fill |
| `draw` | 1800 | Loading animation: the LP ribbon is drawn |
| `loaderDelay` | 300 | Start loader: appears only after this delay, so fast starts show no loader |

`Curve`: `standard` (`bezier(0.4, 0, 0.2, 1)`, level bar), `anticipate` (`in(back(1))`, LP reward flight), `standardWorklet` (same curve as `standard` from Reanimated's own `Easing`, for `withTiming`: the loaders). Reanimated animations (`withTiming`) must never get `standard` or `anticipate`, they are not worklets and crash at render (`reanimatedEasing.test.js`).

`Spring`:

| Token | Value | Use |
|---|---|---|
| `pressIn` | speed 500, bounciness 10 | AppButton press |
| `pressOut` | speed 20, bounciness 10 | AppButton release |
| `sheet` | tension 65, friction 11 | Bottom sheet |
| `segment` | speed 12, bounciness 4 | Segment indicator |
| `reward` | friction 4, tension 50 | Stacking the LP reward |
| `pop` | friction 3 | Double-tap heart |

`Press`:

| Token | Value | Use |
|---|---|---|
| `opacity` | 0.7 | `AppPressable`, `AppIconButton` |
| `scaleButton` | 0.95 | `AppButton` |
| `scaleCard` | 0.98 | `BaseCard` |
| `cardOpacity` | 0.8 | `BaseCard` |
| `disabledOpacity` | 0.4 | `AppIconButton` |
| `disabledButtonOpacity` | 0.7 | `AppButton` (on top of muted text and `border` fill) |
| `disabledCardOpacity` | 0.6 | `BaseCard` |

`Pulse`:

| Token | Value | Use |
|---|---|---|
| `dimOpacity` | 0.5 | Lowest opacity of the `AppSkeleton` pulse |

Rules:

- No raw durations, springs or easing curves (`noRawDesignValues.test.js`).
- Every timed animation respects Reduce Motion via `useReducedMotion` (`reducedMotionCoverage.test.js`): skip the animation, jump to the end state, use `animationType="none"` for modals and a static skeleton. Animations driven directly by scroll or touch (`Animated.event`) are exempt.
- Haptics: `triggerHaptic(type)` in `src/utils/haptics.js` with `light`, `medium`, `success`, `error`, `warning`; no-op on web.

## 12. Accessibility (WCAG 2.2 AA)

- Contrast 4.5:1 for all text color roles, tested in `Colors.test.js`.
- Pressables have `accessibilityRole="button"` and a label; icon-only buttons and pressable icons warn in dev without one.
- Headings come from `AppText` types `h1`, `h2`, `title`.
- Dynamic changes are announced with `announce()` (`src/utils/a11yHelpers.js`).
- Content images set `alt` on `AppImage`.
- Reduce Motion is respected everywhere (see §11).
- Small icon-only buttons extend their touch area with `hitSlop` (`AppButton` `sm`: 8, pressable `Icon`: 15).

## 13. Guard tests

All in `src/constants/`:

| Test | Prevents |
|---|---|
| `Colors.test.js` | Text colors below 4.5:1 |
| `Shadows.test.js` | Changes to the card offset |
| `noHardcodedColors.test.js` | Color literals outside `Colors.js` and data palettes |
| `noInlineTypography.test.js` | Inline `fontSize`, `lineHeight`, `fontWeight`, `fontFamily` |
| `noRawDesignValues.test.js` | Raw radii, shadows, durations, springs, easing curves |
| `noRawPressables.test.js` | `TouchableOpacity` and raw `Pressable` outside the building blocks |
| `noNestedPressables.test.js` | Pressables inside pressables |
| `reducedMotionCoverage.test.js` | Timed animations without `useReducedMotion` |
| `designDocCoverage.test.js` | Tokens missing from this file or documented with a wrong value |

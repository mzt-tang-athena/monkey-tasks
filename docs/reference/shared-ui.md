# Shared UI

The primitives, hooks and theme that every screen shares, the gallery
that draws them, and the icons.

## Primitives

`components/ui` holds the primitives that the screens share. Each file
documents its props, and each primitive has a component test.

| Primitive | What it draws |
|---|---|
| `Button` | A solid or quiet pill, a round send control, or a `text` label at least 44 pt high. |
| `IconButton`, `Pill` | An icon in a 44 pt target. A control pill, or a `chip` that reads a parsed field. |
| `Icon` | Every glyph the app draws, from Phosphor's path data (ADR 20261117-phosphor-glyphs). `name`, a palette color and an optional `size` that centers it in a square box beside text. Every name has an outline and a fill drawing, so a selected control can switch weight. |
| `OverlayHost`, `Overlay` | The root portal in `app/_layout.tsx`. An overlay draws above every screen at its layer. A `modal` overlay hides the screen from assistive tech. |
| `Menu`, `placeMenu` | A menu that opens from an anchor. It flips above near the bottom bar and stays inside the page gutter. A hinted item reads as one name, label then hint (ADR `20261112-menu-hint-in-the-name`). |
| `Sheet` | A scrim, a dock that rides the keyboard, and a panel. The scrim and Android back close it. A `stacked` sheet draws over another sheet, and a `covered` one waits under it. |
| `CommandPane` | A searchable command list that slides down from the top edge. The screen behind is inert. |
| `Banner`, `Toast` | A danger or info message with role `alert`. A toast floats above every other layer. |
| `UnsavedProvider` | The one toast for text that is not saved. An owner reports its entries with `useReportUnsaved`. Every other toast sits above it. |
| `LoadingState`, `EmptyState`, `ErrorState` | One look for a list that loads, holds nothing or fails. |
| `SectionHeader` | An eyebrow label over a group, with a count and a tone. With `expanded` and `onPress`, the row is a 44pt disclosure that opens the group. |
| `CardGroupRow` | One row of a group card, with its edges and an inset divider. |
| `TabStrip`, `SegmentedControl` | Tabs that scroll, with a fade over an edge that hides more tabs, and segments. Every target is at least 44 by 44. A segment draws a 36 high pill inside its target. With a `PageFollow`, the selected rule tracks the pager's swipe. |
| `EdgeFade` | The stepped fade over the edge of a sideways strip that hides more items. The tab strip and the editor's add strip share it. |
| `Pressable` | Every press target. React Native's press on the web, because it takes the browser click. A row that mounts or re-renders under the finger still presses. It needs no layout report. Gesture handler's on native, where a pan cancels it. A surface swallows the one click a pan activation leaves behind. A web keyboard focus draws the shared focus mark, in the active palette. |
| `TextInput` | Every text field but the Journal line. It keeps typed letters in order inside an overlay (ADR `20261229-one-text-input-for-the-app`). With `autoFocus` it takes focus through `useSelfFocus`, so the keyboard misses no letter on Android (ADR `20261229-a-field-focuses-itself-once-its-text-is-in`). |
| `TextField` | A labelled input, with a hint or an error. |

Icon buttons carry their state in the glyph. They draw outline at rest
and filled when selected, with no box behind the button (ADR
`20261116-icon-buttons-carry-state-in-the-glyph`).

## Shared hooks and theme

`components/task-row-face` draws the still task row that `TaskRow` and
`PreviewRow` share. `hooks/use-dismiss` closes a surface on Android back
and on Escape in the browser. `hooks/use-stable-callback` gives a
handler one identity for a memoized row (ADR 0043). `theme/palettes.ts`
holds the named palettes. `theme/tokens.ts` holds the type scale, the
layer order and the shadows (ADR 0040). `theme/theme-provider.tsx` owns
the active palette (ADR 20261111-runtime-theme-provider). A component
keeps its styles in a `makeStyles(palette)` factory. It reads them
through `useThemedStyles`. A theme switch then repaints it in place.
The root layout draws the status bar in the palette's icon colour.
`lib/settings-store.ts` holds the live sort order, task form, week
view, week start and Today switch. The mounted Lists and Planner
screens read them.

Spacing and radius use one named scale (ADR
`20261112-spacing-and-radius-scale`). The vitest guard lives in
`app/scripts/lint/layout-numbers.test.ts`. It fails a raw padding,
margin, gap or radius of 4 or more in features, components and app
routes.

## Gallery

`features/gallery` draws every primitive in every state, in the active
palette (ADR 20261112-component-gallery). Its route is `/gallery`. A
reviewer reaches it from Diagnostics only. `model.ts` holds the state
matrix, and the Playwright spec walks the same list. Its Icons section
draws every glyph in both weights at its real size. Its focus cells
follow the keyboard and draw the shared focus mark (ADR
`20261112-control-focus-ring`).

The spec draws the gallery in all four palettes, at 360 and 412 wide.
It checks names, the 44pt floor and axe in each palette. It keeps one
review screenshot per palette and width.

## Icons

`components/ui/icon.tsx` draws Phosphor's path data through
`react-native-svg`. The generator writes the table in
`components/ui/glyphs.ts`.
Add a glyph to the map in `scripts/icons/build.ts`, then run this from
`app`:

```bash
npm run icons:build
```

A test fails when the table is out of date with `@phosphor-icons/react`.

## App icon

The launcher icon is a monkey face on a banana-yellow tile (ADR
`20261118-app-icon`). The drawing lives in
`app/scripts/app-icon/monkey.ts`, and `npm run app-icon:build` rebuilds
every icon asset from it.

# Planner

The pieces of `features/planner` and what each holds.

## Pieces

`features/planner` is a composition root (ADR 0025). The pieces:

| Piece | Holds |
|---|---|
| `planner-screen.tsx` | Route and store reads, the list context, the overlays, the layout. |
| `planner-layout.ts` | The shared frame and pane styles. Every other style sits next to its component. |
| `components/planner-list-context.tsx` | What every task list shares: the source, the form and the row actions. It also holds the hide choice. |
| `components/day/` | The day. It holds the spread, the page, the timeline and list panes, and the day split. It also holds the overdue group and the swipe preview. |
| `components/week-pane.tsx`, `month-pane.tsx` | The week and month bodies. Week puts its day boxes in the shared pager. Both put the card over the list with `SplitFit`, the day's divider held still. A tap on the handle hides the list. The card then takes its room (ADR 20261127-planner-hides-its-tasks). |
| `components/week-view.tsx` | The week body in both layouts, Spread and Rows. A static twin draws the pager's neighbour page. |
| `lib/week-body.ts` | The seven days, the chip count, and the table of each layout's grid cells. |
| `lib/plan-drag.ts` | The planner's one drag surface: the targets, the ghost payload and the pure drop patch. |
| `components/evergreen-strip.tsx` | The evergreens under the list's head row. A tap opens one; a drop on a day writes a task that links it (ADR `20261124-optional-quests-and-evergreens`). |
| `hooks/use-planner-route.ts` | The mode and the day the route names, as state. |
| `hooks/use-planner-month.ts` | The month the strip shows, the picked day, and the rows the month pane lists. |
| `hooks/use-planner-source.ts` | The source and its chooser. |
| `lib/day-rows.ts` | The rows of a day, as pure functions. The live day, the swipe preview and the month's picked day read them. |

## Days and weeks

`hooks/use-today` gives one start-of-day date that moves on at midnight
and when the app returns to the foreground. The planner route and every
period label read it. A week day box shows two chips and a "+N" count
(ADR 0041, ADR 20261114-week-planner-fits-one-screen).

The week drop target draws a 2pt ink ring inside the day box. The gap
between boxes stays paper (ADR 20261114-week-planner-fits-one-screen).

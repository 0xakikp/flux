# Design directions A, B and C (archived 2026-12-24)

On 2026-12-24 the owner approved **Direction D · Adaptive Flow** as the one production design of
the FLUX desktop interface. The three directions it was drawn from, and the review machinery that
switched between them, were removed from the app. This folder keeps their styles and the pieces of
code that existed only for them, for reference. Nothing here is built, linted, type-checked or
shipped: it sits outside `frontend/`, and no `tsconfig`, Vite or oxlint configuration includes it.
The files are copies as they were and no longer compile against the current sources.

The last commit with all four directions live is **`b63018f`** on `feat/kelex-next`. To see or run
them, check out that commit and open the dev server (`?direction=a|b|c|d`, or the switch at the
foot of the window). `git show b63018f:frontend/src/App.tsx` shows where each one branched.

## What each direction was

| Direction | Idea | Kept in D |
| --- | --- | --- |
| A · Refined Precision | The full-width workspace made calmer and more exact: the platform font at larger sizes, one unified black, no rules between rows, contextual cells (a finished time, the waiting reason and Retry in the Progress cell), a right-docked inspector, and a Pulse line in the status bar. | The contextual table, as D's Table presentation |
| B · Adaptive Workspace | Inter at comfortable sizes, an optional sidebar for views and file types that collapses to a rail and gives way to the inspector in narrow windows, a Pulse meter at the foot of the sidebar, and an adaptive inspector. | The sidebar (with a third, hidden mode), the view title, the adaptive inspector |
| C · FLUX Flow | A monochrome identity (ink for actions, colour only for state), Geist with Geist Mono for live figures, the queue grouped by what each transfer needs, a Pulse strip present only while something moves, and a floating inspector. | Flow, the Pulse strip, the ink lane, Geist |

D combined them; its design note is [`docs/design/DIRECTION_D.md`](../../../docs/design/DIRECTION_D.md).

## Files

| File | What it was |
| --- | --- |
| `styles/a.css`, `styles/b.css`, `styles/c.css` | Each direction's identity and layout, scoped to `[data-direction='a' \| 'b' \| 'c']` |
| `styles/explore.css` | The review layer: motion tokens, the review switch, the inspector and Pulse styles shared by every direction, and the imports of every direction's styles and fonts (Inter, Geist and Geist Mono from Fontsource) |
| `components/direction.ts` | The review switch's state: `VITE_FLUX_REVIEW`, `?direction=`, the stored `flux.review.direction`, `useReviewSetting` (per-direction settings under `flux.review.direction.<dir>.<name>`), `DirectionContext` and `useShownDirection`, and each direction's row heights |
| `components/DirectionSwitcher.tsx` | The switch at the foot of a review build's window |
| `components/Pulse.tsx` | FLUX Pulse with A's status-bar line (`PulseInline`) and B's sidebar meter (`PulseMeter`); D kept only the strip |
| `components/Sidebar.tsx` | The sidebar with B's variant (Pulse meter at its foot); D kept only its own variant |

The Direction D settings that review builds stored under `flux.review.direction.d.*` (dock, sidebar,
folded groups, presentation, hidden sidebar) are read once by the workspace layout's version 3
migration as starting values and are never removed (`frontend/src/layout-model.ts`).

## Where the directions are described

- [`docs/design/DIRECTION_D.md`](../../../docs/design/DIRECTION_D.md): what D took from A, B and C, and what it changed.
- [`docs/DESIGN_DECISIONS.md`](../../../docs/DESIGN_DECISIONS.md): D-24 (Direction D adopted) and D-25 (the layout upgrade), which supersede D-02 and D-03.
- [`docs/FEATURE_MATRIX.md`](../../../docs/FEATURE_MATRIX.md): the design refinement brief and the Direction D section.
- [`docs/TEST_REPORT.md`](../../../docs/TEST_REPORT.md): the captures of the current design and of A, B, C and D.
- Commits `bbaae05` (the three directions), `98e3788` (the fixes after their independent review), `3b45c5b` and `c44c7e4` (Direction D).
- The local review boards, which are not in git: `design/review/kelex-next/explore/index.html` (A, B and C) and `design/review/kelex-next/d/index.html` (D).

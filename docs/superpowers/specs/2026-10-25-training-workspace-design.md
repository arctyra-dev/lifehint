# Training workspace UX

The user requests more readable saved exercise cards, inline sequence numbers and drag/drop reordering, hierarchical Training menu following setup/session breadcrumbs, and compact range expansion buttons to the right of sliders. The user explicitly invokes frontend-design. Build within LifeHint's established Norwegian, Atkinson and theme system.

## Design pass and critique
Keep the existing tokens: dark background #151C2C, card #1C2539, text #E6EAF5, muted text #B2BDD3, indigo #B8C2FF; light background #F7F8FC and corresponding existing theme tokens. Atkinson Hyperlegible Next remains body and heading type. Exercise titles are medium/semibold; numeric prescriptions use tabular figures, not a new monospace family. Source descriptions stay under75ch.

The distinctive element is the actual exercise sequence, not decorative cards. Compare two layouts:

```
Chosen: [1] Exercise title                         [grip]
           sets   reps   duration     [move up/down]
           short description / source disclosure
           guidance actions

Rejected: huge numbered tile | metadata column | actions column
```

The second spends mobile width on chrome. The first brings numbering inside the card, aligns related prescription values and leaves reading/action targets predictable. Source text must be presented faithfully: recognized literal source labels may have a compact display, but no values are parsed into new prescriptions, doses or confirmations. Original description remains available; ordinary free text stays readable. All styling uses scoped classes/tokens, no global palette/type rewrite or decorative motion.

Training submenu shows Økter and Øvelser plus owned setups and their sessions, automatically revealing the current path. Other branches may be expanded deliberately. Long names wrap and current location is marked. Mobile retains breadcrumbs and an available hierarchical navigation surface; do not overload the five-tab bottom bar.

Slider expansion becomes a 40px minimum outline plus button immediately right of the track, with precise aria-label/tooltip retaining next maximum. Optional minus shrinks only if safe, alongside it; controls must not take a second text-heavy line. Maintain useful track width on mobile and all existing range/value behavior.

## Data and interaction
Persist order as nullable `workout_templates.exercise_order` organization metadata, a complete permutation of original zero-based exercise indices. Raw exercise JSON, format and original-index legacy review evidence remain immutable. Old rows receive no backfill/default. PATCH `/api/workout-templates/:id/order` uses owner lock, revision and idempotent receipt, validating exact cardinality/permutation in server and database. Identity order canonicalizes to NULL. Order changes audit revisions and remain exportable; links/counts/health snapshots are unchanged.

Pointer/touch dragging starts only from the grip; commit once on drop, cancel/Escape writes nothing. Keyboard arrows and explicit move controls offer equivalent movement. Focus follows the moved exercise. Pending controls are inert. On failed save retain the old server order with retry; concurrent changes show conflict and reload current order. Read-only activity previews use the saved order with no move handles.

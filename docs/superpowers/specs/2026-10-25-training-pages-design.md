# Training pages and exercise editing

The user's four browser comments authorize full-width exercise sliders, a personal guidance link per exercise, focus on the just-selected exercise and dedicated pages with a complete breadcrumb trail. Keep the established Norwegian terms: Trening → treningsoppsett → treningsøkt.

Use `/training/programs/[id]` for an owned setup and `/training/workouts/[id]` for a saved session. Breadcrumbs link Trening and, when present, the current owned setup; the session name is the current page. Ungrouped sessions link directly to Trening. Navigation uses existing authenticated private/no-store APIs; route shells contain no personal data. Setup pages reuse grouping/archive/create controls. Session pages reuse exercise guidance, format summary and linked-activity pagination. Direct reloads, invalid IDs, foreign/missing rows and archived content must remain usable without disclosing other owners' data. Membership changes are reflected by current API data, not a caller-supplied setup name.

Each new personal exercise accepts optional `guidanceUrl`, an absolute HTTP(S) URL up to 2048 characters, without credentials or control/whitespace characters. Trim outer whitespace, otherwise preserve the URL. Never fetch, embed, preview or share it in the catalogue. Render a labeled external link with noopener/noreferrer only after validation. Existing immutable templates and private inputs are not converted.

Main numeric sliders span the full content width at all breakpoints. Picker selection closes first, then focuses and scrolls the selected exercise fieldset into view, on add and replace. Cancel retains normal focus restoration; editing values must not retrigger scrolling.

Alternatives considered: keeping a detail modal with a URL would retain the cramped editing context; nested physical setup/session routes would become stale when an owned session is moved. Stable session routes plus current breadcrumbs satisfy the requested hierarchy and preserve membership flexibility. No new database schema, external media service, shared exercise changes or content-edit endpoint is required.

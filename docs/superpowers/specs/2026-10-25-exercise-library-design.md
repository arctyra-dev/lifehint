# Training and shared exercise library

User approved implementation after comparing wger and RepDB, and explicitly selected RepDB as the foundation on 2026-10-25. Training becomes a main menu destination; workouts select searchable reusable exercises and allow missing exercises to be added. Existing private training plans and activity links remain intact.

## Research and decision

Eight movements were compared from actual public JSON and rendered media: bench press, squat, deadlift, forward lunge, dumbbell shoulder press, seated cable row, lat pulldown and plank. RepDB has matching images for all eight (seven pairs and one still), concise instructions/tips and more consistent movement metadata. wger has longer but variable instructions and some video; the sample exposed equipment/image mismatches and erroneous muscle classification. RepDB was selected by the user after this comparison.

- wger: https://wger.readthedocs.io/en/latest/api/api.html ; https://github.com/wger-project/wger
- RepDB: https://github.com/RepDB/exercise-dataset ; https://exercise-dataset.com/
- RepDB free license v1.0: https://github.com/RepDB/exercise-dataset/blob/main/LICENSE-DATA.md

Both supply structured JSON. RepDB's free snapshot has 650 entries and includes muscles, equipment, category, force type, mechanic, difficulty, goals, tags, MET and optional variation group. It has no free relationship graph or Norwegian text. Static endpoints do not demonstrate a complete movement; sampled instructions omit breathing in most exercises. Metadata is vendor annotation, not scientific validation: safety tags and MET values must not infer medical suitability, measured calories, training load or achieved goals. wger remains a possible later supplemental source, with per-resource license and editorial review required.

## Product

- `/training` is a main navigation item labelled Trening on desktop and mobile. Subviews are Økter and Øvelser. Old `/health/training` links redirect; training preferences remain personal health preferences.
- Search/filter the shared library by name/aliases, category, equipment and muscle. Bounded pages, delayed search, loading/error/empty states and stable keyboard-accessible selection. Norwegian interface; original English guides are labelled as such. Curated Norwegian aliases support common movements without guessing equivalence between variants.
- Exercise guide shows description, ordered steps, tips, primary/secondary muscles, equipment, movement/category/difficulty and source credit. Display source goal labels as descriptors only. Do not display health-safety tags as endorsements or MET as personal energy expenditure. RepDB illustration pairs have clear position captions and accessible alternatives; no fake video button.
- New workout exercises are selected from the catalogue, with per-workout prescription text kept separate from reusable execution instructions. Add/remove/reorder before explicit save; saved workouts stay immutable. Store exercise ID plus name snapshot; source-guide updates cannot rewrite a saved workout.
- Missing exercise can be explicitly created with name, optional aliases, description, category/equipment. The form clearly asks consent to share generic exercise content with all LifeHint users. No personal notes/history are published. Shared generic definitions survive account removal; user receipts remain owner-scoped. No automatic conversion of existing legacy workouts or ambiguous review items.

## Data and access

RepDB is privately ingested by a guarded dry-run-first operator CLI; no vendor dataset/media is committed to this public repository or bundled in static app code. Source IDs, schema version, retrieval time, hash, full source record and license are preserved in the database. Reimport upserts by provider/source ID, never changes community definitions or historical workout snapshots. No startup/provider call is required to browse stored catalogue data.

A nonpersonal shared catalogue is an explicit exception to personal-row ownership: it holds only generic exercise definitions with no contributor identity. Enable RLS and revoke direct browser grants. Authenticated, MFA-checked application endpoints return bounded app-specific projections, never a raw dataset dump or standalone public exercise API. Creation is idempotent through owner-scoped private request receipts and serializes duplicate names. Source metadata/media cannot be supplied by the creation endpoint. No browser storage/offline API caching.

`Exercise` fields: id, name, aliases, language, description, instructions, tips, category, equipment, primaryMuscles, secondaryMuscles, bodyPart, forceType, mechanic, difficulty, goals, tags, met, variationGroup, isUnilateral, isBodyweight, media, source, sourceId, credit. Nullable metadata remains unknown. Media entries are `{url, position: 'start'|'peak'|'main'}`; credit is `{label,url,licenseName,licenseUrl}`. Only verified HTTPS RepDB image paths are accepted. Source media remains unaltered; no generative image processing.

## Verification

Synthetic fixtures independent of real records. Test schema/URL validation, metadata preservation, missing fields, dry-run/idempotent import, shared visibility without author identity, direct-browser denial, foreign ownership in workouts, request replay/duplicate creation, immutable workout snapshots and unchanged legacy mappings. Real isolated Auth/API/DB browser tests cover navigation, search/filter/detail, keyboard selection, create missing exercise, ordered workout save, cancel, themes and narrow screens. Full lint/typecheck/unit/build plus focused production browser regression. Dev migration apply remains coordinator-only. Actual provider import/representative image checks are verified separately from synthetic tests.

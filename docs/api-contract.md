# Shared application contract

JSON /api routes return {data:T} or {error:{code,message,details?}}; export and PNG map previews are binary exceptions. Auth failures 401, forbidden 403, invalid input 400, stale revision 409. All responses private/no-store. Never accept client user ownership. All interfaces are in src/contracts/index.ts; requestId is crypto.randomUUID(). Any contract change must be coordinated.

| Path | Method/input | Response data |
|---|---|---|
| session | GET | SessionView; logged out returns user/profile null |
| auth/code | POST {email} | {sent:true} |
| auth/verify | POST {email,token} | SessionView |
| auth/logout | POST | {signedOut:true} |
| auth/mfa/enroll | POST | {id,qrCode,secret} (sensitive, no logging) |
| auth/mfa/verify | POST {factorId,code} | {verified:true} |
| dashboard | GET [?date=YYYY-MM-DD] | DashboardView |
| day-context | GET [?date=YYYY-MM-DD] | DayContextView: canonical metrics, one saved current insight and connection status for the authenticated owner/date; invalid/future dates rejected, no provider calls or journal detail reads |
| day | GET ?date=YYYY-MM-DD&kind=day\|night | DayView. A matching Garmin rolling HRV reading can include Garmin's same-date status and personal normal range in `garminHrv`. |
| day | PUT EntryInput | DailyEntry |
| day/undo | POST {entryId,revision,requestId} | {undone:true} |
| history | GET ?from=YYYY-MM-DD&to=YYYY-MM-DD[&view=trends][&source=garmin\|manual\|sheet\|prototype\|demo\|met\|frost] | {days:DayView[]}. The trends view projects owner-scoped metrics, sleep and self-reported ratings without per-day weather or journal detail reads. The night-to trend can include Garmin's same-date personal HRV range in `garminHrv` when it matches the rolling HRV metric. Optional source filtering applies before selecting canonical trend values. |
| events | GET / POST {type,title,startDate,endDate?,notes,symptoms?} | {events:HealthEvent[]} / HealthEvent |
| places | GET / POST placeInputSchema | {places:Place[],stays:Stay[]} / Place |
| places/:id | PATCH partial place input or {archived:true} | Place |
| places/search | POST {query} (3–250 characters) | {results:PlaceSearchResult[]} (up to 5); Photon address/geographic search, no key or Mapbox fallback |
| places/preview | POST {latitude,longitude} | attributed PNG; private/no-store |
| stays | POST {placeId,startAt,endAt?,kind,confirmed} | Stay |
| profile | GET / PATCH {displayName?,timeZone?,aiConsent?,autoLog?} | ProfileView / UserProfile |
| connections | GET | {connections:ConnectionView[]} |
| connections/garmin | PUT {apiKey} / DELETE {deleteData:boolean} | ConnectionView / {disconnected:true} |
| sync | POST {provider?:garmin|weather} | JobView (202) |
| jobs/:id | GET | JobView |
| captures | POST JSON {text,date,kind,requestId,placeId?,placeVersionId?,mode?:draft/auto,expectedRevision?} or legacy multipart file/date/kind/requestId | CaptureView (202); draft mode never auto-saves journal fields |
| captures/:id | GET / DELETE | CaptureView / {deleted:true}; deletion removes capture/transcript/AI/audio and preserves reviewed journal entries |
| captures/:id/resolve | POST {items:CaptureItem[],requestId} | CaptureView |
| captures/:id/undo | POST {requestId} | CaptureView |
| health-records | POST typed HealthRecordInput | ClinicalRecord with server-generated source identity and revision |
| health-records/:id | GET | {record,history,pendingImport}; owner-scoped source revision history and optional incoming import proposal |
| health-records/:id | PATCH typed HealthRecordInput + expectedRevision + reviewedImportConflict? | ClinicalRecord; 409 preserves the other session's edit; import conflict remains pending without explicit review |
| health-records/:id | PATCH {operation:"preference-metadata",expectedRevision,preferenceStance?,preferencePriority?} | Owner-scoped preference metadata only; at least one explicit value, unchanged clinical fields/source/review/import proposal and a new audited revision. 409 retains the client's choice for explicit comparison. |
| insights | GET ?from=&to=&limit=&cursor= / POST {date} | InsightListPage / JobView (202) |
| insight-patterns | GET | EveningInsights, a current owner-only comparison over the last 90 local dates |
| insights/:id | GET | Insight (current or historical, owner only) |
| insights/:id/versions | GET ?limit=&cursor= | InsightListPage (all snapshots for the same date, owner only) |
| export | GET (recent identity) | private downloadable JSON (not envelope) |
| account | DELETE {confirmation:DELETE} (recent identity) | {deleted:true} |

## WebMCP i nettleseren

LifeHint registrerer WebMCP-verktøy automatisk etter innlogging på `https://lifehint.thr.dev` og ved lokal utvikling i en kompatibel nettleser. Listen omfatter lesing og tilgjengelige endringer i Dagbok, Trening og Helse. Nettleseren fornyer fullmakten i bakgrunnen. Kall krever appens vanlige autentisering, gjeldende MFA og en aktiv fullmakt for samme bruker og innloggingsøkt. POST-kall krever samme opprinnelse, og svar bruker `Cache-Control: private, no-store`.

| Rute | Metode og innhold | Resultat |
| --- | --- | --- |
| `agent-tools/connect` | POST | Henter og fornyer fullmakten og verktøykatalogen for den innloggede økten. |
| `agent-tools/call` | POST `{grantId,name,input}` | `{status:"completed",data}`, `{status:"needs_review",data}`, `{status:"queued",data}` eller vanlig API-feil. |
| `agent-tools/activity` | GET | Inntil 20 metadataoppføringer som er nyere enn 30 dager. |
| `agent-tools/health-proposals` | GET | Ventende kliniske forslag med før- og etterverdier og utløp. |
| `agent-tools/health-proposals/:id/approve` eller `/reject` | POST | Behandler forslaget. Godkjenning krever en separat, nylig autentisert økt opprettet etter forslaget. |

Dagbokskriving tar eksplisitte notater, vurderinger, faktorer, selvrapporterte symptomer og soveforhold for natten. Endringer bruker `expectedRevision` og `requestId`. Utelatte felt beholdes. Oppgitte faktor- og symptomlister erstatter hele listen, og en tom liste fjerner alle oppføringene i feltet. Angre krever at samme agentfullmakt lagret den aktuelle revisjonen. Eksport tar med agentmetadata uten sesjons-ID-er, fullmakts-ID-er eller innholdsfingeravtrykk.

`get_journal_entries` tar `{entries:[{date,kind}]}` og returnerer inntil 62 oppføringer i forespurt rekkefølge, med `entry:null` der registrering mangler. `save_journal_entries` tar `{entries:[...]}` med de samme feltene per registrering som `save_journal_entry`. Hver registrering får egen kvittering eller feilkode. Et gjenforsøk bruker de samme forespørsels-ID-ene, og en revisjonskonflikt på én registrering hindrer bare den endringen. `list_journal_factors` tar `{kind?}` og returnerer faktorene fra appens katalog. Appen registrerer WebMCP som kilde automatisk, så notater og faktordetaljer kan lagres som de står.

Ved import slår `resolve_journal_factor_mappings` opp inntil 80 kildeuttrykk for én periode med `{kind,sourceLabels}`. Resultatet følger forespurt rekkefølge og inkluderer en faktor med eventuell fast detalj, eller `factor:null` og `revision:0` ved manglende treff. Oppslaget normaliserer store og små bokstaver og mellomrom. Etter uttrykkelig godkjenning fra brukeren kan `remember_journal_factor_mapping` lagre koblingen med `{kind,sourceLabel,factorCode,detail?,approved:true,expectedRevision,requestId}`. Faktorens kode må finnes i katalogen eller i brukerens egne faktorer. Koblinger er kontospesifikke, og dag og natt har separate koblinger.

Treningsverktøyene leser oppsett, økter, gjennomføringer, øvelsesbibliotek og Garmin-aktiviteter. De kan opprette og endre oppsett, økter og gjennomføringer, endre rekkefølge, arkivere og knytte til Garmin-aktiviteter. Helseverktøyene leser helseopplysninger, hendelser og prøvegrupper. Agenten kan lagre mål, preferanser og grunnopplysninger om hendelser. Kliniske opplysninger og detaljerte hendelsesendringer går til gjennomgang. Bare eieren kan godkjenne. Forslag utløper etter ti minutter og behandles mot samme eier og revisjon som forhåndsvisningen.

`list_workout_versions` og `compare_workout_versions` viser tidligere øktinnhold. `create_workout_version` lagrer nye øvelser, sett, belastning eller format som en ny versjon. `update_workout_execution` kan oppdatere utførte øvelser innenfor gjennomføringens opprinnelige øktversjon. `create_exercise` bruker det delte øvelsesbiblioteket og krever eksplisitt `share:true`.

`create_lab_group`, `rename_lab_group` og `reorder_lab_groups` gjenbruker revisjons- og rekkefølgekontrollene fra Helse. `get_health_event_metrics` henter tilgjengelige Garmin-målinger fra hendelsens datointervall.

`list_insights`, `get_insight`, `list_insight_versions` og `get_insight_patterns` leser observasjoner, versjoner, målegrunnlag og sammenligninger fra Innsikt. `start_sync` kølegger Garmin- eller værarbeid med appens eksisterende synkroniseringsregler. `get_sync_status` viser datadekning og jobbfremdrift for kilden, og `get_job` viser én jobb fra dens ID. Synkronisering med eksterne tjenester er sperret for demokontoer.

404/503 when an external integration is unavailable is a real error, not demo fallback. Demo users always use fixture providers and cannot make live provider calls. Real-user startup without a configured key must display actual disconnected status.

InsightListPage contains `insights: InsightListItem[]` and `nextCursor: string | null`. Lists default to 20 rows and accept 1–50. Follow the opaque cursor with the same date filters; ordering is date, version and ID descending. Ordinary lists include only current snapshots. Summary text is limited to 1000 characters and titles to 200; metrics, source references and input snapshots are fetched only through detail. Version history groups by date because snapshots have no stable identity across recomputations. Foreign and missing detail IDs both return 404. All responses remain private/no-store. Dashboard selects one current snapshot directly in SQL.

`EveningInsights` returns the comparison rule version, window boundaries, coverage counts and qualifying comparison groups with medians and night-to dates. The current response is computed from the authenticated owner's Garmin sleep and overnight HRV and date-aligned journal entries. A missing factor stays unknown. It is private/no-store and refreshes as the underlying data changes.

DayView adds `registrationContext` (placeId, placeVersionId, timeZone, timeZoneSource, source) and applicable confirmed `stays`. Context source is entry/stay/default/unknown/ambiguous; timezone source is place/profile/legacy_fallback. DailyEntry exposes its frozen timezone and place version. EntryInput optionally submits an owned placeVersionId, never an authoritative timezone. Explicit null location remains unknown. New default suggestions are persisted only through an explicit save. Place adds `isDefault` and optional geocoding provenance (`photon` for new searches, `mapbox` accepted for existing places); Photon featureId is the OSM type/id pair (e.g. `R:123456789`). POST/PATCH accepts `isDefault` and updates the profile's read-only `defaultPlaceId` atomically. Client place timeZone is a legacy compatibility field; coordinates determine authoritative timezone. Profile timezone writes are a legacy fallback only when no default place exists; the UI does not expose them. Search/preview endpoints require normal authentication/MFA and reject demo live calls. Photon search has no credential dependency and never falls back to Mapbox; optional Static Images previews alone use server-only MAPBOX_ACCESS_TOKEN. Text captures freeze the selected original context and preserve it across later default/place edits.

EntryInput optionally includes `captureRefs:[{captureId,itemIds}]`. Each referenced item must belong to the authenticated owner, still be a draft for the same date/period, and match the values actually being saved. Journal revision, accepted-item status and capture receipt are committed in one transaction. A partial acceptance continues from the latest capture receipt revision; unrelated later edits require reconciliation. A reviewed place item can explicitly bind the save to a new owned place with server-derived timezone while retaining the selected date. Medical items cannot be accepted through this journal route. Retrying the entry request is idempotent; undo restores the whole entry's pre-save snapshot.

HealthRecordInput uses kind condition/regimen/lab/goal/preference/archive, name, notes and optional date. Regimen requires subtype medication/supplement and supports dose/unit/frequency/intakeTime; preference requires food/training; lab supports number/string/null value, operator and unit. Unknowns stay unknown. Arbitrary source/details JSON is not accepted from clients; existing original details are retained server-side. Source identity is immutable. Browser credentials retain read access only; writes use the authenticated owner-scoped server service. Health APIs and history remain private/no-store.

## Structured health events and clinical facts (2026-10-25)

- `GET /api/events` returns `{ events, symptomDefinitions: { code, label }[] }` for the authenticated owner; responses are private/no-store.
- Events expose optional-compatible `factors: FactorLog[]`, `actions: { id: UUID, title: string, details: string }[]` and positive `revision`; server views supply arrays and a revision for legacy rows.
- `POST /api/events` accepts existing type/title/startDate/endDate/notes/symptoms plus factors/actions and optional UUID requestId. Interactive clients always send requestId. An identical retry returns the original result; reusing an ID with a different payload is a conflict.
- `PATCH /api/events/:id` accepts the complete event editor payload, positive expectedRevision and required UUID requestId. Wrong owner is not found; stale revision is 409. Retries replay the saved receipt. No-op edits do not create revisions. Original source identity is retained.
- Validation: real calendar dates, end >= start, nonfuture start in owner's profile timezone; title <=200, notes <=8000, <=40 symptoms, <=80 factors, <=40 actions; action title <=200 and details <=2000. Duplicate symptom/factor codes or normalized labels and duplicate action IDs are rejected. Symptom severity is nullable 1–5; legacy unknown scales stay in notes.
- Health-record create/edit accepts nullable severity (condition), frequency and startedOn/stoppedOn (condition/regimen). Lab records accept an optional nullable `referenceRange` independently of the measured value, operator, and unit. Canonical dates must be valid and ordered. Omission preserves a field, and explicit null clears it. Original import details, source identity, audit history and concurrency checks remain server-owned.
- `ProfileView` clinical rows may expose server-derived `reviewedMapping` for approved symptom catalog/event mappings. Editable import metadata cannot supply this projection. Reviewed reconciliation is an internal operation, not an unrestricted browser endpoint.

- Events may expose `importConflict: true` when a later source import proposes different data after an owner edit. Current owner fields are retained, and the card/editor shows a review warning. Editing a journal or event does not implicitly accept a new import proposal.

## Event measurement projection (2026-10-25)

`GET /api/events/:id/metrics?from=YYYY-MM-DD&to=YYYY-MM-DD` requires the normal authenticated/MFA session and returns private/no-store data. Missing and foreign event IDs both return 404. It reads owner-scoped Garmin observations already in `daily_metrics` and `sleep_sessions`; it never contacts Garmin. Invalid calendar dates, inverted ranges, ranges outside the event or more than 366 inclusive days return 400.

The response contains `eventId`, `provider:"garmin"`, profile `timeZone`, `eventInterval:{from,to:null|string}`, `displayedInterval:{from,to}`, `endUnknown`, nullable `previousFrom`/`nextFrom`, and `series:[{code,label,unit,observedDays,points:[{date,value:number|null}]}]`. Default display begins at the event start and is capped by its end, local today and 366 days. An unknown end is explicitly marked; a display cap is not an inferred clinical end date. Future observation timestamps are excluded.

Series use shared canonical selection for each local date. Supported codes are stress, resting_hr, hrv_overnight, body_battery_morning/current/charged, sleep_duration, sleep_score and steps, with validated units. Sleep uses night-to dates; duration is seconds in the API. Missing dates have null points, real zero remains zero, and rolling HRV or other sources are not substituted.

The interactive clinical editor offers labelled severity/frequency slider steps and explicitly confirms a selected value. Non-ordinal regimen schedules remain separate choices. Unknown is explicit null; opening, focus and old free text do not confirm a value. Hidden general `date` is omitted for condition/regimen edits, preserving the existing value; startedOn/stoppedOn retain their separate semantics. Preference list ordering is created_at then ID, independent of stance or priority updates. Hiding ordinary journal receipt/undo controls is a presentation change; revision receipts and the authenticated undo API remain intact.

## Training prototype (approved 2026-10-25)

- GET workout-templates: {templates: WorkoutTemplateSummary[]}, all imported-history execution counts, including zero. Summaries omit exercise content.
- POST workout-templates: {name, exercises:[{name,description?}], requestId}. Name 1–160 characters, 1–80 ordered exercises, exercise names 1–160, optional descriptions up to 2000. Labels trimmed; text is never interpreted as structured doses. Returns immutable WorkoutTemplate (201).
- GET workout-templates/:id [?cursor=]: WorkoutDetail {template,activities,nextCursor}; 20 activities/page, newest observed start time and UUID descending. Activities include localDate/timeZone from the stored activity; source timestamps remain unchanged.
- PATCH workout-templates/:id: {archived,expectedRevision,requestId}. Name and exercise content stay immutable; program membership changes through the endpoint below. Existing links/counts remain; archived templates cannot receive new links. No permanent template-delete/content-edit endpoint.
- GET activities/:id/workout: ActivityWorkout for owned Garmin activity (also used after a revision conflict).
- PUT activities/:id/workout: {templateId:uuid|null,expectedRevision,requestId}. Revision 0 means never linked; unlink retains a null-template row and its revision. Returns current ActivityWorkout; late replay returns current state without restoring prior choices. Request IDs cannot be reused with different payloads/operations.

Activity.workout is additive for Garmin rows: {templateId,templateName,archived,revision,knownAt}. Foreign/missing resources return 404, non-Garmin/archived choices 400, stale revisions/request reuse 409. API reads and writes use existing live-session/MFA checks and private/no-store headers. Exercise content is not an individual execution log. Counts are current link joins, not incremented counters or template creation counts.

Reviewed legacy training reconciliation is an internal CLI data job, not a browser endpoint. ClinicalRecord.reviewedMapping additionally supports {kind:"workout-exercise",templateId,exerciseIndex}. The server supplies it only after validating a strict versioned private receipt, current owned source identity/revision/data hash, unchanged target template content and the exact exercise index. Archived targets preserve proof. Invalid, changed or missing proof leaves the original visible under review; editable imported JSON cannot grant reviewed status. Source records remain exportable and unchanged.

## Shared exercise library (2026-10-25)

Authenticated/MFA-checked application endpoints use the normal private/no-store headers. GET /api/exercises accepts q (literal name/alias search, max160), category, equipment, muscle, limit (default20/max50) and offset. It returns {exercises,total,nextOffset,filters:{categories,equipment,muscles}}. GET /api/exercises/:id returns the app-specific Exercise projection; missing IDs return404. These endpoints support the application UI and are not a public/bulk dataset distribution API. Raw source records and author identities are never returned.

POST /api/exercises requires {name,description?,aliases?,category?,equipment?,share:true,requestId}. This intentionally publishes a generic shared exercise and rejects provider/media/owner overrides. Exact normalized existing names are reused; concurrent creation/import shares a name lock. Request receipts are owner-scoped and idempotent. New source imports skip conflicting names without overwriting community content.

Workout exercises optionally include exerciseId for backwards compatibility. When selected, the server validates the catalogue ID and snapshots its name while retaining the user's separate prescription text. Old immutable templates and legacy mapping hashes are untouched. Source metadata is annotation, never measured performance or personal health inference.

## Training programs and prescriptions (2026-10-25)

- GET /api/workout-programs returns {programs:WorkoutProgram[]}. Each owned program has id,name,archived,revision,createdAt,knownAt. POST requires {name,requestId}; PATCH /api/workout-programs/:id accepts {name?,archived?,expectedRevision,requestId}, with at least one change. Name length is1–160.
- POST /api/workout-templates additionally accepts optional programId (UUID or null). PATCH /api/workout-templates/:id/program requires {programId:UUID|null,expectedRevision,requestId}. Template responses add programId,programName,programArchived; archived remains the individual session state. These organization changes cannot alter the template name or exercise JSON.
- Exercise definitions in a new workout additionally accept optional integer sets1–30, repetitions1–200, durationSeconds1–14400 and dropset:{drops?:1–10,repetitions?:1–200,reductionPercent?:1–90}. Strict schemas reject unsupported fields and invalid quantities. Omitted fields remain unknown; legacy text is never parsed. An explicit empty dropset object means enabled with quantities unspecified.
- User clarified dropsets: new entries use dropset:{steps:[{weightKg?:number,repetitions?:integer},...]}, with1–10 ordered steps, finite kg0–1000 and repetitions1–200. Each step's values remain optional; zero kg is explicit and distinct from missing. The earlier percentage object above remains accepted/readable for compatibility. Strict union branches reject mixed percentage/per-step keys and unknown units/fields. No stored workout is converted automatically.
- Effective archive is template.archived OR programArchived. Both API and database guards reject new memberships/creations into archived programs and new activity links to their sessions. Existing links/counts remain readable. Restoring a program preserves each session's separate archive state. Owner locks, expected revisions and private request receipts preserve existing conflict/retry behavior. Account export/delete includes programs and membership revision history.

## Workout formats (2026-10-25)

POST /api/workout-templates additionally accepts optional `format`, returned on template summaries/details only when stored. Strict branches are `{type:"standard"}`, `{type:"amrap",durationSeconds?:integer1–14400}` and `{type:"intervals",workSeconds?:integer1–3600,restSeconds?:integer0–3600,rounds?:integer1–99}`. Unknown or mixed branch fields are rejected. Missing values stay unspecified, including rest; explicit zero rest is valid. Existing templates with no format omit this field, preserving legacy content fingerprints and receipts. Format is immutable after creation.

Exercises additionally accept optional `repetitionMode:"to_failure"`, mutually exclusive with fixed `repetitions`. AMRAP and interval exercises cannot contain `sets`; interval exercises cannot contain `durationSeconds`, since work/rest are session-wide rules applied per exercise. The editor preserves inactive values in memory while sending only fields valid for the selected format. Existing dropset branches are unchanged. Formats and prescriptions are planned content, not recorded execution or analytics measurements.

## Personal workout guidance links and pages (2026-10-25)

New workout exercise JSON additionally accepts optional `guidanceUrl`: trimmed absolute HTTP(S), maximum2048 characters, no credentials, internal whitespace or control characters. Empty UI fields are omitted. URL text is otherwise preserved, including encoded values; the server never fetches it. It remains private immutable session content, returned in existing owned detail/export projections and never copied into catalogue definitions. Old absent-field fingerprints and receipts remain unchanged.

`/training/programs/[id]` and `/training/workouts/[id]` are navigation shells over the existing authenticated/MFA-checked private/no-store APIs. They introduce no public resource endpoint or server-rendered personal payload. Breadcrumb setup identity comes from the current same-owner join; callers cannot supply a setup name or authorization context. Session activity pagination keeps the independently loaded template mounted during page requests/errors.

## Exercise display order (2026-10-25)

PATCH `/api/workout-templates/:id/order` accepts `{exerciseOrder:number[],expectedRevision,requestId}`. The order must be the exact permutation of original exercise indices0…n−1 (1–80 items), with no duplicates, omissions, fractions or out-of-range indices. Returns the owned WorkoutTemplate. Optional `exerciseOrder` is added to full/summary projections only when stored; identity order canonicalizes to NULL and is omitted. Raw immutable exercises, names, descriptions and formats are never rearranged or rewritten.

The operation uses the existing live-session/MFA, same-origin, owner lock, expected revision, private/no-store and idempotent receipt pipeline. A genuine order change advances revision/knownAt and audit history; a no-op does not. Late replay returns current state without resurrecting a prior order. Other owners/missing templates return404, invalid permutations400, stale revision or request-key reuse409. Current activity counts/links and legacy original-index review evidence remain unchanged. Sidebar hierarchy uses only these owned API projections in memory, with no browser storage or direct database writes.

## Workout versions and manual executions (2026-10-26)

This section supersedes the prototype's locked-content and link-only-count description. Stable template responses include versionId and versionNumber and project the latest content; technical revision remains a separate concurrency token. Original database template JSON stays immutable.

- GET workout-templates/:id?version=UUID|original selects a historical snapshot or original source content. Activity paging remains independent. Source references must use original content, never infer a replacement exercise from the latest template.
- GET workout-templates/:id/versions and GET workout-programs/:id/versions return {versions,nextCursor}, newest numbered first, limit20/max50. Program snapshots contain pinned member IDs, version IDs/numbers and names. All lists are owner scoped/private/no-store.
- POST workout-templates/:id/versions accepts {name,exercises,format?,expectedRevision,requestId}. Array order is desired display order. Semantic unchanged content is a no-op; actual changes append a snapshot and increment the template revision. Exercise weightKg is optional finite0–1000; existing validation applies. New snapshots preserve untrimmed valid legacy text. Order PATCH now appends a snapshot rather than rewriting original order.
- GET workout-templates/:id/executions accepts limit/cursor and optional version=UUID for an owned exact-snapshot filter; returns {executions,nextCursor}, ordered by observedAt/ID descending.
- POST workout-templates/:id/executions accepts {versionId,observedAt,timeZone,notes,exercises,activityId:null|UUID,requestId}. An exercise actual is {exerciseIndex,weightKg?,sets?,repetitions?,repetitionMode?,durationSeconds?,dropset?:{steps:[{weightKg?,repetitions?}]}}. The index must belong to the exact server snapshot and be unique. Client exercise identity/name overrides are rejected. Empty actuals stay unknown; actual zero is valid. Dates use explicit offset instants and recognized IANA zones; localDate is derived server-side and future observations rejected.
- GET workout-executions/:id returns a current undeleted execution. PATCH accepts the full editable payload plus expectedRevision; optional versionId must equal the saved immutable version. DELETE accepts {expectedRevision,requestId} and returns {id,deleted:true,revision}; it creates an audited tombstone. All write operations enforce owner locks, revisions and idempotent receipt fingerprints; stale/conflicting inputs return409 without reapplying an old choice.
- GET workout-execution-activities?date=YYYY-MM-DD returns up to50 owned stored Garmin activities on their own local date, as {activities:WorkoutActivity[]}. It never contacts Garmin.
- Activity links gain versionId/versionNumber/versionOrigin/executionId. PUT optionally accepts versionId to pin the previewed snapshot; an explicit save without versionId selects current latest. Existing links stay pinned until a user changes them. One activity can belong to at most one execution. Wrong-template/version associations conflict. Detaching an execution clears the full link tuple while retaining its revision tombstone. Counts equal active manual executions plus Garmin links not already represented by an execution.

Exports include versions, program snapshot members, executions and audit. Garmin data deletion removes current/historical association receipts/audits but preserves independent manual exercise facts. Browser offline storage and shared caches remain unused.

## Compact workout-list previews (2026-10-26)

GET /api/workout-templates summaries add exerciseCount and exercisePreview:[{name,details}], at most four entries in the current version's displayed order. Preview names are bounded160 and detail strings320. Details project known planned numbers and explicitly labelled literal source dose fields; they never parse free text into structured exercise values. Raw exercises, descriptions, guidance URLs and catalogue identifiers remain omitted from the summary response. The preview is produced with the existing owner-scoped list query, without per-card network reads. Existing authentication/private-no-store rules apply. Overview membership selection is removed from UI; the authenticated membership API and historical references remain available to existing workflows.
# Personal training program ordering (2026-10-26)

`GET /api/workout-programs` returns programs in the owner's persisted layout order; programs without positions append by name/id. The sidebar uses the same order.

`PATCH /api/workout-programs/order` accepts `{programIds: uuid[], expectedOrder: uuid[], requestId: uuid}` and returns `{programs: WorkoutProgram[]}` in the usual data envelope. Both arrays are unique; `programIds` must include every owned program exactly once, including archived ones, and `expectedOrder` must match the complete current list. Owner locking and receipts protect concurrent writes and retries. Stale order/create conflicts return409; a late receipt replay returns the current list without replacing newer preferences. Ordering positions are exported and removed with the account; content revisions and versions are unchanged. Existing authentication, origin/MFA checks and private no-store caching apply.

## Profil, prøvegrupper og nattkontekst (2026-10-26)

PATCH /api/profile accepts optional nullable birthDate (real Gregorian YYYY-MM-DD, no future profile-local date) and biologicalSex (female|male). Omitted fields preserve saved values; null clears. Session UserProfile exposes these values. Age is derived, never persisted.

EntryInput/EntryView add optional nullable sleepingArrangement: alone|shared_room|shared_bed. Only night accepts a non-null value. Legacy omission preserves the saved night value, null clears. Entry revisions, capture undo, retries and conflict resolution preserve this field.

ProfileView adds labGroups and ClinicalRecord adds nullable labGroupId. POST /api/lab-result-groups takes name/requestId; PATCH /api/lab-result-groups/:id takes name/expectedRevision/requestId. PATCH /api/lab-result-groups/order takes groupIds/expectedOrder/requestId and requires an exact owned permutation. Lab record create/edit accepts owned labGroupId; null unassigns, omitted updates preserve membership. All routes retain live-session/MFA, origin, owner lock, stale revision and idempotent receipt rules. No direct browser writes.

The retired generic review projection is empty and its navigation/editor category are removed. Known typed records with pending source changes remain reviewable in their category. The maintenance retirement CLI has no browser endpoint; it requires an exact private source fingerprint plan and configured loopback owner.

Profile PATCH additionally accepts optional nullable defaultSleepingArrangement (alone|shared_room|shared_bed). Omission preserves the saved preference; null clears. UserProfile exposes it, and ordinary profile export includes it. It never backfills daily entries or enters external AI requests automatically. Biological sex accepts only female|male|null for new writes. Night defaults are draft suggestions for new current-date registrations; saved null/value and historical empty nights remain authoritative. Existing day autosave/revision/retry/undo contracts remain unchanged.

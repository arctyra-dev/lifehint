# Photon place search

The user selected Photon without an account on 2 November 2026 after a Mapbox Permanent Geocoding invoice. Replace all forward geocoding with the public Photon service for this private, low-volume app. Never fall back to Mapbox geocoding. Preserve existing stored places, Mapbox provenance, place versions, ownership, time zones and history.

Alternatives discussed: Geoapify permits storage and has a free quota but needs an account/key; Kartverket is limited to Norway. Simply using Mapbox temporary results does not meet the stored-coordinate requirement. Photon is the user's chosen approach; its public service has reasonable-use limits and no availability guarantee.

Keep the authenticated API shape and server-side requests, no-store behavior, 3–250 character input, five-result limit and local geo-tz calculation. Photon results use provider `photon` and stable OSM type/id identities. Limit search to address/geographic layers, validate responses and sanitize errors. Show linked OpenStreetMap attribution. No new dependencies, migrations or environment variables.

Scope decision by coordinator: Mapbox Static Images previews stay as a separate service, clearly documented as such. Missing preview credentials must not prevent Photon search or saving a place. The existing 300ms debounce limits calls while typing; no bulk requests, client caches or automatic retries are added.

References: https://github.com/komoot/photon, https://github.com/komoot/photon/blob/master/docs/api-v1.md, https://www.openstreetmap.org/copyright, https://docs.mapbox.com/api/search/geocoding/.

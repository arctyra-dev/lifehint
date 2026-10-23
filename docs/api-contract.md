# Shared application contract

All /api routes return {data:T} or {error:{code,message,details?}}. Auth failures 401, forbidden 403, invalid input 400, stale revision 409. All responses private/no-store. Never accept client user ownership. All interfaces are in src/contracts/index.ts; requestId is crypto.randomUUID(). Any contract change must be coordinated.

| Path | Method/input | Response data |
|---|---|---|
| session | GET | SessionView; logged out returns user/profile null |
| auth/code | POST {email} | {sent:true} |
| auth/verify | POST {email,token} | SessionView |
| auth/logout | POST | {signedOut:true} |
| auth/mfa/enroll | POST | {id,qrCode,secret} (sensitive, no logging) |
| auth/mfa/verify | POST {factorId,code} | {verified:true} |
| dashboard | GET [?date=YYYY-MM-DD] | DashboardView |
| day | GET ?date=YYYY-MM-DD&kind=day|night | DayView |
| day | PUT EntryInput | DailyEntry |
| day/undo | POST {entryId,revision,requestId} | {undone:true} |
| history | GET ?from=YYYY-MM-DD&to=YYYY-MM-DD | {days:DayView[]} |
| events | GET / POST {type,title,startDate,endDate?,notes,symptoms?} | {events:HealthEvent[]} / HealthEvent |
| places | GET / POST placeInputSchema | {places:Place[],stays:Stay[]} / Place |
| places/:id | PATCH partial place input or {archived:true} | Place |
| stays | POST {placeId,startAt,endAt?,kind,confirmed} | Stay |
| profile | GET / PATCH {displayName?,timeZone?,aiConsent?,autoLog?} | ProfileView / UserProfile |
| connections | GET | {connections:ConnectionView[]} |
| connections/garmin | PUT {apiKey} / DELETE {deleteData:boolean} | ConnectionView / {disconnected:true} |
| sync | POST {provider?:garmin|weather} | JobView (202) |
| jobs/:id | GET | JobView |
| captures | POST JSON {text,date,kind,requestId} or multipart file/date/kind/requestId | CaptureView (202) |
| captures/:id | GET / DELETE | CaptureView / {deleted:true}; deletion removes capture/transcript/AI/audio and preserves reviewed journal entries |
| captures/:id/resolve | POST {items:CaptureItem[],requestId} | CaptureView |
| captures/:id/undo | POST {requestId} | CaptureView |
| insights | GET ?from=&to= / POST {date} | {insights:Insight[]} / JobView (202) |
| export | GET (recent identity) | private downloadable JSON (not envelope) |
| account | DELETE {confirmation:DELETE} (recent identity) | {deleted:true} |

404/503 when an external integration is unavailable is a real error, not demo fallback. Demo users always use fixture providers and cannot make live provider calls. Real-user startup without a configured key must display actual disconnected status.

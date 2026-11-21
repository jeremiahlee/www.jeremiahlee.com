# Invites

Event invitations and RSVPs at <https://www.jeremiahlee.com/invites>.

A SvelteKit 3 app deployed as its own Cloudflare Worker, separate from the
Eleventy site on Cloudflare Pages. The Worker routes `www.jeremiahlee.com/invites`
and `www.jeremiahlee.com/invites/*` run in front of the Pages site, so the rest
of the site is untouched. Data is stored in Cloudflare D1; photos and videos
guests upload are stored in Cloudflare R2.

## Pages

| URL | Who | What |
| --- | --- | --- |
| `/invites/admin` | Admin (HTTP Basic) | List events, create an event |
| `/invites/admin/events/{slug}` | Admin | Responses, headcount, dietary needs; create, edit, and delete invitations and galleries; email guests the calendar file and see each invitation's history; see and delete uploads; edit or delete the event |
| `/invites/admin/galleries/{galleryId}/download` | Admin | Zip of every upload in a gallery, in a folder per guest |
| `/invites/admin/media/{mediaId}` | Admin | Any uploaded file (`/thumbnail` for its preview) |
| `/invites/{invitationId}` | Guest | Event details, the response form, and galleries |
| `/invites/{invitationId}/media/{mediaId}` | Guest | An uploaded file the invitation may see (`/thumbnail` for its preview, `?download` to save it) |
| `/invites/{eventSlug}/galleries/{gallerySlug}/` | Anyone with the link | A gallery's slide show, when the admin has made it public (see below). `media` lists its uploads as JSON; `media/{mediaId}` serves a file |

The 6-character invitation ID is the guest's only credential. Pages send
`Referrer-Policy: same-origin` and `X-Robots-Tag: noindex` so links do not leak to other sites
or get indexed.

On the guest RSVP page only, the event's notes, when notes, and where notes
are rendered as Markdown. Raw HTML is shown as text, single line breaks are
kept, bare URLs become links, and links open in a new tab. Everywhere else
(admin pages, calendar files and emails, the API) they are plain text.

## API

JSON:API 1.1 (`Content-Type: application/vnd.api+json`) at `/invites/api`.

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/events` | Admin | `include=invitations`, `sort=dateStart,-title,…` |
| POST | `/events` | Admin | `slug` is derived from `title` if omitted |
| GET, PATCH, DELETE | `/events/{slug}` | Admin | Also accepts the event ULID. `include=invitations` |
| GET | `/events/{slug}/invitations` | Admin | `include=event` |
| GET | `/invitations` | Admin | `include=event` |
| POST | `/invitations` | Admin | Requires `relationships.event` |
| GET | `/invitations/{id}` | Anyone with the ID | `include=event` |
| PATCH | `/invitations/{id}` | Guest or admin | Guests may change only `comment` and `guests`; saving sets `respondedAt` (at most `maxGuests` guests; they may remove only guests they added, and cannot set `invitedByHost: true` on others) |
| DELETE | `/invitations/{id}` | Admin | |

An invitation's `attendingCount`, `pendingCount`, and `notAttendingCount` are
read-only counts of guests who said yes, maybe, and no, recounted on every save.
`respondedAt` is when the invitee last saved (null if never); the admin may set
or clear it.

Each guest is `{ name, email, dietaryRestrictions, attending, invitedByHost }`.
`attending` is `true` (yes), `null` (maybe), or `false` (no). When omitted, it is
`null` for guests the admin adds and `true` for guests the invitee adds.
`invitedByHost` defaults to `true` when the admin saves and `false` when the guest does. A guest with a blank name and email is
removed from the list, except that only the admin can remove host-invited guests.

Each guest also has a permanent `id` (10 hex characters) that links them to
their uploads. Send it back unchanged to keep the guest; omit it for new guests.
Removing a guest deletes their uploads.

### Calendar emails and history

The admin can email any guest who has an email address the event's calendar
file. Use "Email calendar file" next to the guest on the admin event page. The
email goes through Fastmail JMAP from Jeremiah Lee <hello@jeremiahlee.com>, using
the API token in the `fastmail_jmap_send` secret. The token needs mail and email
submission access, and hello@jeremiahlee.com must be a sending identity.

- Subject: the event title.
- Body and the event's `DESCRIPTION`: the notes; "Where:" with the location
  and where notes; "When:" with the event's own local time (no time zone) and
  when notes; then "Your unique RSVP link: " and the invitation's link.
- Attachment: `{slug}.ics`, an iCalendar `METHOD:PUBLISH` (RFC 5546 §3.2.1).
  It is for information only: it has no `ATTENDEE` and asks for no reply. `UID`
  is `https://www.jeremiahlee.com/invites/{event ID}` (the ID, not the slug, so
  it never changes), times are in UTC, `ORGANIZER` is Jeremiah Lee, and
  `LOCATION` is the event's location.
- `SEQUENCE` is counted per guest. It starts at 0 and goes up by one after each
  email Fastmail accepts, so a later email updates the event already in the
  guest's calendar.

Each attempt, sent or failed, adds a line to the invitation's history log. The
log is shown under the invitation's Save button.

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | `/invitations/{id}/calendar-emails` | Admin | `{ "data": { "type": "calendarEmails", "attributes": { "guestId": … } } }`. 201 when sent; 502 when Fastmail fails (logged too); 422 for an unknown guest or one without an email |
| GET | `/invitations/{id}/log` | Admin | The invitation's `logEntries`, oldest first: `kind` (`calendarEmailSent` or `calendarEmailFailed`), `message`, `guestId`, `createdAt` |
| GET | `/events/{slug}/log` | Admin | The `logEntries` of all the event's invitations |

### Galleries and uploads

An event can have any number of galleries. A gallery's `visibility` decides
what guests see:

- `invitation` (default): each guest sees only the uploads of guests on their
  own invitation. They upload in their response form, below each guest.
- `event`: every guest sees everyone's uploads. The newest upload appears with
  the event details, and the gallery has its own section with a row per guest.

Guests can delete uploads made by anyone on their own invitation, and no one
else's. Only the admin can download a gallery as a zip.

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/events/{slug}/galleries` | Admin | `include=media` |
| POST | `/galleries` | Admin | `name`, `slug` (derived from `name` if omitted; unique within the event), `description`, `visibility`, `photoSeconds` (3–120, default 8), `slideshowPublic` (default false); requires `relationships.event` |
| GET, PATCH, DELETE | `/galleries/{id}` | Admin | `include=media`. Deleting deletes its uploads. `links.download` is the zip; `links.slideshow` is the slide show page while it is public. A duplicate slug returns 409 |
| GET, DELETE | `/media/{id}` | Admin | |
| GET | `/invitations/{id}/galleries` | Anyone with the ID | `include=media` adds the uploads this invitation may see |
| POST | `/invitations/{id}/media` | Anyone with the ID | Starts an upload: `fileName`, `contentType`, `size`, `guestId`, and `relationships.gallery`. Returns `meta.partSize` and `meta.partCount` |
| PUT | `/invitations/{id}/media/{mediaId}/parts/{n}` | Anyone with the ID | Raw bytes of part `n` (from 1); every part is `partSize` bytes except the last. Returns `meta.etag` |
| PUT | `/invitations/{id}/media/{mediaId}/thumbnail` | Anyone with the ID | Optional raw `image/jpeg` preview, up to 2 MB |
| POST | `/invitations/{id}/media/{mediaId}/complete` | Anyone with the ID | `{ "meta": { "parts": [{ "partNumber", "etag" }, …] } }`. The upload then appears |
| GET, DELETE | `/invitations/{id}/media/{mediaId}` | Anyone with the ID | Delete only uploads from this invitation |

Files are uploaded unchanged, up to 4 GB, in 20 MiB parts. That is how they get
past the 100 MB limit on a Worker request. Photos and videos only (any
`image/*` or `video/*` except SVG; HEIC and other types without a browser MIME
type are recognized by extension). The browser makes the JPEG thumbnail. Where
it cannot decode the file (HEIC outside Safari, for example), the gallery shows
the file type instead. Uploads never finished are cleared a day later.

The file picker accepts `image/*,video/*`:

- Android opens its photo picker only when every accepted type is an image or
  video type. File extensions such as `.heic` may make it open the general file
  chooser instead, so none are listed.
- iOS Safari sends original HEIC photos only when `accept` is empty or includes
  `image/*`. Without the wildcard (for example, `image/heic` alone or
  `image/jpeg,image/png`), iOS may convert photos to JPEG.

### Slide shows

Each gallery can have a public slide show at
`/invites/{event slug}/galleries/{gallery slug}/`, for a TV or projector at the
event. It is off until the admin checks "Public slide show" in the gallery's
settings. Anyone with the link can then watch every upload in the gallery,
whatever its `visibility`, with the uploader's name. Turning it off makes the
page and its files return 404 right away. Changing the event's or gallery's
slug changes the link.

- "Start slide show" enters full screen. Browsers only allow full screen after
  a click or key press. The button is selected when the page opens, so OK on a
  TV remote presses it.
- Photos slowly zoom and pan (Ken Burns) for the gallery's "Seconds per photo",
  then dissolve into the next item over 2 seconds.
- Videos play muted from the start. The next item starts dissolving in 2
  seconds before a video ends.
- Videos play from a copy that Cloudflare Media Transformations makes: H.264,
  no sound, at most 1920 pixels on the longer side. Phone videos are often
  10-bit HDR HEVC with a rotation flag, which TV browsers show black, sideways,
  or squeezed. Cloudflare's limits apply: originals over 100 MB cannot be
  converted (they are skipped), and copies stop at 60 seconds. Copies are made
  on first play and cached. Each second of copy counts as one transformation
  per month (5,000 free, then $0.50 per 1,000). Running locally, the slide show
  plays the originals.
- The order is random, and nothing repeats until everything has been shown.
- Every minute, it checks for changes: new uploads join the current round, and
  deleted ones leave.
- Files the browser cannot show are skipped, for example HEIC photos outside
  Safari, or videos Cloudflare cannot convert.
- "Shared by {name}" shows in the lower right.

There are no controls once it starts: it plays on its own. Key presses are not
used, because the Samsung TV browser does not pass the remote's buttons to the
page.

Errors are JSON:API error objects with `source.pointer`. Unsupported query
parameters return 400, wrong media types return 406 or 415, and client-generated
IDs return 403.

Example:

```sh
curl -u jeremiah:$ADMIN_PASSWORD https://www.jeremiahlee.com/invites/api/events \
  -H 'content-type: application/vnd.api+json' \
  -d '{"data":{"type":"events","attributes":{"title":"Winter Solstice Dinner",
       "dateStart":"2026-12-21T18:30:00+01:00","dateEnd":"2026-12-21T23:00:00+01:00"}}}'
```

## Local development

All commands run from this `invites/` folder.

### One-time setup

```sh
npm install
cp .dev.vars.example .dev.vars   # sets ADMIN_PASSWORD (and optionally fastmail_jmap_send) for local use
npm run db:migrate:local         # creates or updates the local D1 database
```

The local database is a SQLite file under `.wrangler/`, separate from
production. Run `npm run db:migrate:local` again whenever a new file appears in
`migrations/`.

### Dev server (hot reload)

```sh
npm run dev
```

1. Open <http://localhost:5173/invites/admin> and sign in with the
   `ADMIN_USERNAME` from `wrangler.jsonc` and the password from `.dev.vars`.
2. Create an event, then use "Invite someone" to create an invitation.
3. Open the invitation link (`http://localhost:5173/invites/{id}`) in a
   **private window**. Browsers keep sending the admin's Basic auth login to
   the same site, so a normal window acts as the admin, not the guest.

### Production build

```sh
npm run build
npm run preview                  # http://localhost:4173/invites
```

This runs the built Worker in workerd, the Cloudflare runtime, with the strict
content security policy and CSRF checks. Because of the routes in
`wrangler.jsonc`, invitation links on the admin page use `www.jeremiahlee.com`
here; replace it with `localhost:4173` to open them locally.

### Other useful commands

| Command | What it does |
| --- | --- |
| `npm run check` | Type-checks everything |
| `npm run gen` | Updates `worker-configuration.d.ts` after changing `wrangler.jsonc` |
| `curl -u USER:PASSWORD http://localhost:5173/invites/api/events` | Calls the JSON:API directly |
| `npx wrangler d1 execute invites --local --command "SELECT * FROM invitations"` | Shows the stored data |
| `rm -rf .wrangler/state && npm run db:migrate:local` | Starts over with an empty local database |

To sign out of the admin, close the browser (Basic auth logins last until the
browser restarts), or use a private window for each role.

## First deployment

```sh
npx wrangler d1 create invites       # copy database_id into wrangler.jsonc
npx wrangler r2 bucket create invites-media
npm run db:migrate:remote
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put fastmail_jmap_send
npm run build && npm run deploy
```

For slide show videos, enable Media Transformations for the jeremiahlee.com
zone: open <https://dash.cloudflare.com/?to=/:account/stream/video-transformations>,
select the zone, then Enable.

To deploy on every push to `main`, connect the repository with Workers Builds
(Workers & Pages → invites → Settings → Builds):

- Root directory: `invites`
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`
- Build watch paths: include `invites/*`

New migrations in `migrations/` are not applied automatically; run
`npm run db:migrate:remote` before deploying code that needs them.

The admin's zip download computes each file's CRC-32 as it streams. That
counts as Worker CPU time, roughly 1 second per GB. If large galleries fail to
download, raise `limits.cpu_ms` in `wrangler.jsonc` (Workers Paid plan).

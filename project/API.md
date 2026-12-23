# LabShaib REST API — Group Project

Base URL: `/api` (Docker: `http://localhost:8080/api`; dev: `http://localhost:4000/api`).
All bodies are JSON. Responses use one envelope:

```jsonc
// success
{ "ok": true, "data": { ... }, "meta": { ... } }        // meta is optional
// failure
{ "ok": false, "error": { "code": "SLOT_CONFLICT", "message": "…", "fields": { "cmsId": "…" }, "details": { ... } } }
```

## Authentication

`POST /api/auth/login` sets the JWT in an **HttpOnly, SameSite=Strict** cookie named `ls_token` (8 h).
Every other endpoint reads that cookie. API clients may send `Authorization: Bearer <token>` instead.
The user is re-loaded from MongoDB on each request, so role or lab changes take effect at once.

- **student**: browse, book (own CMS only), cancel own, join or leave waitlists, view own passes
- **instructor**: everything in **their own lab only**: approve or reject, check out, inspect returns, equipment CRUD, lab analytics
- **superadmin**: labs CRUD, appoint and reassign instructors, campus analytics, view any pass

## Status codes used

- **200**: Read or update succeeded
- **201**: Created (`Location` header set): register, lab, equipment, reservation, waitlist entry, instructor
- **204**: Deleted, or logged out (no body)
- **400**: Malformed JSON, invalid ObjectId, unknown filter value
- **401**: No token, expired or forged token, wrong credentials (`INVALID_CREDENTIALS`)
- **403**: Wrong role (`FORBIDDEN`), another lab (`OUT_OF_SCOPE`), not your record (`NOT_OWNER`), CMS mismatch (`OWNERSHIP_MISMATCH`)
- **404**: Record or route not found
- **409**: Slot taken (`SLOT_CONFLICT`), `ALREADY_BOOKED`, `UNDER_MAINTENANCE`, `INVALID_TRANSITION`, `OVERDUE_ITEM`, `TOO_EARLY`, `COLLECTION_OVER`, `NO_UNIT_READY`, `LAST_UNIT`, duplicates, `LAB_NOT_EMPTY`, `HAS_ACTIVE_BOOKINGS`, `SLOT_AVAILABLE`, `WAITLIST_LIMIT`
- **413**: Body larger than 20 kB
- **422**: Validation failed (`VALIDATION_FAILED` with `fields`), `QUOTA_EXCEEDED`, `PAST_SLOT`, `OUTSIDE_HOURS`, `INVALID_SEQUENCE`, `TOO_SHORT`
- **429**: More than 20 login or register attempts per 15 min per IP
- **500**: Unexpected error (no stack trace leaked)

---

## Auth — `/api/auth`

- `POST /register` (public): body `name, email, cmsId (6 digits), department, password (8+, upper, lower, digit)`. 201 `{ user }` + cookie
- `POST /login` (public): body `email, password`. 200 `{ user }` + cookie · 401
- `POST /logout` (public): 204, cookie cleared
- `GET /me` (any): 200 `{ user }` (lab populated)

## Labs — `/api/labs`

- `GET /` (any): Labs with `assetCount, totalUnits, freeUnits, utilization, instructors[]`
- `POST /` (superadmin): `code (LAB-NN), name, room, school, capacity, openTime, closeTime` → 201 · duplicate 409
- `PUT /:id` (superadmin): Same fields except `code`
- `DELETE /:id` (superadmin): 204 · 409 `LAB_NOT_EMPTY` / `LAB_HAS_STAFF`

## Instructors — `/api/users` (superadmin)

- `GET /instructors`
- `POST /instructors`: body `name, email, staffId, labId, password` → 201 (password bcrypt-hashed)
- `PATCH /instructors/:id/lab`: body `labId` → 200

## Equipment — `/api/equipment`

- `GET /?q=&lab=&category=&status=&clearance=&scope=mine&sort=` (any): `{ items, total, kpis }`. `q` is a case-insensitive, regex-escaped match on name, specs, tag and category. `sort` = `name`, `available`, `newest` or `tag`
- `GET /:id` (any): One item
- `GET /:id/schedule?date=YYYY-MM-DD` (any): `bands` (units in use and free, by time), `slots` (bookings, CMS masked), `workingQty`, waitlist count
- `POST /` (instructor): `name, tag, category, totalQty, clearance, specs`. The lab is taken from the token user, never from the body
- `PUT /:id` (instructor (own lab)): Cannot drop `totalQty` below the units booked at the same time plus those on open tickets (422). Adding units promotes waiting students (`meta.promotedFromWaitlist`)
- `DELETE /:id` (instructor (own lab)): 204 · 409 if it has active bookings
- `GET /:id/image?v=<version>` (any): The product photo (`Cache-Control: immutable`). 404 when there is none. Items expose `imageUrl` (or `null`)
- `PUT /:id/image` (instructor (own lab)): `{ "image": "data:image/webp;base64,..." }`. JPEG/PNG/WebP only, content must match the type, ≤ 1 MB decoded, SVG refused → 422 `fields.image`
- `DELETE /:id/image` (instructor (own lab)): 204. The item falls back to its category tile

## Reservations — `/api/reservations`

- `GET /?status=&cms=&date=` (any): Scoped: a student sees their own, an instructor their lab's, the superadmin all
- `GET /check?equipmentId&date&startTime&endTime` (student): Live evaluation `{ available, code, reason, durationMinutes, unitsFree, workingQty, conflict, suggestion, requiresApproval, waitlistable }`
- `GET /:id` (owner · lab instructor · superadmin): Digital pass data
- `POST /` (student): `equipmentId, studentName, cmsId, email, department, purpose, supervisor, date, startTime, endTime, compliance: true` → 201. Status is `PENDING` for FYP/Research equipment and `CONFIRMED` otherwise
- `PATCH /:id/cancel` (owner): PENDING/CONFIRMED → CANCELLED, unit released, waitlist promoted (`meta.promotedFromWaitlist`)
- `PATCH /:id/approve` (lab instructor): PENDING → CONFIRMED (optional `note`)
- `PATCH /:id/reject` (lab instructor): `reason` (5–300 chars) required. PENDING → REJECTED, unit released, waitlist promoted
- `PATCH /:id/checkin` (lab instructor): CONFIRMED to IN-LAB. Only from 15 min before the start until 30 min after it (`TOO_EARLY`, `COLLECTION_OVER`), and only when a working unit is on the shelf (`NO_UNIT_READY`)
- `PATCH /:id/return` (lab instructor): body `condition (Pristine | Minor | Damaged), checklist: true, notes`. IN-LAB to RETURNED, with `lateMinutes` recorded. `Damaged` needs notes and opens a ticket for that unit (`meta.ticket`)

Calculated fields on each booking: `collection { opens, closes, state }` while CONFIRMED and `overdueMinutes` while IN-LAB. `?status=OVERDUE` lists units past their end time.

The server checks every minute for bookings nobody collected (`NO_SHOW`), requests nobody decided on (`EXPIRED`) and units that are late.

**Conflict response example** (`POST /api/reservations` → 409):

```json
{
  "ok": false,
  "error": {
    "code": "SLOT_CONFLICT",
    "message": "Scheduling conflict: all 2 units are reserved on 2026-12-24 during this time, including 09:00 to 11:00 (booking PASS-2026-489211-03 by CMS 489***).",
    "details": {
      "conflict": { "ref": "PASS-2026-489211-03", "startTime": "09:00", "endTime": "11:00", "cmsMasked": "489***", "status": "CONFIRMED" },
      "suggestion": { "startTime": "11:00", "endTime": "13:00" },
      "waitlistable": true
    }
  }
}
```

## Waitlist — `/api/waitlist`

- `GET /?status=` (any): Scoped like reservations. Each `WAITING` entry has a live `position`
- `POST /` (student): Same body as a booking. Allowed only when the slot is blocked (`SLOT_CONFLICT`: every unit is taken). A free slot gives 409 `SLOT_AVAILABLE`; rule violations give 422; more than 3 waits gives 409 `WAITLIST_LIMIT`
- `DELETE /:id` (owner): 204, entry marked `LEFT`

## Maintenance — `/api/maintenance`

- `GET /?status=OPEN|RESOLVED&equipment=` (instructor: own lab, superadmin: all): tickets, open ones first
- `POST /` (instructor, own lab): body `equipmentId, kind (Damage | Calibration | Service), units, description`. 201. Units must be on the shelf (422). `meta.bookingsAtRisk` lists bookings that no longer fit; those students are notified
- `PATCH /:id/resolve` (instructor, own lab): body `outcome (Repaired | WrittenOff), resolution`. `Repaired` serves the waitlist, `WrittenOff` lowers `totalQty`. 409 `LAST_UNIT` when no unit would be left

## Notifications — `/api/notifications`

Every user sees only their own.

- `GET /`: `{ items, unread }`, newest 30
- `PATCH /:id/read`: mark one as read. Someone else's is a 404
- `PATCH /read-all`: mark all as read

## Reports — `/api/reports`

Superadmin sees every lab, an instructor only their own, a student gets 403. `from` and `to` are dates, at most 366 days apart (422), and default to the last 30 days.

- `GET /usage?from=&to=`: `{ rows, totals }`, one row per asset
- `GET /usage.csv?from=&to=`: the same rows as a file
- `GET /bookings.csv?from=&to=`: every booking in the range

## Analytics — `/api/analytics/summary`

`superadmin` → campus-wide, `instructor` → own lab, `student` → 403.
Returns `totals` (bookings, active, pendingApproval, waiting, bookedHours, avgSessionHours, damageRate, avgDecisionHours, noShows, overdue, lateReturns),
`labUtilization[]`, `busyHours[]` (08–17), `dailyTrend[]` (today ± 7 days), `returnConditions[]`, `statusBreakdown[]`, `topEquipment[]`.
Every value comes from MongoDB aggregation pipelines at request time.

## Health

`GET /api/health` → 200 `{ db: "connected" }`, or 503 while the database is down.

## curl walkthrough

```bash
B=http://localhost:8080/api
curl -s -c jar -H "Content-Type: application/json" \
     -d '{"email":"mbutt.se15@seecs.edu.pk","password":"LabShaib@2026"}' $B/auth/login
curl -s -b jar "$B/equipment?q=fpga"
curl -s -b jar -X POST -H "Content-Type: application/json" -d '{"name":"x"}' $B/equipment   # 403 FORBIDDEN (student)
curl -s $B/reservations                                                                    # 401 UNAUTHENTICATED
```

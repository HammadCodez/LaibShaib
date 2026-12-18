# LabShaib — Assignment 2: PHP + Fetch Application

**Course:** CS344 — Web Engineering (2026) · **Assignment 2 (30 marks)**
**Student:** Muhammad Hammad Butt · **CMS ID:** 501399 · **Section:** SE15B · NUST SEECS
**Assigned Idea:** #04 — Lab Equipment Reservation
**Assigned rule / data variant:** Conflict-free slot booking with a **4.0-hour anti-hogging quota** per session, plus **scoped lab-instructor authority** (an instructor can only manage their own lab's equipment).

Assignment 2 extends the **same** Assignment 1 application (same user problem, same records: labs, equipment, reservations, and the same visual identity) with a PHP 8.5 server, an SQLite database accessed through PDO, JSON endpoints, and asynchronous Fetch interaction.

---

## 1. What changed from Assignment 1

| Concern | Assignment 1 | Assignment 2 |
| :--- | :--- | :--- |
| Data | In-memory JS arrays (lost on reload) | **SQLite** database (`database/labshaib.sqlite`) via **PDO** |
| Conflict / quota rule | Client JS only | **Re-checked on the server** inside a write transaction; client check is just a preview |
| Filtering | `Array.filter` in browser | `GET api/equipment.php?q=&lab=&status=&clearance=`, prepared `LIKE` queries |
| Who am I? | JS variable | **Server session** (`$_SESSION['user_id']`), regenerated on role switch |
| Mutations | Direct state edits | `fetch` + `async/await` → JSON endpoints, **CSRF token** header on every POST/PUT/PATCH/DELETE |
| UI states | Empty state | **Loading** spinner, **success** toasts, **empty** state, **error** state with Retry, inline 422 field errors |
| Browser storage | None | `localStorage` holds **only** the branding colour preference (non-sensitive) |

---

## 2. Architecture

```
assignment-2/
├── index.html            Same semantic UI as A1 (+ loading/error/toast regions)
├── styles.css            Same design system (+ Fetch state styles)
├── app.js                Fetch/async-await client — renders API JSON only
├── pass.php              Server-rendered printable pass (htmlspecialchars-encoded, ownership-checked)
├── api/
│   ├── bootstrap.php     Session hardening, PDO, JSON helpers, CSRF, role guards, Validator
│   ├── session.php       GET persona + CSRF token · POST switch persona · DELETE sign out
│   ├── labs.php          GET labs · POST commission (superadmin) · DELETE decommission empty lab
│   ├── equipment.php     GET filtered catalogue · POST/PUT/PATCH/DELETE (instructor, own lab only)
│   └── reservations.php  GET role-scoped list · GET ?check=1 live availability · POST book · PATCH cancel/checkin/return
└── database/
    ├── schema.sql        Tables + CHECK constraints + foreign keys + indexes
    ├── seed.sql          The same 4 labs, 8 equipment records, 3 bookings and personas from A1
    └── init.php          CLI: drop and rebuild the database from schema + seed
```

### Schema (SQLite)

| Table | Key columns | Integrity rules |
| :--- | :--- | :--- |
| `labs` | `id` (LAB-NN), name, room, school, engineer_name, capacity, open_time, close_time | `CHECK id GLOB 'LAB-[0-9][0-9]'` |
| `users` | id, name, role, cms_id, lab_id | role ∈ {student, instructor, superadmin}; 6-digit CMS |
| `equipment` | id, tag (unique), name, category, lab_id → labs, total_qty, available_qty, status, clearance, specs | `available_qty ≤ total_qty`, status/clearance enums, FK `RESTRICT` |
| `reservations` | id, ref, equipment_id → equipment, user_id → users, date, start_time, end_time, duration_minutes, status, return_condition | `end_time > start_time`, `duration_minutes BETWEEN 15 AND 240` |

### JSON contract

Success: `{"ok": true, "data": …}` · Failure: `{"ok": false, "error": {"code", "message", "fields"?, "details"?}}`
HTTP codes used: `200, 201, 400, 401, 403, 404, 405, 409, 422, 500`.

---

## 3. Security and validation (rubric: 8 marks)

* **Prepared statements everywhere:** every query that contains user input uses `PDO::prepare` with named parameters (`ATTR_EMULATE_PREPARES = false`). No string-concatenated SQL.
* **Server-side validation:** the `Validator` class in `api/bootstrap.php` checks required fields, lengths, regex (CMS `^[0-9]{6}$`, asset tag `^NUST-[A-Z]+-EQ-[0-9]{3}$`, lab code `^LAB-[0-9]{2}$`), enums (department, purpose, category, clearance), integer ranges, real calendar dates and `HH:MM` times. Business rules run on the server too: end time after start time, max 4.0h, no past slots, inside lab operating hours, not under maintenance, and no overlap (`StartA < EndB AND EndA > StartB`).
* **Output encoding:** the client inserts API data through `escapeHtml()` or `textContent`. `pass.php` encodes every value with `htmlspecialchars(…, ENT_QUOTES | ENT_HTML5)` and sends a CSP header. JSON is emitted with `JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_QUOT`.
* **CSRF:** a 256-bit token is created per session (`random_bytes`), delivered by `GET api/session.php`, sent as an `X-CSRF-Token` header and compared with `hash_equals`. The cookie is `HttpOnly` and `SameSite=Strict`.
* **Session ownership:**
  * A student can only book under **their own** CMS ID (403 `OWNERSHIP_MISMATCH` otherwise) and can only cancel **their own** bookings (403 `NOT_OWNER`).
  * An instructor's lab is taken **from the session, never from the request**. Editing, retiring or toggling equipment in another lab returns 403 `OUT_OF_SCOPE`, as does checking in or inspecting another lab's booking.
  * Only the superadmin can commission or decommission labs.
  * `session_regenerate_id(true)` runs on every persona switch (prevents session fixation).
* **Race safety:** booking runs inside `BEGIN IMMEDIATE`, so two simultaneous requests cannot both claim the same slot.
* **No credentials:** the role switcher is a simulated sign-in for the three personas, as the project brief requires. The database file is generated locally and git-ignored.

---

## 4. Setup and run (exact steps)

**Requirements:** PHP **8.5** with the `pdo_sqlite` and `mbstring` extensions enabled. No Composer, Node or web server needed.

```bash
# 1. Clone and enter the Assignment 2 folder
git clone https://github.com/HammadCodez/LaibShaib.git
cd LaibShaib/assignment-2

# 2. (Optional) build/reset the database. It is also auto-created on the first API request.
php database/init.php

# 3. Start PHP's built-in server
php -S localhost:8000

# 4. Open http://localhost:8000 in Chrome / Edge / Firefox
```

**Windows:** `winget install PHP.PHP.8.5`. Then, in the PHP folder, copy `php.ini-development` to `php.ini` and uncomment `extension_dir = "ext"`, `extension=pdo_sqlite` and `extension=mbstring`.
**One-liner without editing php.ini:** `php -d extension=pdo_sqlite -d extension=mbstring -S localhost:8000`

> Assignment 2 needs a PHP runtime, so it cannot run on the static Vercel deployment used for Assignment 1. It is demonstrated by running locally with the steps above.

---

## 5. Test cases (rubric: schema, tests and error handling)

Each case below was executed against the running server with `curl` and in the browser. Replace `$T` with the `csrfToken` from `GET /api/session.php`, and reuse the same cookie jar (`-b jar -c jar`).

| # | Case | Request | Expected | Observed |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Missing / invalid input** | `POST /api/reservations.php` with `{"cmsId":"12ab"}` | `422 VALIDATION_FAILED` with a message per field | PASS: 422; per-field errors for `cmsId`, `email`, `date`, `startTime`, `compliance`, … |
| 2 | **Missing CSRF token** | `POST /api/reservations.php` without `X-CSRF-Token` | `403 CSRF_INVALID` | PASS: 403 |
| 3 | **Successful create** | Valid booking for EQ-006, tomorrow 11:00–13:00 | `201` + `PASS-2026-501399-NN`; available units drop by 1 | PASS: 201; catalogue shows one fewer unit |
| 4 | **Successful update** | As instructor: `PATCH /api/equipment.php?id=7 {"action":"toggleMaintenance"}`, plus `PUT` edit via the Edit modal | `200`, status changes to `Maintenance` and is persisted | PASS: 200; persists after reload |
| 5 | **Unauthorized: out-of-scope** | Instructor (LAB-01) does `PATCH /api/equipment.php?id=1` (a LAB-02 asset) | `403 OUT_OF_SCOPE` | PASS: 403 "This asset belongs to Circuits & Telecom Lab…" |
| 6 | **Invalid operation: slot conflict** | Book EQ-006 tomorrow 10:00–12:00 (overlaps the 09:00–11:00 seed booking) | `409 SLOT_CONFLICT` with masked CMS `489***` and suggestion `11:00–13:00` | PASS: 409; UI offers a one-click "Use earliest free window" |
| 7 | **Quota rule** | 11:00–16:00 (5h) | `422 QUOTA_EXCEEDED` | PASS: blocked, quota meter turns red |
| 8 | **Ownership** | Student books with `cmsId: "501140"` (another student) | `403 OWNERSHIP_MISMATCH` | PASS: 403 |
| 9 | **Invalid transition** | Cancel a booking that is already `IN-LAB` | `409 INVALID_TRANSITION` | PASS: 409 |
| 10 | **Server-side validation behind the browser** | Remove the `pattern` attribute in DevTools, save tag `bad-tag` | Server rejects even though browser validation was bypassed | PASS: 422 shown inline under the field (screenshot 06) |

Example:

```bash
curl -s -c jar -b jar http://localhost:8000/api/session.php          # read csrfToken
curl -s -b jar -X POST http://localhost:8000/api/reservations.php \
     -H "X-CSRF-Token: $T" -H "Content-Type: application/json" -d '{"cmsId":"12ab"}'
```

---

## 6. Screenshots

| | |
| :-: | :-: |
| ![Catalogue loaded via Fetch](assets/screenshots/01-catalogue-from-api.png) Catalogue loaded from `api/equipment.php` | ![Conflict](assets/screenshots/02-server-conflict-suggestion.png) Server conflict check + earliest free window |
| ![Quota](assets/screenshots/03-quota-exceeded.png) 4.0h quota enforced by the server | ![Created](assets/screenshots/04-reservation-created.png) Reservation persisted (201) + digital pass |
| ![Instructor](assets/screenshots/05-instructor-scoped-crud.png) Instructor scoped CRUD (Edit / Retire / Maintenance) | ![422](assets/screenshots/06-server-validation-422.png) Server-side 422 shown inline |

---

## 7. Walkthrough (live demo order)

1. `php -S localhost:8000` → open the app. Catalogue, KPIs and passes load through Fetch (spinner, then cards).
2. Type in search: the server filters with prepared `LIKE`. Type `zzzz` to show the **empty** state and Reset.
3. Reserve the **Saleae Logic Analyzer** tomorrow 10:00–12:00 → **conflict** with the masked CMS. Click the suggested window, accept the policy, submit → **201**, digital pass appears, KPIs update without a page reload.
4. Click **Printable (Server)** on a pass → `pass.php` renders HTML-encoded output.
5. Switch to **Lab Instructor** (server session changes) → Check Out → Inspect Return; Edit an asset; Log Maintenance.
6. Stop the PHP server and press **Retry** → **error** state with a clear message.
7. Switch to **Super Admin** → commission `LAB-05`, then decommission it.

**Likely live change:** change the quota from 4h to 3h by editing `MAX_SESSION_MINUTES` in `api/bootstrap.php` (180) and the `BETWEEN 15 AND 240` check in `schema.sql`, then run `php database/init.php`.

---

## 8. AI assistance and attribution

* AI assistance: Claude (Anthropic) via Claude Code was used to help scaffold the PHP endpoints, the Fetch client refactor, and this README. I reviewed, ran and tested all code.
* No third-party PHP or JS libraries, frameworks or CSS frameworks are used. UI markup and styles are reused from my own Assignment 1.
* No credentials or private data are committed. The SQLite file is generated locally and git-ignored.

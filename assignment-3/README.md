# LabShaib — Assignment 3: Full-stack MERN Application

**Course:** CS344 — Web Engineering (2026) · **Assignment 3 (40 marks)**
**Student:** Muhammad Hammad Butt · **CMS ID:** 501399 · **Section:** SE15B · NUST SEECS
**Assigned idea:** #04 — Lab Equipment Reservation
**Assigned rule / data variant:** Conflict-free slot booking with a **4.0-hour anti-hogging quota** per session, plus **scoped lab-instructor authority** (an instructor can manage only their own lab).

Assignment 3 rebuilds the same LabShaib application (same user problem, same labs, equipment, reservations and brand) on **React + Express + MongoDB**. It adds real authentication with role-aware access, and new features beyond Assignment 2.

| Stage | Folder | Stack |
| :-- | :-- | :-- |
| A1 | [`../assignment-1`](../assignment-1) | Semantic HTML, CSS, vanilla JS (in-memory) |
| A2 | [`../assignment-2`](../assignment-2) | PHP 8.5 + PDO SQLite + Fetch |
| **A3** | `assignment-3/` | **React 19 (Vite) · Express 5 · MongoDB 8 (Mongoose 9) · JWT** |

---

## 1. What is new compared with Assignment 2

| Area | Assignment 2 | Assignment 3 |
| :-- | :-- | :-- |
| Identity | Role switcher (simulated personas) | **Register / login** with bcrypt-hashed passwords and a JWT in an HttpOnly cookie |
| Authorization | Session persona | **Role checks + ownership + lab scope on every route**, enforced on the server |
| Storage | SQLite tables | **MongoDB collections** with Mongoose schema validation, indexes and transactions |
| UI | Vanilla DOM rendering | **React components** (reusable `Button`, `Field`, `Modal`, `KpiCard`, `StatusBadge`, `EmptyState`, `ErrorState`, …) |
| **New feature 1** | — | **Approval workflow**: FYP/Research equipment is booked as `PENDING`, and only that lab's instructor can approve, or reject with a reason |
| **New feature 2** | — | **Waitlist with auto-promotion**: join the queue for a taken slot; when it frees (cancel, reject, return, or end of maintenance), the first student whose window fits is booked automatically |
| **Summary view** | KPI cards | **Analytics dashboard** built on MongoDB aggregation pipelines: utilisation per lab, busiest hours, 14-day trend, damage rate, top equipment and lifecycle. Campus-wide for the Super Admin, lab-scoped for instructors |
| Search / filter | `LIKE` queries | Keyword (regex-escaped) + lab + category + status + clearance + sort, **synced to the URL** |
| Equipment photos | — | **Optional product photo** per asset: resized in the browser, type-checked on the server (JPEG/PNG/WebP, magic bytes, ≤ 1 MB, SVG refused), stored in MongoDB, and served from a cached, versioned URL. Without a photo, a solid category tile is shown |
| Look and feel | Single light theme | **Light, dark and system themes**, a floating navbar, picture-led equipment cards, solid status colours, a role-aware footer and subtle motion (reduced-motion respected) |
| Tests | Manual curl table | **37 automated API tests** (`node:test` + supertest + in-memory MongoDB replica set) |

Carried forward unchanged in behaviour: the conflict rule `StartA < EndB AND EndA > StartB`, the 4.0 h quota, the 15 min minimum, no past slots, lab opening hours, the maintenance block, the earliest-free-window suggestion, the masked CMS in conflict messages, check-out → return inspection (Damaged → Maintenance), and decommissioning only empty labs.

---

## 2. Architecture

```
assignment-3/
├── docker-compose.yml        mongo (replica set) + api + web (nginx)
├── .env.example              every setting the stack reads (copy to .env, never commit .env)
├── API.md                    full REST reference
├── server/                   Express REST API
│   ├── src/app.js            helmet, CORS, JSON limit, routes, central error handler
│   ├── src/server.js         config check → Mongo connect → optional seed → listen
│   ├── src/config/env.js     validated environment config (refuses a weak JWT secret)
│   ├── src/middleware/       auth.js (JWT cookie/Bearer, requireRole) · errors.js (JSON envelope)
│   ├── src/models/           Lab, User, Equipment, Reservation, WaitlistEntry, Counter
│   ├── src/services/         scheduling.js (slot engine, transactions, auto-promotion) · validators.js
│   ├── src/routes/           auth, labs, users, equipment, reservations, waitlist, analytics
│   ├── src/seed/             same records as A1/A2 + approval, waitlist and history data
│   └── test/                 auth.test.js · domain.test.js
└── client/                   React app (Vite)
    ├── src/api/client.js     fetch wrapper → ApiError(status, code, fields, details)
    ├── src/context/          AuthContext (session), ToastContext (success/error live region)
    ├── src/hooks/            useResource (loading / error / data / reload), useDebounced
    ├── src/components/       ui.jsx, Modal.jsx, Layout.jsx
    ├── src/features/         booking (modal + day timeline), equipment, analytics (SVG charts)
    ├── src/pages/            Login, Register, Catalogue, MyBookings, Pass, LabDesk, Admin, NotFound
    └── src/styles/           tokens.css (A1/A2 design tokens) · base · components · pages
```

The client and API share **one origin**: nginx proxies `/api` in Docker, and Vite proxies it in development. That lets the auth cookie be `SameSite=Strict`, which blocks cross-site request forgery without a separate CSRF token.

### PHP data model → MongoDB collections

| A2 SQLite table | A3 MongoDB collection | Mapping notes |
| :-- | :-- | :-- |
| `labs` (`id` = `LAB-01` PK) | `labs` | `_id` ObjectId; the human code moves to `code` (unique index, `^LAB-\d{2}$`). `engineer_name` is dropped: the in-charge is now a real `users` document pointing to the lab |
| `users` (personas, no password) | `users` | Adds `email` (unique), `passwordHash` (bcrypt, `select:false`) and `department`. `cmsId` is required for students (partial unique index); `lab` (ObjectId → labs) is required for instructors |
| `equipment` (`lab_id` FK) | `equipment` | `lab` ObjectId ref; `tag` unique; enums for category, status and clearance; validator `availableQty ≤ totalQty`. Adds `bookingSeq` (transaction write-lock) |
| `reservations` (`equipment_id`, `user_id` FK) | `reservations` | Refs `equipment`, `lab` (denormalised for scoped queries) and `user`. Snapshots `equipmentName`/`equipmentTag` so history survives retirement. `startMinutes`/`endMinutes` are derived so the overlap test runs as a Mongo query. Status adds `PENDING` and `REJECTED`; adds an embedded `decision {by, at, reason}` and the `checkedInAt`/`returnedAt` timestamps |
| SQLite `CHECK`s | Mongoose validators | `end > start`, 15–240 min, regex patterns and enums move into the schema, so the database rejects bad data even if a route forgets |
| `AUTOINCREMENT` | `counters` | Atomic `$inc` sequence for `PASS-YYYY-CMS-NN` references |
| `BEGIN IMMEDIATE` | Multi-document transaction | Each booking also writes its equipment document, so two concurrent bookings collide and one retries, then sees the conflict (409). Covered by a test |
| — | `waitlistentries` *(new)* | Queue entry with a partial unique index (one `WAITING` entry per student, item and window) and status `WAITING → PROMOTED / LEFT / EXPIRED` |

---

## 3. Authentication, authorization and safe configuration

* **Passwords:** bcrypt with cost 12. Never returned (`select:false` + `toJSON` strip). The policy (8–72 chars, upper, lower, digit) is checked on the server.
* **Sessions:** a JWT (HS256, 8 h) in an `HttpOnly; SameSite=Strict` cookie, so page scripts cannot read it, and it is never put in localStorage. Logout clears it. Forged or expired tokens give 401.
* **Every request reloads the user from MongoDB**, so a reassigned instructor's scope changes immediately.
* **Role and ownership checks** (all on the server; the React route guards are only for user experience):
  * students book only under their own CMS ID (`403 OWNERSHIP_MISMATCH`), and cancel or view only their own bookings (`403 NOT_OWNER`);
  * instructors' lab comes from the database user, never the request. Touching another lab's equipment or bookings gives `403 OUT_OF_SCOPE`;
  * only the superadmin manages labs and instructors; analytics are refused to students.
* **Input safety:** every user value is coerced to a string or ObjectId before it reaches a query (NoSQL-operator injection is tested), search text is regex-escaped, JSON bodies are capped at 20 kB, and Mongoose `strictQuery` is on.
* **Hardening:** `helmet` headers, a CSP from nginx, CORS limited to `CLIENT_ORIGIN`, login and register rate-limited (429), and errors without stack traces.
* **Secrets:** `JWT_SECRET`, `MONGODB_URI` and the demo password come only from environment variables. `.env` is git-ignored; `.env.example` documents them. The API **refuses to start** with a missing or short JWT secret, or with the development secret in production.

---

## 4. Setup and run

### Option A — Docker (recommended, one command)

Requirements: Docker Desktop.

```bash
git clone https://github.com/HammadCodez/LaibShaib.git
cd LaibShaib/assignment-3
cp .env.example .env            # then put a long random value in JWT_SECRET
docker compose up --build       # first run builds images and seeds the demo data
```

Open **http://localhost:8080**. Stop with `Ctrl+C`; reset all data with `docker compose down -v`.
To reseed while running: `docker compose exec api node src/seed/run.js`.

### Option B — Node locally

Requirements: Node 22+ and a MongoDB **replica set** (transactions need one): Atlas, or `docker compose up mongo`.

```bash
# API
cd assignment-3/server
npm install
# create server/.env with at least:
#   MONGODB_URI=mongodb://localhost:27018/labshaib?replicaSet=rs0&directConnection=true
#   JWT_SECRET=<64 random chars>
#   SEED_ON_START=true
npm run dev                     # http://localhost:4000/api/health

# Client (second terminal)
cd assignment-3/client
npm install
npm run dev                     # http://localhost:5173 (proxies /api → :4000)
```

### Demo accounts (seeded; every account uses `SEED_DEMO_PASSWORD`, default `LabShaib@2026`)

| Role | Email | Scope |
| :-- | :-- | :-- |
| Student | `mbutt.se15@seecs.edu.pk` | CMS 501399 |
| Student | `amalik.ee12@seecs.edu.pk` · `dkhan.cs14@seecs.edu.pk` | CMS 501140 · 489211 |
| Lab In-Charge | `asif.bilal@seecs.edu.pk` | LAB-01 Embedded Systems |
| Lab In-Charge | `maria.siddiqui@seecs.edu.pk` | LAB-02 Circuits & Telecom |
| Lab In-Charge | `zeeshan.tariq@seecs.edu.pk` | LAB-03 AI & Robotics (has a pending approval) |
| Lab In-Charge | `bilal.farooq@seecs.edu.pk` | LAB-04 FabLab |
| Super Admin | `labs.dean@seecs.edu.pk` | Campus |

The login page has one-click demo buttons. These are demo-only credentials for local data, not real accounts.

---

## 5. Tests

```bash
cd assignment-3/server
npm test        # starts a throw-away in-memory MongoDB replica set; no setup needed
```

**37 tests, all passing**, grouped as:

| Group | Normal cases | Unauthorized / invalid cases |
| :-- | :-- | :-- |
| Auth | register (201, bcrypt `$2b$12$`, HttpOnly cookie), login → me → logout | 422 per-field, 409 duplicate CMS, same 401 for wrong password / unknown email, NoSQL injection, 401 no token, 401 forged JWT |
| HTTP | — | 404 JSON route, 400 bad JSON, 400 bad id, 404 missing record |
| Equipment | search + filters, instructor create (lab forced to own), edit, maintenance | 403 student create, 403 `OUT_OF_SCOPE` edit/maintain/retire, 422 schema validation, 409 retire with bookings |
| Photos | upload → versioned `imageUrl` in the catalogue → image served (200, immutable cache) → delete (204, then 404) | 403 student, 403 `OUT_OF_SCOPE` other lab, 401 signed out, 422 SVG / spoofed type / over 1 MB / not a string |
| Reservations | 201 booking reduces units, check-out → damaged return → Maintenance | 409 conflict with masked CMS + suggestion, 422 quota/sequence/past/hours, 422 missing fields, 409 maintenance, 403 CMS mismatch, 403 cancel/view/check-in others', 409 invalid transitions, **race: 2 parallel bookings → one 201 + one 409** |
| Approval *(new)* | PENDING → approve by own-lab instructor, reject releases unit | 403 wrong-lab instructor, 403 student, 409 double approve, 422 no reason |
| Waitlist *(new)* | join taken slot (#1), cancel → auto-promoted booking | 409 free slot, 409 duplicate, 422 rule violation, 403 leave another's |
| Admin | commission lab, appoint instructor who can log in, campus + lab analytics | 403 instructor creates lab, 409 duplicate, 409 non-empty lab, 403 student analytics / staff list |

The UI was also driven end to end in a real browser at 1440 px, 768 px and 375 px (29 checks in light and dark themes, 0 console errors, no horizontal scroll).

---

## 6. Screenshots

| | |
| :-: | :-: |
| ![Login](screenshots/01-login.png) Sign-in with demo personas | ![Catalogue](screenshots/02-catalogue-desktop.png) Catalogue, KPIs and filters |
| ![Conflict](screenshots/04-conflict-suggestion.png) Live conflict, masked CMS, one-click free window, waitlist | ![Quota](screenshots/05-quota-exceeded.png) 4.0 h quota enforced live |
| ![Booked](screenshots/06-booking-success.png) 201: pass reference issued | ![My bookings](screenshots/07-my-bookings.png) Passes, including approval status |
| ![Waitlist](screenshots/08-waitlist.png) Waitlist position | ![Pass](screenshots/09-digital-pass.png) Printable digital pass + audit trail |
| ![Approvals](screenshots/10-instructor-approvals.png) Instructor approval queue (new) | ![Return](screenshots/11-return-inspection.png) Return inspection checklist |
| ![Desk](screenshots/12-checkin-desk.png) Scoped check-in desk | ![422](screenshots/13-equipment-422.png) Server 422 shown inline |
| ![Analytics](screenshots/14-admin-analytics.png) Campus analytics (summary view) | ![Labs](screenshots/15-admin-labs.png) Labs directory |
| ![Tablet](screenshots/17-catalogue-tablet.png) Tablet 768 px | ![Mobile](screenshots/18-booking-mobile.png) Mobile booking sheet 375 px |
| ![Dark catalogue](screenshots/20-catalogue-dark.png) Dark theme catalogue | ![Dark login](screenshots/22-login-dark.png) Dark theme sign-in |
| ![Dark bookings](screenshots/21-bookings-dark.png) Dark theme bookings and footer | ![Mobile nav](screenshots/19-mobile-nav.png) Mobile navigation |

---

## 7. Walkthrough (demo order, about 6 minutes)

1. `docker compose up --build` → http://localhost:8080. Open `/catalogue` signed out, and you are redirected to `/login` (route guard). Try a wrong password → 401 message.
2. **Student** (demo button). Search `fpga`, then `zzzz` → empty state → Reset. Filter Clearance = FYP/Research; the URL updates.
3. Reserve **Saleae Logic Pro 16**, tomorrow 10:00–12:00 → live **conflict** with `489***` on the timeline. Try 09:00–14:00 → **quota** error. Click **Use 11:00–13:00**, accept the policy, confirm → **201** and pass reference.
4. Reserve 09:00–11:00 again → **Join waitlist** (#1). Reserve the **Meta Quest 3** → *Request approval* → `PENDING`.
5. **My bookings** → Upcoming / Waitlist / History → open the **digital pass** → Print.
6. Sign in as **Engr. Zeeshan Tariq** (LAB-03) → **Approvals** → reject one with a reason, approve the other.
7. Sign in as **Engr. Asif Bilal** (LAB-01) → **Check-in desk** → Check out → **Inspect return** (checklist, Damaged → asset goes to Maintenance). In **Inventory**, add or edit an asset and attach a product photo (it appears on the catalogue card). Then show the server 403 for another lab's asset with `curl` (see `API.md`).
8. **Super Admin** → **Campus analytics** → Laboratories (commission `LAB-05`, decommission it) → Lab in-charges (appoint, reassign).
9. Switch the theme (sun/moon in the navbar, or Light / Dark / System in the footer).
10. `cd server && npm test` → 37 passing.

**Likely live change:** "change the quota from 4 h to 3 h". Edit `MAX_SESSION_MINUTES` in `server/src/utils/time.js` and in `client/src/utils/format.js` (240 → 180), then `docker compose up --build`. The server messages, the Mongoose validator and the client quota meter all read that constant.

---

## 8. Deployment

Runs locally with Docker, as described above. For hosting, the API is an importable Express app (`src/app.js` has no `listen`), and the client is a static Vite build. Point `MONGODB_URI` at MongoDB Atlas (which supports transactions), set `JWT_SECRET`, `CLIENT_ORIGIN` and `COOKIE_SECURE=true` in the host's environment settings, and serve the client and `/api` from the same domain.

## 9. AI assistance and attribution

* **AI assistance:** Claude (Anthropic), via Claude Code, helped scaffold the Express routes, Mongoose models, React components, tests and this README. I reviewed, ran and tested the code, and I can explain every part of it.
* **Libraries (npm):** express, mongoose, bcryptjs, jsonwebtoken, helmet, cors, cookie-parser, express-rate-limit, morgan · react, react-dom, react-router-dom, vite, @vitejs/plugin-react · lucide-react (ISC-licensed SVG icons) · test-only: supertest, mongodb-memory-server. No CSS framework or UI kit; the CSS is handcrafted from my own A1/A2 design tokens.
* **Reused assets:** the LabShaib logo and the seed data come from my own Assignments 1 and 2.
* **No credentials or private data** are committed. `.env` is git-ignored, and the seed accounts are fictional demo data for local use.

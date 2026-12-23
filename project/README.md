# LabShaib: Lab Equipment Reservation

CS344 Web Engineering, group project 2026, NUST SEECS. Idea #04, extended from [Assignment 3](../assignment-3).

**Team:** Muhammad Hammad Butt (501399), Zainab Mobin, Haroon Abid

LabShaib lets students reserve shared lab equipment by time slot. Lab instructors approve requests, hand equipment over and inspect returns for their own lab. A super admin manages labs and staff across the campus.

## What the project adds

### Multi-unit slot booking

In Assignment 3, one booking blocked a time slot for every unit of an item, and a booking for next week reduced the units shown as free today. Both are fixed:

- Free units are calculated from the bookings for each time slot. Nothing is stored, so the count cannot drift.
- A slot is full only when every unit is in use at the same moment. Two back-to-back bookings can share one unit.
- A student cannot hold two units of the same item at the same time.
- A unit that is checked out stays unavailable today until it is returned, even after its booked time ends.
- Two students competing for the last unit get one booking and one clear conflict message.
- Adding units offers them to waiting students. Units cannot be removed below what is already booked.
- The day timeline shows how many units are in use at each time.

The logic is in [`server/src/services/availability.js`](server/src/services/availability.js), with tests in [`server/test/availability.test.js`](server/test/availability.test.js).

### Per-unit maintenance and history

A damaged return, or a fault reported from the inventory, opens a ticket for the affected units only. The other units stay bookable. Students whose booking may no longer fit are warned. Closing a ticket records the work done, and either returns the units to service or writes them off.

### Overdue and uncollected equipment

- Equipment can be collected from 15 minutes before the start until 30 minutes after it. After that the booking becomes "Not collected" and the unit is free again.
- A late unit is shown as overdue to the student and the lab. The student cannot book anything else until it is returned.
- A request nobody decided on expires at its start time.

### Notifications

A bell shows approvals, rejections, waitlist promotions, overdue returns and damage reports. Each message is saved in the same transaction as the event it describes.

### Usage reports

Instructors (own lab) and the super admin (all labs) choose a date range, see use per item, and download CSV files.

### Carried over from Assignment 3

Register and login, three roles, live conflict checks with a suggested free time, a 4-hour limit, approval for research equipment, waitlist with automatic promotion, digital pass, return inspection, photos, analytics, and light and dark themes.

## Screenshots

- [Catalogue](screenshots/catalogue.png) and [dark theme](screenshots/dark-theme.png)
- [Full slot with a suggested time](screenshots/slot-conflict.png)
- [Digital pass](screenshots/digital-pass.png) and [overdue warning](screenshots/overdue-student.png)
- [Approvals](screenshots/approvals.png), [check-in desk](screenshots/lab-desk.png) and [maintenance](screenshots/maintenance.png)
- [Analytics](screenshots/analytics.png) and [usage report](screenshots/usage-report.png)
- [Notifications on a phone](screenshots/notifications-phone.png)

## Stack

React 19 and Vite, Express 5, MongoDB with Mongoose 9, JWT in an HttpOnly cookie. The full endpoint list is in [API.md](API.md).

## Run with Docker

Needs Docker Desktop.

```bash
cd project
cp .env.example .env            # set JWT_SECRET to a long random value
docker compose up --build
```

Open http://localhost:8080. The demo data loads on the first start, with dates relative to that day. `docker compose down -v` deletes this project's database and starts fresh.

## Run with Node

Needs Node 22 or later and a MongoDB replica set (MongoDB Atlas, or `docker compose up mongo`). Bookings use transactions, which a standalone MongoDB does not support.

```bash
# Terminal 1: API on http://localhost:4000
cd project/server
npm install
# set in the environment:
#   MONGODB_URI=mongodb://localhost:27018/labshaib?replicaSet=rs0&directConnection=true
#   JWT_SECRET=<at least 32 random characters>
#   SEED_ON_START=true
npm run dev

# Terminal 2: website on http://localhost:5173
cd project/client
npm install
npm run dev
```

## Deploy (Render and MongoDB Atlas, free plans)

1. In Atlas, create a free cluster, a database user, and allow access from Render. Copy the connection string.
2. In Render, choose New, then Blueprint, pick this repository, and set the blueprint path to `project/render.yaml`.
3. Enter `MONGODB_URI`, `SEED_DEMO_PASSWORD` and `VITE_DEMO_PASSWORD` when asked. The JWT secret is generated.

One service runs the API and serves the website, so the login cookie stays on one address.

## Demo accounts

The password for every account is the value of `SEED_DEMO_PASSWORD`, which is `LabShaib@2026` by default. The accounts are fictional demo data.

- Student: `mbutt.se15@seecs.edu.pk`, `amalik.ee12@seecs.edu.pk`, `dkhan.cs14@seecs.edu.pk`
- Student with an overdue unit: `sahmed.cs14@seecs.edu.pk`
- Lab instructor: `asif.bilal@seecs.edu.pk` (Embedded Systems), `maria.siddiqui@seecs.edu.pk` (Circuits), `zeeshan.tariq@seecs.edu.pk` (AI and Robotics), `bilal.farooq@seecs.edu.pk` (FabLab)
- Super admin: `labs.dean@seecs.edu.pk`

To see a full slot, sign in as the first student and reserve the Saleae Logic Pro 16 tomorrow from 10:00 to 12:00. Both units are booked until 11:00.

## Tests

```bash
cd project/server
npm test
```

81 API tests cover normal, invalid and unauthorized requests, and actions that happen at the same moment. They use a temporary in-memory database. The first run downloads MongoDB, which can take several minutes. GitHub Actions runs the same tests and builds the website on every push.

## Known limits

- Units of an item are counted, not tracked by serial number.
- Notifications appear inside the website only. No email is sent.
- The lab confirms collection by hand. The barcode on the pass is decorative.
- A maintenance ticket blocks its units for all future dates until it is closed.

## AI assistance and attribution

- Claude (Anthropic), through Claude Code, helped write code, tests and documentation.
- Libraries: express, mongoose, bcryptjs, jsonwebtoken, helmet, cors, cookie-parser, express-rate-limit, morgan, react, react-dom, react-router-dom, vite, lucide-react. Tests use supertest and mongodb-memory-server.
- No CSS framework or UI kit is used.

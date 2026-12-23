# LabShaib — Campus Laboratory Equipment Reservation Suite

**Course:** CS344 — Web Engineering (Spring/Fall 2026)  
**Assigned Idea:** #04 — Lab Equipment Reservation  
**Student Name:** Muhammad Hammad Butt  
**CMS ID:** 501399  
**Class & Section:** SE15B  
**Institution:** National University of Sciences and Technology (NUST), Islamabad — SEECS  
**Live Web Application:** [https://labshaib.vercel.app](https://labshaib.vercel.app)  
**GitHub Repository:** [https://github.com/HammadCodez/LaibShaib](https://github.com/HammadCodez/LaibShaib)  

---

## Project Overview
**LabShaib** is an institutional laboratory equipment scheduling, inventory tracking, and conflict prevention web application designed specifically for **NUST SEECS and engineering departments**.

It addresses the real-world friction students and lab engineers face:
* Preventing equipment hoarding and double-booking via algorithmic conflict detection.
* Enforcing a 4-hour academic single-session quota.
* Providing a 3-tier hierarchical role structure: **Super Admin** (institutional oversight), **Lab Instructor** (scoped to assigned laboratory room), and **Student** (equipment booking and digital voucher passes).

---

## Repository Structure by Assignment Stage

Per course guidelines (*"GitHub must retain the three assignment stages through folders, branches or tagged commits"*), this repository is structured into isolated assignment milestones:

* **[assignment-1/](./assignment-1/):** Client-side interactive web application (Semantic HTML5, Handcrafted Pure CSS3, Vanilla ES6+ JavaScript). Runs 100% self-contained in the browser with zero backend dependencies.
* **[assignment-2/](./assignment-2/):** PHP 8.5 + PDO SQLite backend, JSON endpoints called with Fetch + async/await, server-side validation, session ownership and CSRF protection. Run with `php -S localhost:8000` inside `assignment-2/` — see [`assignment-2/README.md`](./assignment-2/README.md).
* **[assignment-3/](./assignment-3/):** Full-stack MERN application: React 19 client, documented Express REST API, MongoDB (Mongoose) with validation and transactions, bcrypt + JWT (HttpOnly cookie) authentication with role, ownership and lab-scope checks. New features: an approval workflow, a waitlist with auto-promotion, and an analytics summary, plus optional equipment photos and light/dark themes. 37 automated API tests. Run with `docker compose up --build` inside `assignment-3/`; see [`assignment-3/README.md`](./assignment-3/README.md) and [`assignment-3/API.md`](./assignment-3/API.md).

* **[project/](./project/):** Group project, extended from Assignment 3 by Muhammad Hammad Butt, Zainab Mobin and Haroon Abid. Adds multi-unit booking, per-unit maintenance, overdue and uncollected handling, notifications and usage reports. See [`project/README.md`](./project/README.md) and [`project/API.md`](./project/API.md).

---

## Accessing & Running Assignment 1

### Live Production Deployment
* **Live Web App:** [https://labshaib.vercel.app](https://labshaib.vercel.app)

### Local File Execution (Zero Dependencies)
1. Clone or download this repository.
2. Navigate into the `assignment-1/` directory.
3. Open `index.html` in any modern web browser (Google Chrome, Microsoft Edge, Mozilla Firefox, Apple Safari).
4. No server, node packages, or build tools required.

For full architectural documentation, ASCII wireframes, and WDLC design notes, please review:
- [`WIREFRAMES.md`](./WIREFRAMES.md)
- [`assignment-1/README.md`](./assignment-1/README.md)

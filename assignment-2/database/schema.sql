-- LabShaib — Assignment 2 SQLite schema
-- Core records carried over from Assignment 1: labs, equipment, reservations, users (personas).
-- Author: Muhammad Hammad Butt (CMS: 501399) — SE15B — NUST SEECS

PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS reservations;
DROP TABLE IF EXISTS equipment;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS labs;

CREATE TABLE labs (
    id            TEXT PRIMARY KEY CHECK (id GLOB 'LAB-[0-9][0-9]'),
    name          TEXT NOT NULL CHECK (length(name) BETWEEN 3 AND 100),
    room          TEXT NOT NULL CHECK (length(room) BETWEEN 3 AND 100),
    school        TEXT NOT NULL,
    engineer_name TEXT NOT NULL,
    capacity      INTEGER NOT NULL DEFAULT 30 CHECK (capacity BETWEEN 1 AND 500),
    open_time     TEXT NOT NULL DEFAULT '08:30',
    close_time    TEXT NOT NULL DEFAULT '17:00',
    created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Simulated personas for the role switcher (no passwords by design — see README).
CREATE TABLE users (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    name     TEXT NOT NULL,
    role     TEXT NOT NULL CHECK (role IN ('student', 'instructor', 'superadmin')),
    cms_id   TEXT UNIQUE CHECK (cms_id IS NULL OR (length(cms_id) = 6 AND cms_id NOT GLOB '*[^0-9]*')),
    staff_id TEXT,
    lab_id   TEXT REFERENCES labs(id) ON DELETE SET NULL,
    email    TEXT
);

CREATE TABLE equipment (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    tag           TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL CHECK (length(name) BETWEEN 3 AND 150),
    category      TEXT NOT NULL,
    lab_id        TEXT NOT NULL REFERENCES labs(id) ON DELETE RESTRICT,
    total_qty     INTEGER NOT NULL CHECK (total_qty BETWEEN 1 AND 50),
    available_qty INTEGER NOT NULL CHECK (available_qty >= 0),
    status        TEXT NOT NULL CHECK (status IN ('Available', 'Reserved', 'Maintenance')),
    clearance     TEXT NOT NULL CHECK (clearance IN ('Open', 'FYP/Research')),
    specs         TEXT NOT NULL,
    updated_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    CHECK (available_qty <= total_qty)
);

CREATE TABLE reservations (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    ref          TEXT UNIQUE,
    equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
    user_id      INTEGER NOT NULL REFERENCES users(id),
    student_name TEXT NOT NULL,
    cms_id       TEXT NOT NULL,
    email        TEXT NOT NULL,
    department   TEXT NOT NULL,
    purpose      TEXT NOT NULL,
    supervisor   TEXT NOT NULL,
    date         TEXT NOT NULL,
    start_time   TEXT NOT NULL,
    end_time     TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 15 AND 240),
    status       TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'IN-LAB', 'RETURNED', 'CANCELLED')),
    return_condition TEXT CHECK (return_condition IS NULL OR return_condition IN ('Pristine', 'Minor', 'Damaged')),
    return_notes TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    CHECK (end_time > start_time)
);

CREATE INDEX idx_res_slot ON reservations (equipment_id, date, status);
CREATE INDEX idx_equipment_lab ON equipment (lab_id);

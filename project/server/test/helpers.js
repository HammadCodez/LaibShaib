/**
 * Test harness: a throw-away MongoDB replica set in memory (transactions need a replica set),
 * the real Express app, and the real demo seed. Nothing touches a developer database.
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256-0123456789';
process.env.SEED_DEMO_PASSWORD = 'LabShaib@2026';
process.env.AUTH_RATE_LIMIT = '1000';

export const PASSWORD = 'LabShaib@2026';
export const EMAILS = {
  student: 'mbutt.se15@seecs.edu.pk', // Hammad, CMS 501399
  student2: 'amalik.ee12@seecs.edu.pk', // Ayesha, CMS 501140
  student3: 'dkhan.cs14@seecs.edu.pk', // Daniyal, CMS 489211
  student4: 'sahmed.cs14@seecs.edu.pk', // Sara, CMS 512077, has an overdue Basys board
  instructorLab1: 'asif.bilal@seecs.edu.pk', // LAB-01 Embedded Systems
  instructorLab2: 'maria.siddiqui@seecs.edu.pk', // LAB-02 Circuits & Telecom
  instructorLab3: 'zeeshan.tariq@seecs.edu.pk', // LAB-03 AI & Robotics
  admin: 'labs.dean@seecs.edu.pk',
};

let replSet;
let app;
let seedDemo;

export async function startStack() {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replSet.getUri('labshaib_test'));
  const { createApp } = await import('../src/app.js');
  ({ seedDemo } = await import('../src/seed/seed.js'));
  await mongoose.syncIndexes();
  // 08:00 in the lab: today's bookings are still ahead, whatever time the tests run.
  await setLabTime('08:00');
  app = createApp();
  return app;
}

/** Sets the lab's clock to a time today, or n days from today. */
export async function setLabTime(hhmm, days = 0) {
  const { setClock, addDays, nowInLabZone } = await import('../src/utils/time.js');
  const at = new Date(`${addDays(nowInLabZone(new Date()).date, days)}T${hhmm}:00+05:00`);
  setClock(() => at);
}

export async function stopStack() {
  await mongoose.disconnect();
  await replSet?.stop();
}

export async function reseed() {
  await setLabTime('08:00');
  return seedDemo();
}
export const api = () => request(app);

/** Logs in and returns a Bearer token. */
export async function tokenFor(who) {
  const res = await api().post('/api/auth/login').send({ email: EMAILS[who], password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${who}: ${res.status} ${JSON.stringify(res.body)}`);
  const cookie = res.headers['set-cookie'].find((c) => c.startsWith('ls_token='));
  return cookie.split(';')[0].slice('ls_token='.length);
}

export const auth = (token) => ({ Authorization: `Bearer ${token}` });

export async function equipmentByTag(tag, token) {
  const res = await api().get('/api/equipment').query({ q: tag }).set(auth(token));
  return res.body.data.items.find((i) => i.tag === tag);
}

/** A date N days ahead in Asia/Karachi (always a future, bookable day). */
export async function daysAhead(n) {
  const { nowInLabZone, addDays } = await import('../src/utils/time.js');
  return addDays(nowInLabZone().date, n);
}

export function bookingBody(equipmentId, date, startTime, endTime, overrides = {}) {
  return {
    equipmentId,
    studentName: 'Muhammad Hammad Butt',
    cmsId: '501399',
    email: 'mbutt.se15@seecs.edu.pk',
    department: 'BS Software Engineering - SE15B',
    purpose: 'Course Lab Assignment (CS344 Web Engg)',
    supervisor: 'Dr. Adeel / Engr. Usama',
    date, startTime, endTime,
    compliance: true,
    ...overrides,
  };
}

export const AYESHA = {
  studentName: 'Ayesha Malik', cmsId: '501140', email: 'amalik.ee12@seecs.edu.pk', department: 'BS Electrical Engineering - EE12',
};
export const DANIYAL = {
  studentName: 'Daniyal Khan', cmsId: '489211', email: 'dkhan.cs14@seecs.edu.pk', department: 'BS Computer Science - CS14A',
};

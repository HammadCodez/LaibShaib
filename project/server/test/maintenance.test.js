/** Per-unit maintenance tickets, the usage report and CSV files. */
import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  startStack, stopStack, reseed, api, tokenFor, auth, equipmentByTag, daysAhead, bookingBody, AYESHA,
} from './helpers.js';
import { bookingsOverCapacity } from '../src/services/availability.js';
import { toCsv } from '../src/utils/csv.js';
import { Equipment, MaintenanceTicket, Notification } from '../src/models/index.js';

before(startStack);
after(stopStack);
beforeEach(reseed);

const SALEAE = 'NUST-SEECS-EQ-006'; // LAB-01, 2 units
const RPI = 'NUST-SEECS-EQ-007'; // LAB-01, 5 units, 1 on an open ticket
const PRINTER = 'NUST-SEECS-EQ-005'; // LAB-04, 2 units, both on an open ticket
const KEYSIGHT = 'NUST-SEECS-EQ-004'; // LAB-02, 2 units, Daniyal waiting tomorrow

const report = async (who, item, extra = {}) => api().post('/api/maintenance').set(auth(await tokenFor(who)))
  .send({ equipmentId: item._id, kind: 'Damage', units: 1, description: 'Input channel 4 is dead.', ...extra });
const resolve = async (who, id, body) => api().patch(`/api/maintenance/${id}/resolve`).set(auth(await tokenFor(who))).send(body);

describe('Bookings that no longer fit', () => {
  const b = (id, s, e) => ({ id, startMinutes: s, endMinutes: e });
  test('earlier bookings keep their place; only the overflow is returned', () => {
    const list = [b('a', 540, 660), b('b', 540, 660), b('c', 660, 720)];
    assert.deepEqual(bookingsOverCapacity(list, 1).map((x) => x.id), ['b']);
    assert.deepEqual(bookingsOverCapacity(list, 2), []);
    assert.equal(bookingsOverCapacity(list, 0).length, 3);
  });
});

describe('Maintenance tickets', () => {
  test('one broken unit leaves the others bookable, and booking counts only working units', async () => {
    const t = await tokenFor('student');
    const rpi = await equipmentByTag(RPI, t);
    assert.equal(rpi.outOfServiceQty, 1);
    assert.equal(rpi.availableQty, 4);
    assert.equal(rpi.status, 'Available');
    const check = await api().get('/api/reservations/check').query({ equipmentId: rpi._id, date: await daysAhead(3), startTime: '10:00', endTime: '11:00' }).set(auth(t));
    assert.equal(check.body.data.workingQty, 4);
    assert.equal(check.body.data.unitsFree, 4);
    assert.equal((await equipmentByTag(PRINTER, t)).status, 'Maintenance');
  });

  test('reporting a fault warns the student whose booking no longer fits, and tells the admin', async () => {
    const saleae = await equipmentByTag(SALEAE, await tokenFor('instructorLab1'));
    const res = await report('instructorLab1', saleae);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, 'OPEN');
    assert.equal(res.body.meta.bookingsAtRisk.length, 1);
    assert.equal(await Notification.countDocuments({ type: 'AT_RISK' }), 1);
    assert.ok(await Notification.exists({ type: 'DAMAGE' }));
  });

  test('the last working unit is protected by the same conflict rule', async () => {
    const saleae = await equipmentByTag(SALEAE, await tokenFor('instructorLab1'));
    await report('instructorLab1', saleae);
    const d = await daysAhead(3);
    const book = async (who, extra) => api().post('/api/reservations').set(auth(await tokenFor(who))).send(bookingBody(saleae._id, d, '10:00', '11:00', extra));
    assert.equal((await book('student')).status, 201);
    const second = await book('student2', AYESHA);
    assert.equal(second.status, 409);
    assert.match(second.body.error.message, /the only working unit is reserved/);
  });

  test('validation: units on the shelf, whole numbers, known kinds (422)', async () => {
    const saleae = await equipmentByTag(SALEAE, await tokenFor('instructorLab1'));
    const tooMany = await report('instructorLab1', saleae, { units: 3 });
    assert.equal(tooMany.status, 422);
    assert.match(tooMany.body.error.fields.units, /Only 2/);
    const bad = await report('instructorLab1', saleae, { units: 1.5, kind: 'Magic', description: 'x' });
    assert.equal(bad.status, 422);
    assert.deepEqual(Object.keys(bad.body.error.fields).sort(), ['description', 'kind', 'units']);
    assert.equal(await MaintenanceTicket.countDocuments({ equipment: saleae._id }), 0);
  });

  test('unauthorized: students 403, another lab 403, admin can read but not write', async () => {
    const saleae = await equipmentByTag(SALEAE, await tokenFor('student'));
    assert.equal((await report('student', saleae)).status, 403);
    assert.equal((await report('instructorLab2', saleae)).body.error.code, 'OUT_OF_SCOPE');
    assert.equal((await report('admin', saleae)).status, 403);
    const all = await api().get('/api/maintenance').set(auth(await tokenFor('admin')));
    assert.equal(all.body.data.length, 3);
    const own = await api().get('/api/maintenance').set(auth(await tokenFor('instructorLab1')));
    assert.ok(own.body.data.length === 1 && own.body.data.every((x) => x.lab.code === 'LAB-01'));
    assert.equal((await resolve('instructorLab2', own.body.data[0]._id, { outcome: 'Repaired', resolution: 'Not my lab.' })).status, 403);
  });

  test('repairing returns the unit to service and serves the waitlist; twice is a 409', async () => {
    const maria = await tokenFor('instructorLab2');
    const keysight = await equipmentByTag(KEYSIGHT, maria);
    await api().put(`/api/equipment/${keysight._id}`).set(auth(maria)).send({ totalQty: 3 }).expect(200); // Daniyal promoted, 3 booked
    const { body } = await report('instructorLab2', keysight, { kind: 'Calibration' });
    const wait = await api().post('/api/waitlist').set(auth(await tokenFor('student'))).send(bookingBody(keysight._id, await daysAhead(1), '16:00', '17:00'));
    assert.equal(wait.status, 409, 'a free slot cannot be queued for');
    const done = await resolve('instructorLab2', body.data._id, { outcome: 'Repaired', resolution: 'Recalibrated.' });
    assert.equal(done.status, 200);
    assert.equal(done.body.data.resolvedBy.name, 'Engr. Maria Siddiqui');
    assert.equal((await equipmentByTag(KEYSIGHT, maria)).outOfServiceQty, 0);
    assert.equal((await resolve('instructorLab2', body.data._id, { outcome: 'Repaired', resolution: 'Again.' })).status, 409);
  });

  test('writing a unit off removes it from the inventory, but never the last one', async () => {
    const t = await tokenFor('instructorLab1');
    const [ticket] = (await api().get('/api/maintenance').query({ status: 'OPEN' }).set(auth(t))).body.data;
    assert.equal((await resolve('instructorLab1', ticket._id, { outcome: 'WrittenOff', resolution: 'Port cannot be repaired.' })).status, 200);
    const rpi = await equipmentByTag(RPI, t);
    assert.deepEqual([rpi.totalQty, rpi.outOfServiceQty], [4, 0]);

    const saleae = await equipmentByTag(SALEAE, t);
    const both = await report('instructorLab1', saleae, { units: 2 });
    const refused = await resolve('instructorLab1', both.body.data._id, { outcome: 'WrittenOff', resolution: 'Both are dead.' });
    assert.equal(refused.body.error.code, 'LAST_UNIT');
    assert.equal((await Equipment.findById(saleae._id)).totalQty, 2);
  });

  test('two fault reports at once cannot take more units than exist', async () => {
    const saleae = await equipmentByTag(SALEAE, await tokenFor('instructorLab1'));
    const both = await Promise.all([report('instructorLab1', saleae, { units: 2 }), report('instructorLab1', saleae, { units: 2 })]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 422]);
  });
});

describe('Usage report', () => {
  const get = async (who, path, query) => api().get(`/api/reports/${path}`).query(query).set(auth(await tokenFor(who)));

  test('counts come from the bookings in the range, scoped by role', async () => {
    const range = { from: await daysAhead(-7), to: await daysAhead(0) };
    const campus = await get('admin', 'usage', range);
    assert.equal(campus.status, 200);
    assert.equal(campus.body.data.rows.length, 8);
    assert.equal(campus.body.data.totals.noShows, 1);
    assert.equal(campus.body.data.totals.lateReturns, 1);
    assert.equal(campus.body.data.totals.damaged, 2);
    const rpi = campus.body.data.rows.find((r) => r.tag === RPI);
    assert.deepEqual([rpi.bookings, rpi.completed, rpi.hoursUsed, rpi.lateReturns], [3, 3, 6, 1]);
    const lab = await get('instructorLab1', 'usage', range);
    assert.ok(lab.body.data.rows.every((r) => r.lab === 'LAB-01'));
    assert.equal((await get('student', 'usage', range)).status, 403);
  });

  test('bad ranges are 422', async () => {
    assert.equal((await get('admin', 'usage', { from: '2026-02-31' })).status, 422);
    assert.ok((await get('admin', 'usage', { from: '2026-12-02', to: '2026-12-01' })).body.error.fields.to);
    assert.ok((await get('admin', 'usage', { from: '2024-01-01', to: '2026-01-01' })).body.error.fields.to);
  });

  test('CSV downloads have a file name, a header row and one line per record', async () => {
    const range = { from: await daysAhead(-7), to: await daysAhead(-1) };
    const usage = await get('admin', 'usage.csv', range);
    assert.match(usage.headers['content-type'], /text\/csv/);
    assert.match(usage.headers['content-disposition'], /labshaib-usage-.*\.csv/);
    assert.equal(usage.text.trim().split('\r\n').length, 9);
    const mine = await get('instructorLab3', 'bookings.csv', range);
    assert.ok(mine.text.trim().split('\r\n').slice(1).every((l) => l.includes('LAB-03')));
    assert.equal((await get('student', 'bookings.csv', range)).status, 403);
  });

  test('CSV cells are quoted, and formulas are disarmed', () => {
    const csv = toCsv([{ label: 'A', value: (r) => r.a }, { label: 'N', value: (r) => r.n }], [{ a: '=HYPERLINK("x")', n: -5 }, { a: 'x, "y"', n: null }]);
    assert.equal(csv, '\uFEFFA,N\r\n"\'=HYPERLINK(""x"")",-5\r\n"x, ""y""",\r\n');
  });
});

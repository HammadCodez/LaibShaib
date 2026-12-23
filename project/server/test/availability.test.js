/** Multi-unit availability: the pure calculations first, then the same rules through the API. */
import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  startStack, stopStack, reseed, setLabTime, api, tokenFor, auth, equipmentByTag, daysAhead, bookingBody, AYESHA, DANIYAL,
} from './helpers.js';
import {
  peakUsage, earliestFreeWindow, usageBands, asHeldOn, dayBookings, upcomingPeak, DAY_MINUTES,
} from '../src/services/availability.js';
import { Equipment, Reservation } from '../src/models/index.js';

before(startStack);
after(stopStack);

const SALEAE = 'NUST-SEECS-EQ-006'; // LAB-01, 2 units, both booked tomorrow 09:00–11:00
const KEYSIGHT = 'NUST-SEECS-EQ-004'; // LAB-02, 2 units, both booked tomorrow 14:00–16:00, Daniyal waiting
const BASYS = 'NUST-SEECS-EQ-002'; // LAB-01, 8 units

const at = (h, m = 0) => h * 60 + m;
const booking = (from, to, extra = {}) => ({ startMinutes: from, endMinutes: to, ...extra });

describe('Availability calculations', () => {
  test('peak counts units in use at the same moment, not every booking that touches the window', () => {
    const backToBack = [booking(at(9), at(10)), booking(at(10), at(11))];
    assert.equal(peakUsage(backToBack, at(9), at(11)).peak, 1);
    const overlapping = [booking(at(9), at(11)), booking(at(10), at(12))];
    assert.deepEqual(peakUsage(overlapping, at(9), at(12)), { peak: 2, at: at(10) });
  });

  test('a booking that ends exactly when the window starts does not count', () => {
    assert.equal(peakUsage([booking(at(9), at(10))], at(10), at(11)).peak, 0);
    assert.equal(peakUsage([], at(10), at(11)).peak, 0);
  });

  test('the suggested window respects unit count, opening hours and the student’s own bookings', () => {
    const full = [booking(at(9), at(11)), booking(at(9), at(12))];
    assert.deepEqual(earliestFreeWindow(full, 60, at(9), at(17), { totalQty: 2 }), { startTime: '11:00', endTime: '12:00' });
    assert.deepEqual(earliestFreeWindow(full, 60, at(9), at(17), { totalQty: 3 }), { startTime: '09:00', endTime: '10:00' });
    assert.deepEqual(earliestFreeWindow(full, 60, at(9), at(17), { totalQty: 2, own: [full[1]] }), { startTime: '12:00', endTime: '13:00' });
    assert.equal(earliestFreeWindow([booking(at(9), at(17))], 60, at(9), at(17), { totalQty: 1 }), null);
  });

  test('timeline bands cover opening hours and merge equal neighbours', () => {
    const bands = usageBands([booking(at(9), at(11)), booking(at(10), at(12)), booking(at(12), at(13))], at(9), at(14), 2);
    assert.deepEqual(bands.map((b) => [b.startTime, b.endTime, b.used, b.free]), [
      ['09:00', '10:00', 1, 1], ['10:00', '11:00', 2, 0], ['11:00', '13:00', 1, 1], ['13:00', '14:00', 0, 2],
    ]);
  });

  test('a unit that was not returned stays out for the rest of today, but does not block tomorrow', () => {
    const now = { date: '2026-12-23', minutes: at(15) };
    const late = { date: '2026-12-23', status: 'IN-LAB', startMinutes: at(10), endMinutes: at(12) };
    assert.equal(asHeldOn('2026-12-23', late, now).endMinutes, DAY_MINUTES);
    assert.equal(asHeldOn('2026-12-23', late, now).notReturned, true);
    const fromYesterday = { ...late, date: '2026-12-22' };
    assert.equal(asHeldOn('2026-12-23', fromYesterday, now).startMinutes, 0);
    assert.equal(asHeldOn('2026-12-24', { ...late, date: '2026-12-24' }, now).endMinutes, at(12));
    const onTime = { ...late, endMinutes: at(16) };
    assert.equal(asHeldOn('2026-12-23', onTime, now).endMinutes, at(16));
  });
});

describe('Multi-unit booking through the API', () => {
  beforeEach(reseed);
  const book = async (who, item, date, from, to, extra) => api().post('/api/reservations').set(auth(await tokenFor(who))).send(bookingBody(item._id, date, from, to, extra));

  test('the same slot can be booked until the last unit is taken, then it is a 409', async () => {
    const saleae = await equipmentByTag(SALEAE, await tokenFor('student'));
    const d = await daysAhead(3);
    assert.equal((await book('student', saleae, d, '10:00', '12:00')).status, 201);
    assert.equal((await book('student2', saleae, d, '10:00', '12:00', AYESHA)).status, 201);
    const third = await book('student3', saleae, d, '11:00', '12:00', DANIYAL);
    assert.equal(third.status, 409);
    assert.equal(third.body.error.code, 'SLOT_CONFLICT');
    assert.match(third.body.error.message, /all 2 units/);
  });

  test('back-to-back bookings leave a unit free across both', async () => {
    const saleae = await equipmentByTag(SALEAE, await tokenFor('student'));
    const d = await daysAhead(3);
    assert.equal((await book('student', saleae, d, '09:00', '10:00')).status, 201);
    assert.equal((await book('student2', saleae, d, '10:00', '11:00', AYESHA)).status, 201);
    assert.equal((await book('student3', saleae, d, '09:00', '11:00', DANIYAL)).status, 201);
  });

  test('one student cannot hold two units of the same item at once (409), and cannot queue for one either', async () => {
    const basys = await equipmentByTag(BASYS, await tokenFor('student'));
    const d = await daysAhead(3);
    assert.equal((await book('student', basys, d, '10:00', '12:00')).status, 201);
    const again = await book('student', basys, d, '11:00', '13:00');
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'ALREADY_BOOKED');
    const queue = await api().post('/api/waitlist').set(auth(await tokenFor('student'))).send(bookingBody(basys._id, d, '11:00', '13:00'));
    assert.equal(queue.status, 409);
    assert.equal(queue.body.error.code, 'ALREADY_BOOKED');
    assert.equal((await book('student', basys, d, '12:00', '13:00')).status, 201, 'straight after is fine');
  });

  test('the same student double-submitting gets one booking, not two', async () => {
    const basys = await equipmentByTag(BASYS, await tokenFor('student'));
    const d = await daysAhead(3);
    const both = await Promise.all([book('student', basys, d, '10:00', '12:00'), book('student', basys, d, '10:00', '12:00')]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  });

  test('checking a unit out makes it unavailable now, and returning it frees it', async () => {
    await setLabTime('08:45', 1); // 15 minutes before tomorrow's bookings
    const t = await tokenFor('instructorLab1');
    const list = (await api().get('/api/reservations').set(auth(t))).body.data;
    const target = list.find((r) => r.equipment.tag === SALEAE && r.status === 'CONFIRMED');
    assert.equal((await equipmentByTag(SALEAE, t)).availableQty, 2);
    await api().patch(`/api/reservations/${target._id}/checkin`).set(auth(t)).expect(200);
    assert.equal((await equipmentByTag(SALEAE, t)).availableQty, 1);
    await api().patch(`/api/reservations/${target._id}/return`).set(auth(t)).send({ condition: 'Pristine', checklist: true }).expect(200);
    assert.equal((await equipmentByTag(SALEAE, t)).availableQty, 2);
  });

  test('status becomes Reserved only while every unit is out, and the status filter agrees', async () => {
    await setLabTime('08:45', 1);
    const t = await tokenFor('instructorLab1');
    const list = (await api().get('/api/reservations').set(auth(t))).body.data;
    for (const r of list.filter((x) => x.equipment.tag === SALEAE && x.status === 'CONFIRMED')) {
      await api().patch(`/api/reservations/${r._id}/checkin`).set(auth(t)).expect(200);
    }
    const saleae = await equipmentByTag(SALEAE, t);
    assert.equal(saleae.status, 'Reserved');
    assert.equal(saleae.availableQty, 0);
    const reserved = (await api().get('/api/equipment').query({ status: 'Reserved' }).set(auth(t))).body.data;
    assert.deepEqual(reserved.items.map((i) => i.tag), [SALEAE]);
    const free = (await api().get('/api/equipment').query({ status: 'Available' }).set(auth(t))).body.data;
    assert.ok(free.items.every((i) => i.tag !== SALEAE));
  });

  test('units cannot be removed below what is booked at the same time (422); fewer than total bookings is fine', async () => {
    const maria = await tokenFor('instructorLab2');
    const keysight = await equipmentByTag(KEYSIGHT, maria);
    const tooFew = await api().put(`/api/equipment/${keysight._id}`).set(auth(maria)).send({ totalQty: 1 });
    assert.equal(tooFew.status, 422);
    assert.match(tooFew.body.error.fields.totalQty, /At least 2/);
    assert.equal((await Equipment.findById(keysight._id)).totalQty, 2, 'nothing changed');

    const asif = await tokenFor('instructorLab1');
    const basys = await equipmentByTag(BASYS, asif);
    const d = await daysAhead(3);
    await book('student', basys, d, '09:00', '10:00');
    await book('student2', basys, d, '10:00', '11:00', AYESHA);
    assert.equal(await upcomingPeak(basys._id), 2, 'an overdue unit plus one booking, although four bookings are active');
    const ok = await api().put(`/api/equipment/${basys._id}`).set(auth(asif)).send({ totalQty: 2 });
    assert.equal(ok.status, 200);
  });

  test('adding a unit gives it to the first waiting student', async () => {
    const maria = await tokenFor('instructorLab2');
    const keysight = await equipmentByTag(KEYSIGHT, maria);
    const res = await api().put(`/api/equipment/${keysight._id}`).set(auth(maria)).send({ totalQty: 3 });
    assert.equal(res.status, 200);
    assert.equal(res.body.meta.promotedFromWaitlist, 1);
    const his = (await api().get('/api/reservations').set(auth(await tokenFor('student3')))).body.data;
    assert.ok(his.some((r) => r.equipment.tag === KEYSIGHT && r.status === 'CONFIRMED' && r.fromWaitlist));
  });

  test('the day schedule reports units in use, with CMS IDs masked', async () => {
    const t = await tokenFor('student');
    const saleae = await equipmentByTag(SALEAE, t);
    const { data } = (await api().get(`/api/equipment/${saleae._id}/schedule`).query({ date: await daysAhead(1) }).set(auth(t))).body;
    assert.equal(data.workingQty, 2);
    assert.deepEqual(data.bands, [
      { startTime: '08:30', endTime: '09:00', used: 0, free: 2 },
      { startTime: '09:00', endTime: '11:00', used: 2, free: 0 },
      { startTime: '11:00', endTime: '17:00', used: 0, free: 2 },
    ]);
    assert.ok(data.slots.every((s) => /^\d{3}\*\*\*$/.test(s.cmsMasked)));
  });

  test('a unit still out from an earlier day blocks today in the database lookup', async () => {
    const saleae = await Equipment.findOne({ tag: SALEAE });
    const old = await Reservation.findOne({ equipment: saleae._id, status: 'RETURNED' });
    await Reservation.updateOne({ _id: old._id }, { status: 'IN-LAB' });
    const today = await daysAhead(0);
    const held = await dayBookings(saleae._id, today);
    assert.equal(peakUsage(held, 0, DAY_MINUTES).peak, 1);
    assert.equal(held[0].notReturned, true);
  });
});

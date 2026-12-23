/** Collection window, no-shows, expired requests, overdue units, and the notifications they create. */
import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  startStack, stopStack, reseed, setLabTime, api, tokenFor, auth, equipmentByTag, daysAhead, bookingBody, AYESHA, DANIYAL,
} from './helpers.js';
import { collectionWindow, lateMinutes, sweep } from '../src/services/lifecycle.js';
import { Notification, Reservation, WaitlistEntry } from '../src/models/index.js';

before(startStack);
after(stopStack);
beforeEach(reseed);

const SALEAE = 'NUST-SEECS-EQ-006'; // 2 units, both booked tomorrow 09:00–11:00
const JETSON = 'NUST-SEECS-EQ-003'; // Hammad's request for tomorrow 14:00 is PENDING
const BASYS = 'NUST-SEECS-EQ-002';

const find = (query) => Reservation.findOne(query).lean();
const patch = async (who, id, action, body) => api().patch(`/api/reservations/${id}/${action}`).set(auth(await tokenFor(who))).send(body);
const inbox = async (who) => (await api().get('/api/notifications').set(auth(await tokenFor(who)))).body.data;
const saleaeBooking = () => find({ equipmentTag: SALEAE, status: 'CONFIRMED', cmsId: DANIYAL.cmsId });

describe('Time calculations', () => {
  const booking = { date: '2026-12-23', startMinutes: 600, endMinutes: 720 };
  const at = (minutes, date = '2026-12-23') => ({ date, minutes });

  test('collection opens 15 min before the start and closes 30 min after it', () => {
    assert.deepEqual(collectionWindow(booking, at(584)), { opens: '09:45', closes: '10:30', state: 'early' });
    assert.equal(collectionWindow(booking, at(585)).state, 'open');
    assert.equal(collectionWindow(booking, at(629)).state, 'open');
    assert.equal(collectionWindow(booking, at(630)).state, 'over');
    assert.equal(collectionWindow(booking, at(600, '2026-12-22')).state, 'early');
    assert.equal(collectionWindow(booking, at(600, '2026-12-24')).state, 'over');
  });

  test('a session shorter than 30 min closes at its end', () => {
    assert.equal(collectionWindow({ ...booking, endMinutes: 615 }, at(600)).closes, '10:15');
  });

  test('late minutes count across midnight and are never negative', () => {
    assert.equal(lateMinutes(booking, at(720)), 0);
    assert.equal(lateMinutes(booking, at(750)), 30);
    assert.equal(lateMinutes(booking, at(60, '2026-12-24')), 780);
    assert.equal(lateMinutes(booking, at(600)), 0);
  });
});

describe('Check-out window', () => {
  test('too early and too late are both 409; inside the window is 200', async () => {
    const b = await saleaeBooking();
    const early = await patch('instructorLab1', b._id, 'checkin');
    assert.equal(early.status, 409);
    assert.equal(early.body.error.code, 'TOO_EARLY');
    await setLabTime('09:30', 1);
    assert.equal((await patch('instructorLab1', b._id, 'checkin')).body.error.code, 'COLLECTION_OVER');
    await setLabTime('09:29', 1);
    assert.equal((await patch('instructorLab1', b._id, 'checkin')).status, 200);
  });

  test('no unit can be handed out when none is on the shelf (409 NO_UNIT_READY)', async () => {
    const t = await tokenFor('instructorLab1');
    const saleae = await equipmentByTag(SALEAE, t);
    await api().post('/api/maintenance').set(auth(t)).send({ equipmentId: saleae._id, kind: 'Service', units: 2, description: 'Firmware update.' }).expect(201);
    await setLabTime('09:00', 1);
    const res = await patch('instructorLab1', (await saleaeBooking())._id, 'checkin');
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'NO_UNIT_READY');
  });
});

describe('Sweep', () => {
  test('nothing happens before a deadline', async () => {
    const before_ = await Reservation.countDocuments({ status: 'CONFIRMED' });
    const r = await sweep();
    assert.equal(r.noShows, 0);
    assert.equal(await Reservation.countDocuments({ status: 'CONFIRMED' }), before_);
  });

  test('an uncollected booking becomes NO_SHOW, frees the unit, and tells the student and the lab', async () => {
    const b = await saleaeBooking();
    await setLabTime('09:29', 1);
    await sweep();
    assert.equal((await find({ _id: b._id })).status, 'CONFIRMED', 'still inside the window');
    await setLabTime('09:30', 1);
    await sweep();
    assert.equal((await find({ _id: b._id })).status, 'NO_SHOW');
    assert.equal((await equipmentByTag(SALEAE, await tokenFor('student'))).availableQty, 2);
    assert.ok((await inbox('student3')).items.some((n) => n.type === 'NO_SHOW'));
    assert.ok((await inbox('instructorLab1')).items.some((n) => n.type === 'NO_SHOW' && n.body.includes('Daniyal Khan')));
  });

  test('a released unit goes to a waiting student whose slot is still ahead', async () => {
    const saleae = await equipmentByTag(SALEAE, await tokenFor('student'));
    const d = await daysAhead(1);
    const wait = await api().post('/api/waitlist').set(auth(await tokenFor('student'))).send(bookingBody(saleae._id, d, '10:00', '12:00'));
    assert.equal(wait.status, 201);
    await setLabTime('09:30', 1);
    await sweep();
    assert.equal((await WaitlistEntry.findById(wait.body.data._id)).status, 'PROMOTED');
    const mine = await inbox('student');
    assert.ok(mine.items.some((n) => n.type === 'PROMOTED'));
  });

  test('a request nobody decided on expires at its start time', async () => {
    const pending = await find({ equipmentTag: JETSON, status: 'PENDING' });
    await setLabTime('13:59', 1);
    await sweep();
    assert.equal((await find({ _id: pending._id })).status, 'PENDING');
    await setLabTime('14:00', 1);
    await sweep();
    assert.equal((await find({ _id: pending._id })).status, 'EXPIRED');
    assert.ok((await inbox('student')).items.some((n) => n.type === 'EXPIRED'));
  });

  test('waitlist entries expire once their slot has started', async () => {
    await setLabTime('14:01', 1);
    const r = await sweep();
    assert.equal(r.waitlistExpired, 1);
  });

  test('running it twice at once changes nothing extra', async () => {
    await setLabTime('09:30', 1);
    await Promise.all([sweep(), sweep()]);
    assert.equal(await Notification.countDocuments({ type: 'NO_SHOW', body: /Daniyal Khan did not collect Saleae/ }), 1);
    const overdue = await Notification.countDocuments({ type: 'OVERDUE', title: 'Equipment overdue' });
    assert.equal(overdue, 1);
  });
});

describe('Overdue units', () => {
  test('are listed with the minutes late, and flagged to the student and lab once', async () => {
    await sweep();
    await sweep();
    const t = await tokenFor('instructorLab1');
    const list = (await api().get('/api/reservations').query({ status: 'OVERDUE' }).set(auth(t))).body.data;
    assert.equal(list.length, 1);
    assert.equal(list[0].cmsId, '512077');
    assert.equal(list[0].overdueMinutes, 16 * 60); // due 16:00 yesterday, now 08:00
    assert.equal((await inbox('student4')).items.filter((n) => n.type === 'OVERDUE').length, 1);
    assert.equal((await inbox('instructorLab1')).items.filter((n) => n.type === 'OVERDUE').length, 1);
    assert.equal((await inbox('instructorLab2')).items.length, 0, 'other labs are not told');
  });

  test('block new bookings until returned (409 OVERDUE_ITEM), and the delay is recorded', async () => {
    const sara = { studentName: 'Sara Ahmed', cmsId: '512077', email: 'sahmed.cs14@seecs.edu.pk', department: 'BS Computer Science - CS14A' };
    const saleae = await equipmentByTag(SALEAE, await tokenFor('student4'));
    const book = async () => api().post('/api/reservations').set(auth(await tokenFor('student4'))).send(bookingBody(saleae._id, await daysAhead(3), '10:00', '11:00', sara));
    const blocked = await book();
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'OVERDUE_ITEM');

    const late = await find({ equipmentTag: BASYS, status: 'IN-LAB' });
    const ret = await patch('instructorLab1', late._id, 'return', { condition: 'Pristine', checklist: true });
    assert.equal(ret.status, 200);
    assert.equal(ret.body.data.lateMinutes, 16 * 60);
    assert.equal((await book()).status, 201);
  });
});

describe('Notifications', () => {
  test('approval flow: the lab hears about the request, the student about the decision', async () => {
    const jetson = await equipmentByTag(JETSON, await tokenFor('student2'));
    const made = await api().post('/api/reservations').set(auth(await tokenFor('student2'))).send(bookingBody(jetson._id, await daysAhead(3), '10:00', '12:00', AYESHA));
    assert.ok((await inbox('instructorLab3')).items.some((n) => n.type === 'REQUEST' && n.body.includes('Ayesha Malik')));
    await patch('instructorLab3', made.body.data._id, 'approve');
    const got = await inbox('student2');
    assert.equal(got.unread, 1);
    assert.equal(got.items[0].type, 'APPROVED');
    assert.equal(got.items[0].link, `/pass/${made.body.data._id}`);
  });

  test('a user reads only their own: someone else’s is a 404, no token is a 401', async () => {
    await sweep();
    const [mine] = (await inbox('student4')).items;
    const other = await api().patch(`/api/notifications/${mine._id}/read`).set(auth(await tokenFor('student')));
    assert.equal(other.status, 404);
    assert.equal((await api().get('/api/notifications')).status, 401);
    await api().patch(`/api/notifications/${mine._id}/read`).set(auth(await tokenFor('student4'))).expect(200);
    assert.equal((await inbox('student4')).unread, 0);
    await api().patch('/api/notifications/read-all').set(auth(await tokenFor('instructorLab1'))).expect(200);
    assert.equal((await inbox('instructorLab1')).unread, 0);
  });

  test('a rolled-back action leaves no notification', async () => {
    const pending = await find({ equipmentTag: JETSON, status: 'PENDING' });
    const both = await Promise.all([patch('instructorLab3', pending._id, 'approve'), patch('student', pending._id, 'cancel')]);
    assert.ok(both.some((r) => r.status === 200));
    const approvedNote = await Notification.exists({ type: 'APPROVED' });
    assert.equal(Boolean(approvedNote), both[0].status === 200);
  });
});

import { test, before, after, beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  startStack, stopStack, reseed, setLabTime, api, tokenFor, auth, equipmentByTag, daysAhead, bookingBody, AYESHA, DANIYAL,
} from './helpers.js';

before(startStack);
after(stopStack);
beforeEach(reseed);

const TAG = {
  rigol: 'NUST-SEECS-EQ-001', // LAB-02, Open
  basys: 'NUST-SEECS-EQ-002', // LAB-01, Open
  jetson: 'NUST-SEECS-EQ-003', // LAB-03, FYP/Research
  ultimaker: 'NUST-SEECS-EQ-005', // LAB-04, Maintenance
  saleae: 'NUST-SEECS-EQ-006', // LAB-01, Open, 2 units, both booked tomorrow 09:00–11:00
  keysight: 'NUST-SEECS-EQ-004', // LAB-02, Open, 2 units, both booked tomorrow 14:00–16:00, Daniyal waiting
};

describe('Catalogue search and scoped equipment management', () => {
  test('keyword + filter search returns only matching items', async () => {
    const t = await tokenFor('student');
    const fpga = await api().get('/api/equipment').query({ q: 'fpga' }).set(auth(t));
    assert.equal(fpga.status, 200);
    assert.deepEqual(fpga.body.data.items.map((i) => i.tag), [TAG.basys]);

    const research = await api().get('/api/equipment').query({ clearance: 'FYP/Research', status: 'Available' }).set(auth(t));
    assert.ok(research.body.data.items.length > 0);
    assert.ok(research.body.data.items.every((i) => i.clearance === 'FYP/Research' && i.status === 'Available'));

    const none = await api().get('/api/equipment').query({ q: 'zzzz' }).set(auth(t));
    assert.equal(none.body.data.total, 0);

    const regexChars = await api().get('/api/equipment').query({ q: '.*(' }).set(auth(t));
    assert.equal(regexChars.status, 200, 'regex metacharacters are escaped');
  });

  test('unauthorized: a student cannot create equipment (403)', async () => {
    const t = await tokenFor('student');
    const res = await api().post('/api/equipment').set(auth(t)).send({ name: 'Hack', tag: 'NUST-SEECS-EQ-099' });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  test('instructor creates equipment in their OWN lab even if the body names another lab (201)', async () => {
    const t = await tokenFor('instructorLab1');
    const res = await api().post('/api/equipment').set(auth(t)).send({
      name: 'Tektronix TBS1102C Oscilloscope', tag: 'NUST-SEECS-EQ-020', category: 'Oscilloscopes',
      totalQty: 2, clearance: 'Open', specs: '100 MHz, 2 channels, 1 GS/s, 7-inch WVGA display.', lab: 'LAB-02',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.lab.code, 'LAB-01');
    assert.equal(res.body.data.availableQty, 2);
  });

  test('server-side schema validation rejects a bad asset (422 per field)', async () => {
    const t = await tokenFor('instructorLab1');
    const res = await api().post('/api/equipment').set(auth(t)).send({ name: 'ab', tag: 'bad-tag', category: 'Toasters', totalQty: 99, clearance: 'Open', specs: 'short' });
    assert.equal(res.status, 422);
    for (const f of ['name', 'tag', 'category', 'totalQty', 'specs']) assert.ok(res.body.error.fields[f], `field ${f}`);
  });

  test('unauthorized: instructor of LAB-01 cannot edit, maintain or retire LAB-02 equipment (403 OUT_OF_SCOPE)', async () => {
    const t = await tokenFor('instructorLab1');
    const rigol = await equipmentByTag(TAG.rigol, t);
    const put = await api().put(`/api/equipment/${rigol._id}`).set(auth(t)).send({ name: 'Renamed' });
    const ticket = await api().post('/api/maintenance').set(auth(t)).send({ equipmentId: rigol._id, kind: 'Service', units: 1, description: 'Yearly service.' });
    const del = await api().delete(`/api/equipment/${rigol._id}`).set(auth(t));
    for (const r of [put, ticket, del]) {
      assert.equal(r.status, 403);
      assert.equal(r.body.error.code, 'OUT_OF_SCOPE');
    }
  });

  test('successful update: instructor edits own equipment (200)', async () => {
    const t = await tokenFor('instructorLab1');
    const basys = await equipmentByTag(TAG.basys, t);
    const put = await api().put(`/api/equipment/${basys._id}`).set(auth(t)).send({ name: 'Digilent Basys 3 FPGA Board', totalQty: 10 });
    assert.equal(put.status, 200);
    assert.equal(put.body.data.name, 'Digilent Basys 3 FPGA Board');
    assert.equal(put.body.data.totalQty, 10);
  });

  test('retiring an asset with active bookings is a 409', async () => {
    const t = await tokenFor('instructorLab1');
    const basys = await equipmentByTag(TAG.basys, t);
    const res = await api().delete(`/api/equipment/${basys._id}`).set(auth(t));
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'HAS_ACTIVE_BOOKINGS');
  });
});

describe('Reservations: rules carried from A1/A2', () => {
  test('successful booking (201) uses a unit in that window only, not today', async () => {
    const t = await tokenFor('student');
    const saleae = await equipmentByTag(TAG.saleae, t);
    const date = await daysAhead(3);
    const res = await api().post('/api/reservations').set(auth(t)).send(bookingBody(saleae._id, date, '13:00', '15:00'));
    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, 'CONFIRMED');
    assert.equal(res.body.data.durationMinutes, 120);
    assert.match(res.body.data.ref, /^PASS-\d{4}-501399-\d{2}$/);
    const after = await equipmentByTag(TAG.saleae, t);
    assert.equal(after.availableQty, saleae.availableQty, 'a booking in 3 days does not make a unit busy now');
    const ayesha = await tokenFor('student2');
    const window = { equipmentId: saleae._id, date, startTime: '13:00', endTime: '15:00' };
    const check = await api().get('/api/reservations/check').query(window).set(auth(ayesha));
    assert.equal(check.body.data.available, true);
    assert.equal(check.body.data.unitsFree, 1);
  });

  test('a full slot is a 409 with the masked CMS and the earliest free window', async () => {
    const t = await tokenFor('student');
    const saleae = await equipmentByTag(TAG.saleae, t);
    const tomorrow = await daysAhead(1);
    const res = await api().post('/api/reservations').set(auth(t)).send(bookingBody(saleae._id, tomorrow, '10:00', '12:00'));
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'SLOT_CONFLICT');
    assert.equal(res.body.error.details.conflict.cmsMasked, '489***');
    assert.deepEqual(res.body.error.details.suggestion, { startTime: '11:00', endTime: '13:00' });
    assert.equal(res.body.error.details.waitlistable, true);
  });

  test('the 4.0 h quota, end-before-start, past dates and lab hours are 422s', async () => {
    const t = await tokenFor('student');
    const saleae = await equipmentByTag(TAG.saleae, t);
    const d = await daysAhead(3);
    const cases = [
      [bookingBody(saleae._id, d, '11:00', '16:00'), 'QUOTA_EXCEEDED'],
      [bookingBody(saleae._id, d, '12:00', '11:00'), 'INVALID_SEQUENCE'],
      [bookingBody(saleae._id, await daysAhead(-2), '10:00', '11:00'), 'PAST_SLOT'],
      [bookingBody(saleae._id, d, '07:00', '08:00'), 'OUTSIDE_HOURS'],
    ];
    for (const [body, code] of cases) {
      const res = await api().post('/api/reservations').set(auth(t)).send(body);
      assert.equal(res.status, 422, code);
      assert.equal(res.body.error.code, code);
    }
  });

  test('missing fields are a 422 listing each field', async () => {
    const t = await tokenFor('student');
    const saleae = await equipmentByTag(TAG.saleae, t);
    const res = await api().post('/api/reservations').set(auth(t)).send({ equipmentId: saleae._id, cmsId: '501399' });
    assert.equal(res.status, 422);
    for (const f of ['studentName', 'email', 'department', 'purpose', 'date', 'startTime', 'endTime', 'compliance']) {
      assert.ok(res.body.error.fields[f], `field ${f}`);
    }
  });

  test('booking equipment under maintenance is a 409', async () => {
    const t = await tokenFor('student');
    const printer = await equipmentByTag(TAG.ultimaker, t);
    const res = await api().post('/api/reservations').set(auth(t)).send(bookingBody(printer._id, await daysAhead(3), '10:00', '11:00'));
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'UNDER_MAINTENANCE');
  });

  test('unauthorized: booking under someone else’s CMS ID is a 403', async () => {
    const t = await tokenFor('student');
    const saleae = await equipmentByTag(TAG.saleae, t);
    const res = await api().post('/api/reservations').set(auth(t)).send(bookingBody(saleae._id, await daysAhead(3), '10:00', '11:00', { cmsId: '501140' }));
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'OWNERSHIP_MISMATCH');
  });

  test('unauthorized: instructors cannot book, students cannot cancel others or check in', async () => {
    const instructor = await tokenFor('instructorLab1');
    const student = await tokenFor('student');
    const saleae = await equipmentByTag(TAG.saleae, student);
    const book = await api().post('/api/reservations').set(auth(instructor)).send(bookingBody(saleae._id, await daysAhead(3), '10:00', '11:00'));
    assert.equal(book.status, 403);

    const ayesha = await tokenFor('student2');
    const list = await api().get('/api/reservations').set(auth(ayesha));
    const hers = list.body.data.find((r) => r.status === 'CONFIRMED');
    const cancel = await api().patch(`/api/reservations/${hers._id}/cancel`).set(auth(student));
    assert.equal(cancel.status, 403);
    assert.equal(cancel.body.error.code, 'NOT_OWNER');
    const view = await api().get(`/api/reservations/${hers._id}`).set(auth(student));
    assert.equal(view.status, 403);
    const checkin = await api().patch(`/api/reservations/${hers._id}/checkin`).set(auth(student));
    assert.equal(checkin.status, 403);
  });

  test('check-in → damaged return takes one unit out of service; invalid transitions are 409', async () => {
    const t = await tokenFor('instructorLab1');
    const list = await api().get('/api/reservations').set(auth(t));
    assert.ok(list.body.data.every((r) => r.lab.code === 'LAB-01'), 'instructor list is scoped to own lab');
    const booking = list.body.data.find((r) => r.status === 'CONFIRMED');

    const earlyReturn = await api().patch(`/api/reservations/${booking._id}/return`).set(auth(t)).send({ condition: 'Pristine', checklist: true });
    assert.equal(earlyReturn.status, 409);

    await setLabTime(booking.startTime, 1);
    const ci = await api().patch(`/api/reservations/${booking._id}/checkin`).set(auth(t));
    assert.equal(ci.status, 200);
    assert.equal(ci.body.data.status, 'IN-LAB');

    const noChecklist = await api().patch(`/api/reservations/${booking._id}/return`).set(auth(t)).send({ condition: 'Damaged' });
    assert.equal(noChecklist.status, 422);

    const ret = await api().patch(`/api/reservations/${booking._id}/return`).set(auth(t)).send({ condition: 'Damaged', checklist: true, notes: 'Burnt pin on JA header' });
    assert.equal(ret.status, 200);
    assert.equal(ret.body.data.status, 'RETURNED');
    assert.match(ret.body.meta.ticket, /^MT-\d{4}-\d{3}$/);
    const item = await equipmentByTag(booking.equipmentTag, t);
    assert.equal(item.outOfServiceQty, 1);
    assert.notEqual(item.status, 'Maintenance', 'the other units stay bookable');
  });

  test('race safety: two students booking the last unit at once → exactly one 201 and one 409', async () => {
    const hammad = await tokenFor('student');
    const ayesha = await tokenFor('student2');
    const saleae = await equipmentByTag(TAG.saleae, hammad);
    const d = await daysAhead(4);
    const first = await api().post('/api/reservations').set(auth(await tokenFor('student3'))).send(bookingBody(saleae._id, d, '10:00', '13:00', DANIYAL));
    assert.equal(first.status, 201);
    const [a, b] = await Promise.all([
      api().post('/api/reservations').set(auth(hammad)).send(bookingBody(saleae._id, d, '10:00', '12:00')),
      api().post('/api/reservations').set(auth(ayesha)).send(bookingBody(saleae._id, d, '11:00', '13:00', AYESHA)),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  });
});

describe('NEW: approval workflow for FYP/Research equipment', () => {
  test('booking is PENDING; only that lab’s instructor may approve', async () => {
    const student = await tokenFor('student');
    const jetson = await equipmentByTag(TAG.jetson, student);
    const created = await api().post('/api/reservations').set(auth(student))
      .send(bookingBody(jetson._id, await daysAhead(3), '10:00', '12:00', { purpose: 'Final Year Project (FYP) Milestone' }));
    assert.equal(created.status, 201);
    assert.equal(created.body.data.status, 'PENDING');
    assert.equal(created.body.data.requiresApproval, true);
    const id = created.body.data._id;

    const wrongLab = await api().patch(`/api/reservations/${id}/approve`).set(auth(await tokenFor('instructorLab1')));
    assert.equal(wrongLab.status, 403);
    const asStudent = await api().patch(`/api/reservations/${id}/approve`).set(auth(student));
    assert.equal(asStudent.status, 403);

    const ok = await api().patch(`/api/reservations/${id}/approve`).set(auth(await tokenFor('instructorLab3')));
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.status, 'CONFIRMED');
    assert.equal(ok.body.data.decision.by.name, 'Engr. Zeeshan Tariq');

    const twice = await api().patch(`/api/reservations/${id}/approve`).set(auth(await tokenFor('instructorLab3')));
    assert.equal(twice.status, 409);
  });

  test('rejecting needs a reason (422) and frees the unit for that window (200)', async () => {
    const zeeshan = await tokenFor('instructorLab3');
    const pending = (await api().get('/api/reservations').query({ status: 'PENDING' }).set(auth(zeeshan))).body.data[0];
    const noReason = await api().patch(`/api/reservations/${pending._id}/reject`).set(auth(zeeshan)).send({});
    assert.equal(noReason.status, 422);

    const jetson = await equipmentByTag(TAG.jetson, zeeshan);
    const window = { equipmentId: jetson._id, date: pending.date, startTime: '14:00', endTime: '16:00' };
    const unitsFree = async () => (await api().get('/api/reservations/check').query(window).set(auth(await tokenFor('student2')))).body.data.unitsFree;
    assert.equal(await unitsFree(), 3);
    const res = await api().patch(`/api/reservations/${pending._id}/reject`).set(auth(zeeshan)).send({ reason: 'Kits are booked for a department demo.' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, 'REJECTED');
    assert.equal(res.body.data.decision.reason, 'Kits are booked for a department demo.');
    assert.equal(await unitsFree(), 4);
  });
});

describe('NEW: waitlist with automatic promotion', () => {
  test('cannot wait for a free slot (409); can join a taken one; cancellation promotes the waiter', async () => {
    const daniyal = await tokenFor('student3');
    const hammad = await tokenFor('student');
    const saleae = await equipmentByTag(TAG.saleae, hammad); // 2 units
    const d = await daysAhead(5);

    const free = await api().post('/api/waitlist').set(auth(daniyal)).send(bookingBody(saleae._id, d, '10:00', '12:00', DANIYAL));
    assert.equal(free.status, 409);
    assert.equal(free.body.error.code, 'SLOT_AVAILABLE');

    const mine = await api().post('/api/reservations').set(auth(hammad)).send(bookingBody(saleae._id, d, '10:00', '12:00'));
    assert.equal(mine.status, 201);
    const second = await api().post('/api/reservations').set(auth(await tokenFor('student2'))).send(bookingBody(saleae._id, d, '10:00', '12:00', AYESHA));
    assert.equal(second.status, 201);

    const join = await api().post('/api/waitlist').set(auth(daniyal)).send(bookingBody(saleae._id, d, '11:00', '13:00', DANIYAL));
    assert.equal(join.status, 201);
    assert.equal(join.body.data.status, 'WAITING');
    assert.equal(join.body.data.position, 1);

    const dup = await api().post('/api/waitlist').set(auth(daniyal)).send(bookingBody(saleae._id, d, '11:00', '13:00', DANIYAL));
    assert.equal(dup.status, 409);

    const cancel = await api().patch(`/api/reservations/${mine.body.data._id}/cancel`).set(auth(hammad));
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.meta.promotedFromWaitlist, 1);

    const hisBookings = (await api().get('/api/reservations').set(auth(daniyal))).body.data;
    const promoted = hisBookings.find((r) => r.date === d && r.startTime === '11:00');
    assert.ok(promoted, 'waitlisted student now holds the slot');
    assert.equal(promoted.status, 'CONFIRMED');
    assert.equal(promoted.fromWaitlist, true);

    const entries = (await api().get('/api/waitlist').set(auth(daniyal))).body.data;
    assert.equal(entries.find((e) => e.date === d).status, 'PROMOTED');
  });

  test('rule violations cannot be waitlisted (422) and only the owner can leave (403)', async () => {
    const daniyal = await tokenFor('student3');
    const saleae = await equipmentByTag(TAG.saleae, daniyal);
    const quota = await api().post('/api/waitlist').set(auth(daniyal)).send(bookingBody(saleae._id, await daysAhead(1), '09:00', '14:00', DANIYAL));
    assert.equal(quota.status, 422);

    const entries = (await api().get('/api/waitlist').set(auth(daniyal))).body.data;
    const seeded = entries.find((e) => e.status === 'WAITING');
    const stranger = await api().delete(`/api/waitlist/${seeded._id}`).set(auth(await tokenFor('student')));
    assert.equal(stranger.status, 403);
    const leave = await api().delete(`/api/waitlist/${seeded._id}`).set(auth(daniyal));
    assert.equal(leave.status, 204);
  });
});

describe('Super Admin: labs, instructors and the analytics summary', () => {
  test('only the superadmin can commission labs (403 / 201 / 409 duplicate)', async () => {
    const body = { code: 'LAB-05', name: 'IoT & Networks Lab', room: 'IAEC Building, Room 112', school: 'SEECS - Department of Electrical Engg', capacity: 30 };
    const denied = await api().post('/api/labs').set(auth(await tokenFor('instructorLab1'))).send(body);
    assert.equal(denied.status, 403);
    const admin = await tokenFor('admin');
    const ok = await api().post('/api/labs').set(auth(admin)).send(body);
    assert.equal(ok.status, 201);
    const dup = await api().post('/api/labs').set(auth(admin)).send(body);
    assert.equal(dup.status, 409);
    const del = await api().delete(`/api/labs/${ok.body.data._id}`).set(auth(admin));
    assert.equal(del.status, 204);
  });

  test('decommissioning a lab with equipment is a 409', async () => {
    const admin = await tokenFor('admin');
    const labs = (await api().get('/api/labs').set(auth(admin))).body.data;
    const lab1 = labs.find((l) => l.code === 'LAB-01');
    const res = await api().delete(`/api/labs/${lab1._id}`).set(auth(admin));
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'LAB_NOT_EMPTY');
  });

  test('superadmin appoints an instructor who can then sign in, scoped to that lab', async () => {
    const admin = await tokenFor('admin');
    const labs = (await api().get('/api/labs').set(auth(admin))).body.data;
    const lab4 = labs.find((l) => l.code === 'LAB-04');
    const res = await api().post('/api/users/instructors').set(auth(admin)).send({
      name: 'Engr. Hina Rauf', email: 'hina.rauf@seecs.edu.pk', staffId: 'FL-019', labId: lab4._id, password: 'Initial#Pass9',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.lab.code, 'LAB-04');
    const login = await api().post('/api/auth/login').send({ email: 'hina.rauf@seecs.edu.pk', password: 'Initial#Pass9' });
    assert.equal(login.status, 200);
    assert.equal(login.body.data.user.lab.code, 'LAB-04');

    const studentTry = await api().get('/api/users/instructors').set(auth(await tokenFor('student')));
    assert.equal(studentTry.status, 403);
  });

  test('analytics: student 403, superadmin campus-wide, instructor scoped to own lab', async () => {
    const denied = await api().get('/api/analytics/summary').set(auth(await tokenFor('student')));
    assert.equal(denied.status, 403);

    const campus = await api().get('/api/analytics/summary').set(auth(await tokenFor('admin')));
    assert.equal(campus.status, 200);
    assert.equal(campus.body.data.scope.type, 'campus');
    assert.equal(campus.body.data.labUtilization.length, 4);
    assert.equal(campus.body.data.totals.pendingApproval, 1);
    assert.equal(campus.body.data.totals.waiting, 1);
    assert.ok(campus.body.data.totals.damageRate > 0);
    assert.equal(campus.body.data.busyHours.length, 10);

    const lab = await api().get('/api/analytics/summary').set(auth(await tokenFor('instructorLab1')));
    assert.equal(lab.body.data.scope.type, 'lab');
    assert.deepEqual(lab.body.data.labUtilization.map((l) => l.code), ['LAB-01']);
  });
});

describe('Equipment photos (optional, NEW)', () => {
  before(reseed);
  const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  test('instructor uploads a photo for own equipment; catalogue exposes a versioned URL; image is served (200)', async () => {
    const t = await tokenFor('instructorLab1');
    const basys = await equipmentByTag(TAG.basys, t);
    assert.equal(basys.imageUrl, null);
    const put = await api().put(`/api/equipment/${basys._id}/image`).set(auth(t)).send({ image: PNG_1PX });
    assert.equal(put.status, 200);
    assert.match(put.body.data.imageUrl, /\/image\?v=\d+$/);
    assert.equal(put.body.data.image, undefined, 'raw bytes never leak into JSON');

    const student = await tokenFor('student');
    const listed = await equipmentByTag(TAG.basys, student);
    assert.equal(listed.imageUrl, put.body.data.imageUrl);
    const img = await api().get(listed.imageUrl).set(auth(student));
    assert.equal(img.status, 200);
    assert.equal(img.headers['content-type'], 'image/png');
    assert.match(img.headers['cache-control'], /immutable/);

    const del = await api().delete(`/api/equipment/${basys._id}/image`).set(auth(t));
    assert.equal(del.status, 204);
    assert.equal((await api().get(listed.imageUrl).set(auth(student))).status, 404);
  });

  test('unauthorized: a student (403) or another lab’s instructor (403 OUT_OF_SCOPE) cannot set a photo', async () => {
    const lab1 = await tokenFor('instructorLab1');
    const rigol = await equipmentByTag(TAG.rigol, lab1); // LAB-02 asset
    const other = await api().put(`/api/equipment/${rigol._id}/image`).set(auth(lab1)).send({ image: PNG_1PX });
    assert.equal(other.status, 403);
    assert.equal(other.body.error.code, 'OUT_OF_SCOPE');
    const student = await tokenFor('student');
    const s = await api().put(`/api/equipment/${rigol._id}/image`).set(auth(student)).send({ image: PNG_1PX });
    assert.equal(s.status, 403);
    assert.equal((await api().get(`/api/equipment/${rigol._id}/image`)).status, 401);
  });

  test('invalid photos are rejected: SVG, spoofed type, oversize (422)', async () => {
    const t = await tokenFor('instructorLab1');
    const basys = await equipmentByTag(TAG.basys, t);
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString('base64')}`;
    const spoof = `data:image/png;base64,${Buffer.from('<html>not a png at all</html>').toString('base64')}`;
    const big = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(1_100_000)]).toString('base64')}`;
    for (const image of [svg, spoof, big, 42]) {
      const res = await api().put(`/api/equipment/${basys._id}/image`).set(auth(t)).send({ image });
      assert.equal(res.status, 422, String(image).slice(0, 30));
      assert.ok(res.body.error.fields.image);
    }
  });
});

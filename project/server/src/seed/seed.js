/**
 * Demo data — the same 4 labs, 8 equipment records and personas as A1/A2 (assignment-2/database/seed.sql),
 * plus two more lab engineers, an approval request, a waitlist entry and a week of returned history
 * so the analytics view has real records to aggregate. Dates are relative to "today" in Asia/Karachi.
 *
 * Every account uses SEED_DEMO_PASSWORD (from the environment), hashed with bcrypt before storage.
 */
import { Lab, User, Equipment, Reservation, WaitlistEntry, MaintenanceTicket, Notification, Counter } from '../models/index.js';
import { env } from '../config/env.js';
import { addDays, nowInLabZone, toHHMM, toMinutes } from '../utils/time.js';

const LABS = [
  { code: 'LAB-01', name: 'Embedded Systems Lab', room: 'Academic Block 1, Room A-204', school: 'SEECS - Department of Computing', capacity: 35, openTime: '08:30', closeTime: '17:00' },
  { code: 'LAB-02', name: 'Circuits & Telecom Lab', room: 'Academic Block 1, Room B-102', school: 'SEECS - Department of Electrical Engg', capacity: 40, openTime: '09:00', closeTime: '17:30' },
  { code: 'LAB-03', name: 'AI & Robotics Lab', room: 'Academic Block 2, Room C-305', school: 'SEECS - Department of Computing', capacity: 25, openTime: '08:30', closeTime: '18:00' },
  { code: 'LAB-04', name: 'FabLab Prototyping Workshop', room: 'Mechanical Wing, Room W-01', school: 'SMME - School of Mechanical & Mfg', capacity: 20, openTime: '09:00', closeTime: '16:30' },
];

const USERS = [
  { key: 'hammad', name: 'Muhammad Hammad Butt', role: 'student', cmsId: '501399', department: 'BS Software Engineering - SE15B', email: 'mbutt.se15@seecs.edu.pk' },
  { key: 'ayesha', name: 'Ayesha Malik', role: 'student', cmsId: '501140', department: 'BS Electrical Engineering - EE12', email: 'amalik.ee12@seecs.edu.pk' },
  { key: 'daniyal', name: 'Daniyal Khan', role: 'student', cmsId: '489211', department: 'BS Computer Science - CS14A', email: 'dkhan.cs14@seecs.edu.pk' },
  { key: 'sara', name: 'Sara Ahmed', role: 'student', cmsId: '512077', department: 'BS Computer Science - CS14A', email: 'sahmed.cs14@seecs.edu.pk' },
  { key: 'asif', name: 'Engr. Asif Bilal', role: 'instructor', staffId: 'ES-108', lab: 'LAB-01', email: 'asif.bilal@seecs.edu.pk' },
  { key: 'maria', name: 'Engr. Maria Siddiqui', role: 'instructor', staffId: 'CT-214', lab: 'LAB-02', email: 'maria.siddiqui@seecs.edu.pk' },
  { key: 'zeeshan', name: 'Engr. Zeeshan Tariq', role: 'instructor', staffId: 'AR-305', lab: 'LAB-03', email: 'zeeshan.tariq@seecs.edu.pk' },
  { key: 'bilal', name: 'Engr. Bilal Farooq', role: 'instructor', staffId: 'FL-011', lab: 'LAB-04', email: 'bilal.farooq@seecs.edu.pk' },
  { key: 'admin', name: 'Central Labs Admin', role: 'superadmin', staffId: 'DL-001', email: 'labs.dean@seecs.edu.pk' },
];

const EQUIPMENT = [
  { key: 'rigol', tag: 'NUST-SEECS-EQ-001', name: 'Rigol DS1054Z 4-Ch Digital Storage Oscilloscope', category: 'Oscilloscopes', lab: 'LAB-02', totalQty: 6, clearance: 'Open',
    specs: '50 MHz Bandwidth, 4 Analog Channels, 1 GSa/s Real-time Sample Rate, 24 Mpts Memory Depth with 4x 10:1 passive probes included.' },
  { key: 'basys', tag: 'NUST-SEECS-EQ-002', name: 'Xilinx Basys 3 Artix-7 FPGA Trainer Board', category: 'FPGA Boards', lab: 'LAB-01', totalQty: 8, clearance: 'Open',
    specs: 'Artix-7 XC7A35T-1CPG236C, 33,280 Logic Cells, 16 User Switches, 16 LEDs, 4-digit 7-segment display, USB-JTAG onboard.' },
  { key: 'jetson', tag: 'NUST-SEECS-EQ-003', name: 'NVIDIA Jetson Orin Nano AI Development Kit (8GB)', category: 'AI & Robotics', lab: 'LAB-03', totalQty: 4, clearance: 'FYP/Research',
    specs: '40 TOPS AI compute, 6-core ARM Cortex-A78AE v8.2, 1024-core NVIDIA Ampere GPU with 32 Tensor Cores, pre-flashed JetPack 6.0.' },
  { key: 'keysight', tag: 'NUST-SEECS-EQ-004', name: 'Keysight 33220A 20MHz Arbitrary Waveform Generator', category: 'Signal Generators', lab: 'LAB-02', totalQty: 2, clearance: 'Open',
    specs: '20 MHz Sine & Square waveforms, Ramp, Triangle, Noise, 14-bit 50 MSa/s 64 k-point Arbitrary Waveforms, USB & GPIB interfaces.' },
  { key: 'ultimaker', tag: 'NUST-SEECS-EQ-005', name: 'Ultimaker S3 Dual-Extrusion 3D Rapid Printer', category: '3D Printers', lab: 'LAB-04', totalQty: 2, clearance: 'FYP/Research',
    specs: 'Dual print heads, 230 x 190 x 200 mm build volume, PLA/Tough PLA/ABS compatible, undergoing heated-bed recalibration.' },
  { key: 'saleae', tag: 'NUST-SEECS-EQ-006', name: 'Saleae Logic Pro 16 USB Logic Analyzer', category: 'Logic Analyzers', lab: 'LAB-01', totalQty: 2, clearance: 'Open',
    specs: '16 digital/analog channels, 500 MS/s digital sampling, 50 MS/s analog, supports SPI, I2C, CAN, UART, USB packet decode.' },
  { key: 'rpi', tag: 'NUST-SEECS-EQ-007', name: 'Raspberry Pi 5 (8GB) Edge IoT Sensor Cluster', category: 'AI & Robotics', lab: 'LAB-01', totalQty: 5, clearance: 'Open',
    specs: 'Quad-core ARM Cortex-A76 @ 2.4GHz, 8GB LPDDR4X, PCIe 2.0 interface, dual 4K HDMI, equipped with BME680 environmental sensor shield.' },
  { key: 'quest', tag: 'NUST-SEECS-EQ-008', name: 'Meta Quest 3 VR Development Headset with Spatial Anchors', category: 'AI & Robotics', lab: 'LAB-03', totalQty: 3, clearance: 'FYP/Research',
    specs: 'Snapdragon XR2 Gen 2, 4K+ Infinite Display, Full-color passthrough cameras for MR robotics teleoperation, Touch Plus controllers.' },
];

const PURPOSE = {
  course: 'Course Lab Assignment (CS344 Web Engg)',
  fyp: 'Final Year Project (FYP) Milestone',
  research: 'Faculty Supervised Research',
  hack: 'Society / Hardware Hackathon',
};

/**
 * A slot today that starts soon, so the check-out desk has something to do whenever the data is
 * loaded. Falls back to tomorrow when the lab has too little time left today.
 */
function slotSoon(labCode, now, lead, duration) {
  const lab = LABS.find((l) => l.code === labCode);
  const start = Math.max(toMinutes(lab.openTime), Math.ceil(now.minutes / 15) * 15) + lead;
  if (start + duration <= toMinutes(lab.closeTime)) return [0, toHHMM(start), toHHMM(start + duration)];
  const tomorrow = toMinutes(lab.openTime) + lead;
  return [1, toHHMM(tomorrow), toHHMM(tomorrow + duration)];
}

/**
 * [who, equipment, dayOffset, start, end, status, purpose, supervisor, extra]
 * Upcoming bookings first, then history for the reports.
 */
function reservationRows(now) {
  return [
    ['hammad', 'basys', ...slotSoon('LAB-01', now, 0, 120), 'CONFIRMED', PURPOSE.course, 'Dr. Adeel / Engr. Usama'],
    ['ayesha', 'rigol', ...slotSoon('LAB-02', now, 60, 120), 'CONFIRMED', PURPOSE.fyp, 'Dr. Rizwan'],
    ['daniyal', 'saleae', 1, '09:00', '11:00', 'CONFIRMED', PURPOSE.research, 'Dr. Zafar'],
    // New in A3: an FYP/Research booking waiting for the AI & Robotics instructor's decision
    ['hammad', 'jetson', 1, '14:00', '16:00', 'PENDING', PURPOSE.fyp, 'Dr. Adeel / Engr. Usama', { requiresApproval: true }],
    ['ayesha', 'quest', 2, '10:00', '12:00', 'CONFIRMED', PURPOSE.research, 'Dr. Rizwan', { requiresApproval: true, approved: 'zeeshan' }],
    // Two units, both booked: the Saleae tomorrow 09:00–11:00 and the Keysight tomorrow 14:00–16:00 are full
    ['ayesha', 'saleae', 1, '09:00', '11:00', 'CONFIRMED', PURPOSE.course, 'Dr. Rizwan'],
    ['ayesha', 'keysight', 1, '14:00', '16:00', 'CONFIRMED', PURPOSE.fyp, 'Dr. Rizwan'],
    ['hammad', 'keysight', 1, '14:00', '16:00', 'CONFIRMED', PURPOSE.course, 'Dr. Adeel / Engr. Usama'],
    // Never returned: overdue, blocks Sara from booking, and keeps one Basys board unavailable today
    ['sara', 'basys', -1, '14:00', '16:00', 'IN-LAB', PURPOSE.course, 'Dr. Zafar'],
    // History (returned / cancelled / rejected) across the last week
    ['hammad', 'saleae', -1, '09:00', '11:00', 'RETURNED', PURPOSE.course, 'Dr. Adeel / Engr. Usama', { condition: 'Pristine' }],
    ['ayesha', 'rigol', -1, '10:00', '13:00', 'RETURNED', PURPOSE.fyp, 'Dr. Rizwan', { condition: 'Minor', notes: 'One probe ground clip loose.' }],
    ['daniyal', 'rpi', -2, '11:00', '13:00', 'RETURNED', PURPOSE.hack, 'Dr. Zafar', { condition: 'Pristine' }],
    ['hammad', 'basys', -2, '14:00', '16:00', 'RETURNED', PURPOSE.course, 'Dr. Adeel / Engr. Usama', { condition: 'Pristine' }],
    ['ayesha', 'keysight', -3, '09:30', '11:30', 'RETURNED', PURPOSE.course, 'Dr. Rizwan', { condition: 'Pristine' }],
    ['daniyal', 'jetson', -3, '10:00', '14:00', 'RETURNED', PURPOSE.research, 'Dr. Zafar', { condition: 'Minor', notes: 'Fan noise under load.', requiresApproval: true, approved: 'zeeshan' }],
    ['hammad', 'rpi', -4, '13:00', '15:00', 'RETURNED', PURPOSE.hack, 'Dr. Adeel / Engr. Usama', { condition: 'Pristine' }],
    ['ayesha', 'ultimaker', -5, '10:00', '13:00', 'RETURNED', PURPOSE.fyp, 'Dr. Rizwan', { condition: 'Damaged', notes: 'Heated bed thermistor failure — sent for recalibration.', requiresApproval: true, approved: 'bilal' }],
    ['daniyal', 'saleae', -5, '14:00', '15:30', 'RETURNED', PURPOSE.course, 'Dr. Zafar', { condition: 'Pristine' }],
    ['sara', 'rpi', -3, '09:00', '11:00', 'RETURNED', PURPOSE.course, 'Dr. Zafar', { condition: 'Damaged', notes: 'USB-C power port is loose and cuts out.', late: 35 }],
    ['daniyal', 'basys', -4, '10:00', '12:00', 'NO_SHOW', PURPOSE.course, 'Dr. Zafar'],
    ['hammad', 'rigol', -6, '11:00', '12:00', 'CANCELLED', PURPOSE.course, 'Dr. Adeel / Engr. Usama'],
    ['daniyal', 'quest', -6, '09:00', '11:00', 'REJECTED', PURPOSE.hack, 'Dr. Zafar', { requiresApproval: true, rejected: 'zeeshan', reason: 'Headsets are reserved for FYP teleoperation trials this week.' }],
  ];
}

export async function resetDatabase() {
  await Promise.all([Lab, User, Equipment, Reservation, WaitlistEntry, MaintenanceTicket, Notification, Counter].map((m) => m.deleteMany({})));
}

export async function seedDemo() {
  await resetDatabase();
  const now = nowInLabZone();
  const today = now.date;
  const passwordHash = await User.hashPassword(env.seedPassword);

  const labs = await Lab.insertMany(LABS);
  const labByCode = Object.fromEntries(labs.map((l) => [l.code, l]));

  const users = await User.insertMany(USERS.map(({ key, lab, ...u }) => ({ ...u, passwordHash, lab: lab ? labByCode[lab]._id : null })));
  const userByKey = Object.fromEntries(USERS.map((u, i) => [u.key, users[i]]));

  const equipment = await Equipment.insertMany(EQUIPMENT.map(({ key, lab, ...e }) => ({ ...e, lab: labByCode[lab]._id })));
  const eqByKey = Object.fromEntries(EQUIPMENT.map((e, i) => [e.key, equipment[i]]));

  const rows = reservationRows(now);
  const docs = rows.map(([who, eqKey, offset, startTime, endTime, status, purpose, supervisor, extra = {}], i) => {
    const u = userByKey[who];
    const e = eqByKey[eqKey];
    const date = addDays(today, offset);
    const created = new Date(`${addDays(date, -1)}T09:00:00+05:00`);
    const doc = {
      ref: `PASS-${date.slice(0, 4)}-${u.cmsId}-${String(i + 1).padStart(2, '0')}`,
      equipment: e._id, lab: e.lab, user: u._id, equipmentName: e.name, equipmentTag: e.tag,
      studentName: u.name, cmsId: u.cmsId, email: u.email, department: u.department, purpose, supervisor,
      date, startTime, endTime, status, requiresApproval: Boolean(extra.requiresApproval),
      createdAt: created, updatedAt: created,
    };
    if (extra.approved || extra.rejected) {
      doc.decision = {
        by: userByKey[extra.approved ?? extra.rejected]._id,
        at: new Date(created.getTime() + (3 + (i % 4)) * 3_600_000),
        reason: extra.reason,
      };
    }
    if (status === 'RETURNED' || status === 'IN-LAB') doc.checkedInAt = new Date(`${date}T${startTime}:00+05:00`);
    if (status === 'NO_SHOW') doc.closedAt = new Date(Date.parse(`${date}T${startTime}:00+05:00`) + 30 * 60_000);
    if (status === 'RETURNED') {
      doc.lateMinutes = extra.late ?? 0;
      doc.returnedAt = new Date(Date.parse(`${date}T${endTime}:00+05:00`) + doc.lateMinutes * 60_000);
      doc.returnCondition = extra.condition;
      doc.returnNotes = extra.notes ?? '';
    }
    return doc;
  });
  // timestamps:false keeps the historical createdAt values above.
  await Reservation.insertMany(docs, { timestamps: false });
  await Counter.create({ _id: 'reservation', seq: docs.length });

  // Open and finished maintenance: the 3D printer is fully out, one Raspberry Pi is out, one old repair is done.
  const damagedReturn = (key) => docs.find((x) => String(x.equipment) === String(eqByKey[key]._id) && x.returnCondition === 'Damaged').ref;
  const ticket = async (n, key, by, daysAgo, fields, from) => {
    const e = eqByKey[key];
    const createdAt = new Date(`${addDays(today, -daysAgo)}T13:30:00+05:00`);
    return {
      ref: `MT-${today.slice(0, 4)}-${String(n).padStart(3, '0')}`, equipment: e._id, lab: e.lab, equipmentName: e.name, equipmentTag: e.tag,
      reportedBy: userByKey[by]._id, reservation: from ? (await Reservation.findOne({ ref: from }).select('_id'))._id : null, createdAt, updatedAt: createdAt, ...fields,
    };
  };
  const tickets = [
    await ticket(1, 'rigol', 'maria', 12, {
      kind: 'Calibration', units: 1, description: 'Channel 3 reads 4% high against the reference source.',
      status: 'RESOLVED', outcome: 'Repaired', resolution: 'Recalibrated and checked against the reference source.', resolvedBy: userByKey.maria._id, resolvedAt: new Date(`${addDays(today, -9)}T11:00:00+05:00`),
    }),
    await ticket(2, 'ultimaker', 'bilal', 5, { kind: 'Damage', units: 2, description: 'Heated bed thermistor failure. Both printers sent for recalibration.' }, damagedReturn('ultimaker')),
    await ticket(3, 'rpi', 'asif', 3, { kind: 'Damage', units: 1, description: 'USB-C power port is loose and cuts out.' }, damagedReturn('rpi')),
  ];
  await MaintenanceTicket.insertMany(tickets, { timestamps: false });
  await Counter.create({ _id: 'ticket', seq: tickets.length });

  // Daniyal is queued for the Keysight tomorrow, when both units are taken.
  const d = userByKey.daniyal;
  await WaitlistEntry.create({
    equipment: eqByKey.keysight._id, lab: eqByKey.keysight.lab, user: d._id,
    studentName: d.name, cmsId: d.cmsId, email: d.email, department: d.department,
    purpose: PURPOSE.course, supervisor: 'Dr. Zafar', date: addDays(today, 1), startTime: '14:00', endTime: '16:00',
  });

  return { labs: labs.length, users: users.length, equipment: equipment.length, reservations: docs.length, waitlist: 1, tickets: tickets.length };
}

export async function seedIfEmpty() {
  if (await Lab.estimatedDocumentCount() > 0) {
    console.log('[LabShaib seed] database already has data — skipping');
    return null;
  }
  const counts = await seedDemo();
  console.log('[LabShaib seed] demo data loaded', counts);
  return counts;
}


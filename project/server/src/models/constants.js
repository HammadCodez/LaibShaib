/** Enumerations shared by models, routes and seed data (carried verbatim from A2). */
export const ROLES = ['student', 'instructor', 'superadmin'];

export const SCHOOLS = [
  'SEECS - Department of Computing',
  'SEECS - Department of Electrical Engg',
  'SMME - School of Mechanical & Mfg',
  'SCME - Chemical & Materials',
];

export const CATEGORIES = ['Oscilloscopes', 'FPGA Boards', 'AI & Robotics', '3D Printers', 'Signal Generators', 'Logic Analyzers'];
export const CLEARANCES = ['Open', 'FYP/Research'];
/** Statuses shown to users. 'Reserved' means every unit is in use right now, and is calculated, never stored. */
export const EQUIPMENT_STATUSES = ['Available', 'Reserved', 'Maintenance'];
export const STORED_EQUIPMENT_STATUSES = ['Available', 'Maintenance'];

export const DEPARTMENTS = [
  'BS Software Engineering - SE15B',
  'BS Computer Science - CS14A',
  'BS Electrical Engineering - EE12',
  'MS Computer Science / AI',
];
export const PURPOSES = [
  'Course Lab Assignment (CS344 Web Engg)',
  'Final Year Project (FYP) Milestone',
  'Faculty Supervised Research',
  'Society / Hardware Hackathon',
];

/** PENDING and REJECTED are new in A3 (approval workflow for FYP/Research clearance). */
export const RESERVATION_STATUSES = ['PENDING', 'CONFIRMED', 'IN-LAB', 'RETURNED', 'CANCELLED', 'REJECTED'];
/** Statuses that hold a time slot and a unit. */
export const ACTIVE_STATUSES = ['PENDING', 'CONFIRMED', 'IN-LAB'];
export const RETURN_CONDITIONS = ['Pristine', 'Minor', 'Damaged'];

export const WAITLIST_STATUSES = ['WAITING', 'PROMOTED', 'LEFT', 'EXPIRED'];

export const CMS_RE = /^[0-9]{6}$/;
export const NAME_RE = /^[\p{L} .'-]+$/u;
export const TAG_RE = /^NUST-[A-Z]+-EQ-[0-9]{3}$/;
export const LAB_CODE_RE = /^LAB-[0-9]{2}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

-- LabShaib — Assignment 2 seed data (same records as Assignment 1)
-- {{TODAY}} / {{TOMORROW}} are substituted with real dates by the PHP initialiser.

INSERT INTO labs (id, name, room, school, engineer_name, capacity, open_time, close_time) VALUES
 ('LAB-01', 'Embedded Systems Lab',        'Academic Block 1, Room A-204', 'SEECS - Department of Computing',      'Engr. Asif Bilal',     35, '08:30', '17:00'),
 ('LAB-02', 'Circuits & Telecom Lab',      'Academic Block 1, Room B-102', 'SEECS - Department of Electrical Engg', 'Engr. Maria Siddiqui', 40, '09:00', '17:30'),
 ('LAB-03', 'AI & Robotics Lab',           'Academic Block 2, Room C-305', 'SEECS - Department of Computing',      'Engr. Zeeshan Tariq',  25, '08:30', '18:00'),
 ('LAB-04', 'FabLab Prototyping Workshop', 'Mechanical Wing, Room W-01',   'SMME - School of Mechanical & Mfg',    'Engr. Bilal Farooq',   20, '09:00', '16:30');

INSERT INTO users (id, name, role, cms_id, staff_id, lab_id, email) VALUES
 (1, 'Muhammad Hammad Butt', 'student',    '501399', NULL,     NULL,     'mbutt.se15@seecs.edu.pk'),
 (2, 'Ayesha Malik',         'student',    '501140', NULL,     NULL,     'amalik.ee12@seecs.edu.pk'),
 (3, 'Daniyal Khan',         'student',    '489211', NULL,     NULL,     'dkhan.cs14@seecs.edu.pk'),
 (4, 'Engr. Asif Bilal',     'instructor', NULL,     'ES-108', 'LAB-01', 'asif.bilal@seecs.edu.pk'),
 (5, 'Engr. Maria Siddiqui', 'instructor', NULL,     'CT-214', 'LAB-02', 'maria.siddiqui@seecs.edu.pk'),
 (6, 'Central Labs Admin',   'superadmin', NULL,     'DL-001', NULL,     'labs.dean@seecs.edu.pk');

INSERT INTO equipment (id, tag, name, category, lab_id, total_qty, available_qty, status, clearance, specs) VALUES
 (1, 'NUST-SEECS-EQ-001', 'Rigol DS1054Z 4-Ch Digital Storage Oscilloscope', 'Oscilloscopes', 'LAB-02', 6, 4, 'Available', 'Open',
  '50 MHz Bandwidth, 4 Analog Channels, 1 GSa/s Real-time Sample Rate, 24 Mpts Memory Depth with 4x 10:1 passive probes included.'),
 (2, 'NUST-SEECS-EQ-002', 'Xilinx Basys 3 Artix-7 FPGA Trainer Board', 'FPGA Boards', 'LAB-01', 8, 5, 'Available', 'Open',
  'Artix-7 XC7A35T-1CPG236C, 33,280 Logic Cells, 16 User Switches, 16 LEDs, 4-digit 7-segment display, USB-JTAG onboard.'),
 (3, 'NUST-SEECS-EQ-003', 'NVIDIA Jetson Orin Nano AI Development Kit (8GB)', 'AI & Robotics', 'LAB-03', 4, 2, 'Available', 'FYP/Research',
  '40 TOPS AI compute, 6-core ARM Cortex-A78AE v8.2, 1024-core NVIDIA Ampere GPU with 32 Tensor Cores, pre-flashed JetPack 6.0.'),
 (4, 'NUST-SEECS-EQ-004', 'Keysight 33220A 20MHz Arbitrary Waveform Generator', 'Signal Generators', 'LAB-02', 3, 3, 'Available', 'Open',
  '20 MHz Sine & Square waveforms, Ramp, Triangle, Noise, 14-bit 50 MSa/s 64 k-point Arbitrary Waveforms, USB & GPIB interfaces.'),
 (5, 'NUST-SEECS-EQ-005', 'Ultimaker S3 Dual-Extrusion 3D Rapid Printer', '3D Printers', 'LAB-04', 2, 0, 'Maintenance', 'FYP/Research',
  'Dual print heads, 230 x 190 x 200 mm build volume, PLA/Tough PLA/ABS compatible, undergoing heated-bed recalibration.'),
 (6, 'NUST-SEECS-EQ-006', 'Saleae Logic Pro 16 USB Logic Analyzer', 'Logic Analyzers', 'LAB-01', 4, 3, 'Available', 'Open',
  '16 digital/analog channels, 500 MS/s digital sampling, 50 MS/s analog, supports SPI, I2C, CAN, UART, USB packet decode.'),
 (7, 'NUST-SEECS-EQ-007', 'Raspberry Pi 5 (8GB) Edge IoT Sensor Cluster', 'AI & Robotics', 'LAB-01', 5, 3, 'Available', 'Open',
  'Quad-core ARM Cortex-A76 @ 2.4GHz, 8GB LPDDR4X, PCIe 2.0 interface, dual 4K HDMI, equipped with BME680 environmental sensor shield.'),
 (8, 'NUST-SEECS-EQ-008', 'Meta Quest 3 VR Development Headset with Spatial Anchors', 'AI & Robotics', 'LAB-03', 3, 1, 'Available', 'FYP/Research',
  'Snapdragon XR2 Gen 2, 4K+ Infinite Display, Full-color passthrough cameras for MR robotics teleoperation, Touch Plus controllers.');

INSERT INTO reservations (id, ref, equipment_id, user_id, student_name, cms_id, email, department, purpose, supervisor, date, start_time, end_time, duration_minutes, status) VALUES
 (1, 'PASS-2026-501399-01', 2, 1, 'Muhammad Hammad Butt', '501399', 'mbutt.se15@seecs.edu.pk', 'BS Software Engineering - SE15B',
  'Course Lab Assignment (CS344 Web Engg)', 'Dr. Adeel / Engr. Usama', '{{TODAY}}', '10:00', '12:30', 150, 'CONFIRMED'),
 (2, 'PASS-2026-501140-02', 1, 2, 'Ayesha Malik', '501140', 'amalik.ee12@seecs.edu.pk', 'BS Electrical Engineering - EE12',
  'Final Year Project (FYP) Milestone', 'Dr. Rizwan', '{{TODAY}}', '13:00', '16:00', 180, 'CONFIRMED'),
 (3, 'PASS-2026-489211-03', 6, 3, 'Daniyal Khan', '489211', 'dkhan.cs14@seecs.edu.pk', 'BS Computer Science - CS14A',
  'Faculty Supervised Research', 'Dr. Zafar', '{{TOMORROW}}', '09:00', '11:00', 120, 'CONFIRMED');

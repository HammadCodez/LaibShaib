<?php
/**
 * GET   /api/reservations.php                         -> role-scoped reservation list
 *                                                         (student: own; instructor: own lab; superadmin: all)
 * GET   /api/reservations.php?check=1&equipmentId=&date=&startTime=&endTime=
 *                                                      -> live slot availability + earliest alternative
 * POST  /api/reservations.php                         -> create booking (student, CSRF)
 * PATCH /api/reservations.php?id=N  {"action": ...}   -> cancel (owner) | checkin | return (lab instructor) (CSRF)
 *
 * Conflict rule (agents.md §3.2): StartA < EndB AND EndA > StartB on the same equipment + date.
 */

declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

const DEPARTMENTS = [
    'BS Software Engineering - SE15B',
    'BS Computer Science - CS14A',
    'BS Electrical Engineering - EE12',
    'MS Computer Science / AI',
];
const PURPOSES = [
    'Course Lab Assignment (CS344 Web Engg)',
    'Final Year Project (FYP) Milestone',
    'Faculty Supervised Research',
    'Society / Hardware Hackathon',
];

function reservation_select(): string
{
    return 'SELECT r.id, r.ref, r.equipment_id AS equipmentId, r.user_id AS userId, r.student_name AS studentName,
                   r.cms_id AS cmsId, r.email, r.department, r.purpose, r.supervisor, r.date,
                   r.start_time AS startTime, r.end_time AS endTime, r.duration_minutes AS durationMinutes,
                   ROUND(r.duration_minutes / 60.0, 2) AS durationHours, r.status,
                   r.return_condition AS returnCondition, r.return_notes AS returnNotes, r.created_at AS createdAt,
                   e.name AS equipmentName, e.tag AS equipmentTag, e.lab_id AS labId,
                   l.name AS labName, l.room AS labRoom, l.engineer_name AS labEngineer, l.school AS labSchool
              FROM reservations r
              JOIN equipment e ON e.id = r.equipment_id
              JOIN labs l ON l.id = e.lab_id';
}

function find_reservation(int $id): array
{
    $stmt = db()->prepare(reservation_select() . ' WHERE r.id = :id');
    $stmt->execute([':id' => $id]);
    $row = $stmt->fetch();
    if (!$row) {
        throw new ApiError(404, 'NOT_FOUND', 'Reservation not found.');
    }
    return $row;
}

function load_equipment_for_booking(int $equipmentId): array
{
    $stmt = db()->prepare(
        'SELECT e.id, e.name, e.tag, e.status, e.available_qty, e.total_qty, e.lab_id, l.open_time, l.close_time, l.name AS lab_name
           FROM equipment e JOIN labs l ON l.id = e.lab_id WHERE e.id = :id'
    );
    $stmt->execute([':id' => $equipmentId]);
    $row = $stmt->fetch();
    if (!$row) {
        throw new ApiError(404, 'NOT_FOUND', 'Equipment not found.');
    }
    return $row;
}

/** Active bookings for one equipment item on one date, sorted by start. */
function day_bookings(int $equipmentId, string $date): array
{
    $stmt = db()->prepare(
        "SELECT ref, cms_id, start_time, end_time FROM reservations
          WHERE equipment_id = :eq AND date = :date AND status IN ('CONFIRMED','IN-LAB')
          ORDER BY start_time"
    );
    $stmt->execute([':eq' => $equipmentId, ':date' => $date]);
    return $stmt->fetchAll();
}

/**
 * The single authoritative slot evaluator, used by both the live check and the create handler.
 * Returns ['available' => bool, 'code', 'reason', 'durationMinutes', 'conflict', 'suggestion'].
 */
function evaluate_slot(array $eq, string $date, string $start, string $end): array
{
    $startM = time_to_minutes($start);
    $endM = time_to_minutes($end);
    $duration = $endM - $startM;
    $result = ['available' => false, 'durationMinutes' => max(0, $duration), 'conflict' => null, 'suggestion' => null];

    if ($endM <= $startM) {
        return $result + ['code' => 'INVALID_SEQUENCE', 'reason' => 'Session End Time must be strictly later than Start Time.'];
    }
    if ($duration > MAX_SESSION_MINUTES) {
        return $result + ['code' => 'QUOTA_EXCEEDED', 'reason' => sprintf(
            'Exceeds university quota: maximum single session is 4.0 hours (requested %.1f hours).', $duration / 60
        )];
    }
    if ($duration < 15) {
        return $result + ['code' => 'TOO_SHORT', 'reason' => 'Minimum reservation length is 15 minutes.'];
    }

    $today = date('Y-m-d');
    $nowM = time_to_minutes(date('H:i'));
    if ($date < $today || ($date === $today && $startM < $nowM)) {
        return $result + ['code' => 'PAST_SLOT', 'reason' => 'Reservations cannot start in the past.'];
    }

    $openM = time_to_minutes($eq['open_time']);
    $closeM = time_to_minutes($eq['close_time']);
    if ($startM < $openM || $endM > $closeM) {
        return $result + ['code' => 'OUTSIDE_HOURS', 'reason' => sprintf(
            '%s operates %s – %s. Choose a slot inside operating hours.', $eq['lab_name'], $eq['open_time'], $eq['close_time']
        )];
    }

    if ($eq['status'] === 'Maintenance') {
        return $result + ['code' => 'UNDER_MAINTENANCE', 'reason' => 'This equipment is under maintenance and cannot be booked.'];
    }
    if ((int) $eq['available_qty'] <= 0) {
        return $result + ['code' => 'NO_UNITS', 'reason' => 'All units of this equipment are currently reserved.'];
    }

    $bookings = day_bookings((int) $eq['id'], $date);
    foreach ($bookings as $b) {
        $bStart = time_to_minutes($b['start_time']);
        $bEnd = time_to_minutes($b['end_time']);
        if ($startM < $bEnd && $endM > $bStart) {
            $suggestion = earliest_free_window($bookings, $duration, $openM, $closeM, $date === $today ? $nowM : 0);
            return array_merge($result, [
                'code' => 'SLOT_CONFLICT',
                'reason' => sprintf(
                    'Scheduling conflict: already reserved on %s from %s to %s (booking %s by CMS %s).',
                    $date, $b['start_time'], $b['end_time'], $b['ref'], mask_cms($b['cms_id'])
                ),
                'conflict' => ['ref' => $b['ref'], 'startTime' => $b['start_time'], 'endTime' => $b['end_time'], 'cmsMasked' => mask_cms($b['cms_id'])],
                'suggestion' => $suggestion,
            ]);
        }
    }

    return array_merge($result, ['available' => true, 'code' => 'AVAILABLE', 'reason' => 'Slot is available.']);
}

/** Scans in 15-minute steps for the first window of the same length that collides with nothing. */
function earliest_free_window(array $bookings, int $duration, int $openM, int $closeM, int $notBeforeM): ?array
{
    $from = max($openM, (int) (ceil($notBeforeM / 15) * 15));
    for ($s = $from; $s + $duration <= $closeM; $s += 15) {
        $e = $s + $duration;
        $clash = false;
        foreach ($bookings as $b) {
            if ($s < time_to_minutes($b['end_time']) && $e > time_to_minutes($b['start_time'])) {
                $clash = true;
                break;
            }
        }
        if (!$clash) {
            return ['startTime' => minutes_to_time($s), 'endTime' => minutes_to_time($e)];
        }
    }
    return null;
}

function require_res_id(): int
{
    $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) {
        throw new ApiError(400, 'INVALID_ID', 'A valid numeric reservation id is required.');
    }
    return $id;
}

/** Releases one unit back into the pool (cancel / clean return). */
function release_unit(int $equipmentId): void
{
    db()->prepare(
        "UPDATE equipment
            SET available_qty = MIN(total_qty, available_qty + 1),
                status = CASE WHEN status = 'Reserved' THEN 'Available' ELSE status END,
                updated_at = datetime('now','localtime')
          WHERE id = :id AND status <> 'Maintenance'"
    )->execute([':id' => $equipmentId]);
}

run_endpoint(function (string $method): void {
    if ($method === 'GET' && isset($_GET['check'])) {
        require_role(['student']);
        $v = new Validator($_GET);
        $v->int('equipmentId', 1, 1000000)->date('date')->time('startTime')->time('endTime');
        $in = $v->validated();
        $eq = load_equipment_for_booking($in['equipmentId']);
        json_response(evaluate_slot($eq, $in['date'], $in['startTime'], $in['endTime']));
    }

    if ($method === 'GET') {
        $user = require_role(['student', 'instructor', 'superadmin']);
        $where = [];
        $params = [];
        if ($user['role'] === 'student') {
            $where[] = "r.user_id = :uid AND r.status <> 'CANCELLED'";
            $params[':uid'] = $user['id'];
        } elseif ($user['role'] === 'instructor') {
            $where[] = 'e.lab_id = :lab';
            $params[':lab'] = $user['lab_id'];
            $cms = trim((string) ($_GET['cms'] ?? ''));
            if ($cms !== '') {
                if (!preg_match('/^[0-9]{1,6}$/', $cms)) {
                    throw new ApiError(400, 'INVALID_FILTER', 'CMS filter must contain digits only.');
                }
                $where[] = 'r.cms_id LIKE :cms';
                $params[':cms'] = $cms . '%';
            }
        }
        $sql = reservation_select() . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
             . ' ORDER BY r.date DESC, r.start_time DESC';
        $stmt = db()->prepare($sql);
        $stmt->execute($params);
        json_response($stmt->fetchAll());
    }

    if ($method === 'POST') {
        require_csrf();
        $user = require_role(['student']);
        $body = read_json_body();

        $v = new Validator($body);
        $v->int('equipmentId', 1, 1000000)
          ->string('studentName', 3, 80, '/^[\p{L} .\'-]+$/u', 'Use letters, spaces, dots and hyphens only.')
          ->string('cmsId', 6, 6, '/^[0-9]{6}$/', 'NUST CMS ID must be exactly 6 digits.')
          ->email('email')
          ->enum('department', DEPARTMENTS)
          ->enum('purpose', PURPOSES)
          ->string('supervisor', 3, 80)
          ->date('date')->time('startTime')->time('endTime');
        if (($body['compliance'] ?? false) !== true) {
            $v->addError('compliance', 'You must accept the lab safety and return policy.');
        }
        // Session ownership: a student can only book under their own CMS ID.
        if (!$v->hasError('cmsId') && ($body['cmsId'] ?? '') !== $user['cms_id']) {
            throw new ApiError(403, 'OWNERSHIP_MISMATCH', 'CMS ID does not match the signed-in student. You can only reserve for yourself.', [
                'cmsId' => 'Must match your signed-in CMS ID.',
            ]);
        }
        $in = $v->validated();

        $pdo = db();
        $pdo->exec('BEGIN IMMEDIATE'); // serialise writers so two requests can't both grab one slot
        try {
            $eq = load_equipment_for_booking($in['equipmentId']);
            $slot = evaluate_slot($eq, $in['date'], $in['startTime'], $in['endTime']);
            if (!$slot['available']) {
                $pdo->exec('ROLLBACK');
                $status = $slot['code'] === 'SLOT_CONFLICT' || $slot['code'] === 'NO_UNITS' || $slot['code'] === 'UNDER_MAINTENANCE' ? 409 : 422;
                json_error($status, $slot['code'], $slot['reason'], [], [
                    'conflict' => $slot['conflict'],
                    'suggestion' => $slot['suggestion'],
                ]);
            }

            $stmt = $pdo->prepare(
                'INSERT INTO reservations (equipment_id, user_id, student_name, cms_id, email, department, purpose, supervisor,
                                           date, start_time, end_time, duration_minutes)
                 VALUES (:eq, :uid, :name, :cms, :email, :dept, :purpose, :sup, :date, :start, :end, :dur)'
            );
            $stmt->execute([
                ':eq' => $in['equipmentId'], ':uid' => $user['id'], ':name' => $in['studentName'], ':cms' => $in['cmsId'],
                ':email' => $in['email'], ':dept' => $in['department'], ':purpose' => $in['purpose'], ':sup' => $in['supervisor'],
                ':date' => $in['date'], ':start' => $in['startTime'], ':end' => $in['endTime'], ':dur' => $slot['durationMinutes'],
            ]);
            $newId = (int) $pdo->lastInsertId();
            $ref = sprintf('PASS-%s-%s-%02d', date('Y'), $in['cmsId'], $newId);
            $pdo->prepare('UPDATE reservations SET ref = :ref WHERE id = :id')->execute([':ref' => $ref, ':id' => $newId]);
            $pdo->prepare(
                "UPDATE equipment
                    SET available_qty = available_qty - 1,
                        status = CASE WHEN available_qty - 1 = 0 THEN 'Reserved' ELSE status END,
                        updated_at = datetime('now','localtime')
                  WHERE id = :id"
            )->execute([':id' => $in['equipmentId']]);
            $pdo->exec('COMMIT');
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->exec('ROLLBACK');
            }
            throw $e;
        }
        json_response(find_reservation($newId), 201);
    }

    if ($method === 'PATCH') {
        require_csrf();
        $user = require_role(['student', 'instructor']);
        $id = require_res_id();
        $body = read_json_body();
        $action = (new Validator($body))->enum('action', ['cancel', 'checkin', 'return'])->validated()['action'];
        $res = find_reservation($id);

        if ($action === 'cancel') {
            if ($user['role'] !== 'student' || (int) $res['userId'] !== (int) $user['id']) {
                throw new ApiError(403, 'NOT_OWNER', 'You can only cancel your own reservations.');
            }
            if ($res['status'] !== 'CONFIRMED') {
                throw new ApiError(409, 'INVALID_TRANSITION', "A {$res['status']} reservation cannot be cancelled.");
            }
            db()->prepare("UPDATE reservations SET status = 'CANCELLED' WHERE id = :id")->execute([':id' => $id]);
            release_unit((int) $res['equipmentId']);
            json_response(find_reservation($id));
        }

        // checkin / return: only the instructor assigned to the equipment's lab.
        if ($user['role'] !== 'instructor' || $res['labId'] !== $user['lab_id']) {
            throw new ApiError(403, 'OUT_OF_SCOPE', 'Only the lab instructor of this facility can process this booking.');
        }

        if ($action === 'checkin') {
            if ($res['status'] !== 'CONFIRMED') {
                throw new ApiError(409, 'INVALID_TRANSITION', "Only CONFIRMED bookings can be checked out (current: {$res['status']}).");
            }
            db()->prepare("UPDATE reservations SET status = 'IN-LAB' WHERE id = :id")->execute([':id' => $id]);
            json_response(find_reservation($id));
        }

        // return inspection
        if ($res['status'] !== 'IN-LAB') {
            throw new ApiError(409, 'INVALID_TRANSITION', "Only IN-LAB bookings can be returned (current: {$res['status']}).");
        }
        $v = new Validator($body);
        $v->enum('condition', ['Pristine', 'Minor', 'Damaged']);
        $notes = trim((string) ($body['notes'] ?? ''));
        if (mb_strlen($notes) > 300) {
            $v->addError('notes', 'Notes must be at most 300 characters.');
        }
        if (($body['checklist'] ?? false) !== true) {
            $v->addError('checklist', 'Complete all inspection checklist items.');
        }
        $in = $v->validated();

        $pdo = db();
        $pdo->beginTransaction();
        $pdo->prepare("UPDATE reservations SET status = 'RETURNED', return_condition = :c, return_notes = :n WHERE id = :id")
            ->execute([':c' => $in['condition'], ':n' => $notes, ':id' => $id]);
        if ($in['condition'] === 'Damaged') {
            $pdo->prepare("UPDATE equipment SET status = 'Maintenance', available_qty = 0, updated_at = datetime('now','localtime') WHERE id = :id")
                ->execute([':id' => $res['equipmentId']]);
        } else {
            release_unit((int) $res['equipmentId']);
        }
        $pdo->commit();
        json_response(find_reservation($id));
    }
});

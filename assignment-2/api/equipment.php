<?php
/**
 * GET    /api/equipment.php?q=&lab=&status=&clearance=&scope=mine  -> filtered catalogue
 * POST   /api/equipment.php            -> add equipment to the instructor's own lab (CSRF)
 * PUT    /api/equipment.php?id=N       -> edit equipment in the instructor's own lab (CSRF)
 * PATCH  /api/equipment.php?id=N       -> {"action":"toggleMaintenance"} (CSRF)
 * DELETE /api/equipment.php?id=N       -> retire equipment with no active bookings (CSRF)
 *
 * Scoped authority: an instructor may only mutate equipment whose lab_id equals their own lab_id.
 */

declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

const CATEGORIES = ['Oscilloscopes', 'FPGA Boards', 'AI & Robotics', '3D Printers', 'Signal Generators', 'Logic Analyzers'];
const CLEARANCES = ['Open', 'FYP/Research'];
const STATUSES = ['Available', 'Reserved', 'Maintenance'];

function equipment_select(): string
{
    return 'SELECT e.id, e.tag, e.name, e.category, e.lab_id AS labId, e.total_qty AS totalQty,
                   e.available_qty AS availableQty, e.status, e.clearance, e.specs, e.updated_at AS updatedAt,
                   l.name AS labName, l.room AS labRoom, l.engineer_name AS labEngineer, l.school AS labSchool,
                   l.open_time AS labOpen, l.close_time AS labClose
              FROM equipment e
              JOIN labs l ON l.id = e.lab_id';
}

function find_equipment(int $id): array
{
    $stmt = db()->prepare(equipment_select() . ' WHERE e.id = :id');
    $stmt->execute([':id' => $id]);
    $row = $stmt->fetch();
    if (!$row) {
        throw new ApiError(404, 'NOT_FOUND', 'Equipment not found.');
    }
    return $row;
}

/** Enforces scoped authority: instructors can only touch their own lab's equipment. */
function require_owned_equipment(array $user, int $id): array
{
    $item = find_equipment($id);
    if ($item['labId'] !== $user['lab_id']) {
        throw new ApiError(403, 'OUT_OF_SCOPE', "This asset belongs to {$item['labName']}. You can only manage equipment in your assigned lab.");
    }
    return $item;
}

function require_id(): int
{
    $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($id === false) {
        throw new ApiError(400, 'INVALID_ID', 'A valid numeric equipment id is required.');
    }
    return $id;
}

function validate_equipment(array $body): array
{
    $v = new Validator($body);
    $v->string('name', 3, 150)
      ->string('tag', 8, 30, '/^NUST-[A-Z]+-EQ-[0-9]{3}$/', 'Asset tag must look like NUST-SEECS-EQ-009.')
      ->enum('category', CATEGORIES)
      ->int('totalQty', 1, 50)
      ->enum('clearance', CLEARANCES)
      ->string('specs', 10, 500);
    return $v->validated();
}

function assert_unique_tag(string $tag, ?int $exceptId = null): void
{
    $stmt = db()->prepare('SELECT id FROM equipment WHERE tag = :tag AND (:except IS NULL OR id <> :except)');
    $stmt->execute([':tag' => $tag, ':except' => $exceptId]);
    if ($stmt->fetchColumn()) {
        throw new ApiError(409, 'DUPLICATE_TAG', 'Another asset already uses this tag.', ['tag' => 'Asset tag must be unique.']);
    }
}

function active_booking_count(int $equipmentId): int
{
    $stmt = db()->prepare("SELECT COUNT(*) FROM reservations WHERE equipment_id = :id AND status IN ('CONFIRMED','IN-LAB')");
    $stmt->execute([':id' => $equipmentId]);
    return (int) $stmt->fetchColumn();
}

run_endpoint(function (string $method): void {
    if ($method === 'GET') {
        $user = require_role(['student', 'instructor', 'superadmin']);

        if (isset($_GET['id'])) {
            json_response(find_equipment(require_id()));
        }

        $where = [];
        $params = [];
        $q = trim((string) ($_GET['q'] ?? ''));
        if ($q !== '') {
            if (mb_strlen($q) > 80) {
                throw new ApiError(400, 'QUERY_TOO_LONG', 'Search keyword must be 80 characters or fewer.');
            }
            $where[] = '(e.name LIKE :q OR e.specs LIKE :q OR e.tag LIKE :q OR e.category LIKE :q)';
            $params[':q'] = '%' . $q . '%';
        }
        $lab = (string) ($_GET['lab'] ?? 'ALL');
        if ($lab !== 'ALL' && $lab !== '') {
            $where[] = 'e.lab_id = :lab';
            $params[':lab'] = $lab;
        }
        $status = (string) ($_GET['status'] ?? 'ALL');
        if ($status !== 'ALL' && $status !== '') {
            if (!in_array($status, STATUSES, true)) {
                throw new ApiError(400, 'INVALID_FILTER', 'Unknown status filter.');
            }
            $where[] = 'e.status = :status';
            $params[':status'] = $status;
        }
        $clearance = (string) ($_GET['clearance'] ?? 'ALL');
        if ($clearance !== 'ALL' && $clearance !== '') {
            if (!in_array($clearance, CLEARANCES, true)) {
                throw new ApiError(400, 'INVALID_FILTER', 'Unknown clearance filter.');
            }
            $where[] = 'e.clearance = :clearance';
            $params[':clearance'] = $clearance;
        }
        if (($_GET['scope'] ?? '') === 'mine') {
            if ($user['role'] !== 'instructor') {
                throw new ApiError(403, 'FORBIDDEN', 'Only lab instructors have a scoped inventory.');
            }
            $where[] = 'e.lab_id = :mylab';
            $params[':mylab'] = $user['lab_id'];
        }

        $sql = equipment_select() . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY e.id';
        $stmt = db()->prepare($sql);
        $stmt->execute($params);
        $items = $stmt->fetchAll();

        $totals = db()->query(
            "SELECT COUNT(*) AS totalEquipment,
                    COALESCE(SUM(total_qty), 0) AS totalUnits,
                    COALESCE(SUM(CASE WHEN status = 'Available' THEN available_qty ELSE 0 END), 0) AS availableUnits,
                    (SELECT COUNT(*) FROM reservations WHERE status IN ('CONFIRMED','IN-LAB')) AS activeBookings
               FROM equipment"
        )->fetch();
        $totals['utilization'] = $totals['totalUnits'] > 0
            ? (int) round((($totals['totalUnits'] - $totals['availableUnits']) / $totals['totalUnits']) * 100)
            : 0;

        json_response(['items' => $items, 'kpis' => $totals]);
    }

    if ($method === 'POST') {
        require_csrf();
        $user = require_role(['instructor']);
        $data = validate_equipment(read_json_body());
        assert_unique_tag($data['tag']);

        $stmt = db()->prepare(
            "INSERT INTO equipment (tag, name, category, lab_id, total_qty, available_qty, status, clearance, specs)
             VALUES (:tag, :name, :category, :lab, :qty, :qty, 'Available', :clearance, :specs)"
        );
        $stmt->execute([
            ':tag' => $data['tag'], ':name' => $data['name'], ':category' => $data['category'],
            ':lab' => $user['lab_id'], // lab is taken from the SESSION, never from the request body
            ':qty' => $data['totalQty'], ':clearance' => $data['clearance'], ':specs' => $data['specs'],
        ]);
        json_response(find_equipment((int) db()->lastInsertId()), 201);
    }

    if ($method === 'PUT') {
        require_csrf();
        $user = require_role(['instructor']);
        $id = require_id();
        $item = require_owned_equipment($user, $id);
        $data = validate_equipment(read_json_body());
        assert_unique_tag($data['tag'], $id);

        // Units currently out on loan cannot be removed from stock.
        $onLoan = $item['totalQty'] - $item['availableQty'];
        if ($item['status'] !== 'Maintenance' && $data['totalQty'] < $onLoan) {
            throw new ApiError(422, 'VALIDATION_FAILED', 'Quantity cannot be lower than units currently booked.', [
                'totalQty' => "At least {$onLoan} unit(s) are currently booked.",
            ]);
        }
        $available = $item['status'] === 'Maintenance' ? 0 : $data['totalQty'] - $onLoan;
        $status = $item['status'] === 'Maintenance' ? 'Maintenance' : ($available > 0 ? 'Available' : 'Reserved');

        $stmt = db()->prepare(
            "UPDATE equipment
                SET tag = :tag, name = :name, category = :category, total_qty = :qty, available_qty = :avail,
                    status = :status, clearance = :clearance, specs = :specs, updated_at = datetime('now','localtime')
              WHERE id = :id AND lab_id = :lab"
        );
        $stmt->execute([
            ':tag' => $data['tag'], ':name' => $data['name'], ':category' => $data['category'],
            ':qty' => $data['totalQty'], ':avail' => $available, ':status' => $status,
            ':clearance' => $data['clearance'], ':specs' => $data['specs'], ':id' => $id, ':lab' => $user['lab_id'],
        ]);
        json_response(find_equipment($id));
    }

    if ($method === 'PATCH') {
        require_csrf();
        $user = require_role(['instructor']);
        $id = require_id();
        $item = require_owned_equipment($user, $id);
        $action = (new Validator(read_json_body()))->enum('action', ['toggleMaintenance'])->validated()['action'];

        if ($action === 'toggleMaintenance') {
            if ($item['status'] === 'Maintenance') {
                $onLoan = active_booking_count($id);
                $available = max(0, $item['totalQty'] - $onLoan);
                $status = $available > 0 ? 'Available' : 'Reserved';
            } else {
                $available = 0;
                $status = 'Maintenance';
            }
            $stmt = db()->prepare(
                "UPDATE equipment SET status = :status, available_qty = :avail, updated_at = datetime('now','localtime')
                  WHERE id = :id AND lab_id = :lab"
            );
            $stmt->execute([':status' => $status, ':avail' => $available, ':id' => $id, ':lab' => $user['lab_id']]);
        }
        json_response(find_equipment($id));
    }

    if ($method === 'DELETE') {
        require_csrf();
        $user = require_role(['instructor']);
        $id = require_id();
        require_owned_equipment($user, $id);
        if (active_booking_count($id) > 0) {
            throw new ApiError(409, 'HAS_ACTIVE_BOOKINGS', 'This asset has active reservations. Cancel or complete them before retiring it.');
        }
        // Closed (cancelled/returned) bookings are removed with the asset; the FK is RESTRICT otherwise.
        $pdo = db();
        $pdo->beginTransaction();
        $del = $pdo->prepare("DELETE FROM reservations WHERE equipment_id = :id AND status IN ('CANCELLED','RETURNED')");
        $del->execute([':id' => $id]);
        $stmt = $pdo->prepare('DELETE FROM equipment WHERE id = :id AND lab_id = :lab');
        $stmt->execute([':id' => $id, ':lab' => $user['lab_id']]);
        $pdo->commit();
        json_response(['deleted' => $id]);
    }
});

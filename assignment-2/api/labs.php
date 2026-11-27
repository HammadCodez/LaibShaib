<?php
/**
 * GET    /api/labs.php           -> all labs with live asset counts (any signed-in role)
 * POST   /api/labs.php           -> commission a lab (superadmin, CSRF)
 * DELETE /api/labs.php?id=LAB-05 -> decommission an empty lab (superadmin, CSRF)
 */

declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

const SCHOOLS = [
    'SEECS - Department of Computing',
    'SEECS - Department of Electrical Engg',
    'SMME - School of Mechanical & Mfg',
    'SCME - Chemical & Materials',
];

run_endpoint(function (string $method): void {
    if ($method === 'GET') {
        require_role(['student', 'instructor', 'superadmin']);
        $rows = db()->query(
            "SELECT l.*,
                    COUNT(e.id)                                                         AS asset_count,
                    COALESCE(SUM(e.total_qty), 0)                                       AS total_units,
                    COALESCE(SUM(CASE WHEN e.status = 'Available' THEN e.available_qty END), 0) AS free_units
               FROM labs l
          LEFT JOIN equipment e ON e.lab_id = l.id
           GROUP BY l.id
           ORDER BY l.id"
        )->fetchAll();
        json_response($rows);
    }

    if ($method === 'POST') {
        require_csrf();
        require_role(['superadmin']);
        $v = new Validator(read_json_body());
        $v->string('id', 6, 6, '/^LAB-[0-9]{2}$/', 'Lab code must look like LAB-05.')
          ->string('name', 3, 100)
          ->string('room', 3, 100)
          ->enum('school', SCHOOLS)
          ->string('engineerName', 3, 80, '/^[\p{L} .\'-]+$/u', 'Use letters, spaces, dots and hyphens only.')
          ->int('capacity', 1, 500);
        $data = $v->validated();

        $exists = db()->prepare('SELECT 1 FROM labs WHERE id = :id');
        $exists->execute([':id' => $data['id']]);
        if ($exists->fetchColumn()) {
            throw new ApiError(409, 'DUPLICATE_LAB', "Lab code {$data['id']} already exists.", ['id' => 'This lab code is already in use.']);
        }

        $stmt = db()->prepare(
            'INSERT INTO labs (id, name, room, school, engineer_name, capacity)
             VALUES (:id, :name, :room, :school, :engineer, :capacity)'
        );
        $stmt->execute([
            ':id' => $data['id'], ':name' => $data['name'], ':room' => $data['room'],
            ':school' => $data['school'], ':engineer' => $data['engineerName'], ':capacity' => $data['capacity'],
        ]);
        json_response(['id' => $data['id']], 201);
    }

    if ($method === 'DELETE') {
        require_csrf();
        require_role(['superadmin']);
        $id = (string) ($_GET['id'] ?? '');
        if (!preg_match('/^LAB-[0-9]{2}$/', $id)) {
            throw new ApiError(400, 'INVALID_ID', 'A valid lab code is required.');
        }
        $count = db()->prepare('SELECT COUNT(*) FROM equipment WHERE lab_id = :id');
        $count->execute([':id' => $id]);
        if ((int) $count->fetchColumn() > 0) {
            throw new ApiError(409, 'LAB_NOT_EMPTY', 'Relocate or retire all equipment before decommissioning this lab.');
        }
        $stmt = db()->prepare('DELETE FROM labs WHERE id = :id');
        $stmt->execute([':id' => $id]);
        if ($stmt->rowCount() === 0) {
            throw new ApiError(404, 'NOT_FOUND', 'Lab not found.');
        }
        json_response(['deleted' => $id]);
    }
});

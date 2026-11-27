<?php
/**
 * GET  /api/session.php  -> current persona + CSRF token
 * POST /api/session.php  -> switch persona {"role": "student"|"instructor"|"superadmin"}  (CSRF)
 * DELETE /api/session.php -> sign out (CSRF)
 *
 * The role switcher simulates sign-in for the three personas (no passwords, per project brief);
 * the *server* session is the single source of truth for who the caller is.
 */

declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

const PERSONA_USER_IDS = [
    'student' => 1,    // Muhammad Hammad Butt (501399)
    'instructor' => 4, // Engr. Asif Bilal (LAB-01)
    'superadmin' => 6, // Central Labs Admin
];

function session_payload(): array
{
    $user = current_user();
    $lab = null;
    if ($user && $user['lab_id']) {
        $stmt = db()->prepare('SELECT id, name, room FROM labs WHERE id = :id');
        $stmt->execute([':id' => $user['lab_id']]);
        $lab = $stmt->fetch() ?: null;
    }
    return [
        'csrfToken' => $_SESSION['csrf_token'],
        'user' => $user,
        'lab' => $lab,
        'serverTime' => date('Y-m-d H:i'),
    ];
}

run_endpoint(function (string $method): void {
    if ($method === 'GET') {
        // First visit: start as the student persona so the catalogue works immediately.
        if (empty($_SESSION['user_id'])) {
            $_SESSION['user_id'] = PERSONA_USER_IDS['student'];
        }
        json_response(session_payload());
    }

    if ($method === 'POST') {
        require_csrf();
        $body = read_json_body();
        $role = (new Validator($body))->enum('role', array_keys(PERSONA_USER_IDS))->validated()['role'];

        session_regenerate_id(true); // prevent session fixation on identity change
        $_SESSION['user_id'] = PERSONA_USER_IDS[$role];
        json_response(session_payload());
    }

    if ($method === 'DELETE') {
        require_csrf();
        unset($_SESSION['user_id']);
        session_regenerate_id(true);
        json_response(['signedOut' => true, 'csrfToken' => $_SESSION['csrf_token']]);
    }
});

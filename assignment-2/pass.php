<?php
/**
 * Server-rendered printable Digital Reservation Pass.
 * GET /pass.php?id=N — the owner student, the lab's instructor, or the superadmin only.
 * Every user-controlled value is HTML-encoded with e() before output.
 */

declare(strict_types=1);
require __DIR__ . '/api/bootstrap.php';

function e(mixed $value): string
{
    return htmlspecialchars((string) ($value ?? '—'), ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
}

function deny(int $status, string $message): never
{
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Pass unavailable</title></head>'
       . '<body style="font-family:system-ui;padding:2rem"><h1>Pass unavailable</h1><p>' . e($message) . '</p>'
       . '<p><a href="index.html">Back to LabShaib</a></p></body></html>';
    exit;
}

$user = current_user();
if ($user === null) {
    deny(401, 'Sign in through the role switcher first.');
}
$id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
if ($id === false) {
    deny(400, 'A valid reservation id is required.');
}

$stmt = db()->prepare(
    'SELECT r.*, e.name AS equipment_name, e.tag, e.lab_id, l.name AS lab_name, l.room, l.engineer_name, l.school
       FROM reservations r JOIN equipment e ON e.id = r.equipment_id JOIN labs l ON l.id = e.lab_id
      WHERE r.id = :id'
);
$stmt->execute([':id' => $id]);
$r = $stmt->fetch();
if (!$r) {
    deny(404, 'Reservation not found.');
}

$allowed = ($user['role'] === 'student' && (int) $r['user_id'] === (int) $user['id'])
        || ($user['role'] === 'instructor' && $r['lab_id'] === $user['lab_id'])
        || $user['role'] === 'superadmin';
if (!$allowed) {
    deny(403, 'You are not allowed to view this reservation pass.');
}

header('Content-Type: text/html; charset=utf-8');
header("Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'");
$hours = number_format($r['duration_minutes'] / 60, 1);
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reservation Pass <?= e($r['ref']) ?> — LabShaib</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body class="print-pass-page">
  <main class="container" style="max-width: 720px; padding: 2rem 1rem;">
    <article class="voucher-ticket" aria-labelledby="pass-title">
      <header class="voucher-header">
        <img src="assets/logo.svg" alt="LabShaib" width="140" height="34">
        <h1 id="pass-title" style="font-size: 1.25rem; margin: 0.75rem 0 0;">Digital Reservation Pass</h1>
        <p class="font-tabular" style="margin: 0.25rem 0 0;"><strong><?= e($r['ref']) ?></strong> • Status: <?= e($r['status']) ?></p>
      </header>
      <dl class="voucher-grid" style="display:grid;grid-template-columns:max-content 1fr;gap:0.5rem 1rem;margin-top:1.25rem;">
        <dt>Student</dt><dd><?= e($r['student_name']) ?> (CMS <?= e($r['cms_id']) ?>)</dd>
        <dt>Program</dt><dd><?= e($r['department']) ?></dd>
        <dt>Equipment</dt><dd><?= e($r['equipment_name']) ?> — <?= e($r['tag']) ?></dd>
        <dt>Location</dt><dd><?= e($r['lab_name']) ?> (<?= e($r['room']) ?>)</dd>
        <dt>Lab in-charge</dt><dd><?= e($r['engineer_name']) ?> — <?= e($r['school']) ?></dd>
        <dt>Date</dt><dd><?= e($r['date']) ?></dd>
        <dt>Time slot</dt><dd><?= e($r['start_time']) ?> – <?= e($r['end_time']) ?> (<?= e($hours) ?> h)</dd>
        <dt>Purpose</dt><dd><?= e($r['purpose']) ?> — Supervisor: <?= e($r['supervisor']) ?></dd>
      </dl>
      <footer style="margin-top: 1.25rem; font-size: 0.8rem; color: var(--color-text-muted, #64748b);">
        Issued <?= e($r['created_at']) ?> PKT • Verified server-side by LabShaib (PHP <?= e(PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION) ?> / PDO SQLite)
      </footer>
    </article>
    <p style="margin-top: 1rem;"><a href="index.html">Back to LabShaib</a></p>
  </main>
</body>
</html>

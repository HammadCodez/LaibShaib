<?php
/**
 * CLI: (re)create the SQLite database from schema.sql + seed.sql.
 * Usage:  php database/init.php
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only.');
}

// Load bootstrap constants/helpers without starting an HTTP session.
$_SESSION = [];
require __DIR__ . '/../api/bootstrap.php';

if (file_exists(DB_PATH)) {
    unlink(DB_PATH);
}
$pdo = db(); // auto-initialises a fresh database

$counts = [];
foreach (['labs', 'users', 'equipment', 'reservations'] as $table) {
    $counts[$table] = (int) $pdo->query("SELECT COUNT(*) FROM {$table}")->fetchColumn();
}
echo 'LabShaib database created at ' . realpath(DB_PATH) . PHP_EOL;
foreach ($counts as $table => $n) {
    echo str_pad($table, 14) . $n . ' rows' . PHP_EOL;
}

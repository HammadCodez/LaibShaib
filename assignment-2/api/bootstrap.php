<?php
/**
 * LabShaib — Assignment 2 shared API bootstrap
 * Session hardening, PDO connection, JSON responses, CSRF, auth guards, validation.
 *
 * Author: Muhammad Hammad Butt (CMS: 501399) — SE15B — NUST SEECS — CS344
 */

declare(strict_types=1);

date_default_timezone_set('Asia/Karachi');
error_reporting(E_ALL);
ini_set('display_errors', '0'); // never leak stack traces into JSON responses

const MAX_SESSION_MINUTES = 240; // 4.0 hour anti-hogging quota
const DB_PATH = __DIR__ . '/../database/labshaib.sqlite';
const SCHEMA_PATH = __DIR__ . '/../database/schema.sql';
const SEED_PATH = __DIR__ . '/../database/seed.sql';

// --------------------------------------------------------------------------
// 1. Session (HttpOnly, SameSite=Strict cookie, strict mode)
// --------------------------------------------------------------------------
if (session_status() !== PHP_SESSION_ACTIVE) {
    ini_set('session.use_strict_mode', '1');
    session_name('LABSHAIB_SID');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Strict',
        'secure' => !empty($_SERVER['HTTPS']),
    ]);
    session_start();
}

if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

// --------------------------------------------------------------------------
// 2. API exception + JSON helpers
// --------------------------------------------------------------------------
final class ApiError extends RuntimeException
{
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $fields = []
    ) {
        parent::__construct($message);
    }
}

function json_response(mixed $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    echo json_encode(
        ['ok' => true, 'data' => $data],
        JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
    );
    exit;
}

function json_error(int $status, string $code, string $message, array $fields = [], ?array $details = null): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    $error = ['code' => $code, 'message' => $message];
    if ($fields) {
        $error['fields'] = $fields;
    }
    if ($details !== null) {
        $error['details'] = $details;
    }
    echo json_encode(['ok' => false, 'error' => $error], JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP);
    exit;
}

/** Wraps an endpoint so every failure becomes a structured JSON error. */
function run_endpoint(callable $handler): never
{
    try {
        $handler(strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET'));
        json_error(405, 'METHOD_NOT_ALLOWED', 'This HTTP method is not supported on this endpoint.');
    } catch (ApiError $e) {
        json_error($e->status, $e->errorCode, $e->getMessage(), $e->fields);
    } catch (PDOException $e) {
        error_log('[LabShaib DB] ' . $e->getMessage());
        json_error(500, 'DATABASE_ERROR', 'A database error occurred. Please try again.');
    } catch (Throwable $e) {
        error_log('[LabShaib] ' . $e->getMessage());
        json_error(500, 'SERVER_ERROR', 'Unexpected server error.');
    }
}

/** Decodes a JSON request body into an associative array. */
function read_json_body(): array
{
    $raw = file_get_contents('php://input') ?: '';
    if ($raw === '') {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        throw new ApiError(400, 'INVALID_JSON', 'Request body must be a valid JSON object.');
    }
    return $data;
}

// --------------------------------------------------------------------------
// 3. Database (PDO + SQLite, auto-initialised from schema + seed)
// --------------------------------------------------------------------------
function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $needsInit = !file_exists(DB_PATH);
    $pdo = new PDO('sqlite:' . DB_PATH, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON');
    if ($needsInit) {
        initialise_database($pdo);
    }
    return $pdo;
}

function initialise_database(PDO $pdo): void
{
    $pdo->exec((string) file_get_contents(SCHEMA_PATH));
    $seed = (string) file_get_contents(SEED_PATH);
    // Seed reservations are relative to "today" so the demo always has live data.
    $seed = strtr($seed, [
        '{{TODAY}}' => date('Y-m-d'),
        '{{TOMORROW}}' => date('Y-m-d', strtotime('+1 day')),
    ]);
    $pdo->exec($seed);
}

// --------------------------------------------------------------------------
// 4. CSRF + authentication / authorisation guards
// --------------------------------------------------------------------------
function require_csrf(): void
{
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($sent) || !hash_equals($_SESSION['csrf_token'], $sent)) {
        throw new ApiError(403, 'CSRF_INVALID', 'Security token missing or invalid. Reload the page and try again.');
    }
}

function current_user(): ?array
{
    if (empty($_SESSION['user_id'])) {
        return null;
    }
    $stmt = db()->prepare('SELECT id, name, role, cms_id, staff_id, lab_id, email FROM users WHERE id = :id');
    $stmt->execute([':id' => $_SESSION['user_id']]);
    return $stmt->fetch() ?: null;
}

/** @param string[] $roles */
function require_role(array $roles): array
{
    $user = current_user();
    if ($user === null) {
        throw new ApiError(401, 'UNAUTHENTICATED', 'No active session. Choose a role to sign in.');
    }
    if (!in_array($user['role'], $roles, true)) {
        throw new ApiError(403, 'FORBIDDEN', 'Your role is not permitted to perform this action.');
    }
    return $user;
}

// --------------------------------------------------------------------------
// 5. Server-side validation helpers (browser validation is never trusted)
// --------------------------------------------------------------------------
final class Validator
{
    private array $errors = [];
    private array $clean = [];

    public function __construct(private readonly array $input) {}

    public function string(string $field, int $min, int $max, ?string $pattern = null, ?string $patternMsg = null): self
    {
        $value = $this->input[$field] ?? null;
        if (!is_string($value) && !is_int($value)) {
            $this->errors[$field] = 'This field is required.';
            return $this;
        }
        $value = trim((string) $value);
        $len = mb_strlen($value);
        if ($len < $min) {
            $this->errors[$field] = $min <= 1 ? 'This field is required.' : "Must be at least {$min} characters.";
        } elseif ($len > $max) {
            $this->errors[$field] = "Must be at most {$max} characters.";
        } elseif ($pattern !== null && !preg_match($pattern, $value)) {
            $this->errors[$field] = $patternMsg ?? 'Invalid format.';
        } else {
            $this->clean[$field] = $value;
        }
        return $this;
    }

    public function enum(string $field, array $allowed): self
    {
        $value = $this->input[$field] ?? null;
        if (!is_string($value) || !in_array($value, $allowed, true)) {
            $this->errors[$field] = 'Select one of the allowed options.';
        } else {
            $this->clean[$field] = $value;
        }
        return $this;
    }

    public function int(string $field, int $min, int $max): self
    {
        $value = $this->input[$field] ?? null;
        $int = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => $min, 'max_range' => $max]]);
        if ($int === false) {
            $this->errors[$field] = "Must be a whole number between {$min} and {$max}.";
        } else {
            $this->clean[$field] = $int;
        }
        return $this;
    }

    public function email(string $field): self
    {
        $value = trim((string) ($this->input[$field] ?? ''));
        if (!filter_var($value, FILTER_VALIDATE_EMAIL) || mb_strlen($value) > 120) {
            $this->errors[$field] = 'Enter a valid email address.';
        } else {
            $this->clean[$field] = $value;
        }
        return $this;
    }

    public function date(string $field): self
    {
        $value = (string) ($this->input[$field] ?? '');
        $d = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
        if (!$d || $d->format('Y-m-d') !== $value) {
            $this->errors[$field] = 'Enter a valid date (YYYY-MM-DD).';
        } else {
            $this->clean[$field] = $value;
        }
        return $this;
    }

    public function time(string $field): self
    {
        $value = (string) ($this->input[$field] ?? '');
        if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value)) {
            $this->errors[$field] = 'Enter a valid time (HH:MM).';
        } else {
            $this->clean[$field] = $value;
        }
        return $this;
    }

    public function addError(string $field, string $message): void
    {
        $this->errors[$field] = $message;
    }

    public function hasError(string $field): bool
    {
        return isset($this->errors[$field]);
    }

    /** Throws a 422 with per-field messages when any rule failed. */
    public function validated(): array
    {
        if ($this->errors) {
            throw new ApiError(422, 'VALIDATION_FAILED', 'Some fields are invalid. Please correct them and resubmit.', $this->errors);
        }
        return $this->clean;
    }
}

function time_to_minutes(string $hhmm): int
{
    [$h, $m] = array_map('intval', explode(':', $hhmm));
    return $h * 60 + $m;
}

function minutes_to_time(int $mins): string
{
    return sprintf('%02d:%02d', intdiv($mins, 60), $mins % 60);
}

function mask_cms(string $cms): string
{
    return substr($cms, 0, 3) . '***';
}

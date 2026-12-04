<?php
/**
 * Fluxiovate website — shared bootstrap.
 * Loads configuration, connects to MySQL, and provides content + security helpers.
 */
declare(strict_types=1);

define('APP_DIR', __DIR__);
define('ROOT_DIR', dirname(__DIR__));

if (!is_file(APP_DIR . '/config.php')) {
    if (PHP_SAPI !== 'cli') {
        $installer = (isset($_SERVER['SCRIPT_NAME']) && str_contains($_SERVER['SCRIPT_NAME'], '/admin/')) ? '../install.php' : 'install.php';
        header('Location: ' . $installer);
    }
    exit('Not installed yet. Open install.php to set up the website.');
}
$CONFIG = require APP_DIR . '/config.php';
date_default_timezone_set('UTC');

/* ------------------------------------------------------------------ database */
function db(): PDO
{
    static $pdo = null;
    global $CONFIG;
    if ($pdo === null) {
        $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $CONFIG['db_host'], (int)($CONFIG['db_port'] ?? 3306), $CONFIG['db_name']);
        $pdo = new PDO($dsn, $CONFIG['db_user'], $CONFIG['db_pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec("SET time_zone = '+00:00'");
        require_once APP_DIR . '/migrate.php';
        ensure_schema($pdo);
    }
    return $pdo;
}
function now(): string { return gmdate('Y-m-d H:i:s'); }

/* ------------------------------------------------------------------ site + urls */
function site_url(string $path = ''): string
{
    global $CONFIG;
    $scheme = parse_url($CONFIG['site_url'], PHP_URL_SCHEME) ?: 'https';
    $host = parse_url($CONFIG['site_url'], PHP_URL_HOST) ?: ($_SERVER['HTTP_HOST'] ?? 'localhost');
    $port = parse_url($CONFIG['site_url'], PHP_URL_PORT);
    return $scheme . '://' . $host . ($port ? ':' . $port : '') . base_path() . ltrim($path, '/');
}
function base_path(): string
{
    // Work out the site's folder from where it is installed, so links never depend on a typed address.
    static $b = null;
    if ($b !== null) return $b;
    $doc = realpath((string)($_SERVER['DOCUMENT_ROOT'] ?? ''));
    $root = realpath(ROOT_DIR);
    if ($doc && $root && str_starts_with($root, $doc)) {
        $rel = str_replace('\\', '/', substr($root, strlen($doc)));
        return $b = rtrim($rel, '/') . '/';
    }
    global $CONFIG;
    $p = parse_url($CONFIG['site_url'], PHP_URL_PATH) ?: '/';
    return $b = rtrim($p, '/') . '/';
}
function u(string $path = ''): string { return base_path() . ltrim($path, '/'); }
function h(?string $s): string { return htmlspecialchars((string)$s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }

/* ------------------------------------------------------------------ editable content */
function defaults(): array
{
    static $d = null;
    if ($d === null) { $d = json_decode((string)file_get_contents(APP_DIR . '/defaults.json'), true) ?: []; }
    return $d;
}
function saved_content(): array
{
    static $c = null;
    if ($c === null) {
        $c = [];
        try {
            foreach (db()->query('SELECT `key`, value FROM content') as $r) { $c[$r['key']] = json_decode($r['value'], true); }
        } catch (Throwable $e) { error_log('content load failed: ' . $e->getMessage()); }
    }
    return $c;
}
/** Current value of an editable field: saved value if any, otherwise the default. */
function c(string $key)
{
    $d = preview_drafts();
    if ($d !== null && array_key_exists($key, $d)) return $d[$key];
    $s = saved_content();
    return array_key_exists($key, $s) ? $s[$key] : (defaults()[$key] ?? '');
}
function t(string $key): string { return h((string)c($key)); }
function setting(string $key, $default = null)
{
    $s = saved_content();
    return array_key_exists('settings.' . $key, $s) ? $s['settings.' . $key] : $default;
}
function articles_on(): bool { return setting('articles_enabled', false) === true; }
function projects_on(): bool { return setting('projects_enabled', false) === true; }

/* ------------------------------------------------------------------ sessions + security */
function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || (($_SERVER['SERVER_PORT'] ?? '') === '443');
}
function start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name('flx_admin');
    session_set_cookie_params(['lifetime' => 0, 'path' => base_path(), 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Strict']);
    ini_set('session.use_strict_mode', '1');
    session_start();
    $t = time();
    // idle timeout 2 hours, absolute timeout 12 hours
    if (!empty($_SESSION['uid']) && (($t - ($_SESSION['seen'] ?? $t)) > 7200 || ($t - ($_SESSION['born'] ?? $t)) > 43200)) {
        $_SESSION = [];
        session_regenerate_id(true);
    }
    $_SESSION['seen'] = $t;
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
}
function client_ip(): string { return substr((string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'), 0, 45); }
function secret(): string { global $CONFIG; return (string)$CONFIG['app_secret']; }

/* ------------------------------------------------------------------ TOTP (RFC 6238) for two-step login */
function base32_encode(string $bin): string
{
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $bits = '';
    foreach (str_split($bin) as $ch) $bits .= str_pad(decbin(ord($ch)), 8, '0', STR_PAD_LEFT);
    $out = '';
    foreach (str_split($bits, 5) as $chunk) $out .= $alphabet[bindec(str_pad($chunk, 5, '0'))];
    return $out;
}
function base32_decode(string $b32): string
{
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $bits = '';
    foreach (str_split(strtoupper(preg_replace('/[^A-Za-z2-7]/', '', $b32))) as $ch) $bits .= str_pad(decbin(strpos($alphabet, $ch)), 5, '0', STR_PAD_LEFT);
    $out = '';
    foreach (str_split($bits, 8) as $byte) if (strlen($byte) === 8) $out .= chr(bindec($byte));
    return $out;
}
function totp_code(string $secret, int $step): string
{
    $hash = hash_hmac('sha1', pack('N*', 0, $step), base32_decode($secret), true);
    $o = ord($hash[19]) & 0x0f;
    $n = ((ord($hash[$o]) & 0x7f) << 24) | (ord($hash[$o + 1]) << 16) | (ord($hash[$o + 2]) << 8) | ord($hash[$o + 3]);
    return str_pad((string)($n % 1000000), 6, '0', STR_PAD_LEFT);
}
/** Returns the matching time step (to block reuse) or null. Accepts one step of clock drift either way. */
function totp_verify(string $secret, string $code, ?int $lastStep = null): ?int
{
    $code = preg_replace('/\D/', '', $code);
    if (strlen($code) !== 6) return null;
    $now = intdiv(time(), 30);
    for ($i = -1; $i <= 1; $i++) {
        $s = $now + $i;
        if ($lastStep !== null && $s <= $lastStep) continue;
        if (hash_equals(totp_code($secret, $s), $code)) return $s;
    }
    return null;
}

/* ------------------------------------------------------------------ mail */
function send_mail(string $to, string $subject, string $body, ?string $replyTo = null): bool
{
    global $CONFIG;
    $host = parse_url($CONFIG['site_url'], PHP_URL_HOST) ?: 'localhost';
    $host = preg_replace('/^www\./', '', $host);
    $from = $CONFIG['mail_from'] ?? ('no-reply@' . $host);
    $clean = fn($v) => str_replace(["\r", "\n"], '', (string)$v);
    $headers = ['From: Fluxiovate Website <' . $clean($from) . '>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8'];
    if ($replyTo && filter_var($replyTo, FILTER_VALIDATE_EMAIL)) $headers[] = 'Reply-To: ' . $clean($replyTo);
    return @mail($clean($to), '=?UTF-8?B?' . base64_encode($clean($subject)) . '?=', $body, implode("\r\n", $headers));
}

require APP_DIR . '/site.php';

<?php
/**
 * Admin API (JSON). Every request needs the session's CSRF token in the X-CSRF-Token header.
 * Roles: owner (everything + users), manager (enquiries, pages, articles, settings), editor (pages, articles).
 */
declare(strict_types=1);
require dirname(__DIR__) . '/app/bootstrap.php';
start_session();
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const ROLES = ['owner', 'manager', 'editor'];
const CAN = [
    'dashboard' => ['owner', 'manager', 'editor'],
    'enquiries' => ['owner', 'manager'],
    'content'   => ['owner', 'manager', 'editor'],
    'articles'  => ['owner', 'manager', 'editor'],
    'projects'  => ['owner', 'manager', 'editor'],
    'media'     => ['owner', 'manager', 'editor'],
    'analytics' => ['owner', 'manager'],
    'settings'  => ['owner', 'manager'],
    'users'     => ['owner'],
];
const RESERVED_SLUGS = ['admin', 'app', 'assets', 'uploads', 'index', 'route', 'enquiry', 'sitemap', 'robots', 'install', '404', 'article', 'project',
    'about', 'services', 'water', 'energy', 'data-centres', 'logistics', 'contact', 'articles', 'projects'];
const IMPORT_HOSTS = ['images.unsplash.com', 'images.pexels.com', 'cdn.pixabay.com', 'upload.wikimedia.org'];

function out(array $data, int $code = 200): never { http_response_code($code); echo json_encode($data); exit; }
function fail(string $msg, int $code = 400): never { out(['error' => $msg], $code); }
function input(): array
{
    static $in = null;
    if ($in === null) {
        $in = str_contains($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')
            ? (json_decode((string)file_get_contents('php://input'), true) ?: []) : $_POST;
    }
    return $in;
}
function q(string $sql, array $args = []): PDOStatement { $s = db()->prepare($sql); $s->execute($args); return $s; }
function me(): ?array
{
    static $u = false;
    if ($u === false) {
        $u = null;
        if (!empty($_SESSION['uid'])) {
            $u = q('SELECT id, email, name, role, active, totp_enabled FROM users WHERE id = ?', [$_SESSION['uid']])->fetch() ?: null;
            if ($u && !$u['active']) { $u = null; $_SESSION = []; }
        }
    }
    return $u;
}
function need(string $area): array
{
    $u = me();
    if (!$u) fail('Please sign in again.', 401);
    if (!in_array($u['role'], CAN[$area], true)) fail('Your role does not allow this.', 403);
    return $u;
}
function public_user(array $u): array
{
    return ['id' => (int)$u['id'], 'email' => $u['email'], 'name' => $u['name'], 'role' => $u['role'], 'totp_enabled' => (bool)$u['totp_enabled'],
        'can' => array_keys(array_filter(CAN, fn($roles) => in_array($u['role'], $roles, true)))];
}
function log_in(array $u): void
{
    session_regenerate_id(true);
    $_SESSION = ['uid' => (int)$u['id'], 'born' => time(), 'seen' => time(), 'csrf' => bin2hex(random_bytes(32))];
    q('UPDATE users SET last_login_at = ? WHERE id = ?', [now(), $u['id']]);
}
function attempt(?string $email, bool $ok, string $kind = 'login'): void
{
    q('INSERT INTO login_attempts (ip, email, success, created_at, user_agent, kind) VALUES (?,?,?,?,?,?)',
        [client_ip(), $email, $ok ? 1 : 0, now(), mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255), $kind]);
}
function throttled(?string $email): bool
{
    $since = gmdate('Y-m-d H:i:s', time() - 900);
    $ip = (int)q('SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND success = 0 AND created_at > ?', [client_ip(), $since])->fetchColumn();
    $em = $email ? (int)q('SELECT COUNT(*) FROM login_attempts WHERE email = ? AND success = 0 AND created_at > ?', [$email, $since])->fetchColumn() : 0;
    return $ip >= 10 || $em >= 5;
}
function new_token(int $userId, string $type, int $ttl): string
{
    $tok = bin2hex(random_bytes(24));
    q('DELETE FROM tokens WHERE user_id = ? AND type = ? AND used_at IS NULL', [$userId, $type]);
    q('INSERT INTO tokens (user_id, type, token_hash, expires_at) VALUES (?,?,?,?)', [$userId, $type, hash('sha256', $tok), gmdate('Y-m-d H:i:s', time() + $ttl)]);
    return $tok;
}
function strong_password(string $p): void { if (strlen($p) < 10) fail('Use a password of at least 10 characters.'); if (strlen($p) > 200) fail('That password is too long.'); }
function schema_fields(): array
{
    static $f = null;
    if ($f === null) { $s = json_decode((string)file_get_contents(__DIR__ . '/schema.json'), true); $f = []; foreach ($s['fields'] as $x) $f[$x['key']] = $x['type']; }
    return $f;
}
function valid_value(string $type, $v): bool
{
    $str = fn($x, $max = 5000) => is_string($x) && mb_strlen($x) <= $max;
    switch ($type) {
        case 'text': case 'textarea': return $str($v);
        case 'list': return is_array($v) && count($v) <= 100 && array_reduce($v, fn($ok, $x) => $ok && $str($x, 500), true);
        case 'pairs': return is_array($v) && count($v) <= 50 && array_reduce($v, fn($ok, $x) => $ok && is_array($x) && $str($x['title'] ?? null, 300) && $str($x['text'] ?? null, 2000), true);
        case 'services':
            if (!is_array($v) || count($v) > 40) return false;
            foreach ($v as $s) {
                if (!is_array($s) || !$str($s['name'] ?? null, 200) || !$str($s['summary'] ?? null, 600) || !is_array($s['groups'] ?? null)) return false;
                foreach ($s['groups'] as $g) if (!is_array($g) || !$str($g['heading'] ?? null, 200) || !valid_value('list', $g['items'] ?? null)) return false;
            }
            return true;
        case 'image': return is_array($v) && $str($v['url'] ?? null, 500) && $str($v['alt'] ?? '', 300) && ($v['url'] === '' || preg_match('#^(https?://|/|stock:[a-z0-9-]+$)#', $v['url']));
        case 'toggle': return is_bool($v);
        case 'button': return is_array($v) && $str($v['label'] ?? null, 80) && $str($v['url'] ?? null, 500)
            && ($v['url'] === '' || preg_match('#^(https?://[^\s<>"]+|mailto:[^\s<>"]+|tel:[0-9+() -]+|\#[A-Za-z0-9_-]*|/[^\s<>"]*|[a-z0-9-]+(\#[A-Za-z0-9_-]+)?)$#i', $v['url']));
        case 'socials':
            $allowed = array_keys(json_decode((string)file_get_contents(APP_DIR . '/social.json'), true) ?: []);
            if (!is_array($v) || count($v) > 20) return false;
            foreach ($v as $x) if (!is_array($x) || !in_array($x['platform'] ?? '', $allowed, true) || !is_string($x['url'] ?? null) || strlen($x['url']) > 500 || !preg_match('#^https?://[^\s<>"]+$#i', $x['url'])) return false;
            return true;
    }
    return false;
}

/** Checks a list of {key, value} edits from the Pages / Business / SEO / Navigation screens. */
function validate_items($items): array
{
    $fields = schema_fields();
    if (!is_array($items) || count($items) > 400) fail('Nothing to save.');
    $out = [];
    foreach ($items as $it) {
        $key = (string)($it['key'] ?? ''); $v = $it['value'] ?? null;
        if (!isset($fields[$key])) fail("Unknown field: $key");
        if (!valid_value($fields[$key], $v)) fail("The value for \"$key\" is not valid or too long.");
        if (preg_match('/^seo\.([a-z-]+)\.slug$/', $key, $m) && $v !== '') {
            $v = strtolower(trim($v));
            if (!preg_match('/^[a-z0-9]+(-[a-z0-9]+)*$/', $v) || strlen($v) > 60) fail('Page web addresses can only use lowercase letters, numbers and dashes.');
            if (in_array($v, RESERVED_SLUGS, true) && $v !== $m[1]) fail("The web address \"$v\" is already used by the website.");
        }
        $out[$key] = $v;
    }
    // no two pages may share a custom address
    $slugs = [];
    foreach (array_keys(PAGE_IDS) as $pid) {
        $k = "seo.$pid.slug";
        $sv = array_key_exists($k, $out) ? $out[$k] : (string)c($k);
        if ($sv !== '' && isset($slugs[$sv])) fail("Two pages can't use the same web address (\"$sv\").");
        if ($sv !== '') $slugs[$sv] = true;
    }
    return $out;
}
function upsert_content(array $vals, string $table, string $by): void
{
    $stmt = db()->prepare("INSERT INTO $table (`key`, value, updated_at, updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)");
    foreach ($vals as $k => $v) $stmt->execute([$k, json_encode($v, JSON_UNESCAPED_UNICODE), now(), $by]);
}
function set_setting(string $key, $value, string $by): void { upsert_content(['settings.' . $key => $value], 'content', $by); }

/** Saves an image file into uploads/YYYY/MM and adds it to the media library. */
function store_image(string $tmp, string $origName, string $by, ?string $source = null, bool $isUpload = true): array
{
    $types = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($tmp);
    $dim = @getimagesize($tmp);
    if (!isset($types[$mime]) || $dim === false) fail('Use a JPG, PNG, WebP or GIF photo.');
    $sub = gmdate('Y/m');
    $dir = ROOT_DIR . '/uploads/' . $sub;
    if (!is_dir($dir) && !mkdir($dir, 0755, true)) fail('The uploads folder is not writable.');
    $name = bin2hex(random_bytes(10)) . '.' . $types[$mime];
    $ok = $isUpload ? move_uploaded_file($tmp, "$dir/$name") : rename($tmp, "$dir/$name");
    if (!$ok) fail('Could not save the photo.');
    @chmod("$dir/$name", 0644);
    $rel = "uploads/$sub/$name";
    $nice = mb_substr(preg_replace('/[^\w .()-]/u', '', $origName) ?: $name, 0, 200);
    q('INSERT INTO media (url, file, name, alt, width, height, bytes, source, created_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [u($rel), $rel, $nice, '', $dim[0], $dim[1], filesize("$dir/$name"), $source, now(), $by]);
    return q('SELECT * FROM media WHERE file = ?', [$rel])->fetch();
}
/** Where a photo is used: page fields, drafts, articles and projects. */
function media_usage(array $m): array
{
    $needles = [$m['url']];
    if (preg_match('#^uploads/stock/([a-z0-9-]+)\.jpg$#', $m['file'], $mm)) $needles[] = 'stock:' . $mm[1];
    $schema = json_decode((string)file_get_contents(__DIR__ . '/schema.json'), true);
    $labels = []; foreach ($schema['fields'] as $f) $labels[$f['key']] = $f['page'] . ' → ' . ($f['section'] ? $f['section'] . ' → ' : '') . $f['label'];
    $used = [];
    $content = []; foreach (q('SELECT `key`, value FROM content')->fetchAll() as $r) $content[$r['key']] = $r['value'];
    $defaults = defaults();
    foreach ($labels as $k => $label) {
        $val = $content[$k] ?? json_encode($defaults[$k] ?? '', JSON_UNESCAPED_UNICODE);
        foreach ($needles as $n) if (str_contains($val, str_replace('/', '\\/', $n)) || str_contains($val, $n)) { $used[] = $label; break; }
    }
    foreach ($needles as $n) {
        foreach (q('SELECT title FROM articles WHERE cover_url = ? OR body LIKE ?', [$n, '%' . $n . '%'])->fetchAll() as $a) $used[] = 'Article → ' . $a['title'];
        foreach (q('SELECT title FROM projects WHERE cover_url = ? OR gallery LIKE ? OR body LIKE ?', [$n, '%' . str_replace('/', '\\/', $n) . '%', '%' . $n . '%'])->fetchAll() as $p) $used[] = 'Project → ' . $p['title'];
    }
    return array_values(array_unique($used));
}
function ssl_info(): array
{
    $cached = setting('ssl_cache');
    if (is_array($cached) && ($cached['checked'] ?? 0) > time() - 43200) return $cached;
    $host = (string)parse_url(site_url(), PHP_URL_HOST);
    $info = ['checked' => time(), 'host' => $host, 'valid' => false, 'expires' => null, 'issuer' => null];
    if (function_exists('stream_socket_client') && $host !== '' && $host !== 'localhost') {
        $ctx = stream_context_create(['ssl' => ['capture_peer_cert' => true, 'verify_peer' => true, 'SNI_enabled' => true, 'peer_name' => $host]]);
        $c = @stream_socket_client("ssl://$host:443", $errno, $err, 6, STREAM_CLIENT_CONNECT, $ctx);
        if ($c) {
            $cert = openssl_x509_parse(stream_context_get_params($c)['options']['ssl']['peer_certificate'] ?? '');
            if ($cert) { $info['valid'] = ($cert['validTo_time_t'] ?? 0) > time(); $info['expires'] = gmdate('Y-m-d', (int)$cert['validTo_time_t']); $info['issuer'] = $cert['issuer']['O'] ?? ($cert['issuer']['CN'] ?? null); }
            fclose($c);
        }
    }
    try { set_setting('ssl_cache', $info, 'system'); } catch (Throwable $e) {}
    return $info;
}
function day_series(string $sql, array $args, int $days): array
{
    $rows = []; foreach (q($sql, $args)->fetchAll() as $r) $rows[$r['d']] = $r;
    $out = [];
    for ($i = $days - 1; $i >= 0; $i--) { $d = gmdate('Y-m-d', time() - $i * 86400); $out[] = ['day' => $d, 'views' => (int)($rows[$d]['views'] ?? 0), 'visitors' => (int)($rows[$d]['visitors'] ?? 0)]; }
    return $out;
}
function project_row(array $p): array { $p['gallery'] = json_decode((string)$p['gallery'], true) ?: []; return $p; }

$action = (string)($_GET['action'] ?? '');
if ($action === 'session') {
    $u = me();
    out(['user' => $u ? public_user($u) : null, 'csrf' => $_SESSION['csrf'], 'pending_2fa' => !empty($_SESSION['pending_uid'])]);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Use POST.', 405);
if (!hash_equals($_SESSION['csrf'] ?? '', (string)($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ''))) out(['error' => 'Your session expired. Reload the page.', 'csrf_expired' => true], 403);
$in = input();

try {
switch ($action) {

    /* ------------------------------------------------------------ authentication */
    case 'login': {
        $email = strtolower(trim((string)($in['email'] ?? '')));
        if (throttled($email)) fail('Too many attempts. Wait 15 minutes and try again.', 429);
        $u = q('SELECT * FROM users WHERE email = ?', [$email])->fetch();
        if (!$u || !$u['active'] || !$u['password_hash'] || !password_verify((string)($in['password'] ?? ''), $u['password_hash'])) {
            attempt($email, false); fail('Email or password is incorrect.', 401);
        }
        if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash((string)$in['password'], PASSWORD_DEFAULT), $u['id']]);
        if ($u['totp_enabled']) { session_regenerate_id(true); $_SESSION['pending_uid'] = (int)$u['id']; $_SESSION['pending_at'] = time(); out(['need_2fa' => true]); }
        attempt($email, true); log_in($u);
        out(['user' => public_user($u), 'csrf' => $_SESSION['csrf']]);
    }
    case 'login_2fa': {
        $uid = (int)($_SESSION['pending_uid'] ?? 0);
        if (!$uid || time() - (int)($_SESSION['pending_at'] ?? 0) > 300) { unset($_SESSION['pending_uid']); fail('Sign in again.', 401); }
        $u = q('SELECT * FROM users WHERE id = ?', [$uid])->fetch();
        if (!$u || !$u['active']) fail('Sign in again.', 401);
        if (throttled($u['email'])) fail('Too many attempts. Wait 15 minutes and try again.', 429);
        $code = trim((string)($in['code'] ?? ''));
        $step = totp_verify((string)$u['totp_secret'], $code, $u['totp_last_step'] !== null ? (int)$u['totp_last_step'] : null);
        $ok = false;
        if ($step !== null) { q('UPDATE users SET totp_last_step = ? WHERE id = ?', [$step, $uid]); $ok = true; }
        else {  // recovery code (single use)
            $codes = json_decode((string)$u['recovery_codes'], true) ?: [];
            $norm = strtolower(preg_replace('/[^a-z0-9]/i', '', $code));
            foreach ($codes as $i => $hash) if (password_verify($norm, $hash)) { unset($codes[$i]); q('UPDATE users SET recovery_codes = ? WHERE id = ?', [json_encode(array_values($codes)), $uid]); $ok = true; break; }
        }
        if (!$ok) { attempt($u['email'], false); fail('That code is not valid.', 401); }
        attempt($u['email'], true); log_in($u);
        out(['user' => public_user($u), 'csrf' => $_SESSION['csrf']]);
    }
    case 'logout': { $_SESSION = []; session_regenerate_id(true); out(['ok' => true]); }

    case 'accept_token': {  // invite or password reset: set a password
        $tok = (string)($in['token'] ?? '');
        $row = q('SELECT t.*, u.email FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.used_at IS NULL AND t.expires_at > ?', [hash('sha256', $tok), now()])->fetch();
        if (!$row) fail('This link has expired or was already used. Ask the website owner for a new one.', 410);
        strong_password((string)($in['password'] ?? ''));
        q('UPDATE users SET password_hash = ?, active = 1 WHERE id = ?', [password_hash((string)$in['password'], PASSWORD_DEFAULT), $row['user_id']]);
        q('UPDATE tokens SET used_at = ? WHERE id = ?', [now(), $row['id']]);
        out(['ok' => true, 'email' => $row['email']]);
    }
    case 'forgot': {  // always answers the same, so it can't be used to find accounts
        $email = strtolower(trim((string)($in['email'] ?? '')));
        if (!throttled($email)) {
            attempt($email, false, 'reset');  // counts toward the limit
            $u = q('SELECT id, name, email FROM users WHERE email = ? AND active = 1 AND password_hash IS NOT NULL', [$email])->fetch();
            if ($u) {
                $tok = new_token((int)$u['id'], 'reset', 3600);
                send_mail($u['email'], 'Reset your Fluxiovate admin password',
                    "Hi {$u['name']},\n\nUse this link within 1 hour to choose a new password:\n" . site_url('admin/?token=' . $tok) . "\n\nIf you didn't ask for this, you can ignore this email.\n");
            }
        }
        out(['ok' => true]);
    }

    /* ------------------------------------------------------------ my account */
    case 'change_password': {
        $u = me() ?? fail('Please sign in again.', 401);
        $row = q('SELECT password_hash FROM users WHERE id = ?', [$u['id']])->fetch();
        if (!password_verify((string)($in['current'] ?? ''), (string)$row['password_hash'])) fail('Your current password is incorrect.');
        strong_password((string)($in['password'] ?? ''));
        q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash((string)$in['password'], PASSWORD_DEFAULT), $u['id']]);
        out(['ok' => true]);
    }
    case 'totp_setup': {
        $u = me() ?? fail('Please sign in again.', 401);
        $secret = base32_encode(random_bytes(20));
        $_SESSION['totp_pending'] = $secret;
        $issuer = 'Fluxiovate';
        $uri = 'otpauth://totp/' . rawurlencode($issuer . ':' . $u['email']) . '?secret=' . $secret . '&issuer=' . rawurlencode($issuer) . '&algorithm=SHA1&digits=6&period=30';
        out(['secret' => trim(chunk_split($secret, 4, ' ')), 'uri' => $uri]);
    }
    case 'totp_enable': {
        $u = me() ?? fail('Please sign in again.', 401);
        $secret = (string)($_SESSION['totp_pending'] ?? '');
        if (!$secret) fail('Start the setup again.');
        $step = totp_verify($secret, (string)($in['code'] ?? ''));
        if ($step === null) fail('That code is not valid. Check the time on your phone and try again.');
        $codes = []; $hashes = [];
        for ($i = 0; $i < 8; $i++) { $c = bin2hex(random_bytes(4)); $codes[] = substr($c, 0, 4) . '-' . substr($c, 4); $hashes[] = password_hash($c, PASSWORD_DEFAULT); }
        q('UPDATE users SET totp_secret = ?, totp_enabled = 1, totp_last_step = ?, recovery_codes = ? WHERE id = ?', [$secret, $step, json_encode($hashes), $u['id']]);
        unset($_SESSION['totp_pending']);
        out(['ok' => true, 'recovery_codes' => $codes]);
    }
    case 'totp_disable': {
        $u = me() ?? fail('Please sign in again.', 401);
        $row = q('SELECT password_hash FROM users WHERE id = ?', [$u['id']])->fetch();
        if (!password_verify((string)($in['password'] ?? ''), (string)$row['password_hash'])) fail('Your password is incorrect.');
        q('UPDATE users SET totp_secret = NULL, totp_enabled = 0, totp_last_step = NULL, recovery_codes = NULL WHERE id = ?', [$u['id']]);
        out(['ok' => true]);
    }

    /* ------------------------------------------------------------ page content */
    case 'content_get': {
        need('content');
        $rows = []; foreach (q('SELECT `key`, value FROM content')->fetchAll() as $r) $rows[$r['key']] = json_decode($r['value'], true);
        $drafts = []; foreach (q('SELECT `key`, value FROM content_drafts')->fetchAll() as $r) $drafts[$r['key']] = json_decode($r['value'], true);
        out(['content' => $rows, 'drafts' => $drafts]);
    }
    case 'content_save':   // publish: the given edits plus any saved drafts go live
    case 'publish': {
        $u = need('content');
        $vals = validate_items($in['items'] ?? []);
        $drafts = []; foreach (q('SELECT `key`, value FROM content_drafts')->fetchAll() as $r) $drafts[$r['key']] = json_decode($r['value'], true);
        $all = array_merge($drafts, $vals);
        if (!$all) fail('Nothing to publish.');
        db()->beginTransaction();
        upsert_content($all, 'content', $u['email']);
        q('DELETE FROM content_drafts');
        db()->commit();
        out(['ok' => true, 'published' => count($all)]);
    }
    case 'draft_save': {
        $u = need('content');
        $vals = validate_items($in['items'] ?? []);
        if (!$vals) fail('Nothing to save.');
        upsert_content($vals, 'content_drafts', $u['email']);
        out(['ok' => true, 'drafts' => (int)q('SELECT COUNT(*) FROM content_drafts')->fetchColumn()]);
    }
    case 'draft_discard': {
        need('content');
        $keys = $in['keys'] ?? null;
        if (is_array($keys)) foreach ($keys as $k) q('DELETE FROM content_drafts WHERE `key` = ?', [(string)$k]); else q('DELETE FROM content_drafts');
        out(['ok' => true]);
    }
    case 'content_reset': {
        need('content'); $key = (string)($in['key'] ?? '');
        if (!isset(schema_fields()[$key])) fail('Unknown field.');
        q('DELETE FROM content WHERE `key` = ?', [$key]); q('DELETE FROM content_drafts WHERE `key` = ?', [$key]);
        out(['ok' => true]);
    }

    case 'upload': {
        $u = need('media');
        $f = $_FILES['file'] ?? null;
        if (!$f || $f['error'] !== UPLOAD_ERR_OK) fail($f && in_array($f['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 'That photo is too large for the hosting upload limit.' : 'Upload failed.');
        if ($f['size'] > 10 * 1024 * 1024) fail('Photos must be under 10 MB.');
        $m = store_image($f['tmp_name'], (string)$f['name'], $u['email']);
        out(['url' => $m['url'], 'media' => $m]);
    }

    /* ------------------------------------------------------------ media library */
    case 'media_list': { need('media'); out(['media' => q('SELECT * FROM media ORDER BY created_at DESC, id DESC LIMIT 2000')->fetchAll()]); }
    case 'media_update': {
        need('media'); $id = (int)($in['id'] ?? 0);
        $alt = mb_substr(trim((string)($in['alt'] ?? '')), 0, 300); $name = mb_substr(trim((string)($in['name'] ?? '')), 0, 200);
        q('UPDATE media SET alt = ?' . ($name !== '' ? ', name = ?' : '') . ' WHERE id = ?', $name !== '' ? [$alt, $name, $id] : [$alt, $id]);
        out(['media' => q('SELECT * FROM media WHERE id = ?', [$id])->fetch()]);
    }
    case 'media_usage': { need('media'); $m = q('SELECT * FROM media WHERE id = ?', [(int)($in['id'] ?? 0)])->fetch() ?: fail('Photo not found.', 404); out(['used' => media_usage($m)]); }
    case 'media_delete': {
        need('media');
        $m = q('SELECT * FROM media WHERE id = ?', [(int)($in['id'] ?? 0)])->fetch() ?: fail('Photo not found.', 404);
        $used = media_usage($m);
        if ($used && empty($in['force'])) out(['used' => $used, 'error' => 'This photo is in use.'], 409);
        $path = ROOT_DIR . '/' . $m['file'];
        if (str_starts_with($m['file'], 'uploads/') && !str_contains($m['file'], '..') && is_file($path)) @unlink($path);
        q('DELETE FROM media WHERE id = ?', [$m['id']]);
        out(['ok' => true]);
    }
    case 'media_import': {
        $u = need('media');
        $url = trim((string)($in['url'] ?? ''));
        $host = strtolower((string)parse_url($url, PHP_URL_HOST));
        if (!preg_match('#^https://#i', $url) || !in_array($host, IMPORT_HOSTS, true)) fail('Paste the image address from Unsplash, Pexels, Pixabay or Wikimedia Commons (it starts with https://images.unsplash.com, https://images.pexels.com, https://cdn.pixabay.com or https://upload.wikimedia.org).');
        if ($host === 'images.unsplash.com' && !str_contains($url, 'w=')) $url .= (str_contains($url, '?') ? '&' : '?') . 'w=1800&q=75&fm=jpg';
        require_once APP_DIR . '/migrate.php';
        $bytes = http_get($url, 10 * 1024 * 1024);
        if ($bytes === null) fail("The photo couldn't be downloaded. Check the link and try again.");
        $tmp = tempnam(sys_get_temp_dir(), 'flx'); file_put_contents($tmp, $bytes);
        $m = store_image($tmp, basename((string)parse_url($url, PHP_URL_PATH)) ?: 'photo.jpg', $u['email'], $url, false);
        if (!empty($in['alt'])) { q('UPDATE media SET alt = ? WHERE id = ?', [mb_substr((string)$in['alt'], 0, 300), $m['id']]); $m['alt'] = (string)$in['alt']; }
        out(['media' => $m, 'url' => $m['url']]);
    }
    case 'media_fetch_stock': { need('media'); require_once APP_DIR . '/migrate.php'; fetch_stock_photos(db()); out(['ok' => true]); }

    /* ------------------------------------------------------------ projects */
    case 'projects_list': { need('projects'); out(['projects' => q('SELECT id, slug, title, sector, location, status, year, published, sort, updated_at, cover_url FROM projects ORDER BY sort, updated_at DESC')->fetchAll()]); }
    case 'project_get': { need('projects'); $p = q('SELECT * FROM projects WHERE id = ?', [(int)($in['id'] ?? 0)])->fetch(); $p ? out(['project' => project_row($p)]) : fail('Project not found.', 404); }
    case 'project_save': {
        need('projects');
        $id = (int)($in['id'] ?? 0);
        $title = trim((string)($in['title'] ?? ''));
        $slug = strtolower(trim((string)($in['slug'] ?? '')));
        if ($title === '' || mb_strlen($title) > 200) fail('Add a project name (up to 200 characters).');
        if (!preg_match('/^[a-z0-9]+(-[a-z0-9]+)*$/', $slug) || strlen($slug) > 120) fail('The web address can only use lowercase letters, numbers and dashes.');
        if (q('SELECT id FROM projects WHERE slug = ? AND id <> ?', [$slug, $id])->fetchColumn()) fail('Another project already uses that web address.');
        $txt = fn($k, $max) => ($v = mb_substr(trim((string)($in[$k] ?? '')), 0, $max)) === '' ? null : $v;
        $sector = (string)($in['sector'] ?? ''); if (!in_array($sector, ['water', 'energy', 'data-centres', 'logistics'], true)) $sector = null;
        $body = (string)($in['body'] ?? ''); if (strlen($body) > 2_000_000) fail('The description is too long.');
        $cover = trim((string)($in['cover_url'] ?? '')); if ($cover !== '' && !preg_match('#^(https?://|/|stock:[a-z0-9-]+$)#', $cover)) fail('Invalid cover photo.');
        $gallery = [];
        foreach ((array)($in['gallery'] ?? []) as $g) {
            if (!is_array($g) || !preg_match('#^(https?://|/|stock:[a-z0-9-]+$)#', (string)($g['url'] ?? ''))) continue;
            $gallery[] = ['url' => mb_substr((string)$g['url'], 0, 500), 'alt' => mb_substr((string)($g['alt'] ?? ''), 0, 300)];
            if (count($gallery) >= 40) break;
        }
        $cur = $id ? q('SELECT * FROM projects WHERE id = ?', [$id])->fetch() : null;
        if ($id && !$cur) fail('Project not found.', 404);
        $published = array_key_exists('published', $in) && $in['published'] !== null ? (bool)$in['published'] : (bool)($cur['published'] ?? false);
        $vals = [$slug, $title, $sector, $txt('location', 160), $txt('client', 160), $txt('status', 40), $txt('year', 20), $txt('value', 80), $txt('summary', 600), $body, $cover ?: null, json_encode($gallery, JSON_UNESCAPED_UNICODE), $published ? 1 : 0, now()];
        if ($id) q('UPDATE projects SET slug=?, title=?, sector=?, location=?, client=?, status=?, year=?, value=?, summary=?, body=?, cover_url=?, gallery=?, published=?, updated_at=? WHERE id=?', [...$vals, $id]);
        else {
            $sort = (int)q('SELECT COALESCE(MAX(sort), 0) + 1 FROM projects')->fetchColumn();
            q('INSERT INTO projects (slug, title, sector, location, client, status, year, value, summary, body, cover_url, gallery, published, updated_at, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [...$vals, $sort, now()]);
            $id = (int)db()->lastInsertId();
        }
        out(['project' => project_row(q('SELECT * FROM projects WHERE id = ?', [$id])->fetch())]);
    }
    case 'project_delete': { need('projects'); q('DELETE FROM projects WHERE id = ?', [(int)($in['id'] ?? 0)]); out(['ok' => true]); }
    case 'projects_sort': { need('projects'); foreach (array_values((array)($in['ids'] ?? [])) as $i => $pid) q('UPDATE projects SET sort = ? WHERE id = ?', [$i + 1, (int)$pid]); out(['ok' => true]); }

    /* ------------------------------------------------------------ dashboard + analytics */
    case 'dashboard': {
        $u = need('dashboard');
        $since30 = gmdate('Y-m-d', time() - 29 * 86400); $prev30 = gmdate('Y-m-d', time() - 59 * 86400);
        $agg = fn($from, $to) => q('SELECT COUNT(*) AS views, COUNT(DISTINCT day, visitor) AS visitors FROM visits WHERE day BETWEEN ? AND ?', [$from, $to])->fetch();
        $now = $agg($since30, gmdate('Y-m-d')); $before = $agg($prev30, gmdate('Y-m-d', time() - 30 * 86400));
        $out = ['visits' => ['views' => (int)$now['views'], 'visitors' => (int)$now['visitors'], 'prev_views' => (int)$before['views'], 'prev_visitors' => (int)$before['visitors'],
            'series' => day_series('SELECT day AS d, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM visits WHERE day >= ? GROUP BY day', [$since30], 30)],
            'status' => ['maintenance' => setting('maintenance', false) === true, 'noindex' => search_hidden(), 'https' => is_https(), 'articles' => articles_on(), 'projects' => projects_on(),
                'domain' => (string)parse_url(site_url(), PHP_URL_HOST), 'drafts' => (int)q('SELECT COUNT(*) FROM content_drafts')->fetchColumn()],
            'counts' => ['articles' => (int)q('SELECT COUNT(*) FROM articles WHERE published = 1')->fetchColumn(), 'projects' => (int)q('SELECT COUNT(*) FROM projects WHERE published = 1')->fetchColumn(),
                'media' => (int)q('SELECT COUNT(*) FROM media')->fetchColumn(), 'last_edit' => q('SELECT MAX(updated_at) FROM content')->fetchColumn()]];
        if (in_array($u['role'], CAN['enquiries'], true)) {
            $out['enquiries'] = ['new' => (int)q("SELECT COUNT(*) FROM inquiries WHERE status = 'new'")->fetchColumn(), 'total' => (int)q('SELECT COUNT(*) FROM inquiries')->fetchColumn(),
                'last30' => (int)q('SELECT COUNT(*) FROM inquiries WHERE created_at >= ?', [$since30 . ' 00:00:00'])->fetchColumn(),
                'recent' => q('SELECT id, created_at, name, organization, email, interest, status FROM inquiries ORDER BY created_at DESC LIMIT 6')->fetchAll(),
                'monthly' => q("SELECT DATE_FORMAT(created_at, '%Y-%m') AS m, COUNT(*) AS n FROM inquiries WHERE created_at >= ? GROUP BY m ORDER BY m", [gmdate('Y-m-01', strtotime('-11 months'))])->fetchAll()];
        }
        out($out);
    }
    case 'analytics': {
        need('analytics');
        $days = max(7, min(365, (int)($in['days'] ?? 30)));
        $from = gmdate('Y-m-d', time() - ($days - 1) * 86400);
        $tot = q('SELECT COUNT(*) AS views, COUNT(DISTINCT day, visitor) AS visitors, COUNT(DISTINCT visitor) AS unique_codes FROM visits WHERE day >= ?', [$from])->fetch();
        $byPage = q('SELECT page, MIN(path) AS path, COUNT(*) AS views, COUNT(DISTINCT day, visitor) AS visitors FROM visits WHERE day >= ? GROUP BY page ORDER BY views DESC LIMIT 15', [$from])->fetchAll();
        $group = fn($col) => q("SELECT COALESCE($col, '') AS k, COUNT(*) AS views, COUNT(DISTINCT day, visitor) AS visitors FROM visits WHERE day >= ? GROUP BY k ORDER BY visitors DESC LIMIT 12", [$from])->fetchAll();
        $sources = q("SELECT source AS k, COUNT(DISTINCT day, visitor) AS visitors FROM visits WHERE day >= ? AND source <> 'internal' GROUP BY source ORDER BY visitors DESC", [$from])->fetchAll();
        $refs = q("SELECT referrer AS k, COUNT(DISTINCT day, visitor) AS visitors FROM visits WHERE day >= ? AND referrer IS NOT NULL GROUP BY referrer ORDER BY visitors DESC LIMIT 10", [$from])->fetchAll();
        $monthly = q("SELECT DATE_FORMAT(day, '%Y-%m') AS m, COUNT(*) AS views, COUNT(DISTINCT day, visitor) AS visitors FROM visits WHERE day >= ? GROUP BY m ORDER BY m", [gmdate('Y-m-01', strtotime('-11 months'))])->fetchAll();
        $enq = []; foreach (q("SELECT DATE_FORMAT(created_at, '%Y-%m') AS m, COUNT(*) AS n FROM inquiries WHERE created_at >= ? GROUP BY m", [gmdate('Y-m-01', strtotime('-11 months'))])->fetchAll() as $r) $enq[$r['m']] = (int)$r['n'];
        foreach ($monthly as &$mo) $mo['enquiries'] = $enq[$mo['m']] ?? 0; unset($mo);
        out(['days' => $days, 'views' => (int)$tot['views'], 'visitors' => (int)$tot['visitors'],
            'series' => day_series('SELECT day AS d, COUNT(*) AS views, COUNT(DISTINCT visitor) AS visitors FROM visits WHERE day >= ? GROUP BY day', [$from], $days),
            'pages' => $byPage, 'sources' => $sources, 'referrers' => $refs, 'devices' => $group('device'), 'countries' => $group('country'), 'monthly' => $monthly,
            'first_day' => q('SELECT MIN(day) FROM visits')->fetchColumn()]);
    }

    /* ------------------------------------------------------------ articles */
    case 'articles_list': { need('articles'); out(['articles' => q('SELECT id, slug, title, published, published_at, updated_at FROM articles ORDER BY updated_at DESC')->fetchAll()]); }
    case 'article_get': { need('articles'); $a = q('SELECT * FROM articles WHERE id = ?', [(int)($in['id'] ?? 0)])->fetch(); $a ? out(['article' => $a]) : fail('Article not found.', 404); }
    case 'article_save': {
        need('articles');
        $id = (int)($in['id'] ?? 0);
        $title = trim((string)($in['title'] ?? ''));
        $slug = strtolower(trim((string)($in['slug'] ?? '')));
        if ($title === '' || mb_strlen($title) > 200) fail('Add a title (up to 200 characters).');
        if (!preg_match('/^[a-z0-9]+(-[a-z0-9]+)*$/', $slug) || strlen($slug) > 120) fail('The web address can only use lowercase letters, numbers and dashes.');
        $excerpt = mb_substr(trim((string)($in['excerpt'] ?? '')), 0, 600) ?: null;
        $body = (string)($in['body'] ?? ''); if (strlen($body) > 2_000_000) fail('The article is too long.');
        $cover = trim((string)($in['cover_url'] ?? '')); if ($cover !== '' && !preg_match('#^(https?://|/)#', $cover)) fail('Invalid cover photo.');
        $dupe = q('SELECT id FROM articles WHERE slug = ? AND id <> ?', [$slug, $id])->fetchColumn();
        if ($dupe) fail('Another article already uses that web address.');
        $cur = $id ? q('SELECT * FROM articles WHERE id = ?', [$id])->fetch() : null;
        if ($id && !$cur) fail('Article not found.', 404);
        $published = array_key_exists('published', $in) && $in['published'] !== null ? (bool)$in['published'] : (bool)($cur['published'] ?? false);
        $pubAt = $published ? ($cur['published_at'] ?? now()) : ($cur['published_at'] ?? null);
        if ($id) q('UPDATE articles SET slug=?, title=?, excerpt=?, body=?, cover_url=?, published=?, published_at=?, updated_at=? WHERE id=?', [$slug, $title, $excerpt, $body, $cover ?: null, $published ? 1 : 0, $pubAt, now(), $id]);
        else { q('INSERT INTO articles (slug, title, excerpt, body, cover_url, published, published_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [$slug, $title, $excerpt, $body, $cover ?: null, $published ? 1 : 0, $pubAt, now(), now()]); $id = (int)db()->lastInsertId(); }
        out(['article' => q('SELECT * FROM articles WHERE id = ?', [$id])->fetch()]);
    }
    case 'article_delete': { need('articles'); q('DELETE FROM articles WHERE id = ?', [(int)($in['id'] ?? 0)]); out(['ok' => true]); }

    /* ------------------------------------------------------------ enquiries */
    case 'inq_list': {
        need('enquiries');
        $st = (string)($in['status'] ?? 'new');
        $rows = $st === 'all' ? q('SELECT id, created_at, name, organization, email, phone, org_type, interest, message, status, notes FROM inquiries ORDER BY created_at DESC LIMIT 2000')->fetchAll()
            : q('SELECT id, created_at, name, organization, email, phone, org_type, interest, message, status, notes FROM inquiries WHERE status = ? ORDER BY created_at DESC LIMIT 2000', [$st])->fetchAll();
        $counts = []; foreach (q('SELECT status, COUNT(*) AS n FROM inquiries GROUP BY status')->fetchAll() as $r) $counts[$r['status']] = (int)$r['n'];
        out(['inquiries' => $rows, 'new_count' => $counts['new'] ?? 0, 'counts' => $counts]);
    }
    case 'inq_update': {
        need('enquiries'); $id = (int)($in['id'] ?? 0);
        if (isset($in['status'])) { if (!in_array($in['status'], ['new', 'read', 'responded', 'archived'], true)) fail('Invalid status.'); q('UPDATE inquiries SET status = ? WHERE id = ?', [$in['status'], $id]); }
        if (array_key_exists('notes', $in)) q('UPDATE inquiries SET notes = ? WHERE id = ?', [mb_substr((string)$in['notes'], 0, 5000) ?: null, $id]);
        out(['ok' => true]);
    }
    case 'inq_delete': { need('enquiries'); q('DELETE FROM inquiries WHERE id = ?', [(int)($in['id'] ?? 0)]); out(['ok' => true]); }

    /* ------------------------------------------------------------ settings */
    case 'settings_get': {
        need('settings');
        out(['articles_enabled' => articles_on(), 'projects_enabled' => projects_on(), 'notify_emails' => (string)setting('notify_emails', ''),
            'maintenance' => setting('maintenance', false) === true, 'maintenance_message' => (string)c('settings.maintenance_message'), 'noindex' => search_hidden(),
            'site_url' => site_url(), 'domain' => (string)parse_url(site_url(), PHP_URL_HOST), 'https' => is_https(), 'php' => PHP_VERSION]);
    }
    case 'ssl_check': { need('settings'); if (!empty($in['refresh'])) set_setting('ssl_cache', null, 'system'); out(['ssl' => ssl_info(), 'https' => is_https()]); }
    case 'settings_save': {
        $u = need('settings');
        foreach (['articles_enabled', 'projects_enabled', 'maintenance', 'noindex'] as $k) if (array_key_exists($k, $in)) set_setting($k, (bool)$in[$k], $u['email']);
        if (array_key_exists('maintenance_message', $in)) set_setting('maintenance_message', mb_substr(trim((string)$in['maintenance_message']), 0, 300), $u['email']);
        if (array_key_exists('notify_emails', $in)) {
            $list = array_filter(array_map('trim', explode(',', (string)$in['notify_emails'])));
            foreach ($list as $e) if (!filter_var($e, FILTER_VALIDATE_EMAIL)) fail("\"$e\" is not a valid email.");
            set_setting('notify_emails', implode(', ', $list), $u['email']);
        }
        out(['ok' => true]);
    }
    case 'test_email': {
        $u = need('settings');
        $to = array_filter(array_map('trim', explode(',', (string)setting('notify_emails', $GLOBALS['CONFIG']['notify_email'] ?? ''))), fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL));
        if (!$to) fail('Add a notification email first.');
        $ok = 0; foreach ($to as $addr) $ok += send_mail($addr, 'Test email from the Fluxiovate website', "This is a test from the website admin panel, sent by {$u['name']}.\n\nIf you received it, enquiry alerts will reach this address.\n") ? 1 : 0;
        out(['ok' => $ok > 0, 'sent_to' => array_values($to)]);
    }

    /* ------------------------------------------------------------ my account */
    case 'account_update': {
        $u = me() ?? fail('Please sign in again.', 401);
        $name = trim((string)($in['name'] ?? '')); $email = strtolower(trim((string)($in['email'] ?? '')));
        if ($name === '' || mb_strlen($name) > 120) fail('Enter your name.');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail('Enter a valid email.');
        if ($email !== $u['email']) {
            $row = q('SELECT password_hash FROM users WHERE id = ?', [$u['id']])->fetch();
            if (!password_verify((string)($in['password'] ?? ''), (string)$row['password_hash'])) fail('Enter your current password to change your email.');
            if (q('SELECT id FROM users WHERE email = ? AND id <> ?', [$email, $u['id']])->fetchColumn()) fail('That email already has an account.');
        }
        q('UPDATE users SET name = ?, email = ? WHERE id = ?', [$name, $email, $u['id']]);
        out(['user' => public_user(q('SELECT id, email, name, role, active, totp_enabled FROM users WHERE id = ?', [$u['id']])->fetch())]);
    }
    case 'login_activity': {
        $u = me() ?? fail('Please sign in again.', 401);
        $all = $u['role'] === 'owner' && !empty($in['all']);
        $rows = $all ? q('SELECT created_at, email, ip, user_agent, success, kind FROM login_attempts ORDER BY created_at DESC LIMIT 150')->fetchAll()
            : q('SELECT created_at, email, ip, user_agent, success, kind FROM login_attempts WHERE email = ? ORDER BY created_at DESC LIMIT 60', [$u['email']])->fetchAll();
        out(['activity' => $rows, 'all' => $all]);
    }

    /* ------------------------------------------------------------ users (owner only) */
    case 'users_list': { need('users'); out(['users' => q('SELECT id, email, name, role, active, totp_enabled, last_login_at, (password_hash IS NULL) AS pending FROM users ORDER BY created_at')->fetchAll()]); }
    case 'user_invite': {
        need('users');
        $email = strtolower(trim((string)($in['email'] ?? ''))); $name = trim((string)($in['name'] ?? '')); $role = (string)($in['role'] ?? 'editor');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $name === '' || mb_strlen($name) > 120) fail('Enter a name and a valid email.');
        if (!in_array($role, ROLES, true)) fail('Choose a role.');
        if (q('SELECT id FROM users WHERE email = ?', [$email])->fetchColumn()) fail('That email already has an account.');
        q('INSERT INTO users (email, name, role, active, created_at) VALUES (?,?,?,1,?)', [$email, $name, $role, now()]);
        $tok = new_token((int)db()->lastInsertId(), 'invite', 7 * 86400);
        out(['link' => site_url('admin/?token=' . $tok)]);
    }
    case 'user_link': {  // new set-password link for someone who lost theirs
        need('users'); $id = (int)($in['id'] ?? 0);
        if (!q('SELECT id FROM users WHERE id = ?', [$id])->fetchColumn()) fail('User not found.', 404);
        out(['link' => site_url('admin/?token=' . new_token($id, 'reset', 3 * 86400))]);
    }
    case 'user_update': {
        $meU = need('users'); $id = (int)($in['id'] ?? 0);
        $target = q('SELECT * FROM users WHERE id = ?', [$id])->fetch() ?: fail('User not found.', 404);
        $role = isset($in['role']) ? (string)$in['role'] : $target['role'];
        $active = isset($in['active']) ? ((bool)$in['active'] ? 1 : 0) : (int)$target['active'];
        if (!in_array($role, ROLES, true)) fail('Choose a role.');
        if ($target['role'] === 'owner' && ($role !== 'owner' || !$active)) {
            $owners = (int)q("SELECT COUNT(*) FROM users WHERE role = 'owner' AND active = 1")->fetchColumn();
            if ($owners <= 1) fail('The website needs at least one active owner.');
        }
        q('UPDATE users SET role = ?, active = ? WHERE id = ?', [$role, $active, $id]);
        out(['ok' => true]);
    }
    case 'user_reset_2fa': { need('users'); q('UPDATE users SET totp_secret = NULL, totp_enabled = 0, totp_last_step = NULL, recovery_codes = NULL WHERE id = ?', [(int)($in['id'] ?? 0)]); out(['ok' => true]); }
    case 'user_delete': {
        $meU = need('users'); $id = (int)($in['id'] ?? 0);
        if ($id === (int)$meU['id']) fail("You can't delete your own account.");
        $t = q('SELECT role FROM users WHERE id = ?', [$id])->fetch() ?: fail('User not found.', 404);
        if ($t['role'] === 'owner' && (int)q("SELECT COUNT(*) FROM users WHERE role = 'owner' AND active = 1")->fetchColumn() <= 1) fail('The website needs at least one active owner.');
        q('DELETE FROM users WHERE id = ?', [$id]);
        out(['ok' => true]);
    }
}
} catch (Throwable $e) {
    error_log('admin api: ' . $e->getMessage());
    fail('Something went wrong on the server. Please try again.', 500);
}
fail('Unknown action.', 404);

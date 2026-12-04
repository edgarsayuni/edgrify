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
    'enquiries' => ['owner', 'manager'],
    'content'   => ['owner', 'manager', 'editor'],
    'articles'  => ['owner', 'manager', 'editor'],
    'settings'  => ['owner', 'manager'],
    'users'     => ['owner'],
];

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
function attempt(?string $email, bool $ok): void { q('INSERT INTO login_attempts (ip, email, success, created_at) VALUES (?,?,?,?)', [client_ip(), $email, $ok ? 1 : 0, now()]); }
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
        case 'image': return is_array($v) && $str($v['url'] ?? null, 500) && $str($v['alt'] ?? '', 300);
        case 'socials':
            $allowed = array_keys(json_decode((string)file_get_contents(APP_DIR . '/social.json'), true) ?: []);
            if (!is_array($v) || count($v) > 20) return false;
            foreach ($v as $x) if (!is_array($x) || !in_array($x['platform'] ?? '', $allowed, true) || !is_string($x['url'] ?? null) || strlen($x['url']) > 500 || !preg_match('#^https?://[^\s<>"]+$#i', $x['url'])) return false;
            return true;
    }
    return false;
}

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
            attempt($email, false);  // counts toward the limit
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
    case 'content_get': { need('content'); $rows = []; foreach (q('SELECT `key`, value FROM content')->fetchAll() as $r) $rows[$r['key']] = json_decode($r['value'], true); out(['content' => $rows]); }
    case 'content_save': {
        $u = need('content'); $fields = schema_fields();
        $items = $in['items'] ?? [];
        if (!is_array($items) || count($items) > 300) fail('Nothing to save.');
        $stmt = db()->prepare('INSERT INTO content (`key`, value, updated_at, updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)');
        db()->beginTransaction();
        foreach ($items as $it) {
            $key = (string)($it['key'] ?? '');
            if (!isset($fields[$key])) { db()->rollBack(); fail("Unknown field: $key"); }
            if (!valid_value($fields[$key], $it['value'] ?? null)) { db()->rollBack(); fail("The value for \"$key\" is not valid or too long."); }
            if ($fields[$key] === 'image' && $it['value']['url'] !== '' && !preg_match('#^(https?://|/)#', $it['value']['url'])) { db()->rollBack(); fail('Invalid photo address.'); }
            $stmt->execute([$key, json_encode($it['value'], JSON_UNESCAPED_UNICODE), now(), $u['email']]);
        }
        db()->commit();
        out(['ok' => true]);
    }
    case 'content_reset': { need('content'); $key = (string)($in['key'] ?? ''); if (!isset(schema_fields()[$key])) fail('Unknown field.'); q('DELETE FROM content WHERE `key` = ?', [$key]); out(['ok' => true]); }

    case 'upload': {
        need('content');
        $f = $_FILES['file'] ?? null;
        if (!$f || $f['error'] !== UPLOAD_ERR_OK) fail($f && in_array($f['error'], [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 'That photo is too large for the hosting upload limit.' : 'Upload failed.');
        if ($f['size'] > 10 * 1024 * 1024) fail('Photos must be under 10 MB.');
        $types = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
        if (!isset($types[$mime]) || @getimagesize($f['tmp_name']) === false) fail('Upload a JPG, PNG, WebP or GIF photo.');
        $dir = ROOT_DIR . '/uploads/' . gmdate('Y/m');
        if (!is_dir($dir) && !mkdir($dir, 0755, true)) fail('The uploads folder is not writable.');
        $name = bin2hex(random_bytes(10)) . '.' . $types[$mime];
        if (!move_uploaded_file($f['tmp_name'], "$dir/$name")) fail('Could not save the photo.');
        @chmod("$dir/$name", 0644);
        out(['url' => u('uploads/' . gmdate('Y/m') . '/' . $name)]);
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
        $rows = $st === 'all' ? q('SELECT id, created_at, name, organization, email, org_type, interest, message, status, notes FROM inquiries ORDER BY created_at DESC LIMIT 1000')->fetchAll()
            : q('SELECT id, created_at, name, organization, email, org_type, interest, message, status, notes FROM inquiries WHERE status = ? ORDER BY created_at DESC LIMIT 1000', [$st])->fetchAll();
        out(['inquiries' => $rows, 'new_count' => (int)q("SELECT COUNT(*) FROM inquiries WHERE status = 'new'")->fetchColumn()]);
    }
    case 'inq_update': {
        need('enquiries'); $id = (int)($in['id'] ?? 0);
        if (isset($in['status'])) { if (!in_array($in['status'], ['new', 'read', 'archived'], true)) fail('Invalid status.'); q('UPDATE inquiries SET status = ? WHERE id = ?', [$in['status'], $id]); }
        if (array_key_exists('notes', $in)) q('UPDATE inquiries SET notes = ? WHERE id = ?', [mb_substr((string)$in['notes'], 0, 5000) ?: null, $id]);
        out(['ok' => true]);
    }
    case 'inq_delete': { need('enquiries'); q('DELETE FROM inquiries WHERE id = ?', [(int)($in['id'] ?? 0)]); out(['ok' => true]); }

    /* ------------------------------------------------------------ settings */
    case 'settings_get': { need('settings'); out(['articles_enabled' => setting('articles_enabled', false) === true, 'notify_emails' => (string)setting('notify_emails', '')]); }
    case 'settings_save': {
        $u = need('settings');
        $up = db()->prepare('INSERT INTO content (`key`, value, updated_at, updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)');
        if (array_key_exists('articles_enabled', $in)) $up->execute(['settings.articles_enabled', json_encode((bool)$in['articles_enabled']), now(), $u['email']]);
        if (array_key_exists('notify_emails', $in)) {
            $list = array_filter(array_map('trim', explode(',', (string)$in['notify_emails'])));
            foreach ($list as $e) if (!filter_var($e, FILTER_VALIDATE_EMAIL)) fail("\"$e\" is not a valid email.");
            $up->execute(['settings.notify_emails', json_encode(implode(', ', $list)), now(), $u['email']]);
        }
        out(['ok' => true]);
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

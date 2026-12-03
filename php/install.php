<?php
/**
 * One-time installer. Creates the database tables, the settings file and the owner account.
 * It refuses to run again once app/config.php exists. Delete this file after installing.
 */
declare(strict_types=1);
$configFile = __DIR__ . '/app/config.php';
$errors = [];
$done = false;

function schema_sql(): array
{
    $o = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    return [
        "CREATE TABLE IF NOT EXISTS users (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(190) NOT NULL UNIQUE,
            name VARCHAR(120) NOT NULL,
            role VARCHAR(10) NOT NULL DEFAULT 'editor',
            password_hash VARCHAR(255) NULL,
            active TINYINT(1) NOT NULL DEFAULT 1,
            totp_secret VARCHAR(64) NULL,
            totp_enabled TINYINT(1) NOT NULL DEFAULT 0,
            totp_last_step BIGINT NULL,
            recovery_codes TEXT NULL,
            created_at DATETIME NOT NULL,
            last_login_at DATETIME NULL
        ) $o",
        "CREATE TABLE IF NOT EXISTS tokens (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            user_id INT UNSIGNED NOT NULL,
            type VARCHAR(10) NOT NULL,
            token_hash CHAR(64) NOT NULL UNIQUE,
            expires_at DATETIME NOT NULL,
            used_at DATETIME NULL,
            CONSTRAINT fk_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        ) $o",
        "CREATE TABLE IF NOT EXISTS content (
            `key` VARCHAR(120) NOT NULL PRIMARY KEY,
            value MEDIUMTEXT NOT NULL,
            updated_at DATETIME NOT NULL,
            updated_by VARCHAR(190) NULL
        ) $o",
        "CREATE TABLE IF NOT EXISTS articles (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            slug VARCHAR(120) NOT NULL UNIQUE,
            title VARCHAR(200) NOT NULL,
            excerpt VARCHAR(600) NULL,
            body MEDIUMTEXT NOT NULL,
            cover_url VARCHAR(500) NULL,
            published TINYINT(1) NOT NULL DEFAULT 0,
            published_at DATETIME NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            INDEX idx_articles_pub (published, published_at)
        ) $o",
        "CREATE TABLE IF NOT EXISTS inquiries (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            created_at DATETIME NOT NULL,
            name VARCHAR(200) NOT NULL,
            organization VARCHAR(200) NULL,
            email VARCHAR(320) NOT NULL,
            org_type VARCHAR(100) NULL,
            interest VARCHAR(100) NULL,
            message TEXT NULL,
            status VARCHAR(10) NOT NULL DEFAULT 'new',
            notes TEXT NULL,
            ip VARCHAR(45) NULL,
            INDEX idx_inq_created (created_at),
            INDEX idx_inq_status (status),
            INDEX idx_inq_ip (ip, created_at)
        ) $o",
        "CREATE TABLE IF NOT EXISTS login_attempts (
            id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            ip VARCHAR(45) NOT NULL,
            email VARCHAR(190) NULL,
            success TINYINT(1) NOT NULL,
            created_at DATETIME NOT NULL,
            INDEX idx_la_ip (ip, created_at),
            INDEX idx_la_email (email, created_at)
        ) $o",
    ];
}

if (is_file($configFile)) {
    http_response_code(403);
    $locked = true;
} else {
    $locked = false;
    $guessUrl = ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https://' : 'http://') . ($_SERVER['HTTP_HOST'] ?? 'localhost') . rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/\\') . '/';
    $v = fn($k, $d = '') => trim((string)($_POST[$k] ?? $d));
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $cfg = [
            'db_host' => $v('db_host', 'localhost'), 'db_port' => (int)$v('db_port', '3306'),
            'db_name' => $v('db_name'), 'db_user' => $v('db_user'), 'db_pass' => (string)($_POST['db_pass'] ?? ''),
            'site_url' => rtrim($v('site_url', $guessUrl), '/') . '/',
            'notify_email' => $v('notify_email'),
            'app_secret' => bin2hex(random_bytes(32)),
        ];
        $name = $v('owner_name'); $email = strtolower($v('owner_email')); $pass = (string)($_POST['owner_pass'] ?? '');
        if (!$cfg['db_name'] || !$cfg['db_user']) $errors[] = 'Enter the database name and database user.';
        if (!filter_var($cfg['site_url'], FILTER_VALIDATE_URL)) $errors[] = 'Enter the full website address, e.g. https://www.fluxiovate.com/';
        if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) $errors[] = 'Enter the owner name and a valid owner email.';
        if (strlen($pass) < 10) $errors[] = 'The owner password must be at least 10 characters.';
        if ($pass !== (string)($_POST['owner_pass2'] ?? '')) $errors[] = 'The two passwords do not match.';
        if ($cfg['notify_email'] !== '' && !filter_var($cfg['notify_email'], FILTER_VALIDATE_EMAIL)) $errors[] = 'Enter a valid email for enquiry notifications, or leave it empty.';
        if (!is_writable(__DIR__ . '/app')) $errors[] = 'The app folder is not writable. Set its permissions to 755 (or 775) and try again.';
        if (!$errors) {
            try {
                $pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $cfg['db_host'], $cfg['db_port'], $cfg['db_name']),
                    $cfg['db_user'], $cfg['db_pass'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
                foreach (schema_sql() as $sql) $pdo->exec($sql);
                $exists = $pdo->query("SELECT COUNT(*) FROM users WHERE role = 'owner'")->fetchColumn();
                if (!$exists) {
                    $pdo->prepare('INSERT INTO users (email, name, role, password_hash, active, created_at) VALUES (?,?,?,?,1,?)')
                        ->execute([$email, $name, 'owner', password_hash($pass, PASSWORD_DEFAULT), gmdate('Y-m-d H:i:s')]);
                }
                $pdo->prepare('INSERT IGNORE INTO content (`key`, value, updated_at) VALUES (?,?,?)')->execute(['settings.articles_enabled', 'false', gmdate('Y-m-d H:i:s')]);
                if ($cfg['notify_email']) $pdo->prepare('INSERT IGNORE INTO content (`key`, value, updated_at) VALUES (?,?,?)')->execute(['settings.notify_emails', json_encode($cfg['notify_email']), gmdate('Y-m-d H:i:s')]);
                $php = "<?php\n// Created by install.php on " . gmdate('Y-m-d H:i') . " UTC. Keep this file private.\nreturn " . var_export($cfg, true) . ";\n";
                if (file_put_contents($configFile, $php, LOCK_EX) === false) throw new RuntimeException('Could not write app/config.php.');
                @chmod($configFile, 0640);
                $done = true;
            } catch (Throwable $e) {
                $errors[] = 'Setup failed: ' . $e->getMessage();
            }
        }
    }
}
$h = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
?><!DOCTYPE html>
<html lang="en-CA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Install | Fluxiovate website</title><link rel="stylesheet" href="admin/admin.css">
<style>.login-card{width:min(560px,100%)} .grid2{display:grid;grid-template-columns:1fr 1fr;gap:0 14px} fieldset{border:0;padding:0;margin:18px 0 0} legend{font:700 15px var(--head);padding:0;margin-bottom:2px} .errs{background:#FEF3F2;border-left:4px solid var(--danger);padding:10px 14px;border-radius:6px;margin-top:14px} .errs p{margin:4px 0;color:var(--danger)}</style></head>
<body><section class="login"><div class="login-card">
<img src="assets/fluxiovate-logo.png" alt="Fluxiovate" width="180">
<?php if ($locked): ?>
  <h1>Already installed</h1><p>This website is already set up. For security, delete <strong>install.php</strong> from the hosting.</p><p><a class="btn" href="admin/">Go to admin</a></p>
<?php elseif ($done): ?>
  <h1>Installation complete</h1>
  <p>The website and admin panel are ready.</p>
  <p><strong>Important:</strong> delete <code>install.php</code> from the hosting now.</p>
  <p><a class="btn" href="admin/">Sign in to the admin panel</a> &nbsp; <a href="./">View website</a></p>
<?php else: ?>
  <h1>Set up the website</h1>
  <p class="hint">You need the MySQL database details from your hosting control panel (cPanel → MySQL Databases).</p>
  <?php if ($errors): ?><div class="errs"><?php foreach ($errors as $e) echo '<p>' . $h($e) . '</p>'; ?></div><?php endif; ?>
  <form method="post" autocomplete="off">
    <fieldset><legend>Database</legend>
      <div class="grid2"><div><label for="db_host">Host</label><input id="db_host" name="db_host" value="<?= $h($_POST['db_host'] ?? 'localhost') ?>"></div>
      <div><label for="db_port">Port</label><input id="db_port" name="db_port" value="<?= $h($_POST['db_port'] ?? '3306') ?>"></div></div>
      <label for="db_name">Database name</label><input id="db_name" name="db_name" value="<?= $h($_POST['db_name'] ?? '') ?>" required>
      <div class="grid2"><div><label for="db_user">Database user</label><input id="db_user" name="db_user" value="<?= $h($_POST['db_user'] ?? '') ?>" required></div>
      <div><label for="db_pass">Database password</label><input id="db_pass" name="db_pass" type="password"></div></div>
    </fieldset>
    <fieldset><legend>Website</legend>
      <label for="site_url">Website address</label><input id="site_url" name="site_url" value="<?= $h($_POST['site_url'] ?? $guessUrl) ?>" required>
      <label for="notify_email">Send new enquiries to <small>(email, optional)</small></label><input id="notify_email" name="notify_email" type="email" value="<?= $h($_POST['notify_email'] ?? '') ?>">
    </fieldset>
    <fieldset><legend>Owner account</legend>
      <label for="owner_name">Full name</label><input id="owner_name" name="owner_name" value="<?= $h($_POST['owner_name'] ?? '') ?>" required>
      <label for="owner_email">Email</label><input id="owner_email" name="owner_email" type="email" value="<?= $h($_POST['owner_email'] ?? '') ?>" required>
      <div class="grid2"><div><label for="owner_pass">Password <small>(10+ characters)</small></label><input id="owner_pass" name="owner_pass" type="password" minlength="10" autocomplete="new-password" required></div>
      <div><label for="owner_pass2">Confirm password</label><input id="owner_pass2" name="owner_pass2" type="password" minlength="10" autocomplete="new-password" required></div></div>
    </fieldset>
    <button class="btn" type="submit">Install</button>
  </form>
<?php endif; ?>
</div></section></body></html>

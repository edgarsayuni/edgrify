<?php
/**
 * Database upgrades. Runs once per version, the first time the database is used after new files are uploaded.
 * Version 2: visitor statistics, media library, projects, page drafts, enquiry phone numbers, sign-in activity,
 * and the starter photos.
 */
declare(strict_types=1);

const SCHEMA_VERSION = 2;

function ensure_schema(PDO $pdo): void
{
    $marker = APP_DIR . '/schema-version.txt';
    if (is_file($marker) && (int)file_get_contents($marker) >= SCHEMA_VERSION) return;
    try {
        $row = $pdo->query("SELECT value FROM content WHERE `key` = 'settings.schema_version'")->fetchColumn();
        $have = $row === false ? 1 : (int)json_decode((string)$row, true);
    } catch (Throwable $e) { return; }  // not installed yet
    if ($have < 2) migrate_v2($pdo);
    $pdo->prepare("INSERT INTO content (`key`, value, updated_at) VALUES ('settings.schema_version', ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)")
        ->execute([json_encode(SCHEMA_VERSION), gmdate('Y-m-d H:i:s')]);
    @file_put_contents($marker, (string)SCHEMA_VERSION, LOCK_EX);
}

function column_exists(PDO $pdo, string $table, string $col): bool
{
    $s = $pdo->prepare('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $s->execute([$table, $col]);
    return (int)$s->fetchColumn() > 0;
}

function migrate_v2(PDO $pdo): void
{
    $o = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    $pdo->exec("CREATE TABLE IF NOT EXISTS visits (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        created_at DATETIME NOT NULL,
        day DATE NOT NULL,
        path VARCHAR(190) NOT NULL,
        page VARCHAR(60) NOT NULL,
        visitor CHAR(16) NOT NULL,
        source VARCHAR(12) NOT NULL,
        referrer VARCHAR(120) NULL,
        device VARCHAR(8) NOT NULL,
        country CHAR(2) NULL,
        INDEX idx_visits_day (day),
        INDEX idx_visits_day_visitor (day, visitor)
    ) $o");
    $pdo->exec("CREATE TABLE IF NOT EXISTS media (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        url VARCHAR(500) NOT NULL,
        file VARCHAR(300) NOT NULL,
        name VARCHAR(200) NOT NULL,
        alt VARCHAR(300) NOT NULL DEFAULT '',
        width INT NULL, height INT NULL, bytes INT NULL,
        source VARCHAR(300) NULL,
        created_at DATETIME NOT NULL,
        created_by VARCHAR(190) NULL,
        UNIQUE KEY uq_media_file (file)
    ) $o");
    $pdo->exec("CREATE TABLE IF NOT EXISTS projects (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(120) NOT NULL UNIQUE,
        title VARCHAR(200) NOT NULL,
        sector VARCHAR(40) NULL,
        location VARCHAR(160) NULL,
        client VARCHAR(160) NULL,
        status VARCHAR(40) NULL,
        year VARCHAR(20) NULL,
        value VARCHAR(80) NULL,
        summary VARCHAR(600) NULL,
        body MEDIUMTEXT NULL,
        cover_url VARCHAR(500) NULL,
        gallery TEXT NULL,
        published TINYINT(1) NOT NULL DEFAULT 0,
        sort INT NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL,
        updated_at DATETIME NOT NULL,
        INDEX idx_projects_pub (published, sort)
    ) $o");
    $pdo->exec("CREATE TABLE IF NOT EXISTS content_drafts (
        `key` VARCHAR(120) NOT NULL PRIMARY KEY,
        value MEDIUMTEXT NOT NULL,
        updated_at DATETIME NOT NULL,
        updated_by VARCHAR(190) NULL
    ) $o");
    if (!column_exists($pdo, 'inquiries', 'phone')) $pdo->exec('ALTER TABLE inquiries ADD COLUMN phone VARCHAR(50) NULL AFTER email');
    if (!column_exists($pdo, 'login_attempts', 'user_agent')) $pdo->exec('ALTER TABLE login_attempts ADD COLUMN user_agent VARCHAR(255) NULL, ADD COLUMN kind VARCHAR(10) NOT NULL DEFAULT \'login\'');

    // Put photos that were uploaded before the media library existed into the library.
    $base = ROOT_DIR . '/uploads';
    if (is_dir($base)) {
        $ins = $pdo->prepare('INSERT IGNORE INTO media (url, file, name, alt, width, height, bytes, created_at) VALUES (?,?,?,?,?,?,?,?)');
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($base, FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            if (!$f->isFile() || !preg_match('/\.(jpe?g|png|webp|gif)$/i', $f->getFilename())) continue;
            $rel = 'uploads/' . ltrim(str_replace('\\', '/', substr($f->getPathname(), strlen($base))), '/');
            $dim = @getimagesize($f->getPathname()) ?: [null, null];
            $ins->execute([u($rel), $rel, $f->getFilename(), '', $dim[0], $dim[1], $f->getSize(), gmdate('Y-m-d H:i:s', $f->getMTime())]);
        }
    }
    fetch_stock_photos($pdo);
}

/** Downloads the free starter photos (Unsplash licence) into uploads/stock so the site doesn't depend on Unsplash. */
function fetch_stock_photos(PDO $pdo): void
{
    $list = json_decode((string)@file_get_contents(APP_DIR . '/stock.json'), true) ?: [];
    $dir = ROOT_DIR . '/uploads/stock';
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return;
    $ins = $pdo->prepare('INSERT IGNORE INTO media (url, file, name, alt, width, height, bytes, source, created_at) VALUES (?,?,?,?,?,?,?,?,?)');
    $deadline = time() + 25;
    foreach ($list as $name => $p) {
        if (time() > $deadline) break;
        $file = "$dir/$name.jpg";
        if (!is_file($file)) {
            $bytes = http_get($p['remote']);
            if ($bytes === null || strlen($bytes) < 5000 || @getimagesizefromstring($bytes) === false) continue;
            if (@file_put_contents($file, $bytes) === false) continue;
            @chmod($file, 0644);
        }
        $dim = @getimagesize($file) ?: [null, null];
        $ins->execute([u("uploads/stock/$name.jpg"), "uploads/stock/$name.jpg", $p['name'] ?? "$name.jpg", $p['alt'] ?? '', $dim[0], $dim[1], filesize($file), $p['credit'] ?? 'Unsplash', gmdate('Y-m-d H:i:s')]);
    }
}

function http_get(string $url, int $max = 12_000_000): ?string
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3, CURLOPT_TIMEOUT => 15,
            CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_USERAGENT => 'FluxiovateWebsite/1.0']);
        $data = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return ($data !== false && $code === 200 && strlen((string)$data) <= $max) ? (string)$data : null;
    }
    $ctx = stream_context_create(['http' => ['timeout' => 15, 'user_agent' => 'FluxiovateWebsite/1.0']]);
    $data = @file_get_contents($url, false, $ctx, 0, $max + 1);
    return ($data !== false && strlen($data) <= $max) ? $data : null;
}

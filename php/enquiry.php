<?php
/** Receives the contact form. Saves the enquiry and emails the notification address(es). */
declare(strict_types=1);
require __DIR__ . '/app/bootstrap.php';

$wantsJson = str_contains($_SERVER['HTTP_ACCEPT'] ?? '', 'application/json');
function done(bool $ok, string $msg, bool $json): never
{
    if ($json) {
        header('Content-Type: application/json');
        http_response_code($ok ? 200 : 400);
        echo json_encode(['ok' => $ok, 'message' => $msg]);
    } else {
        header('Location: ' . u('contact') . ($ok ? '?sent=1#enquiry' : '?error=1#enquiry'), true, 303);
    }
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') { header('Location: ' . u('contact')); exit; }

$in = $_POST;
$f = fn(string $k, int $max) => mb_substr(trim((string)($in[$k] ?? '')), 0, $max);

// Bot traps: hidden field must stay empty; form must not be submitted instantly or from a stale page.
if ($f('website', 200) !== '') done(true, 'ok', $wantsJson);
$ts = explode('.', (string)($in['ts'] ?? ''));
if (count($ts) !== 2 || !hash_equals(hash_hmac('sha256', $ts[0], secret()), $ts[1])) done(false, 'Please reload the page and try again.', $wantsJson);
$age = time() - (int)$ts[0];
if ($age < 3 || $age > 86400) done(false, 'Please reload the page and try again.', $wantsJson);

$name = $f('name', 200);
$email = $f('email', 320);
if ($name === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) done(false, 'Please enter your name and a valid email address.', $wantsJson);

$pdo = db();
$recent = $pdo->prepare('SELECT COUNT(*) FROM inquiries WHERE ip = ? AND created_at > ?');
$recent->execute([client_ip(), gmdate('Y-m-d H:i:s', time() - 3600)]);
if ((int)$recent->fetchColumn() >= 5) done(false, 'Too many enquiries from your connection. Please email us instead.', $wantsJson);

$row = [
    'name' => $name, 'organization' => $f('organization', 200) ?: null, 'email' => $email,
    'phone' => preg_replace('/[^0-9+()\-. x]/i', '', $f('phone', 50)) ?: null,
    'org_type' => $f('org_type', 100) ?: null, 'interest' => $f('interest', 100) ?: null,
    'message' => $f('message', 5000) ?: null,
];
$pdo->prepare('INSERT INTO inquiries (created_at, name, organization, email, phone, org_type, interest, message, status, ip) VALUES (?,?,?,?,?,?,?,?,?,?)')
    ->execute([now(), $row['name'], $row['organization'], $row['email'], $row['phone'], $row['org_type'], $row['interest'], $row['message'], 'new', client_ip()]);

// Email notification (uses the hosting's built-in mail).
$to = array_filter(array_map('trim', explode(',', (string)setting('notify_emails', $CONFIG['notify_email'] ?? ''))), fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL));
if ($to) {
    $body = "New enquiry from the Fluxiovate website\n\n"
        . "Name: {$row['name']}\nEmail: {$row['email']}\nPhone: " . ($row['phone'] ?? '-') . "\nOrganization: " . ($row['organization'] ?? '-')
        . "\nOrganization type: " . ($row['org_type'] ?? '-') . "\nArea of interest: " . ($row['interest'] ?? '-')
        . "\n\nProject details:\n" . ($row['message'] ?? '-') . "\n\nView all enquiries: " . site_url('admin/') . "\n";
    foreach ($to as $addr) send_mail($addr, 'New website enquiry: ' . $row['name'], $body, $row['email']);
}
done(true, 'ok', $wantsJson);

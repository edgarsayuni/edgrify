<?php
/** Serves pages whose web address was changed in SEO settings. */
declare(strict_types=1);
require_once __DIR__ . '/app/bootstrap.php';
$s = (string)($_GET['s'] ?? '');
foreach (PAGE_IDS as $id => $standard) {
    if ($id !== 'home' && $s !== '' && slug($id) === $s && $s !== $standard) {
        require __DIR__ . '/' . $id . '.php';
        exit;
    }
}
http_response_code(404);
require __DIR__ . '/404.php';

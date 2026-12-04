<?php
declare(strict_types=1);
require __DIR__ . '/app/bootstrap.php';
header('Content-Type: text/plain; charset=utf-8');
if (search_hidden()) { echo "User-agent: *\nDisallow: /\n"; exit; }
echo "User-agent: *\nDisallow: /admin/\nDisallow: /app/\nDisallow: /install.php\n\nSitemap: " . site_url('sitemap.xml') . "\n";

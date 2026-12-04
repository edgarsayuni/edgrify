<?php
declare(strict_types=1);
require __DIR__ . '/app/bootstrap.php';
header('Content-Type: application/xml; charset=utf-8');
$pages = ['home', 'about', 'services', 'water', 'energy', 'data-centres', 'logistics', 'contact'];
if (projects_on()) $pages[] = 'projects';
if (articles_on()) $pages[] = 'articles';
echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
if (!search_hidden()) {
    foreach ($pages as $p) echo '  <url><loc>' . h(site_url(slug($p))) . "</loc></url>\n";
    if (projects_on()) {
        foreach (db()->query('SELECT slug, updated_at FROM projects WHERE published = 1 ORDER BY sort') as $a) {
            echo '  <url><loc>' . h(site_url('projects/' . $a['slug'])) . '</loc><lastmod>' . substr($a['updated_at'], 0, 10) . "</lastmod></url>\n";
        }
    }
    if (articles_on()) {
        foreach (db()->query('SELECT slug, updated_at FROM articles WHERE published = 1 ORDER BY published_at DESC') as $a) {
            echo '  <url><loc>' . h(site_url('articles/' . $a['slug'])) . '</loc><lastmod>' . substr($a['updated_at'], 0, 10) . "</lastmod></url>\n";
        }
    }
}
echo "</urlset>\n";

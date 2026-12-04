<?php
/** Public-site helpers: drafts preview, page addresses, SEO, visibility, visitor statistics and maintenance mode. */
declare(strict_types=1);

/* ------------------------------------------------------------------ admin session (for preview / maintenance) */
function admin_cookie(): bool { return isset($_COOKIE['flx_admin']); }
function admin_user(): ?array
{
    static $u = false;
    if ($u !== false) return $u;
    $u = null;
    if (!admin_cookie()) return null;
    start_session();
    if (!empty($_SESSION['uid'])) {
        $s = db()->prepare('SELECT id, email, name, role FROM users WHERE id = ? AND active = 1');
        $s->execute([$_SESSION['uid']]);
        $u = $s->fetch() ?: null;
    }
    return $u;
}

/** While a signed-in admin previews (?preview=1), unpublished drafts are shown in place of live content. */
function preview_drafts(): ?array
{
    static $d = false;
    if ($d !== false) return $d;
    $d = null;
    if (!isset($_GET['preview']) || !admin_user()) return null;
    $d = [];
    foreach (db()->query('SELECT `key`, value FROM content_drafts') as $r) $d[$r['key']] = json_decode($r['value'], true);
    return $d;
}
function is_preview(): bool { return preview_drafts() !== null; }

/* ------------------------------------------------------------------ pages, addresses and sections */
const PAGE_IDS = ['home' => '', 'about' => 'about', 'services' => 'services', 'water' => 'water', 'energy' => 'energy',
    'data-centres' => 'data-centres', 'logistics' => 'logistics', 'contact' => 'contact', 'articles' => 'articles', 'projects' => 'projects'];

/** Web address of a page: the custom address set in SEO settings, or its standard one. */
function slug(string $page): string
{
    if (!isset(PAGE_IDS[$page])) return $page;
    if ($page === 'home') return '';
    $custom = trim((string)c("seo.$page.slug"));
    return preg_match('/^[a-z0-9]+(-[a-z0-9]+)*$/', $custom) ? $custom : PAGE_IDS[$page];
}
function page_url(string $page): string { return u(slug($page)); }
function section_on(string $key): bool { return c("show.$key") !== false; }

/** Turns a button/link value from the admin panel into a safe address. "contact#enquiry" means the Contact page. */
function link_href(string $v): string
{
    $v = trim($v);
    if ($v === '') return '#';
    if (preg_match('#^(https?://|mailto:|tel:)#i', $v)) return $v;
    if ($v[0] === '#' || $v[0] === '/') return $v;
    [$page, $frag] = array_pad(explode('#', $v, 2), 2, null);
    $page = trim((string)$page, '/');
    if (isset(PAGE_IDS[$page])) return page_url($page) . ($frag !== null ? '#' . $frag : '');
    return preg_match('#^[a-z0-9/_-]+$#i', $page) ? u($page) . ($frag !== null ? '#' . $frag : '') : '#';
}
function r_button(string $key, string $cls = 'btn'): string
{
    $b = c($key);
    if (!is_array($b) || trim((string)($b['label'] ?? '')) === '') return '';
    return '<a class="' . h($cls) . '" href="' . h(link_href((string)($b['url'] ?? ''))) . '">' . h((string)$b['label']) . '</a>';
}

/* ------------------------------------------------------------------ photos */
function stock_list(): array
{
    static $s = null;
    if ($s === null) $s = json_decode((string)@file_get_contents(APP_DIR . '/stock.json'), true) ?: [];
    return $s;
}
/** Photo address: uploaded photo, a starter photo ("stock:name") or empty. */
function img_url(string $url): string
{
    $url = trim($url);
    if (str_starts_with($url, 'stock:')) {
        $n = substr($url, 6);
        if (is_file(ROOT_DIR . "/uploads/stock/$n.jpg")) return u("uploads/stock/$n.jpg");
        return (string)(stock_list()[$n]['remote'] ?? '');
    }
    return preg_match('#^(https?://|/)#i', $url) ? $url : '';
}

/* ------------------------------------------------------------------ SEO */
function seo_title(string $page, string $auto): string { $v = trim((string)c("seo.$page.title")); return $v !== '' ? $v : $auto; }
function seo_desc(string $page, string $auto): string { $v = trim((string)c("seo.$page.desc")); return $v !== '' ? $v : $auto; }
function seo_image(string $page): string
{
    foreach (["seo.$page.image", 'seo.share_image'] as $k) {
        $v = c($k);
        $url = is_array($v) ? img_url((string)($v['url'] ?? '')) : '';
        if ($url !== '') return str_starts_with($url, 'http') ? $url : site_url(ltrim(substr($url, strlen(base_path()) - 1), '/'));
    }
    return site_url('assets/og-image.png');
}
function favicon_url(): string { $v = c('seo.favicon'); $url = is_array($v) ? img_url((string)($v['url'] ?? '')) : ''; return $url !== '' ? $url : u('assets/favicon.png'); }
function logo_url(): string { $v = c('biz.logo'); $url = is_array($v) ? img_url((string)($v['url'] ?? '')) : ''; return $url !== '' ? $url : u('assets/fluxiovate-logo.png'); }
function search_hidden(): bool { return setting('noindex', false) === true; }

/* ------------------------------------------------------------------ before every public page */
function page_start(string $page): void
{
    if (setting('maintenance', false) === true && !admin_user()) {
        http_response_code(503);
        header('Retry-After: 3600');
        $title = h((string)c('biz.name') ?: 'Fluxiovate');
        $msg = h((string)c('settings.maintenance_message') ?: 'Our website is being updated. Please check back soon.');
        $email = h((string)c('global.email'));
        echo "<!DOCTYPE html><html lang=\"en-CA\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><title>$title</title>"
            . '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.6 "Open Sans",Arial,sans-serif;color:#111827;background:#F4F5F7;padding:24px}main{max-width:520px;text-align:center}img{width:200px;height:auto}h1{font:800 30px Montserrat,Arial,sans-serif;margin:28px 0 10px}a{color:#111827}</style></head>'
            . '<body><main><img src="' . h(logo_url()) . "\" alt=\"$title\"><h1>Back soon</h1><p>$msg</p>" . ($email ? "<p><a href=\"mailto:$email\">$email</a></p>" : '') . '</main></body></html>';
        exit;
    }
    track_visit($page);
}

/** Counts a page view without cookies. Visitors are told apart by a daily, one-way code; no IP address is stored. */
function track_visit(string $page): void
{
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET' || admin_cookie() || isset($_GET['preview'])) return;
    $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
    if ($ua === '' || preg_match('/bot|crawl|spider|slurp|preview|monitor|curl|wget|python|headless|lighthouse|facebookexternalhit|scan|fetch|http-client|java\//i', $ua)) return;
    try {
        $host = strtolower((string)parse_url(site_url(), PHP_URL_HOST));
        $ref = (string)($_SERVER['HTTP_REFERER'] ?? '');
        $refHost = strtolower(preg_replace('/^www\./', '', (string)parse_url($ref, PHP_URL_HOST)));
        $own = preg_replace('/^www\./', '', $host);
        $source = 'direct';
        if (!empty($_GET['utm_source']) || !empty($_GET['gclid']) || !empty($_GET['fbclid'])) $source = 'campaign';
        elseif ($refHost !== '' && $refHost !== $own && !str_ends_with($refHost, 'hostingersite.com')) {
            if (preg_match('/(^|\.)(google|bing|duckduckgo|yahoo|baidu|yandex|ecosia|brave|startpage)\./', $refHost)) $source = 'search';
            elseif (preg_match('/(facebook|instagram|linkedin|lnkd\.in|t\.co$|twitter|x\.com|youtube|tiktok|whatsapp|wa\.me|threads|reddit)/', $refHost)) $source = 'social';
            else $source = 'referral';
        } elseif ($refHost === $own) $source = 'internal';
        $device = preg_match('/ipad|tablet/i', $ua) ? 'tablet' : (preg_match('/mobile|android|iphone/i', $ua) ? 'mobile' : 'desktop');
        $country = strtoupper((string)($_SERVER['HTTP_CF_IPCOUNTRY'] ?? ''));
        if (!preg_match('/^[A-Z]{2}$/', $country) && preg_match('/^[a-z]{2,3}[-_]([A-Za-z]{2})\b/', (string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? ''), $m)) $country = strtoupper($m[1]);
        if (!preg_match('/^[A-Z]{2}$/', $country)) $country = null;
        $day = gmdate('Y-m-d');
        $visitor = substr(hash('sha256', $day . '|' . client_ip() . '|' . $ua . '|' . secret()), 0, 16);
        $path = mb_substr((string)parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH), 0, 190);
        db()->prepare('INSERT INTO visits (created_at, day, path, page, visitor, source, referrer, device, country) VALUES (?,?,?,?,?,?,?,?,?)')
            ->execute([now(), $day, $path, mb_substr($page, 0, 60), $visitor, $source, $refHost !== '' && $refHost !== $own ? mb_substr($refHost, 0, 120) : null, $device, $country]);
        if (random_int(1, 500) === 1) db()->exec("DELETE FROM visits WHERE day < DATE_SUB(UTC_DATE(), INTERVAL 800 DAY)");
    } catch (Throwable $e) { error_log('visit not counted: ' . $e->getMessage()); }
}

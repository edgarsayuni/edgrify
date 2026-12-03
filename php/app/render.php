<?php
/** Renderers for editable blocks. Markup mirrors assets/site.css. */
declare(strict_types=1);

function r_list(string $key): string
{
    $out = '';
    foreach ((array)c($key) as $x) $out .= '<li>' . h((string)$x) . '</li>';
    return $out;
}
function r_pairs(string $key, string $tag = 'h4'): string
{
    $tag = in_array($tag, ['h3', 'h4'], true) ? $tag : 'h4';
    $out = '';
    foreach ((array)c($key) as $p) $out .= "<div><$tag>" . h($p['title'] ?? '') . "</$tag><p>" . h($p['text'] ?? '') . '</p></div>';
    return $out;
}
function r_steps(string $key): string
{
    $out = '';
    foreach ((array)c($key) as $p) $out .= '<li><h4>' . h($p['title'] ?? '') . '</h4><p>' . h($p['text'] ?? '') . '</p></li>';
    return $out;
}
function r_services(string $key): string
{
    $out = '';
    foreach (array_values((array)c($key)) as $i => $s) {
        $cols = '';
        foreach ((array)($s['groups'] ?? []) as $g) {
            $items = '';
            foreach ((array)($g['items'] ?? []) as $x) $items .= '<li>' . h((string)$x) . '</li>';
            $cols .= '<div><h4>' . h($g['heading'] ?? '') . '</h4><ul>' . $items . '</ul></div>';
        }
        $out .= '<details class="service"' . ($i === 0 ? ' open' : '') . '><summary><div><h3>' . h($s['name'] ?? '')
            . '</h3><div class="sub">' . h($s['summary'] ?? '') . '</div></div><span class="plus" aria-hidden="true"></span></summary><div class="body">'
            . $cols . '</div></details>';
    }
    return $out;
}
function safe_url(string $url): string
{
    $url = trim($url);
    return preg_match('#^(https?://|/)#i', $url) ? $url : '';
}
function r_image(string $key, string $cls = ''): string
{
    $v = c($key);
    $url = is_array($v) ? safe_url((string)($v['url'] ?? '')) : '';
    if ($url === '') return '';
    return '<figure class="photo ' . h($cls) . '"><img src="' . h($url) . '" alt="' . h((string)($v['alt'] ?? '')) . '" loading="lazy" decoding="async"></figure>';
}
function r_email(string $cls = ''): string
{
    $e = (string)c('global.email');
    if (!filter_var($e, FILTER_VALIDATE_EMAIL)) return h($e);
    return '<a' . ($cls ? ' class="' . h($cls) . '"' : '') . ' href="mailto:' . h($e) . '">' . h($e) . '</a>';
}
function r_social(): string
{
    static $icons = null;
    if ($icons === null) $icons = json_decode((string)file_get_contents(APP_DIR . '/social.json'), true) ?: [];
    $out = '';
    foreach ($icons as $s) {
        $url = safe_url((string)c($s['key']));
        if ($url === '') continue;
        $out .= '<a href="' . h($url) . '" target="_blank" rel="noopener" aria-label="Fluxiovate on ' . h($s['name']) . '"><svg viewBox="0 0 24 24" aria-hidden="true">' . $s['svg'] . '</svg></a>';
    }
    return $out;
}
function fmt_date(?string $d): string { return $d ? gmdate('F j, Y', strtotime($d . ' UTC')) : ''; }

/** Markdown → safe HTML for articles (Parsedown safe mode escapes raw HTML and unsafe links). */
function markdown(string $md): string
{
    require_once APP_DIR . '/Parsedown.php';
    $p = new Parsedown();
    $p->setSafeMode(true);
    $p->setBreaksEnabled(false);
    return $p->text($md);
}

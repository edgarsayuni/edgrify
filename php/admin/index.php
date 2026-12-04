<?php
declare(strict_types=1);
require dirname(__DIR__) . '/app/bootstrap.php';
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');
header('Cache-Control: no-store');
$v = '?v=' . filemtime(__DIR__ . '/admin.js');
?><!DOCTYPE html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Fluxiovate | Website admin</title>
<link rel="icon" href="../assets/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700;800&family=Open+Sans:wght@400;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="admin.css<?= $v ?>">
</head>
<body>

<!-- Sign in / two-step / reset / set password -->
<section id="login" class="login" hidden>
  <div class="login-card">
    <img src="../assets/fluxiovate-logo.png" alt="Fluxiovate" width="180">
    <form id="login-form" data-view="login">
      <h1>Website admin</h1>
      <label for="l-email">Email</label><input id="l-email" type="email" autocomplete="username" required>
      <label for="l-pass">Password</label><input id="l-pass" type="password" autocomplete="current-password" required>
      <button class="btn" type="submit">Sign in</button>
      <p class="sub-link"><button type="button" class="link" data-go="forgot">Forgot your password?</button></p>
    </form>
    <form id="tfa-form" data-view="tfa" hidden>
      <h1>Two-step sign in</h1>
      <p class="hint">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
      <label for="tfa-code">Code</label><input id="tfa-code" inputmode="numeric" autocomplete="one-time-code" required maxlength="12">
      <button class="btn" type="submit">Verify</button>
      <p class="sub-link"><button type="button" class="link" data-go="login">Back</button></p>
    </form>
    <form id="forgot-form" data-view="forgot" hidden>
      <h1>Reset your password</h1>
      <p class="hint">Enter your email. If it has an account, we'll send a link to choose a new password.</p>
      <label for="f-email">Email</label><input id="f-email" type="email" autocomplete="username" required>
      <button class="btn" type="submit">Send reset link</button>
      <p class="sub-link"><button type="button" class="link" data-go="login">Back to sign in</button></p>
    </form>
    <form id="token-form" data-view="token" hidden>
      <h1>Choose your password</h1>
      <p class="hint">Use at least 10 characters. A short sentence works well.</p>
      <label for="t-pass">New password</label><input id="t-pass" type="password" autocomplete="new-password" minlength="10" required>
      <label for="t-pass2">Confirm password</label><input id="t-pass2" type="password" autocomplete="new-password" minlength="10" required>
      <button class="btn" type="submit">Save password</button>
    </form>
    <p class="msg" id="login-msg" role="alert"></p>
  </div>
</section>

<!-- App -->
<div id="app" hidden>
  <aside class="side" id="side" aria-label="Admin menu">
    <a href="../" class="side-brand" target="_blank" rel="noopener"><img src="../assets/fluxiovate-logo.png" alt="Fluxiovate" width="150"><span>Website admin</span></a>
    <nav class="side-nav">
      <button data-tab="dashboard" data-can="dashboard"><svg viewBox="0 0 24 24"><path d="M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z"/></svg>Dashboard</button>
      <button data-tab="pages" data-can="content"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm-1 7V3.5L18.5 9zM8 13h8v2H8zm0 4h8v2H8z"/></svg>Pages</button>
      <button data-tab="projects" data-can="projects" class="sub-item"><svg viewBox="0 0 24 24"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z"/></svg>Projects</button>
      <button data-tab="articles" data-can="articles" class="sub-item"><svg viewBox="0 0 24 24"><path d="M4 4h16v2H4zm0 4h10v2H4zm0 4h16v2H4zm0 4h10v2H4z"/></svg>Articles</button>
      <button data-tab="media" data-can="media"><svg viewBox="0 0 24 24"><path d="M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 13.5l2.5 3 3.5-4.5 4.5 6H5z"/></svg>Media Library</button>
      <button data-tab="inbox" data-can="enquiries"><svg viewBox="0 0 24 24"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5z"/></svg>Enquiries <span class="badge" id="new-count" hidden></span></button>
      <button data-tab="business" data-can="content"><svg viewBox="0 0 24 24"><path d="M12 7V3H2v18h20V7zM6 19H4v-2h2zm0-4H4v-2h2zm0-4H4V9h2zm0-4H4V5h2zm4 12H8v-2h2zm0-4H8v-2h2zm0-4H8V9h2zm0-4H8V5h2zm10 12h-8v-2h2v-2h-2v-2h2v-2h-2V9h8z"/></svg>Business Information</button>
      <button data-tab="seo" data-can="content"><svg viewBox="0 0 24 24"><path d="M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 14 15.5l.3.3v.8l5 5 1.5-1.5zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z"/></svg>SEO Settings</button>
      <button data-tab="analytics" data-can="analytics"><svg viewBox="0 0 24 24"><path d="M5 9h3v11H5zm5.5-5h3v16h-3zM16 13h3v7h-3z"/></svg>Analytics</button>
      <button data-tab="site" data-can="settings"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-2.9a15.6 15.6 0 0 0-1.4-3.6A8 8 0 0 1 18.9 8zM12 4c.8 1.1 1.5 2.5 1.9 4h-3.8c.4-1.5 1.1-2.9 1.9-4zM4.3 14a8 8 0 0 1 0-4h3.4a16.5 16.5 0 0 0 0 4zm.8 2h2.9c.3 1.3.8 2.5 1.4 3.6A8 8 0 0 1 5.1 16zM8 8H5.1a8 8 0 0 1 4.3-3.6C8.8 5.5 8.3 6.7 8 8zm4 12c-.8-1.1-1.5-2.5-1.9-4h3.8c-.4 1.5-1.1 2.9-1.9 4zm2.3-6H9.7a14.7 14.7 0 0 1 0-4h4.6a14.7 14.7 0 0 1 0 4zm.3 5.6c.6-1.1 1.1-2.3 1.4-3.6h2.9a8 8 0 0 1-4.3 3.6zM16.3 14a16.5 16.5 0 0 0 0-4h3.4a8 8 0 0 1 0 4z"/></svg>Domain &amp; Website Settings</button>
      <button data-tab="account"><svg viewBox="0 0 24 24"><path d="M12 1 3 5v6c0 5.5 3.8 10.7 9 12 5.2-1.3 9-6.5 9-12V5zm0 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm0 14c-2.3-.7-4.3-2.3-5.6-4.4 1.6-1.4 3.6-2.1 5.6-2.1s4 .7 5.6 2.1c-1.3 2.1-3.3 3.7-5.6 4.4z"/></svg>Account &amp; Security</button>
    </nav>
    <div class="side-foot"><span id="who"></span><button class="link" id="sign-out">Sign out</button></div>
  </aside>
  <div class="shade" id="shade" hidden></div>

  <div class="mainwrap">
    <header class="mtop">
      <button class="menu-btn" id="menu-btn" aria-controls="side" aria-expanded="false">Menu</button>
      <span class="mtop-title" id="mtop-title"></span>
      <a class="btn ghost small" href="../" target="_blank" rel="noopener">View website</a>
    </header>
    <main>
      <section data-panel="dashboard" hidden><div class="bar"><h1>Dashboard</h1><span class="hint" id="dash-hello"></span></div><div id="dash"></div></section>

      <section data-panel="inbox" hidden>
        <div class="bar">
          <h1>Enquiries</h1>
          <input type="search" id="inq-search" class="search" placeholder="Search name, email, organization…">
          <div class="filters" role="group" aria-label="Filter enquiries">
            <button data-f="new" class="on">New</button><button data-f="read">Read</button><button data-f="responded">Responded</button><button data-f="archived">Archived</button><button data-f="all">All</button>
          </div>
          <button class="btn ghost small" id="export">Export CSV</button>
        </div>
        <div class="inbox">
          <div class="list" id="inq-list"></div>
          <div class="detail" id="inq-detail"><p class="empty">Select an enquiry to read it.</p></div>
        </div>
      </section>

      <section data-panel="pages" hidden>
        <div class="bar"><h1>Pages</h1><p class="hint">Save a draft and preview it, or publish straight to the live website.</p></div>
        <div class="pages">
          <nav class="page-list" id="page-list" aria-label="Pages"></nav>
          <div class="fields" id="fields"></div>
        </div>
      </section>

      <section data-panel="business" hidden>
        <div class="bar"><h1>Business Information</h1><p class="hint">Contact details shown in the footer and on the Contact page.</p></div>
        <div class="fields narrow-fields" id="business-fields"></div>
      </section>

      <section data-panel="seo" hidden>
        <div class="bar"><h1>SEO Settings</h1><p class="hint">How the website appears in Google and when pages are shared.</p></div>
        <div id="seo-status"></div>
        <div class="pages">
          <nav class="page-list" id="seo-list" aria-label="SEO pages"></nav>
          <div class="fields" id="seo-fields"></div>
        </div>
      </section>

      <section data-panel="media" hidden>
        <div class="bar">
          <h1>Media Library</h1>
          <input type="search" id="media-search" class="search" placeholder="Search photos…">
          <button class="btn ghost small" id="media-import">Add free photo from a link</button>
          <button class="btn small" id="media-upload">Upload photos</button>
        </div>
        <p class="hint" id="media-count"></p>
        <div class="media-wrap"><div class="media-grid" id="media-grid"></div><aside class="media-detail" id="media-detail" hidden></aside></div>
      </section>

      <section data-panel="projects" hidden>
        <div id="proj-index">
          <div class="bar"><h1>Projects</h1><button class="btn small" id="proj-new">Add a project</button></div>
          <div class="card setting" data-can="settings"><div><h3>Projects page</h3><p>Show the Projects page and menu link on the website. Keep it off until a few projects are ready.</p></div>
            <label class="switch"><input type="checkbox" id="s-projects2"><span></span><b class="s-projects-label">Off</b></label></div>
          <div id="proj-list"></div>
        </div>
        <div id="proj-editor" hidden>
          <div class="bar"><button class="link" id="proj-back">← All projects</button><span class="status-pill" id="proj-status"></span></div>
          <div class="editor">
            <div class="main-col">
              <label for="p-title">Project name</label><input id="p-title" maxlength="200">
              <label for="p-slug">Web address</label><div class="slug"><span>…/projects/</span><input id="p-slug" maxlength="120"></div>
              <div class="grid2">
                <div><label for="p-sector">Sector</label><select id="p-sector"><option value="">None</option></select></div>
                <div><label for="p-status">Status</label><input id="p-status" maxlength="40" list="p-status-list" placeholder="e.g. Completed, Ongoing"><datalist id="p-status-list"><option>Completed</option><option>Ongoing</option><option>In preparation</option><option>Financial close</option></datalist></div>
                <div><label for="p-client">Client <small>(optional)</small></label><input id="p-client" maxlength="160"></div>
                <div><label for="p-location">Location</label><input id="p-location" maxlength="160" placeholder="e.g. Nairobi, Kenya"></div>
                <div><label for="p-year">Year</label><input id="p-year" maxlength="20" placeholder="e.g. 2025"></div>
                <div><label for="p-value">Project value <small>(optional)</small></label><input id="p-value" maxlength="80" placeholder="e.g. US$120 million"></div>
              </div>
              <label for="p-summary">Summary <small>(shown on the Projects page)</small></label><textarea id="p-summary" rows="3" maxlength="600"></textarea>
              <label for="p-body">Description <small>(headings, lists and links work like Articles: ## Heading, - item, **bold**)</small></label><textarea id="p-body" rows="14"></textarea>
              <h3 class="sub-h">Photo gallery</h3><p class="help">Add photos of the project. Visitors can open each one full size.</p><div id="p-gallery" class="gallery-edit"></div>
            </div>
            <aside class="side-col">
              <div class="card"><h3>Cover photo</h3><div class="img-slot" id="p-cover"></div></div>
              <div class="card actions">
                <button class="btn" id="p-publish">Publish</button>
                <button class="btn ghost" id="p-save">Save draft</button>
                <button class="btn ghost" id="p-unpublish" hidden>Unpublish</button>
                <a class="btn ghost" id="p-view" target="_blank" rel="noopener" hidden>View on website</a>
                <button class="link danger" id="p-delete">Delete project</button>
              </div>
            </aside>
          </div>
        </div>
      </section>

      <section data-panel="articles" hidden>
        <div id="art-index">
          <div class="bar"><h1>Articles</h1><button class="btn small" id="art-new">Write an article</button></div>
          <div class="card setting" data-can="settings"><div><h3>Articles section</h3><p>Show the Articles page and menu link on the website. Turn it off if there are no articles to show.</p></div>
            <label class="switch"><input type="checkbox" id="s-articles2"><span></span><b class="s-articles-label">Off</b></label></div>
          <div id="art-list"></div>
        </div>
        <div id="art-editor" hidden>
          <div class="bar"><button class="link" id="art-back">← All articles</button><span class="status-pill" id="art-status"></span></div>
          <div class="editor">
            <div class="main-col">
              <label for="a-title">Title</label><input id="a-title" maxlength="200">
              <label for="a-slug">Web address</label><div class="slug"><span>…/articles/</span><input id="a-slug" maxlength="120"></div>
              <label for="a-excerpt">Summary <small>(shown on the Articles page)</small></label><textarea id="a-excerpt" rows="3" maxlength="600"></textarea>
              <div class="md-head"><label for="a-body">Article</label>
                <div class="md-tools" role="toolbar" aria-label="Formatting">
                  <button data-md="h2" title="Heading">H2</button><button data-md="h3" title="Subheading">H3</button>
                  <button data-md="b" title="Bold"><b>B</b></button><button data-md="i" title="Italic"><i>I</i></button>
                  <button data-md="link" title="Link">Link</button><button data-md="ul" title="Bullet list">• List</button>
                  <button data-md="ol" title="Numbered list">1. List</button><button data-md="quote" title="Quote">“ Quote</button>
                  <button data-md="img" title="Insert photo">Photo</button>
                  <button id="md-preview" class="toggle" aria-pressed="false">Preview</button>
                </div></div>
              <textarea id="a-body" rows="22" spellcheck="true"></textarea>
              <div id="a-preview" class="prose preview" hidden></div>
            </div>
            <aside class="side-col">
              <div class="card"><h3>Cover photo</h3><div class="img-slot" id="a-cover"></div></div>
              <div class="card actions">
                <button class="btn" id="a-publish">Publish</button>
                <button class="btn ghost" id="a-save">Save draft</button>
                <button class="btn ghost" id="a-unpublish" hidden>Unpublish</button>
                <a class="btn ghost" id="a-view" target="_blank" rel="noopener" hidden>View on website</a>
                <button class="link danger" id="a-delete">Delete article</button>
              </div>
            </aside>
          </div>
        </div>
      </section>

      <section data-panel="analytics" hidden>
        <div class="bar"><h1>Analytics</h1>
          <div class="filters" role="group" aria-label="Date range" id="an-range"><button data-d="7">7 days</button><button data-d="30" class="on">30 days</button><button data-d="90">90 days</button><button data-d="365">12 months</button></div>
          <button class="btn ghost small" id="an-export">Download monthly report</button>
        </div>
        <div id="an"></div>
        <p class="help an-note">Visitors are counted by the website itself, without cookies or tracking codes. Each visitor gets an anonymous code that changes daily, and no IP addresses are stored. Search engines and bots are left out. Locations come from the visitor's browser language region, so they're approximate.</p>
      </section>

      <section data-panel="site" hidden>
        <div class="bar"><h1>Domain &amp; Website Settings</h1><a class="btn ghost small" href="../" target="_blank" rel="noopener">Preview website</a></div>
        <div class="site-grid">
          <div class="card" id="domain-card"><h3>Domain &amp; SSL</h3><div id="domain-box"><p>Checking…</p></div></div>
          <div class="card">
            <h3>Website visibility</h3>
            <div class="setting"><div><strong>Website online</strong><p>Turn off to show a "Back soon" page to visitors while you make big changes. You can still see the full website while signed in.</p></div>
              <label class="switch"><input type="checkbox" id="s-online"><span></span><b id="s-online-label">On</b></label></div>
            <label for="s-maint-msg">"Back soon" message</label><div class="inline"><input id="s-maint-msg" maxlength="300" placeholder="Our website is being updated. Please check back soon."><button class="btn ghost small" id="s-maint-save">Save</button></div>
            <hr>
            <div class="setting"><div><strong>Show in search engines</strong><p>Turn off only if the website should not appear in Google and other search engines.</p></div>
              <label class="switch"><input type="checkbox" id="s-index"><span></span><b id="s-index-label">On</b></label></div>
          </div>
          <div class="card">
            <h3>Optional pages</h3>
            <div class="setting"><div><strong>Projects</strong><p>Projects page and menu link.</p></div><label class="switch"><input type="checkbox" id="s-projects"><span></span><b class="s-projects-label">Off</b></label></div>
            <div class="setting"><div><strong>Articles</strong><p>Articles page and menu link.</p></div><label class="switch"><input type="checkbox" id="s-articles"><span></span><b class="s-articles-label">Off</b></label></div>
          </div>
          <div class="card">
            <h3>Enquiry notifications</h3>
            <p>New enquiries are emailed to these addresses. Separate several with commas.</p>
            <form id="notify-form" class="inline"><input id="s-notify" placeholder="info@fluxiovate.com"><button class="btn small">Save</button></form>
            <p><button class="link" id="s-test-email">Send a test email</button></p>
          </div>
        </div>
        <div class="bar sub-bar"><h2>Navigation menu &amp; footer</h2></div>
        <div class="fields" id="nav-fields"></div>
      </section>

      <section data-panel="account" hidden>
        <div class="bar"><h1>Account &amp; Security</h1></div>
        <div class="site-grid">
          <div class="card">
            <h3>Your details</h3>
            <form id="acct-form" class="stack">
              <label for="acct-name">Name</label><input id="acct-name" required maxlength="120">
              <label for="acct-email">Email</label><input id="acct-email" type="email" required>
              <div id="acct-pw-row" hidden><label for="acct-pw">Current password <small>(needed to change your email)</small></label><input id="acct-pw" type="password" autocomplete="current-password"></div>
              <button class="btn small">Save details</button>
            </form>
          </div>
          <div class="card">
            <h3>Change your password</h3>
            <form id="pw-form" class="stack">
              <label for="pw0">Current password</label><input id="pw0" type="password" autocomplete="current-password" required>
              <label for="pw1">New password</label><input id="pw1" type="password" autocomplete="new-password" minlength="10" required>
              <label for="pw2">Confirm new password</label><input id="pw2" type="password" autocomplete="new-password" minlength="10" required>
              <button class="btn small">Update password</button>
              <p class="msg" id="pw-msg" role="status"></p>
            </form>
          </div>
          <div class="card"><h3>Two-step sign in</h3><div id="tfa-box"></div></div>
        </div>
        <div class="card">
          <div class="bar tight"><h3>Sign-in activity</h3><label class="check" data-can="users"><input type="checkbox" id="act-all"> Show everyone</label></div>
          <div id="activity"></div>
        </div>
        <div data-can="users">
          <div class="bar sub-bar"><h2>Admin access</h2></div>
          <div class="card">
            <h3>Invite someone</h3>
            <p>They'll get a private link to choose their own password. Send it to them by email or message.</p>
            <form id="invite-form" class="invite">
              <div><label for="i-name">Name</label><input id="i-name" required maxlength="120"></div>
              <div><label for="i-email">Email</label><input id="i-email" type="email" required></div>
              <div><label for="i-role">Role</label><select id="i-role"><option value="editor">Editor</option><option value="manager">Manager</option><option value="owner">Owner</option></select></div>
              <button class="btn small">Create invite link</button>
            </form>
            <div id="invite-result" class="linkbox" hidden></div>
            <p class="help roles"><strong>Owner:</strong> everything, including admin access. <strong>Manager:</strong> everything except admin access. <strong>Editor:</strong> pages, projects, articles, photos and business information.</p>
          </div>
          <div id="user-list"></div>
        </div>
      </section>
    </main>
  </div>

  <div class="savebar" id="savebar" hidden>
    <span id="dirty-count"></span>
    <button class="btn ghost small" id="discard">Discard</button>
    <button class="btn ghost small" id="save-draft">Save draft</button>
    <button class="btn ghost small" id="preview">Preview</button>
    <button class="btn small" id="save">Publish</button>
  </div>

  <dialog class="picker" id="picker">
    <div class="picker-head"><h2>Choose a photo</h2><button class="link" id="picker-close">Close</button></div>
    <div class="picker-tools"><input type="search" id="picker-search" class="search" placeholder="Search photos…"><button class="btn ghost small" id="picker-import">Add from a link</button><button class="btn small" id="picker-upload">Upload new</button></div>
    <div class="media-grid picker-grid" id="picker-grid"></div>
  </dialog>
  <div class="toast" id="toast" role="status" aria-live="polite"></div>
</div>

<input type="file" id="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
<input type="file" id="files" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden>
<script src="../assets/vendor/marked.min.js"></script>
<script src="../assets/vendor/purify.min.js"></script>
<script src="../assets/vendor/qrcode.js"></script>
<script src="charts.js<?= $v ?>"></script>
<script src="admin.js<?= $v ?>"></script>
</body>
</html>

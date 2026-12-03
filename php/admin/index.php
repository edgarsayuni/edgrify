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
  <header class="top">
    <a href="../" class="brand"><img src="../assets/fluxiovate-logo.png" alt="Fluxiovate" width="140"></a>
    <nav class="tabs" aria-label="Admin sections">
      <button data-tab="inbox" data-can="enquiries">Enquiries <span class="badge" id="new-count" hidden></span></button>
      <button data-tab="pages" data-can="content">Pages &amp; photos</button>
      <button data-tab="articles" data-can="articles">Articles</button>
      <button data-tab="users" data-can="users">Users</button>
      <button data-tab="settings">Settings</button>
    </nav>
    <div class="who"><a href="../" target="_blank" rel="noopener">View website</a><span id="who"></span><button class="link" id="sign-out">Sign out</button></div>
  </header>

  <main>
    <section data-panel="inbox" hidden>
      <div class="bar">
        <h1>Enquiries</h1>
        <div class="filters" role="group" aria-label="Filter enquiries">
          <button data-f="new" class="on">New</button><button data-f="read">Read</button><button data-f="archived">Archived</button><button data-f="all">All</button>
        </div>
        <button class="btn ghost small" id="export">Export CSV</button>
      </div>
      <div class="inbox">
        <div class="list" id="inq-list"></div>
        <div class="detail" id="inq-detail"><p class="empty">Select an enquiry to read it.</p></div>
      </div>
    </section>

    <section data-panel="pages" hidden>
      <div class="bar"><h1>Pages &amp; photos</h1><p class="hint">Changes go live on the website as soon as you save.</p></div>
      <div class="pages">
        <nav class="page-list" id="page-list" aria-label="Pages"></nav>
        <div class="fields" id="fields"></div>
      </div>
      <div class="savebar" id="savebar" hidden><span id="dirty-count"></span><button class="btn ghost small" id="discard">Discard</button><button class="btn small" id="save">Save changes</button></div>
    </section>

    <section data-panel="articles" hidden>
      <div id="art-index">
        <div class="bar"><h1>Articles</h1><button class="btn small" id="art-new">Write an article</button></div>
        <p class="hint" id="art-off-note" hidden>The Articles section is switched off, so articles aren't shown on the website. An owner or manager can turn it on in Settings.</p>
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

    <section data-panel="users" hidden>
      <div class="bar"><h1>Users</h1></div>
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
        <p class="help roles"><strong>Owner:</strong> everything, including users. <strong>Manager:</strong> enquiries, pages, articles and settings. <strong>Editor:</strong> pages and articles only.</p>
      </div>
      <div id="user-list"></div>
    </section>

    <section data-panel="settings" hidden>
      <div class="bar"><h1>Settings</h1></div>
      <div class="card setting" data-can="settings">
        <div><h3>Articles section</h3><p>Show the Articles page and menu link on the website. Turn it off if there are no articles to show.</p></div>
        <label class="switch"><input type="checkbox" id="s-articles"><span></span><b id="s-articles-label">Off</b></label>
      </div>
      <div class="card" data-can="settings">
        <h3>Enquiry notifications</h3>
        <p>New enquiries are emailed to these addresses. Separate several with commas.</p>
        <form id="notify-form" class="inline"><input id="s-notify" placeholder="info@fluxiovate.com"><button class="btn small">Save</button></form>
      </div>
      <div class="card">
        <h3>Two-step sign in</h3>
        <div id="tfa-box"></div>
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
    </section>
  </main>
  <div class="toast" id="toast" role="status" aria-live="polite"></div>
</div>

<input type="file" id="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
<script src="../assets/vendor/marked.min.js"></script>
<script src="../assets/vendor/purify.min.js"></script>
<script src="../assets/vendor/qrcode.js"></script>
<script src="admin.js<?= $v ?>"></script>
</body>
</html>

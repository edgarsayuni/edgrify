FLUXIOVATE WEBSITE: QUICK INSTALL
Built by Edgrify (edgrify.com). Full guide: see the handover document.

Requirements: PHP 8.1 or newer (8.2+ recommended) with PDO MySQL, fileinfo and mbstring; MySQL 5.7+ or MariaDB 10.3+; Apache or LiteSpeed with .htaccess (mod_rewrite) enabled; SSL certificate.

1. In your hosting control panel, create a MySQL database and a database user with ALL PRIVILEGES on it.
2. Upload everything in this folder (including the hidden .htaccess files) to the website's root folder (usually public_html).
3. Make sure the "app" and "uploads" folders are writable by PHP (permissions 755, or 775 if needed).
4. Visit https://www.yourdomain.com/install.php and fill in the database details, website address and owner account.
5. Delete install.php from the server.
6. Sign in at https://www.yourdomain.com/admin/
7. Once SSL works, uncomment the three "force https" lines at the top of .htaccess.

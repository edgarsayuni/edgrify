
import express from 'express';
import session from 'express-session';
import SQLiteStoreFactory from 'connect-sqlite3';
import bodyParser from 'body-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import morgan from 'morgan';
import Database from 'better-sqlite3';
import bcrypt from 'bcrypt';
import { customAlphabet } from 'nanoid';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'db', 'edgrify.sqlite');
const SQLiteStore = SQLiteStoreFactory(session);
const nanoid = customAlphabet('1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ', 8);

// DB helper
let db;
function getDb() {
  if (!db) db = new Database(DB_PATH);
  return db;
}

function initDb() {
  const db = getDb();
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','client')),
      name TEXT
    );
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      category TEXT,
      content TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      status TEXT DEFAULT 'published'
    );
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT, email TEXT, business TEXT, website TEXT, service TEXT, message TEXT, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS bids (
      id TEXT PRIMARY KEY,
      user_id INTEGER,
      services TEXT,
      budget INTEGER,
      deadline TEXT,
      notes TEXT,
      status TEXT DEFAULT 'new',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS proposals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bid_id TEXT,
      amount INTEGER,
      timeline TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(bid_id) REFERENCES bids(id)
    );
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      amount INTEGER,
      status TEXT DEFAULT 'unpaid',
      label TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
  `);

  // Seed default admin if not exists
  const exists = db.prepare("SELECT id FROM users WHERE email=?").get('admin@edgrify.com');
  if (!exists) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare("INSERT INTO users (email, password_hash, role, name) VALUES (?,?,?,?)")
      .run('admin@edgrify.com', hash, 'admin', 'Admin');
    console.log('Seeded admin user: admin@edgrify.com / admin123');
  }

  // Seed sample blog post
  const pExists = db.prepare("SELECT id FROM posts LIMIT 1").get();
  if (!pExists) {
    db.prepare("INSERT INTO posts (slug, title, category, content) VALUES (?,?,?,?)")
      .run('getting-started-seo', 'Getting Started with SEO', 'SEO', '<p>Basics of SEO for small businesses...</p>');
  }
}

if (process.argv.includes('--init-db')) {
  initDb();
  process.exit(0);
}

// Middleware
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(helmet());
app.use(morgan('dev'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(bodyParser.urlencoded({ extended: true }));

app.use(session({
  store: new SQLiteStore({ db: 'sessions.sqlite', dir: path.join(__dirname, 'db') }),
  secret: process.env.SESSION_SECRET || 'edgrify-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000*60*60*24*7 }
}));

// Auth helpers
function requireRole(role) {
  return (req, res, next) => {
    if (!req.session.user || (role && req.session.user.role !== role)) {
      return res.redirect('/login');
    }
    next();
  };
}

app.locals.brand = { name: 'Edgrify', red: '#ff0000' };

// ============ Public Routes ============
app.get('/', (req, res) => res.render('public/home'));
app.get('/pricing', (req, res) => res.render('public/pricing'));
app.get('/services/:slug?', (req, res) => res.render('public/service', { slug: req.params.slug || 'website-design' }));
app.get('/blog', (req, res) => {
  const posts = getDb().prepare("SELECT * FROM posts WHERE status='published' ORDER BY created_at DESC").all();
  res.render('public/blog', { posts });
});
app.get('/blog/:slug', (req, res) => {
  const post = getDb().prepare("SELECT * FROM posts WHERE slug=?").get(req.params.slug);
  if (!post) return res.status(404).send('Post not found');
  res.render('public/post', { post });
});
app.get('/contact', (req, res) => res.render('public/contact'));
app.post('/contact', (req, res) => {
  const { name, email, business, website, service, message } = req.body;
  getDb().prepare("INSERT INTO leads (name,email,business,website,service,message) VALUES (?,?,?,?,?,?)")
    .run(name, email, business, website, service, message);
  res.render('public/thanks', { title: 'Thanks! We will reach out shortly.' });
});

// Custom package bid submission (public)
app.get('/packages/custom', (req, res) => res.render('public/custom_package'));
app.post('/packages/custom', (req, res) => {
  const { name, email, services, budget, deadline, notes } = req.body;
  // Ensure or create client user
  const db = getDb();
  let user = db.prepare("SELECT * FROM users WHERE email=?").get(email);
  if (!user) {
    const hash = bcrypt.hashSync(Math.random().toString(36).slice(2), 10);
    db.prepare("INSERT INTO users (email,password_hash,role,name) VALUES (?,?,? ,?)")
      .run(email, hash, 'client', name || '');
    user = db.prepare("SELECT * FROM users WHERE email=?").get(email);
  }
  const id = 'B' + nanoid();
  db.prepare("INSERT INTO bids (id,user_id,services,budget,deadline,notes,status) VALUES (?,?,?,?,?,?,?)")
    .run(id, user.id, services, budget || 0, deadline || '', notes || '', 'new');
  res.render('public/thanks', { title: 'Bid submitted! Check your email for portal access.' });
});

// ============ Auth ============
app.get('/login', (req, res) => res.render('public/login'));
app.post('/login', (req, res) => {
  const { email, password } = req.body;
  const user = getDb().prepare("SELECT * FROM users WHERE email=?").get(email);
  if (user && bcrypt.compareSync(password, user.password_hash)) {
    req.session.user = { id: user.id, email: user.email, role: user.role, name: user.name };
    return res.redirect(user.role === 'admin' ? '/admin' : '/portal');
  }
  res.render('public/login', { error: 'Invalid credentials' });
});
app.get('/logout', (req, res) => { req.session.destroy(()=>res.redirect('/')); });

// ============ Admin ============
app.get('/admin', requireRole('admin'), (req, res) => {
  const db = getDb();
  const leadCount = db.prepare("SELECT COUNT(*) as c FROM leads").get().c;
  const bidsNew = db.prepare("SELECT COUNT(*) as c FROM bids WHERE status='new'").get().c;
  const posts = db.prepare("SELECT COUNT(*) as c FROM posts").get().c;
  res.render('admin/dashboard', { leadCount, bidsNew, posts });
});

app.get('/admin/bids', requireRole('admin'), (req, res) => {
  const rows = getDb().prepare(`
    SELECT b.*, u.email as client_email, u.name as client_name
    FROM bids b LEFT JOIN users u ON u.id=b.user_id
    ORDER BY created_at DESC
  `).all();
  res.render('admin/bids', { bids: rows });
});

app.get('/admin/bids/:id', requireRole('admin'), (req, res) => {
  const db = getDb();
  const bid = db.prepare("SELECT * FROM bids WHERE id=?").get(req.params.id);
  if (!bid) return res.status(404).send('Bid not found');
  const proposals = db.prepare("SELECT * FROM proposals WHERE bid_id=? ORDER BY created_at DESC").all(bid.id);
  res.render('admin/bid_view', { bid, proposals });
});

app.post('/admin/bids/:id/reply', requireRole('admin'), (req, res) => {
  const { amount, timeline, notes } = req.body;
  getDb().prepare("INSERT INTO proposals (bid_id,amount,timeline,notes) VALUES (?,?,?,?)")
    .run(req.params.id, amount, timeline, notes);
  getDb().prepare("UPDATE bids SET status='replied' WHERE id=?").run(req.params.id);
  res.redirect('/admin/bids/'+req.params.id);
});

// Blog manage
app.get('/admin/blog', requireRole('admin'), (req, res) => {
  const posts = getDb().prepare("SELECT * FROM posts ORDER BY created_at DESC").all();
  res.render('admin/blog', { posts });
});
app.post('/admin/blog/new', requireRole('admin'), (req, res) => {
  const { title, category, content } = req.body;
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'');
  getDb().prepare("INSERT INTO posts (slug,title,category,content,status) VALUES (?,?,?,?,?)")
    .run(slug, title, category, content, 'published');
  res.redirect('/admin/blog');
});

// ============ Portal (Client) ============
app.get('/portal', requireRole('client'), (req, res) => {
  const db = getDb();
  const invoices = db.prepare("SELECT * FROM invoices WHERE user_id=? ORDER BY created_at DESC").all(req.session.user.id);
  const bids = db.prepare("SELECT * FROM bids WHERE user_id=? ORDER BY created_at DESC").all(req.session.user.id);
  res.render('portal/dashboard', { invoices, bids });
});

app.get('/portal/bids', requireRole('client'), (req, res) => {
  const rows = getDb().prepare("SELECT * FROM bids WHERE user_id=? ORDER BY created_at DESC").all(req.session.user.id);
  res.render('portal/bids', { bids: rows });
});

app.get('/portal/bids/:id', requireRole('client'), (req, res) => {
  const db = getDb();
  const bid = db.prepare("SELECT * FROM bids WHERE id=? AND user_id=?").get(req.params.id, req.session.user.id);
  if (!bid) return res.status(404).send('Not found');
  const proposals = db.prepare("SELECT * FROM proposals WHERE bid_id=? ORDER BY created_at DESC").all(bid.id);
  res.render('portal/bid_view', { bid, proposals });
});

app.post('/portal/bids/:id/respond', requireRole('client'), (req, res) => {
  const { action } = req.body; // accept / negotiate / decline
  const map = { accept: 'accepted', negotiate: 'negotiating', decline: 'declined' };
  const status = map[action] || 'negotiating';
  getDb().prepare("UPDATE bids SET status=? WHERE id=? AND user_id=?").run(status, req.params.id, req.session.user.id);
  if (status==='accepted') {
    getDb().prepare("INSERT INTO invoices (user_id, amount, label) VALUES (?,?,?)")
      .run(req.session.user.id, 500, 'Deposit for project '+req.params.id);
  }
  res.redirect('/portal/bids/'+req.params.id);
});

// 404
app.use((req,res)=>res.status(404).send('Not found'));

app.listen(PORT, () => {
  if (!require.main === module) return;
  if (!require('fs').existsSync(DB_PATH)) initDb();
  console.log(`Edgrify running on http://localhost:${PORT}`);
});

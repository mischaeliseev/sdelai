import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const data = process.env.DATA_DIR || 'data';
mkdirSync(data, {recursive:true, mode:0o700});
const db = new DatabaseSync(join(data, 'sdelai.sqlite'));
db.exec(`
  PRAGMA busy_timeout=5000;
  PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, salt TEXT, hash BLOB
  );
  CREATE TABLE IF NOT EXISTS invites (digest TEXT PRIMARY KEY, expires INTEGER);
  CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, owner INTEGER, expires INTEGER);
  CREATE TABLE IF NOT EXISTS tasks (
    position INTEGER PRIMARY KEY, owner INTEGER NOT NULL, id TEXT NOT NULL,
    title TEXT NOT NULL, done INTEGER NOT NULL, UNIQUE(owner,id)
  );
`);
const token = () => randomBytes(24).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const day = 86400000;
const command = process.argv[2];
if (command === 'invite') {
  const invite = token();
  db.prepare('DELETE FROM invites WHERE expires<=?').run(Date.now());
  db.prepare('INSERT INTO invites VALUES (?,?)').run(digest(invite), Date.now()+day);
  console.log(invite);
} else if (command === 'backup') {
  const file = join(data, 'backup-' + Date.now() + '.sqlite');
  await backup(db, file);
  console.log(file);
} else if (!command) {
  start();
} else throw new Error('Допустимые команды: invite, backup');

function start() {
  const port = Number(process.env.PORT || 3000);
  const secure = process.env.SECURE_COOKIE !== 'false';
  const cookie = secure ? '__Host-sdelai' : 'sdelai-local';
  const files = new Map(['style.css','tasks.js','sync.js','login.js'].map(name =>
    ['/'+name, readFileSync(new URL(name, import.meta.url))]));
  const home = readFileSync(new URL('index.html', import.meta.url),'utf8')
    .replace('<script defer src="tasks.js">','<script defer src="sync.js"></script><script defer src="tasks.js">');
  const login = readFileSync(new URL('login.html', import.meta.url));
  let attempts = 0;
  setInterval(() => {
    attempts = 0;
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
  }, 60000).unref();

  async function route(req,res) {
    const path = req.url.split('?')[0];
    const send = (status, body, type='application/json') => {
      res.writeHead(status, {'Content-Type':type+'; charset=utf-8'});
      res.end(type==='application/json' ? JSON.stringify(body) : body);
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (files.has(path) && req.method==='GET') {
      return send(200, files.get(path), path.endsWith('.css')?'text/css':'text/javascript');
    }
    const session = (req.headers.cookie || '').split('; ').find(s=>s.startsWith(cookie+'='));
    const key = digest(session?.slice(cookie.length+1) || '');
    const user = db.prepare('SELECT id,name FROM users JOIN sessions ON owner=id WHERE digest=? AND expires>?').get(key,Date.now());
    if (req.method==='GET' && path==='/') return send(200,user?home:login,'text/html');
    if (!path.startsWith('/api/')) return send(404,{});
    if (req.method==='GET' && path==='/api/tasks') {
      if (!user) return send(401,{});
      const tasks = db.prepare('SELECT id,title,done FROM tasks WHERE owner=? ORDER BY position').all(user.id);
      return send(200,{user,tasks:tasks.map(t=>({...t,done:!!t.done}))});
    }
    if (req.method!=='POST' || req.headers['content-type']!=='application/json' ||
        req.headers['x-sdelai']!=='1') return send(403,{});
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length>65536) return send(413,{});
    }
    let body;
    try { body = JSON.parse(raw); } catch { return send(400,{}); }
    if (!body || typeof body!=='object') return send(400,{});
    const setSession = (value,age) => res.setHeader('Set-Cookie',
      cookie+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(secure?'; Secure':''));
    if (path==='/api/logout') {
      db.prepare('DELETE FROM sessions WHERE digest=?').run(key);
      setSession('',0);
      return send(200,{});
    }
    if (path==='/api/login' || path==='/api/register') {
      if (++attempts>30) return send(429,{});
      const {password,invite}=body;
      const name = typeof body.name==='string' ? body.name.trim().toLowerCase() : '';
      if (!/^[\p{L}\p{N}_.-]{1,48}$/u.test(name) || typeof password!=='string' ||
          password.length<12 || password.length>256) return send(400,{});
      const register = path==='/api/register';
      if (register && (typeof invite!=='string' ||
          !db.prepare('SELECT 1 FROM invites WHERE digest=? AND expires>?').get(digest(invite),Date.now()))) return send(403,{});
      const account = db.prepare('SELECT * FROM users WHERE name=?').get(name);
      const salt = account?.salt || token();
      const hash = await promisify(scrypt)(password,salt,64,{N:65536,r:8,p:2,maxmem:96*1024*1024});
      let owner;
      if (register) {
        if (db.prepare('SELECT 1 FROM users WHERE name=?').get(name)) return send(409,{});
        if (!db.prepare('DELETE FROM invites WHERE digest=? AND expires>?').run(digest(invite),Date.now()).changes) return send(403,{});
        owner = db.prepare('INSERT INTO users(name,salt,hash) VALUES(?,?,?)').run(name,salt,hash).lastInsertRowid;
      } else {
        if (!account || !timingSafeEqual(hash,account.hash)) return send(401,{});
        owner = account.id;
      }
      const value = token();
      db.prepare('DELETE FROM sessions WHERE digest=?').run(key);
      db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(value),owner,Date.now()+30*day);
      setSession(value,30*86400);
      return send(200,{});
    }
    if (!user || body.owner!==user.id) return send(401,{});
    if (path==='/api/task') {
      const {id,title,done}=body;
      if (typeof id!=='string' || !/^[a-f0-9-]{36}$/.test(id)) return send(400,{});
      if (title!==undefined && (typeof title!=='string' || !title.trim() || title.length>8000)) return send(400,{});
      if (done!==undefined && typeof done!=='boolean') return send(400,{});
      if (title!==undefined && done!==undefined) {
        db.prepare('INSERT INTO tasks(owner,id,title,done) VALUES(?,?,?,?) ON CONFLICT(owner,id) DO NOTHING')
          .run(user.id,id,title,Number(done));
      } else if (title!==undefined) {
        db.prepare('UPDATE tasks SET title=? WHERE owner=? AND id=?').run(title,user.id,id);
      } else if (done!==undefined) {
        db.prepare('UPDATE tasks SET done=? WHERE owner=? AND id=?').run(Number(done),user.id,id);
      } else return send(400,{});
      return send(200,{});
    }
    send(404,{});
  }
  createServer((req,res)=>route(req,res).catch(error=>{
    console.error(error.message);
    res.writeHead(500).end();
  })).listen(port,process.env.HOST || '127.0.0.1',function () { console.log('Сделай запущен, порт '+this.address().port); });
}

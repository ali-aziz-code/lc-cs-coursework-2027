import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';

const derive = promisify(scrypt);
const origin = new URL(process.env.PUBLIC_ORIGIN || 'http://localhost:3000').origin;
const db = new DatabaseSync(process.env.DATABASE_PATH || 'classroom.sqlite');
db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, salt TEXT, hash TEXT, teacher INTEGER);
CREATE TABLE IF NOT EXISTS rooms(id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users, title TEXT, code TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS members(room INTEGER REFERENCES rooms, student INTEGER REFERENCES users, PRIMARY KEY(room,student));
CREATE TABLE IF NOT EXISTS progress(room INTEGER, student INTEGER, stage TEXT, done INTEGER, help INTEGER, PRIMARY KEY(room,student,stage), FOREIGN KEY(room,student) REFERENCES members);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid INTEGER REFERENCES users, expires INTEGER);
CREATE TABLE IF NOT EXISTS quotas(bucket TEXT PRIMARY KEY, used INTEGER, expires INTEGER);`);
const stages = ['Investigate','Plan and design','Build','Test','Evaluate','Package'];
const secret = () => randomBytes(24).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');
const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const form = (action,body,button) => '<form method="post" action="/'+action+'">'+body+' <button>'+button+'</button></form>';
const field = (name,label,type='text') => '<label>'+label+' <input required type="'+type+'" name="'+name+'"></label> ';
const hidden = (name,v) => '<input type="hidden" name="'+name+'" value="'+esc(v)+'">';
const all = (sql,...args) => db.prepare(sql).all(...args);
const one = (sql,...args) => db.prepare(sql).get(...args);
const run = (sql,...args) => db.prepare(sql).run(...args);
function limit(bucket,max,period){
 const now=Date.now();
 run('DELETE FROM quotas WHERE expires<=?',now);
 run('INSERT INTO quotas VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET used=used+1',bucket,now+period);
 if(one('SELECT used FROM quotas WHERE bucket=?',bucket).used>max) throw Error('Please try again later.');
}
function check(value,message){ if(!value) throw Error(message); }
function dashboard(user){
 if(!user) return '<h1>Classroom tracker</h1>'+form('login',field('name','Username')+field('password','Password','password'),'Sign in')+
 '<h2>Join your first class</h2>'+form('register',field('name','Choose a username')+field('password','Password (12 or more characters)','password')+field('code','Class code'),'Create student account');
 let html='<h1>'+esc(user.name)+'’s classroom</h1>'+form('logout','','Sign out');
 if(user.teacher){
  html+=form('create',field('title','Class name'),'Create class');
  for(const room of all('SELECT * FROM rooms WHERE owner=? ORDER BY id DESC',user.id)){
   html+='<h2>'+esc(room.title)+'</h2><p>Join code <code>'+esc(room.code)+'</code></p>';
   for(const student of all('SELECT users.id,name FROM members JOIN users ON student=users.id WHERE room=? ORDER BY name',room.id)){
    const rows=all('SELECT * FROM progress WHERE room=? AND student=?',room.id,student.id);
    html+='<article><strong>'+esc(student.name)+'</strong><p>Completed: '+(rows.filter(r=>r.done).map(r=>esc(r.stage)).join(', ')||'None yet')+'</p><p>Help requested: '+(rows.filter(r=>r.help).map(r=>esc(r.stage)).join(', ')||'None')+'</p></article>';
   }
  }
 }else{
  html+=form('join',field('code','Another class code'),'Join class');
  for(const room of all('SELECT rooms.* FROM rooms JOIN members ON room=rooms.id WHERE student=?',user.id)){
   html+='<h2>'+esc(room.title)+'</h2>';
   for(const stage of stages){
    const row=one('SELECT done,help FROM progress WHERE room=? AND student=? AND stage=?',room.id,user.id,stage);
    html+=form('save',hidden('room',room.id)+hidden('stage',stage)+'<strong>'+stage+'</strong> <label><input type="checkbox" name="done" '+(row?.done?'checked':'')+'> Complete</label> <label><input type="checkbox" name="help" '+(row?.help?'checked':'')+'> Request help</label>','Save');
   }
  }
 }
 if(process.env.OPENAI_API_KEY) html+='<h2>Practice tutor</h2><p>Your question is sent to OpenAI. Use fictional examples and leave out personal information and assessed work.</p>'+form('ask',field('question','Ask about a programming concept'),'Ask tutor');
 return html;
}
async function account(name,password,teacher){
 check(/^[A-Za-z0-9_-]{3,32}$/.test(name)&&password.length>=12&&password.length<=128,'Use a 3–32 character username and a 12–128 character password.');
 const salt=secret(),hash=await derive(password,salt,64);
 return {name,salt,hash:hash.toString('hex'),teacher};
}
if(process.argv.includes('--teacher')){
 const u=await account(process.env.TEACHER_USERNAME||'',process.env.TEACHER_PASSWORD||'',1);
 run('INSERT INTO users(name,salt,hash,teacher) VALUES(?,?,?,?)',u.name,u.salt,u.hash,u.teacher);
 process.exit(0);
}
http.createServer(async(req,res)=>{
 const secure=origin.startsWith('https:')?'; Secure':'';
 const cookie=(value,age)=>res.setHeader('Set-Cookie','track='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+secure);
 const token=digest((req.headers.cookie||'').match(/(?:^|; )track=([a-f0-9]{48})(?:;|$)/)?.[1]||'');
 const user=one('SELECT users.* FROM sessions JOIN users ON uid=users.id WHERE token=? AND expires>?',token,Date.now());
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 function render(body){
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Coursework classroom</title><style>body{font:1rem/1.6 system-ui;max-width:52rem;margin:auto;padding:2rem;color:#173c31;background:#f6f7ef}form,article{background:white;padding:1rem;margin:1rem 0;border-radius:.6rem}button,input{font:inherit}button{cursor:pointer}</style><nav><a href="/">Classroom</a> · <a href="/guide">Coursework hub and Code Lab</a></nav>'+body+'</html>');
 }
 try{
  if(req.method==='GET'&&req.url==='/guide'){
   const book=await readFile(new URL('./index.html',import.meta.url),'utf8');
   res.setHeader('Content-Type','text/html; charset=utf-8');res.end(book.replace('<nav aria-label="Coursework sections">','<nav aria-label="Coursework sections"><a href="/">Classroom tracker</a>'));return;
  }
  if(req.method==='GET'&&req.url==='/'){render(dashboard(user));return;}
  check(req.method==='POST'&&req.headers.origin===origin,'Request could not be verified.');
  let bytes=0,parts=[];for await(const chunk of req){bytes+=chunk.length;check(bytes<=8192,'Request too large.');parts.push(chunk);}
  const p=new URLSearchParams(Buffer.concat(parts).toString());
  const get=k=>p.get(k)||'';
  if(['/register','/login','/join'].includes(req.url)) limit('auth:'+req.socket.remoteAddress,100,600000);
  if(req.url==='/register'||req.url==='/login'){
   let uid;
   if(req.url==='/register'){
    const room=one('SELECT id FROM rooms WHERE code=?',get('code').trim().toUpperCase());check(room,'Check your invite code.');
    const u=await account(get('name'),get('password'),0);
    db.exec('BEGIN');try{
     uid=Number(run('INSERT INTO users(name,salt,hash,teacher) VALUES(?,?,?,0)',u.name,u.salt,u.hash).lastInsertRowid);
     run('INSERT INTO members VALUES(?,?)',room.id,uid);db.exec('COMMIT');
    }catch{db.exec('ROLLBACK');throw Error('Choose a different username.');}
   }else{
    const u=one('SELECT * FROM users WHERE name=?',get('name'));
    const hash=await derive(get('password'),u?.salt||'dummy',64);
    check(u&&timingSafeEqual(hash,Buffer.from(u.hash,'hex')),'Check your username and password.');uid=u.id;
   }
   const key=secret();run('DELETE FROM sessions WHERE expires<=?',Date.now());run('INSERT INTO sessions VALUES(?,?,?)',digest(key),uid,Date.now()+86400000);cookie(key,86400);
  }else{
   check(user,'Sign in first.');
   if(req.url==='/logout'){run('DELETE FROM sessions WHERE token=?',token);cookie('',0);}
   else if(req.url==='/create'){const title=get('title').trim();check(user.teacher&&title.length&&title.length<=100,'Check class name and permissions.');run('INSERT INTO rooms(owner,title,code) VALUES(?,?,?)',user.id,title,randomBytes(8).toString('hex').toUpperCase());}
   else if(req.url==='/join'){const room=one('SELECT id FROM rooms WHERE code=?',get('code').trim().toUpperCase());check(room&&!user.teacher,'Check class code.');run('INSERT OR IGNORE INTO members VALUES(?,?)',room.id,user.id);}
   else if(req.url==='/save'){
    check(stages.includes(get('stage'))&&one('SELECT 1 FROM members WHERE room=? AND student=?',get('room'),user.id),'Check class membership.');
    run('INSERT INTO progress VALUES(?,?,?,?,?) ON CONFLICT(room,student,stage) DO UPDATE SET done=excluded.done, help=excluded.help',get('room'),user.id,get('stage'),Number(p.has('done')),Number(p.has('help')));
   }else if(req.url==='/ask'){
    const question=get('question').trim();check(process.env.OPENAI_API_KEY&&question.length&&question.length<=600,'Enter a practice question of up to 600 characters.');
    limit('tutor:'+user.id,15,86400000);limit('tutor-global',200,86400000);
    const response=await fetch('https://api.openai.com/v1/chat/completions',{method:'POST',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:process.env.OPENAI_MODEL||'gpt-4o-mini',max_tokens:250,messages:[{role:'system',content:'Tutor Irish Leaving Certificate Computer Science. Give a short hint or a small unrelated fictional code example and a follow-up question. Leave assessed code, conclusions and report writing to the student. Refer assessment questions to the official SEC brief. Never infer marks.'},{role:'user',content:question}]})});
    if(!response.ok) throw Error('Tutor unavailable. Use the built-in hints in the hub.');
    render('<h1>Practice tutor</h1><p>'+esc(question)+'</p><pre style="white-space:pre-wrap">'+esc((await response.json()).choices[0].message.content)+'</pre>'+form('ask',field('question','New practice question'),'Ask tutor'));return;
   }else throw Error('Unknown action.');
  }
  res.writeHead(303,{Location:'/'});res.end();
 }catch(error){res.statusCode=400;render('<p>'+esc(error.code||error.name==='TypeError'?'Request could not be completed.':error.message)+'</p><a href="/">Return to classroom</a>');}
}).listen(Number(process.env.PORT||3000));

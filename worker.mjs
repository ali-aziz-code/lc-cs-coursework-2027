const stages = ['Investigate','Plan and design','Build','Test','Evaluate','Package'];
const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const form = (action,body,button) => '<form method="post" action="/'+action+'">'+body+' <button>'+button+'</button></form>';
const field = (name,label,type='text') => '<label>'+label+' <input required type="'+type+'" name="'+name+'"></label> ';
const hidden = (name,v) => '<input type="hidden" name="'+name+'" value="'+esc(v)+'">';

const guide = 'https://ali-aziz-code.github.io/lc-cs-coursework-2027/';
const all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
const one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
const run = (db, sql, ...args) => db.prepare(sql).bind(...args).run();
const hex = data => Array.from(new Uint8Array(data), x => x.toString(16).padStart(2,'0')).join('');
const random = size => hex(crypto.getRandomValues(new Uint8Array(size)));
const encode = value => new TextEncoder().encode(value);
const digest = async value => hex(await crypto.subtle.digest('SHA-256',encode(value)));
async function passwordHash(password,salt){
 const key=await crypto.subtle.importKey('raw',encode(password),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encode(salt),iterations:100000},key,256));
}
function equal(a,b){
 if(a.length!==b.length)return false;
 let delta=0;
 for(let i=0;i<a.length;i++) delta |= a.charCodeAt(i)^b.charCodeAt(i);
 return delta===0;
}
class InputError extends Error {}
function check(ok,message){if(!ok) throw new InputError(message);}
function page(body,status=200){
 return new Response('<!doctype html><html lang="en-IE"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Coursework classroom</title><style>body{font:1rem/1.6 system-ui;max-width:52rem;margin:auto;padding:1.5rem;color:#173c31;background:#f6f7ef}article,form{padding:1rem;margin:1rem 0;background:white;border-radius:.65rem}input,button{font:inherit}label{display:inline-block;margin:.3rem}</style><nav><a href="/">Classroom</a> · <a href="'+guide+'">Coursework guide and Code Lab</a></nav>'+body+'</html>',{status,headers:{'Content-Type':'text/html;charset=UTF-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"}});
}
const schema = [
 'CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,salt TEXT,hash TEXT,teacher INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS rooms(id INTEGER PRIMARY KEY,owner INTEGER REFERENCES users,title TEXT,code TEXT UNIQUE)',
 'CREATE TABLE IF NOT EXISTS members(room INTEGER REFERENCES rooms,student INTEGER REFERENCES users,PRIMARY KEY(room,student))',
 'CREATE TABLE IF NOT EXISTS progress(room INTEGER,student INTEGER,stage TEXT,done INTEGER,help INTEGER,PRIMARY KEY(room,student,stage),FOREIGN KEY(room,student) REFERENCES members)',
 'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER REFERENCES users,expires INTEGER)',
 'CREATE TABLE IF NOT EXISTS teacher_invites(token TEXT PRIMARY KEY, expires INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS attempts(bucket TEXT PRIMARY KEY,used INTEGER,expires INTEGER)'
];
let ready;
async function isOwner(user, db){
 if(!user?.teacher) return false;
 const owner=await one(db,'SELECT id FROM users WHERE teacher=1 ORDER BY id LIMIT 1');
 return owner?.id===user.id;
}
async function dashboard(user, db){
 if(!user) return '<h1>Classroom tracker</h1>'+form('login',field('name','Username')+field('password','Password','password'),'Sign in')+
 '<h2>Join your first class</h2>'+form('register',field('name','Choose a username')+field('password','Password (12 or more characters)','password')+field('code','Class code'),'Create student account');
 let html='<h1>Classroom for '+esc(user.name)+'</h1>'+form('logout','','Sign out');
 if(user.teacher){
  html+=form('create',field('title','Class name'),'Create class');
  if(await isOwner(user,db)) html+=form('invite','','Invite a teacher');
  for(const room of await all(db,'SELECT * FROM rooms WHERE owner=? ORDER BY id DESC',user.id)){
   html+='<h2>'+esc(room.title)+'</h2><p>Join code <code>'+esc(room.code)+'</code></p>';
   const roster=await all(db,'SELECT users.id,name,p.stage,p.done,p.help FROM members m JOIN users ON users.id=m.student LEFT JOIN progress p ON p.room=m.room AND p.student=m.student WHERE m.room=? ORDER BY name',room.id);
   const students=new Map();
   for(const record of roster){if(!students.has(record.id))students.set(record.id,[]);students.get(record.id).push(record);}
   for(const rows of students.values()){
    const student=rows[0];
    html+='<article><strong>'+esc(student.name)+'</strong><p>Completed: '+(rows.filter(r=>r.done).map(r=>esc(r.stage)).join(', ')||'None yet')+'</p><p>Help requested: '+(rows.filter(r=>r.help).map(r=>esc(r.stage)).join(', ')||'None')+'</p></article>';
   }
  }
 }else{
  html+=form('join',field('code','Another class code'),'Join class');
  for(const room of await all(db,'SELECT rooms.* FROM rooms JOIN members ON room=rooms.id WHERE student=?',user.id)){
   html+='<h2>'+esc(room.title)+'</h2>';
   for(const stage of stages){
    const row=await one(db,'SELECT done,help FROM progress WHERE room=? AND student=? AND stage=?',room.id,user.id,stage);
    html+=form('save',hidden('room',room.id)+hidden('stage',stage)+'<strong>'+stage+'</strong> <label><input type="checkbox" name="done" '+(row?.done?'checked':'')+'> Complete</label> <label><input type="checkbox" name="help" '+(row?.help?'checked':'')+'> Request help</label>','Save');
   }
  }
 }
 return html;
}

export default {async fetch(req,env){
 try{
 const db=env.DB;
 ready??=db.batch(schema.map(sql=>db.prepare(sql))).catch(error=>{ready=null;throw error;});
 await ready;
 const url=new URL(req.url);
 const token=await digest((req.headers.get('Cookie')||'').match(/(?:^|; )track=([a-f0-9]{48})(?:;|$)/)?.[1]||'');
 const user=await one(db,'SELECT users.* FROM sessions JOIN users ON uid=users.id WHERE token=? AND expires>?',token,Date.now());
 const teacherForm=form('setup',field('key','Private setup key','password')+field('name','Teacher username')+field('password','Password (12–128 characters)','password'),'Create teacher account');
 if(req.method==='GET'){
  if(url.pathname==='/teacher') return page('<h1>Accept a teacher invitation</h1>'+form('accept',field('invite','Teacher invitation code')+field('name','Choose a teacher username')+field('password','Password (12–128 characters)','password'),'Create teacher account'));
  if(url.pathname==='/setup')return page('<h1>Teacher setup</h1>'+teacherForm);
  if(url.pathname==='/')return page(await dashboard(user,db));
  return page('Page unavailable.',404);
 }
 check(req.method==='POST'&&req.headers.get('Origin')===url.origin,'Open the classroom and try again.');
 check((req.headers.get('content-type')||'').startsWith('application/x-www-form-urlencoded'),'Invalid form.');
 const reader=req.body.getReader(), chunks=[];let total=0;
 for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;check(total<=8192,'Form too large.');chunks.push(value);}
 const data=new URLSearchParams(await new Blob(chunks).text());
 const get=k=>data.get(k)||'';
 const action=url.pathname;
 const headers=new Headers({Location:'/','Cache-Control':'no-store'});
 if(['/accept','/register','/login','/setup','/join'].includes(action)){
  const bucket=await digest(req.headers.get('CF-Connecting-IP')||'local');
  const now=Date.now();
  await run(db,'DELETE FROM attempts WHERE expires<=?',now);
  const hits=await one(db,'INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET used=used+1 RETURNING used',bucket,now+600000);
  check(hits.used<=150,'Please try again in ten minutes.');
 }
 if(['/accept','/register','/login','/setup'].includes(action)){
  const name=get('name').trim(),password=get('password');
  check(/^[A-Za-z0-9_-]{3,32}$/.test(name)&&password.length>=12&&password.length<=128,'Use a 3–32 character username and a password of 12–128 characters.');
  let uid;
  if(action==='/login'){
   const u=await one(db,'SELECT * FROM users WHERE name=?',name);
   const hash=await passwordHash(password,u?.salt||'dummy');
   check(u&&equal(u.hash,hash),'Check your sign-in details.');uid=u.id;
  }else if(action==='/accept'){
   const tokenHash=await digest(get('invite').trim().toLowerCase());
   const salt=random(16), hash=await passwordHash(password,salt);
   // D1 executes the conditional insert and token removal in one transaction.
   const create=db.prepare('INSERT INTO users(name,salt,hash,teacher) SELECT ?,?,?,1 FROM teacher_invites WHERE token=? AND expires>?');
   let result;
   try{
    result=await db.batch([
     create.bind(name,salt,hash,tokenHash,Date.now()),
     db.prepare('DELETE FROM teacher_invites WHERE token=?').bind(tokenHash)
    ]);
   }catch(error){
    if(String(error).includes('UNIQUE constraint failed: users.name')) throw new InputError('That username is taken. Choose another and reuse your invitation.');
    throw error;
   }
   check(result[0].meta.changes===1,'This invitation is invalid, expired or already used. Ask for a new invitation.');
   uid=result[0].meta.last_row_id;
  }else{
   const teacher=action==='/setup';
   let room;
   if(teacher)check(env.TEACHER_SETUP_KEY?.length>=24&&equal(await digest(get('key')),await digest(env.TEACHER_SETUP_KEY)),'Teacher setup unavailable.');
   else{room=await one(db,'SELECT id FROM rooms WHERE code=?',get('code').trim().toUpperCase());check(room,'Check your class code.');}
   const salt=random(16),hash=await passwordHash(password,salt);
   const insert=db.prepare(teacher?'INSERT INTO users(name,salt,hash,teacher) SELECT ?,?,?,1 WHERE NOT EXISTS(SELECT 1 FROM users WHERE teacher=1)':'INSERT INTO users(name,salt,hash,teacher) VALUES(?,?,?,0)').bind(name,salt,hash);
   const statements=[insert];
   if(room)statements.push(db.prepare('INSERT INTO members SELECT ?,id FROM users WHERE name=?').bind(room.id,name));
   let result;
   try{result=await db.batch(statements);}catch{throw new InputError('Account could not be created. Check your username and try again.');}
   check(result[0].meta.changes===1,'Teacher already provisioned.');
   uid=result[0].meta.last_row_id;
  }
  const key=random(24);
  await run(db,'DELETE FROM sessions WHERE expires<=?',Date.now());
  await run(db,'INSERT INTO sessions VALUES(?,?,?)',await digest(key),uid,Date.now()+86400000);
  headers.set('Set-Cookie','track='+key+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400');
 }else{
  check(user,'Sign in first.');
  if(action==='/logout'){await run(db,'DELETE FROM sessions WHERE token=?',token);headers.set('Set-Cookie','track=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');}
  else if(action==='/invite'){
   check(await isOwner(user,db),'Only the classroom owner can invite teachers.');
   const code=random(16);
   await db.batch([
    db.prepare('DELETE FROM teacher_invites WHERE expires<=?').bind(Date.now()),
    db.prepare('INSERT INTO teacher_invites(token,expires) VALUES(?,?)').bind(await digest(code),Date.now()+7*86400000)
   ]);
   const address=esc(url.origin+'/teacher');
   return page('<h1>Teacher invitation</h1><p>Send this page address and code privately to your colleague.</p><p><a href="'+address+'">'+address+'</a></p><p>Teacher invitation code <code>'+code+'</code></p><p>The code can be used once within seven days. Once signed in, your colleague can create a class and share its join code with students.</p>');
  }
  else if(action==='/create'){const title=get('title').trim();check(user.teacher&&title.length&&title.length<=100,'Check class name and permissions.');await run(db,'INSERT INTO rooms(owner,title,code) VALUES(?,?,?)',user.id,title,random(8).toUpperCase());}
  else if(action==='/join'){const room=await one(db,'SELECT id FROM rooms WHERE code=?',get('code').trim().toUpperCase());check(room&&!user.teacher,'Check class code.');await run(db,'INSERT OR IGNORE INTO members VALUES(?,?)',room.id,user.id);}
  else if(action==='/save'){check(!user.teacher&&stages.includes(get('stage'))&&await one(db,'SELECT 1 FROM members WHERE room=? AND student=?',get('room'),user.id),'Check class membership.');await run(db,'INSERT INTO progress VALUES(?,?,?,?,?) ON CONFLICT(room,student,stage) DO UPDATE SET done=excluded.done,help=excluded.help',get('room'),user.id,get('stage'),Number(data.has('done')),Number(data.has('help')));}
  else return page('Page unavailable.',404);
 }
 return new Response(null,{status:303,headers});
 }catch(error){return page(error instanceof InputError?esc(error.message):'Classroom temporarily unavailable. Please try again.',error instanceof InputError?400:503);}
}};

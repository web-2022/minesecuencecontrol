import {coverLimit,courseImage,coverRoute,coverExtension} from './course-cover.mjs';
import {createServer} from 'node:http';
import {randomBytes,randomUUID,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,statSync,createReadStream} from 'node:fs';
import {writeFile,unlink} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {join,extname} from 'node:path';
import {seed} from './seed.mjs';

const root=fileURLToPath(new URL('.',import.meta.url));
const directory=process.env.KGV_DATA_DIR||join(root,'data');
const uploads=join(directory,'uploads');
mkdirSync(uploads,{recursive:true,mode:0o700});
const db=new DatabaseSync(join(directory,'kgv.sqlite'));
db.exec(`
 PRAGMA journal_mode=WAL;
 PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS courses(id TEXT PRIMARY KEY,draft TEXT NOT NULL,live TEXT);
 CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY,hash TEXT NOT NULL,role TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,email TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS enrollment(email TEXT,course TEXT,PRIMARY KEY(email,course));
 CREATE TABLE IF NOT EXISTS progress(email TEXT,course TEXT,lesson TEXT,seconds REAL,complete INTEGER,visited INTEGER,PRIMARY KEY(email,course,lesson));
`);
const get=(sql,...args)=>db.prepare(sql).get(...args);
const all=(sql,...args)=>db.prepare(sql).all(...args);
const run=(sql,...args)=>db.prepare(sql).run(...args);
const parse=value=>JSON.parse(value??'null');
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fail=(status,message)=>Object.assign(new Error(message),{status});
const idPattern=/^[a-z0-9-]{1,64}$/;
const bundled={'sample-video':'clase.mp4','sample-pdf':'guia.pdf','sample-xlsx':'bloques.xlsx'};
const images=['/tajo.webp','/subterranea.webp','/bloques.webp'];
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.mp4':'video/mp4','.pdf':'application/pdf','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.xls':'application/vnd.ms-excel'};

for(const item of seed){
 const value=JSON.stringify({...item,revision:0});
 run('INSERT OR IGNORE INTO courses VALUES (?,?,?)',item.id,value,value);
}
function addUser(email,password,role){
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>200||password.length<12||password.length>256)
  throw fail(400,'Indica un correo válido y una contraseña de 12 a 256 caracteres.');
 const salt=randomBytes(16).toString('hex');
 run('INSERT INTO users VALUES (?,?,?)',email,salt+':'+scryptSync(password,salt,64).toString('hex'),role);
}
const hashToken=token=>createHash('sha256').update(token).digest('hex');
function identity(req){
 const token=req.headers.cookie?.match(/(?:^|;\s*)kgv=([a-f0-9]{64})(?:;|$)/)?.[1];
 return token?get('SELECT email,role,token FROM sessions JOIN users USING(email) WHERE token=? AND expires>?',hashToken(token),Date.now()):undefined;
}
function setCookie(req,res,token,age){
 const secure=req.socket.encrypted||process.env.KGV_HTTPS==='1';
 res.setHeader('Set-Cookie',`kgv=${token}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure?'; Secure':''}`);
}
const lessons=course=>course.modules.flatMap(module=>module.lessons);
const courseAt=(id,draft=false)=>parse(get(draft?'SELECT draft AS body FROM courses WHERE id=?':'SELECT live AS body FROM courses WHERE id=?',id)?.body);
const published=()=>all('SELECT live FROM courses WHERE live IS NOT NULL ORDER BY rowid').map(row=>parse(row.live));
const enrolled=(user,course)=>Boolean(user&&(user.role==='admin'||get('SELECT 1 FROM enrollment WHERE email=? AND course=?',user.email,course.id)));
const accessible=(user,course,lesson)=>lesson.sample||enrolled(user,course);
const lessonURL=(course,lesson,preview=false)=>'/aula?curso='+encodeURIComponent(course)+(lesson?'&leccion='+encodeURIComponent(lesson):'')+(preview?'&vista=borrador':'');
const fileURL=(course,lesson,file)=>`/archivo/${course.id}/${lesson.id}/${file.id}`;
const loginURL=path=>'/ingresar?next='+encodeURIComponent(path);
const editorURL=id=>'/admin?curso='+encodeURIComponent(id);
const short=(value,size)=>typeof value==='string'?value.trim().slice(0,size):'';
const field=(form,name)=>typeof form.get(name)==='string'?form.get(name):'';

function send(res,body,status=200,type='text/html; charset=utf-8'){
 res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store'});res.end(body);
}
function redirect(res,path){res.writeHead(303,{Location:path,'Cache-Control':'no-store'});res.end();}
function layout(title,content,user){
 return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · MineSequence Control Academy</title><link rel="stylesheet" href="/academy.css"><script type="module" src="/academy.js"></script></head><body><header><div class="wrap nav"><a href="/" class="brand"><img src="/logo.png" alt=""><span>MineSequence Control<small>ACADEMY</small></span></a><nav><a href="/#cursos">Cursos</a><a href="/aula">Aula</a>${user?.role==='admin'?'<a href="/admin">Administración</a>':''}</nav>${user?'<form method="post" action="/salir"><button class="button line">Cerrar sesión</button></form>':'<a class="button line" href="/ingresar">Ingresar</a>'}</div></header><main class="wrap workspace">${content}</main></body></html>`;
}
function loginPage(next,user){
 return layout('Ingresar',`<h1>Ingresar al aula</h1><section class="paper"><form method="post" action="/ingresar"><input type="hidden" name="next" value="${esc(next)}"><label>Correo electrónico<input type="email" name="email" required autocomplete="username"></label><label>Contraseña<input type="password" name="password" required autocomplete="current-password"></label><button class="button">Ingresar</button></form></section>`,user);
}
async function serve(req,res,path,{name,isPrivate=false}={}){
 let size;
 try{size=statSync(path).size;}catch{throw fail(404,'Archivo no disponible.');}
 const headers={'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':isPrivate?'private, no-store':'public, max-age=300','Accept-Ranges':'bytes'};
 if(name)headers['Content-Disposition']="attachment; filename*=UTF-8''"+encodeURIComponent(name).replaceAll("'",'%27');
 let [start,end,status]=[0,size-1,200];
 if(req.headers.range){
  const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if(range&&(range[1]||range[2])){
   start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
   if(range[1]&&range[2])end=Math.min(end,Number(range[2]));
  }
  if(!range||(!range[1]&&!range[2])||start>end){
   res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end();
  }
  status=206;headers['Content-Range']=`bytes ${start}-${end}/${size}`;
 }
 headers['Content-Length']=end-start+1;
 res.writeHead(status,headers);
 if(req.method==='HEAD'||!size)return res.end();
 await pipeline(createReadStream(path,{start,end}),res);
}
function checkOrigin(req){
 const origin=req.headers.origin;
 const permitted=process.env.KGV_ORIGIN||null;
 if(req.headers['sec-fetch-site']==='cross-site'||(origin&&(permitted?origin!==permitted:new URL(origin).host!==req.headers.host)))
  throw fail(403,'Origen no autorizado.');
}
async function readForm(req,limit=150_000){
 if(Number(req.headers['content-length'])>limit)throw fail(413,'La carga supera el límite permitido.');
 const chunks=[];let length=0;
 for await(const chunk of req){
  length+=chunk.length;
  if(length>limit)throw fail(413,'La carga supera el límite permitido.');
  chunks.push(chunk);
 }
 try{return await new Response(Buffer.concat(chunks),{headers:{'content-type':req.headers['content-type']||''}}).formData();}
 catch{throw fail(400,'Formulario inválido.');}
}
const attempts=new Map();
function signIn(req,res,form,user){
 const email=field(form,'email').trim().toLowerCase(),password=field(form,'password'),now=Date.now();
 if(email.length>200||password.length>256)throw fail(401,'Credenciales inválidas.');
 for(const [key,value] of attempts)if(value.until<now)attempts.delete(key);
 const attempt=attempts.get(email)||{count:0,until:now+600_000};
 if(attempt.count>=10||attempts.size>=5000)throw fail(429,'Intenta nuevamente en unos minutos.');
 const account=get('SELECT hash FROM users WHERE email=?',email);
 const [salt,stored]=(account?.hash||'kgv-no-account:'+('00'.repeat(64))).split(':');
 const matches=timingSafeEqual(scryptSync(password,salt,64),Buffer.from(stored,'hex'));
 if(!account||!matches){attempt.count++;attempts.set(email,attempt);throw fail(401,'El correo o la contraseña no coinciden.');}
 attempts.delete(email);
 const token=randomBytes(32).toString('hex'),age=604800;
 run('DELETE FROM sessions WHERE expires<=?',now);
 if(user)run('DELETE FROM sessions WHERE token=?',user.token);
 run('INSERT INTO sessions VALUES (?,?,?)',hashToken(token),email,now+age*1000);
 setCookie(req,res,token,age);
 const next=field(form,'next');
 return redirect(res,/^\/(aula|admin)(\?[^\r\n]*)?$/.test(next)?next:'/aula');
}

async function route(req,res){
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
 res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' https:; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 const url=new URL(req.url,'http://localhost'),path=url.pathname,user=identity(req);
 if(req.method==='POST'){
  checkOrigin(req);
  if(path.startsWith('/admin/')&&user?.role!=='admin')throw fail(403,'Panel reservado a administradores.');
  const form=await readForm(req,path==='/admin/guardar'?100*1024**2:150_000);
  if(path==='/ingresar')return signIn(req,res,form,user);
  if(path==='/salir'){
   if(user)run('DELETE FROM sessions WHERE token=?',user.token);
   setCookie(req,res,'',0);return redirect(res,'/');
  }
  if(path==='/avance')return progress(res,form,user);
  if(path==='/admin/guardar')return saveCourse(res,form);
  if(path==='/admin/alumno')return enroll(res,form);
  throw fail(404,'Página no encontrada.');
 }
 if(!['GET','HEAD'].includes(req.method))throw fail(405,'Método no disponible.');
 if(path==='/ingresar')return send(res,loginPage(url.searchParams.get('next')||'/aula',user));
 if(path==='/aula')return send(res,classroom(url,user,req.method==='GET'));
 if(path==='/admin'){
  if(!user)return redirect(res,loginURL('/admin'));
  if(user.role!=='admin')throw fail(403,'Panel reservado a administradores.');
  return send(res,admin(url,user));
 }
 if(path==='/api/cursos'){
  const list=published().map(course=>({id:course.id,title:course.title,description:course.description,materials:course.materials,image:courseImage(course),area:course.area,
   modules:course.modules.map(module=>module.title),sample:course.modules.flatMap(module=>module.lessons).find(lesson=>lesson.sample)?.id}));
  return send(res,JSON.stringify(list),200,'application/json; charset=utf-8');
 }
 const coverMatch=coverRoute.exec(path);
 if(coverMatch){
  const [,id,key]=coverMatch;
  const live=courseAt(id)?.cover, isPublic=live?.id===key;
  const cover=isPublic?live:user?.role==='admin'?courseAt(id,true)?.cover:null;
  if(!cover||cover.id!==key)throw fail(404,'Portada no disponible.');
  return serve(req,res,join(uploads,cover.id+cover.ext),{isPrivate:!isPublic});
 }
 if(path.startsWith('/archivo/'))return media(req,res,path,user);
 const asset=path==='/'?'index.html':path.slice(1);
 if(!/^[a-z-]+\.(html|js|css|webp|png)$/.test(asset))throw fail(404,'Página no encontrada.');
 return serve(req,res,join(root,'public',asset));
}

async function media(req,res,path,user){
 const [, ,courseId,lessonId,fileId,...rest]=path.split('/');
 if(rest.length)throw fail(404,'Archivo no disponible.');
 for(const isDraft of user?.role==='admin'?[false,true]:[false]){
  const course=courseAt(courseId,isDraft),lesson=course&&lessons(course).find(item=>item.id===lessonId);
  if(!lesson||!accessible(user,course,lesson))continue;
  const video=lesson.videoFile?.id===fileId;
  const file=video?lesson.videoFile:lesson.files.find(item=>item.id===fileId);
  if(!file)continue;
  const disk=Object.hasOwn(bundled,file.id)?join(root,'media',bundled[file.id]):join(uploads,file.id+file.ext);
  return serve(req,res,disk,{name:video?undefined:file.name,isPrivate:true});
 }
 throw fail(404,'Archivo no disponible.');
}
function progress(res,form,user){
 if(!user)throw fail(401,'Inicia sesión para guardar tu avance.');
 const course=courseAt(field(form,'curso')),lesson=course&&lessons(course).find(item=>item.id===field(form,'leccion'));
 if(!lesson||!accessible(user,course,lesson))throw fail(403,'Lección sin acceso.');
 const completed=field(form,'completa')==='1'?1:0,seconds=Number(field(form,'segundos'));
 if(!Number.isFinite(seconds)||seconds<0||seconds>86400)throw fail(400,'Avance inválido.');
 run(`INSERT INTO progress VALUES (?,?,?,?,?,?) ON CONFLICT(email,course,lesson) DO UPDATE SET
  seconds=CASE WHEN excluded.complete=1 THEN progress.seconds ELSE excluded.seconds END,
  complete=MAX(progress.complete,excluded.complete),visited=excluded.visited`,user.email,course.id,lesson.id,seconds,completed,Date.now());
 return completed?redirect(res,lessonURL(course.id,lesson.id)):send(res,'OK',200,'text/plain');
}
function enroll(res,form){
 const id=field(form,'curso'),email=field(form,'email').trim().toLowerCase();
 if(!courseAt(id,true))throw fail(404,'Curso no encontrado.');
 db.exec('BEGIN IMMEDIATE');
 try{
  if(!get('SELECT 1 FROM users WHERE email=?',email))addUser(email,field(form,'password'),'student');
  run('INSERT OR IGNORE INTO enrollment VALUES (?,?)',email,id);
  db.exec('COMMIT');
 }catch(problem){db.exec('ROLLBACK');throw problem;}
 return redirect(res,editorURL(id)+'&estado=matricula');
}

function classroom(url,user,track){
 const id=url.searchParams.get('curso'),preview=url.searchParams.get('vista')==='borrador';
 if(preview&&user?.role!=='admin')throw fail(403,'Vista previa reservada.');
 if(!id){
  const list=published().filter(course=>enrolled(user,course)||lessons(course).some(lesson=>lesson.sample));
  return layout('Aula',`<h1>Aula</h1>${user?'':'<p>Ingresa para acceder a tus cursos y guardar tu avance.</p><a class="button" href="/ingresar">Ingresar</a>'}${list.map(course=>`<article class="paper"><h2>${esc(course.title)}</h2><p>${esc(course.description)}</p><a href="${esc(lessonURL(course.id))}">Abrir o retomar curso</a></article>`).join('')}`,user);
 }
 const course=courseAt(id,preview);
 if(!course)throw fail(404,'Curso no encontrado.');
 const items=lessons(course),requested=url.searchParams.get('leccion');
 const previous=user&&!preview?all('SELECT * FROM progress WHERE email=? AND course=? ORDER BY visited DESC',user.email,id):[];
 const allowed=item=>accessible(user,course,item);
 const lesson=requested?items.find(item=>item.id===requested):
  items.find(item=>item.id===previous[0]?.lesson&&allowed(item))||items.find(allowed);
 if(requested&&!lesson)throw fail(404,'Lección no encontrada.');
 const canView=lesson&&allowed(lesson),save=Boolean(canView&&user&&!preview);
 const saved=previous.find(row=>row.lesson===lesson?.id);
 if(save&&track)run('INSERT INTO progress VALUES (?,?,?,?,?,?) ON CONFLICT(email,course,lesson) DO UPDATE SET visited=excluded.visited',user.email,id,lesson.id,0,0,Date.now());
 const nav=course.modules.map(module=>`<h3>${esc(module.title)}</h3>${module.lessons.map(item=>allowed(item)?
  `<p><a href="${esc(lessonURL(id,item.id,preview))}"${lesson?.id===item.id?' aria-current="page"':''}>${esc(item.title)}${previous.some(row=>row.lesson===item.id&&row.complete)?' ✓':''}</a></p>`:
  `<p>${esc(item.title)} · Matrícula requerida</p>`).join('')}`).join('');
 const done=previous.filter(row=>row.complete&&items.some(item=>item.id===row.lesson)).length;
 const login=loginURL(lessonURL(id,requested));
 const player=canView?videoPlayer(course,lesson):'';
 return layout(course.title,`<p class="kicker">${preview?'Vista previa del alumno':'Aula'}</p><h1>${esc(course.title)}</h1><div class="study">
 <aside class="paper"><h2>Temario</h2>${save?`<p>${done} de ${items.length} lecciones completadas</p>`:''}${nav}</aside>
 <article class="paper"${save?` data-course="${esc(id)}" data-lesson="${esc(lesson.id)}" data-seconds="${saved?.seconds??0}"`:''}>
 ${canView?`<h2>${esc(lesson.title)}</h2>${player}<p>${esc(lesson.text)}</p>
 ${lesson.files.length?`<h3>Material descargable</h3><ul>${lesson.files.map(file=>`<li><a download href="${esc(fileURL(course,lesson,file))}">${esc(file.name)}</a></li>`).join('')}</ul>`:''}
 ${save?`<form method="post" action="/avance"><input type="hidden" name="curso" value="${esc(id)}"><input type="hidden" name="leccion" value="${esc(lesson.id)}"><input type="hidden" name="completa" value="1"><button class="button"${saved?.complete?' disabled':''}>${saved?.complete?'Lección completada':'Marcar como completada'}</button></form>`:''}`:
 `<h2>Acceso al curso</h2><p>${user?'La administración debe habilitar tu matrícula.':'Ingresa con tu cuenta para acceder a las lecciones privadas.'}</p>${user?'':`<a class="button" href="${esc(login)}">Ingresar</a>`}`}</article></div>`,user);
}
function videoPlayer(course,lesson){
 const src=lesson.videoFile?fileURL(course,lesson,lesson.videoFile):lesson.video;
 if(!src)return '';
 return lesson.embed?`<iframe src="${esc(src)}" title="Video de la lección" loading="lazy" allowfullscreen></iframe>`:
  `<video src="${esc(src)}" controls preload="metadata"></video>`;
}
function videoLink(value){
 let url;
 try{url=new URL(value);}catch{throw fail(400,'Enlace de video inválido.');}
 if(url.protocol!=='https:')throw fail(400,'El enlace debe usar HTTPS.');
 const youtube=url.hostname==='youtu.be'?url.pathname.split('/')[1]:
  ['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname)?url.searchParams.get('v')||url.pathname.split('/')[2]:'';
 if(/^[\w-]{11}$/.test(youtube||''))return {video:'https://www.youtube-nocookie.com/embed/'+youtube,embed:true};
 const vimeo=['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(url.hostname)?url.pathname.split('/').at(-1):'';
 if(/^\d+$/.test(vimeo))return {video:'https://player.vimeo.com/video/'+vimeo,embed:true};
 if(/\.mp4$/i.test(url.pathname))return {video:url.href};
 throw fail(400,'Usa un enlace de YouTube, Vimeo o MP4.');
}
async function saveFile(file,kind,created){
 if(kind==='cover'&&file.size>coverLimit)throw fail(413,'La portada admite hasta 5 MB.');
 const bytes=Buffer.from(await file.slice(0,16).arrayBuffer());
 const ext=kind==='cover'?'.'+coverExtension(bytes):extname(file.name).toLowerCase();
 const signatures={'.mp4':bytes.subarray(4,8).toString()==='ftyp','.pdf':bytes.subarray(0,5).toString()==='%PDF-',
  '.xlsx':bytes.subarray(0,2).toString()==='PK','.xls':bytes.subarray(0,4).toString('hex')==='d0cf11e0'};
 const types=kind==='video'?['.mp4']:['.pdf','.xlsx','.xls'];
 if(kind==='cover'?ext==='.' : !types.includes(ext)||!signatures[ext])
  throw fail(400,kind==='cover'?'La portada debe ser JPG, PNG o WebP.':'Formato de archivo inválido.');
 const id=randomUUID(),path=join(uploads,id+ext);
 await writeFile(path,Buffer.from(await file.arrayBuffer()),{flag:'wx',mode:0o600});
 created.push(path);
 return {id,ext,name:file.name.slice(0,200)};
}
async function saveCourse(res,form){
 const id=field(form,'curso'),previous=id?courseAt(id,true):undefined;
 if(id&&!previous)throw fail(404,'Curso no encontrado.');
 if(previous&&String(previous.revision)!==field(form,'revision'))throw fail(409,'Abre la edición más reciente del curso.');
 let structure;
 try{structure=JSON.parse(field(form,'estructura'));}catch{throw fail(400,'Estructura del curso inválida.');}
 if(!Array.isArray(structure)||structure.length>50)throw fail(400,'El curso admite hasta 50 módulos.');
 const course={id:id||randomUUID(),revision:(previous?.revision??0)+1,title:short(field(form,'titulo'),180),
  area:short(field(form,'area'),100),description:short(field(form,'descripcion'),2500),materials:short(field(form,'materiales'),1500),
  image:images.includes(field(form,'imagen'))?field(form,'imagen'):images[0],modules:[]};
 if(!course.title||!course.area)throw fail(400,'Completa el título y el área.');
 const keys=new Set(),created=[];
 function record(item){
  const title=short(item?.title,150);
  if(!title||!idPattern.test(item.id)||keys.has(item.id))throw fail(400,'Completa el título y revisa la estructura.');
  keys.add(item.id);return {id:item.id,title};
 }
 try{
  const cover=form.get('portada');
  if(cover?.size)course.cover=await saveFile(cover,'cover',created);
  else if(previous?.cover&&field(form,'quitarPortada')!=='1')course.cover=previous.cover;
  for(const raw of structure){
   const module={...record(raw),lessons:[]};
   if(!Array.isArray(raw.lessons)||raw.lessons.length>50)throw fail(400,'Cada módulo admite hasta 50 lecciones.');
   for(const item of raw.lessons){
    const old=previous&&lessons(previous).find(value=>value.id===item?.id);
    const lesson={...record(item),text:short(item.text,20000),sample:item.sample===true,
     files:(old?.files??[]).filter(file=>!Array.isArray(item.remove)||!item.remove.includes(file.id))};
    const video=form.get('v-'+lesson.id);
    if(video?.size)lesson.videoFile=await saveFile(video,'video',created);
    else if(short(item.video,2000))Object.assign(lesson,videoLink(short(item.video,2000)));
    else if(old&&!item.clear)for(const key of ['videoFile','video','embed'])if(old[key])lesson[key]=old[key];
    for(const file of form.getAll('f-'+lesson.id))if(file?.size)lesson.files.push(await saveFile(file,'material',created));
    module.lessons.push(lesson);
   }
   course.modules.push(module);
  }
  const body=JSON.stringify(course),live=field(form,'accion')==='publicar';
  if(previous){
   const result=live?run('UPDATE courses SET draft=?,live=? WHERE id=? AND draft=?',body,body,id,JSON.stringify(previous)):
    run('UPDATE courses SET draft=? WHERE id=? AND draft=?',body,id,JSON.stringify(previous));
   if(!result.changes)throw fail(409,'El curso cambió durante la carga. Abre la edición más reciente.');
  }else run('INSERT INTO courses VALUES (?,?,?)',course.id,body,live?body:null);
  return redirect(res,editorURL(course.id)+'&estado='+(live?'publicado':'guardado'));
 }catch(problem){await Promise.allSettled(created.map(path=>unlink(path)));throw problem;}
}
function admin(url,user){
 const id=url.searchParams.get('curso');
 const entries=all('SELECT draft,live FROM courses ORDER BY rowid').map(row=>({course:parse(row.draft),published:Boolean(row.live)}));
 const course=id?courseAt(id,true):null;
 if(id&&!course)throw fail(404,'Curso no encontrado.');
 const draft=course||{id:'',revision:0,title:'',area:'',description:'',materials:'',image:images[0],modules:[]};
 const status={publicado:'Curso publicado.',guardado:'Borrador guardado.',matricula:'Acceso habilitado.'}[url.searchParams.get('estado')];
 return layout('Administración',`<h1>Administración de cursos</h1><div class="study"><aside class="paper"><a class="button" href="/admin">Crear curso</a>
 ${entries.map(({course:item,published:isLive})=>`<p><a href="${esc(editorURL(item.id))}">${esc(item.title)}</a><br><small>${isLive?'Publicado':'Borrador'}</small></p>`).join('')}</aside>
 <div><section class="paper"><h2>${course?'Editar curso':'Nuevo curso'}</h2>${status?`<p role="status">${esc(status)}</p>`:''}
 ${course?`<a href="${esc(lessonURL(id,null,true))}">Vista previa del alumno</a>`:''}
 <form id="editor" class="editor" method="post" action="/admin/guardar" enctype="multipart/form-data">
 <input name="curso" type="hidden" value="${esc(draft.id)}"><input name="revision" type="hidden" value="${draft.revision}">
 <input name="estructura" id="structure" type="hidden" value="${esc(JSON.stringify(draft.modules))}">
 <label>Título<input name="titulo" required value="${esc(draft.title)}"></label><label>Área<input name="area" required value="${esc(draft.area)}"></label>
 <label>Portada predeterminada<select name="imagen">${images.map((image,index)=>`<option value="${image}"${image===draft.image?' selected':''}>${['Tajo abierto','Mina subterránea','Modelo de bloques'][index]}</option>`).join('')}</select></label>
 ${draft.cover?`<p>Portada actual</p><img class="course-cover-preview" src="${esc(courseImage(draft))}" alt="Portada del curso">
 <label class="cover-removal"><input type="checkbox" name="quitarPortada" value="1"> Usar la portada predeterminada</label>`:''}
 <label>Subir imagen de portada<input type="file" name="portada" accept="image/jpeg,image/png,image/webp" aria-describedby="cover-help"></label>
 <small id="cover-help">JPG, PNG o WebP. Máximo 5 MB.</small>
 <img class="course-cover-preview" id="new-cover-preview" alt="Vista previa de la imagen seleccionada" hidden>
 <label>Resultados de aprendizaje<textarea name="descripcion">${esc(draft.description)}</textarea></label><label>Materiales<textarea name="materiales">${esc(draft.materials)}</textarea></label>
 <h3>Módulos y lecciones</h3><div id="modules"></div><button class="button line" id="add-module" type="button">Añadir módulo</button>
 <div class="form-row"><button class="button line" name="accion" value="borrador">Guardar borrador</button><button class="button" name="accion" value="publicar">Publicar</button></div></form></section>
 ${course?`<section class="paper"><h2>Matricular alumno</h2><form method="post" action="/admin/alumno"><input name="curso" type="hidden" value="${esc(id)}">
 <label>Correo electrónico<input name="email" type="email" required></label><label>Contraseña inicial para cuentas nuevas<input name="password" type="password" minlength="12" autocomplete="new-password"></label>
 <button class="button">Habilitar acceso</button></form></section>`:''}</div></div>`,user);
}

if(process.argv[2]==='crear-admin'){
 const email=(process.argv[3]||'').trim().toLowerCase();
 let password='';
 for await(const chunk of process.stdin)password+=chunk;
 try{addUser(email,password.replace(/\r?\n$/,''),'admin');console.log('Administrador creado.');}
 catch(problem){console.error(problem.message);process.exitCode=1;}
}else{
 const server=createServer((req,res)=>route(req,res).catch(problem=>{
  if(res.headersSent){res.destroy();return;}
  if(!problem.status)console.error(problem);
  send(res,layout('Aviso',`<h1>Aviso</h1><p class="error">${esc(problem.status?problem.message:'Ocurrió un error al procesar la solicitud.')}</p><a href="/">Volver al inicio</a>`),problem.status||500);
 }));
 server.listen(Number(process.env.PORT)||3000,'0.0.0.0');
}

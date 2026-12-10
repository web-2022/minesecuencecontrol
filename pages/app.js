import {apiFetch,sessionKey} from './api.js';
const root='/minesecuencecontrol/';
const supabase='https://xhlizfhxkmjvcpnmabjn.supabase.co/auth/v1';
const publicKey='sb_publishable_WcZxDr83lXj7qH7sMKSmHw_vfAb26he'; // Supabase publishable key
const pendingKey='minesequence.student.pkce';
const parameters=new URLSearchParams(location.search);
const page=parameters.get('pagina');
const entrance='/alumnos/ingresar';

function localURL(path){
 const url=new URL(path,location.origin);
 if(url.origin!==location.origin)return root;
 if(url.pathname==='/')return root+url.hash;
 if(!['/aula','/admin',entrance].includes(url.pathname))return root;
 url.searchParams.set('pagina',url.pathname.slice(1));
 return root+'?'+url.searchParams.toString();
}
function assetURL(path){return root+'pages/'+path.replace(/^\//,'');}
function safeRoute(path){
 if(typeof path!=='string'||!/^\/(aula|admin)(?:\?[^\r\n]*)?$/.test(path))return '/aula';
 return path;
}
function localLogin(next='/aula'){location.assign(localURL(entrance+'?next='+encodeURIComponent(safeRoute(next))));}

function normalize(container){
 for(const link of container.querySelectorAll('a[href]')){
  const path=link.getAttribute('href');
  if(path.startsWith('/archivo/')){
   link.dataset.academyFile=path;
   link.href=root+'#material';
  }else if(path.startsWith('/')&&!path.startsWith(root)){
   const address=path.startsWith('/signin-with-chatgpt')?entrance:path;
   link.href=localURL(address);
   link.removeAttribute('target');
  }
 }
 for(const img of container.querySelectorAll('img[src^="/"]')){
  const path=img.getAttribute('src');
  if(path.startsWith('/portada/')){
   img.dataset.academyCover=path;
   img.src=assetURL('/tajo.webp');
  }else if(!path.startsWith(root))img.src=assetURL(path);
 }
}

function message(text){
 const element=document.createElement('p');
 element.textContent=text; element.className='paper'; element.setAttribute('role','status');
 document.querySelector('main')?.prepend(element);
}
function download(blob,name){
 const href=URL.createObjectURL(blob);
 const link=document.createElement('a');link.href=href;link.download=name;
 link.click();setTimeout(()=>URL.revokeObjectURL(href),30000);
}
async function hydrateVideo(){
 const video=document.querySelector('video[data-academy-src]');
 if(!video)return;
 try{
  const response=await apiFetch(video.dataset.academySrc);
  if(!response.ok)throw new Error();
  const blob=URL.createObjectURL(await response.blob());
  if(video.isConnected)video.src=blob;
  addEventListener('pagehide',()=>URL.revokeObjectURL(blob),{once:true});
 }catch{message('No se pudo cargar el video. Revisa tu sesión y la matrícula.');}
}

async function hydrateCovers(){
 const images=document.querySelectorAll('img[data-academy-cover]');
 await Promise.all([...images].map(async image=>{
  try{
   const response=await apiFetch(image.dataset.academyCover);
   if(!response.ok)return;
   const url=URL.createObjectURL(await response.blob());
   image.src=url;
   addEventListener('pagehide',()=>URL.revokeObjectURL(url),{once:true});
  }catch{ /* Keep the built-in cover when an upload is unavailable. */ }
 }));
}
function importView(markup){
 const doc=new DOMParser().parseFromString(markup,'text/html');
 const incoming=doc.querySelector('main');
 if(!incoming)throw new Error('No se pudo abrir la página.');
 const existing=document.querySelector('main');
 const header=doc.querySelector('header');
 if(header){normalize(header);document.querySelector('header')?.replaceWith(header);}
 normalize(incoming);
 for(const video of incoming.querySelectorAll('video[src^="/archivo/"]')){
  video.dataset.academySrc=video.getAttribute('src');video.removeAttribute('src');
 }
 existing.replaceWith(incoming);
 if(doc.title)document.title=doc.title;
}
function loginView(next=safeRoute(parameters.get('next'))){
 const main=document.querySelector('main');
 const administrator=next.startsWith('/admin');
 main.className='wrap workspace';
 main.innerHTML='<h1></h1><section class="paper"><p></p><button class="button" id="google-login" type="button">Continuar con Google</button></section>';
 main.querySelector('h1').textContent=administrator?'Panel de administración':'Ingresar al aula';
 main.querySelector('p').textContent=administrator?'Ingresa con el correo de Google de la cuenta propietaria de la academia.':'Usa la cuenta de Google asociada a tu matrícula.';
 document.querySelector('#google-login').addEventListener('click',event=>{
  const button=event.currentTarget;
  button.disabled=true;
  startGoogle(next).catch(()=>{button.disabled=false;message('No se pudo iniciar el acceso con Google. Inténtalo de nuevo.');});
 });
}
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
async function startGoogle(next){
 const verifier=encode(crypto.getRandomValues(new Uint8Array(32)));
 const challenge=encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
 const redirectTo=new URL(root,location.origin).href;
 sessionStorage.setItem(pendingKey,JSON.stringify({verifier,next,time:Date.now()}));
 const authorize=new URL(supabase+'/authorize');
 authorize.search=new URLSearchParams({provider:'google',redirect_to:redirectTo,code_challenge:challenge,code_challenge_method:'s256'});
 if(next.startsWith('/admin'))authorize.searchParams.set('prompt','select_account');
 location.assign(authorize.href);
}
async function finishGoogle(){
 const pending=JSON.parse(sessionStorage.getItem(pendingKey)||'null');
 sessionStorage.removeItem(pendingKey);
 const next=safeRoute(pending?.next);
 history.replaceState(null,'',localURL(entrance+'?next='+encodeURIComponent(next)));
 loginView(next);
 const code=parameters.get('code');
 if(!pending||Date.now()-pending.time>600000||!code||code.length>512)throw new Error();
 const response=await fetch(supabase+'/token?grant_type=pkce',{
  method:'POST',headers:{apikey:publicKey,'Content-Type':'application/json'},
  body:JSON.stringify({auth_code:code,code_verifier:pending.verifier})
 });
 const result=await response.json();
 if(!response.ok||!/^[\w.-]{1,4000}$/.test(result.access_token??''))throw new Error();
 sessionStorage.setItem(sessionKey,result.access_token);
 location.replace(localURL(safeRoute(pending.next)));
}
async function loadView(path){
 const response=await apiFetch(path);
 if(response.status===403&&path.startsWith('/admin')){
  loginView(path);
  message('Esta cuenta no tiene acceso de administrador. Elige la cuenta propietaria.');
  return false;
 }
 if(response.headers.get('X-Academy-Location')||response.status===401){localLogin(path);return false;}
 if(!response.ok)throw new Error(response.status===403?'Esta cuenta no tiene permiso para acceder a esa página.':'No se pudo cargar la página.');
 importView(await response.text());
 return true;
}

document.addEventListener('click',async event=>{
 const link=event.target.closest('a[data-academy-file]');
 if(!link)return;
 event.preventDefault();
 try{
  const response=await apiFetch(link.dataset.academyFile);
  if(!response.ok)throw new Error();
  download(await response.blob(),link.textContent.trim()||'material');
 }catch{message('El archivo no está disponible para esta sesión.');}
});
document.addEventListener('submit',async event=>{
 const form=event.target;
 if(!(form instanceof HTMLFormElement)||event.defaultPrevented)return;
 const action=form.getAttribute('action');
 if(action==='/alumnos/salir'){
  event.preventDefault();
  sessionStorage.removeItem(sessionKey);
  location.assign(root);
  return;
 }
 if(!['/avance','/admin/guardar','/admin/alumno'].includes(action))return;
 event.preventDefault();
 const fields=new FormData(form,event.submitter??undefined);
 const button=event.submitter;
 if(button)button.disabled=true;
 try{
  const response=await apiFetch(action,{method:'POST',body:action==='/admin/guardar'?fields:new URLSearchParams(fields)});
  if(response.status===401){localLogin();return;}
  if(!response.ok){
   const html=new DOMParser().parseFromString(await response.text(),'text/html');
   throw new Error(html.querySelector('p')?.textContent||'No se pudo guardar. Vuelve a intentarlo.');
  }
  const target=response.headers.get('X-Academy-Location');
  if(target)location.assign(localURL(target));
  else message('Cambios guardados.');
 }catch(error){message(error.message||'No se pudo guardar. Revisa tu sesión o vuelve a intentarlo.');}
 finally{if(button)button.disabled=false;}
});

try{
 normalize(document);
 if(parameters.has('code')||parameters.has('error')){
  loginView();
  await finishGoogle();
 }else if(page==='alumnos/ingresar'){loginView();}
 else if(page==='aula'||page==='admin'){
  const query=new URLSearchParams(parameters);query.delete('pagina');
  const path='/'+page+(query.size?'?'+query:'');
  const main=document.querySelector('main');
  main.className='wrap workspace';
  main.replaceChildren();
  if(page==='admin'&&!sessionStorage.getItem(sessionKey)){loginView(path);}
  else if(await loadView(path)){
   await import('./academy.js');
   await Promise.all([hydrateCovers(),hydrateVideo()]);
  }
 }else{
  normalize(document);
  await import('./academy.js');
  normalize(document);
  await hydrateCovers();
 }
}catch(error){
 if(parameters.has('code')||parameters.has('error'))message('No se pudo completar el acceso con Google. Vuelve a intentarlo.');
 else message(error.message||'No se pudo abrir la academia.');
}

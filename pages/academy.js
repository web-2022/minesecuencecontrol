import {apiFetch} from './api.js';
import {mountModel} from './model.js';
mountModel();
const esc = value => String(value ?? '').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const catalog=document.querySelector('#catalog');
if(catalog){
 try{
  const response=await apiFetch('/api/cursos');
  if(!response.ok)throw new Error();
  const courses=await response.json();
  catalog.innerHTML=courses.map(course=>`<article class="card"><img src="${esc(course.image)}" alt="" loading="lazy"><div class="card-inner"><p class="kicker">${esc(course.area)}</p><h3>${esc(course.title)}</h3><p>${esc(course.description)}</p><details><summary>Temario y materiales</summary><ul>${course.modules.map(title=>`<li>${esc(title)}</li>`).join('')}</ul><p>${esc(course.materials)}</p></details><a class="button" href="/aula?curso=${encodeURIComponent(course.id)}${course.sample?'&leccion='+encodeURIComponent(course.sample):''}">${course.sample?'Ver lección de muestra':'Abrir curso'}</a></div></article>`).join('');
 }catch{catalog.textContent='El catálogo no está disponible en este momento.';}
}
const scenario=document.querySelector('#scenario');
if(scenario){
 const update=()=>{document.querySelector('#estimate').textContent=scenario.value==='north'?
 '100.000 t · 0,58 % Cu estimado, reasignando 10.000 t al Norte.':
 '100.000 t · 0,63 % Cu estimado, incorporando 15.000 t de acopio a 0,88 % Cu.';};
 scenario.addEventListener('change',update);update();
}
const study=document.querySelector('[data-course][data-lesson]');
const video=study?.querySelector('video');
if(video){
 let saved=Number(study.dataset.seconds);
 video.addEventListener('loadedmetadata',()=>{if(saved>0&&saved<video.duration)video.currentTime=saved;},{once:true});
 function persist(force){
  const current=video.currentTime;
  if(current===saved||(!force&&Math.abs(current-saved)<8))return;
  saved=current;
  apiFetch('/avance',{method:'POST',keepalive:true,body:new URLSearchParams({curso:study.dataset.course,leccion:study.dataset.lesson,segundos:String(current)})}).catch(()=>{});
 }
 video.addEventListener('timeupdate',()=>persist(false));
 video.addEventListener('pause',()=>persist(true));
 window.addEventListener('pagehide',()=>persist(true));
}
const form=document.querySelector('#editor');
if(form){
 const coverInput=form.querySelector('[name="portada"]'),coverPreview=document.querySelector('#new-cover-preview');
 let coverObjectURL;
 coverInput?.addEventListener('change',()=>{
  if(coverObjectURL)URL.revokeObjectURL(coverObjectURL);
  const image=coverInput.files[0];
  coverInput.setCustomValidity(image?.size>5*1024*1024?'La portada admite hasta 5 MB.':'');
  coverPreview.hidden=!image||!coverInput.validity.valid;
  if(coverPreview.hidden){coverPreview.removeAttribute('src');return;}
  coverObjectURL=URL.createObjectURL(image);
  coverPreview.src=coverObjectURL;
 });

 const structure=document.querySelector('#structure'), modules=document.querySelector('#modules');
 const create=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
 function button(text,callback){
  const element=create('button',text);element.className='button line';element.type='button';element.addEventListener('click',callback);return element;
 }
 function input(parent,title,tag,properties){
  const label=create('label',title),element=Object.assign(create(tag),properties);
  label.append(element);parent.append(label);return element;
 }
 function section(parent,item,placeholder){
  const element=create('details'),summary=create('summary',item.title||placeholder),controls=create('div');
  element.dataset.id=item.id;element.open=!item.title;controls.className='form-row';
  controls.append(button('Subir',()=>element.previousElementSibling?.before(element)),
    button('Bajar',()=>element.nextElementSibling?.after(element)),
    button('Quitar',()=>{if(confirm('¿Quitar del borrador?'))element.remove();}));
  element.append(summary,controls);
  const title=input(element,'Título','input',{className:'title',value:item.title||'',maxLength:150});
  title.addEventListener('input',()=>{summary.textContent=title.value||placeholder;});
  parent.append(element);return element;
 }
 function addLesson(parent,item={id:crypto.randomUUID()}){
  const lesson=section(parent,item,'Nueva lección');
  input(lesson,'Contenido','textarea',{className:'text',value:item.text||''});
  input(lesson,'Lección abierta','input',{className:'sample',type:'checkbox',checked:Boolean(item.sample)});
  if(item.video||item.videoFile){
   lesson.append(create('p','Video guardado: '+(item.videoFile?.name||item.video)));
   input(lesson,'Quitar video guardado','input',{className:'clear',type:'checkbox'});
  }
  input(lesson,'Enlace nuevo a video','input',{className:'video',type:'url'});
  input(lesson,'Subir video MP4','input',{name:'v-'+item.id,accept:'.mp4',type:'file'});
  input(lesson,'Adjuntar PDF o Excel','input',{name:'f-'+item.id,accept:'.pdf,.xlsx,.xls',type:'file',multiple:true});
  for(const attachment of item.files||[])input(lesson,'Quitar '+attachment.name,'input',{className:'remove',type:'checkbox',value:attachment.id});
 }
 function addModule(item={id:crypto.randomUUID(),lessons:[]}){
  const module=section(modules,item,'Nuevo módulo'),children=create('div');
  children.className='lessons';module.append(children,button('Añadir lección',()=>addLesson(children)));
  for(const lesson of item.lessons)addLesson(children,lesson);
 }
 for(const module of JSON.parse(structure.value))addModule(module);
 document.querySelector('#add-module').addEventListener('click',()=>addModule());
 form.addEventListener('submit',event=>{
  const records=[...modules.children].map(module=>({
   id:module.dataset.id,title:module.querySelector('.title').value,
   lessons:[...module.querySelector('.lessons').children].map(lesson=>({
    id:lesson.dataset.id,title:lesson.querySelector('.title').value,text:lesson.querySelector('.text').value,
    sample:lesson.querySelector('.sample').checked,video:lesson.querySelector('.video').value,
    clear:Boolean(lesson.querySelector('.clear')?.checked),remove:[...lesson.querySelectorAll('.remove:checked')].map(input=>input.value)
   }))
  }));
  if(records.some(module=>!module.title.trim()||module.lessons.some(lesson=>!lesson.title.trim()))){
   event.preventDefault();alert('Completa los títulos de módulos y lecciones.');return;
  }
  structure.value=JSON.stringify(records);
 });
}

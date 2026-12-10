const faceData = {
 Frontal:['Ley media','0,64 % Cu',0,0],
 Derecha:['Tonelaje mineralizado','28,5 Mt',-Math.PI/2,0],
 Izquierda:['Metal principal','Cobre (Cu)',Math.PI/2,0],
 Posterior:['Cobre contenido','182.400 t Cu',Math.PI,0],
 Superior:['Tamaño de bloque','10 × 10 × 5 m',0,Math.PI/2],
 Inferior:['Ley de corte ilustrativa','0,25 % Cu',0,-Math.PI/2]
};
const palette=['#537985','#2f9d93','#a9825e','#e69861'];
const formatter=new Intl.NumberFormat('es-CL',{minimumFractionDigits:2,maximumFractionDigits:2});
const blocks=new Map();
for(let x=-4;x<=4;x++)for(let y=-2;y<=2;y++)for(let z=-3;z<=3;z++){
 if((x/5)**2+(y/3.05)**2+(z/4)**2>1.03)continue;
 const grade=Math.max(.08,.17+.82*Math.exp(-((x-y*.85)**2+(z+y*.6)**2)/8)+.1*Math.cos(x*17+y*9+z*11));
 blocks.set([x,y,z].join(),{point:[x,y,z],grade,color:palette[[.25,.5,.8].filter(limit=>grade>=limit).length]});
}
const planes=[[1,2],[0,2],[0,1]];
const surfaces=[];
for(const block of blocks.values())for(const [axis,[u,v]] of planes.entries())for(const sign of [-1,1]){
 const neighbor=[...block.point],normal=[0,0,0];
 neighbor[axis]+=sign;
 if(blocks.has(neighbor.join()))continue;
 normal[axis]=sign;
 const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>{
  const point=[...block.point];
  point[axis]+=.47*sign;point[u]+=.47*a;point[v]+=.47*b;
  return point;
 });
 surfaces.push({block,normal,corners});
}
export function mountModel(){
 const canvas=document.querySelector('#blocks');
 if(!canvas)return;
 const ctx=canvas.getContext('2d');
 const face=document.querySelector('#face'), faceText=document.querySelector('#face-data'), blockText=document.querySelector('#block-data');
 const toggle=document.querySelector('#rotate'), picture=document.querySelector('#scene'), caption=document.querySelector('#caption');
 const info=document.querySelector('.viewer .model-info'), motion=matchMedia('(prefers-reduced-motion: reduce)');
 let yaw=-.54,pitch=.4,active=false,spinning=!motion.matches,polygons=[],selected,gesture,frame,last;
 function updateSpin(){toggle.textContent=spinning?'Pausar giro':'Reanudar giro';}
 function pause(){spinning=false;updateSpin();}
 function updateFace(){const [name,value]=faceData[face.value];faceText.textContent=name+' · '+value;}
 function draw(){
  if(!ctx)return;
  const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  function transform([x,y,z]){const depth=z*cy-x*sy;return [x*cy+z*sy,y*cp-depth*sp,y*sp+depth*cp];}
  const {width,height}=canvas;
  const background=ctx.createRadialGradient(width/2,height/2,25,width/2,height/2,width*.56);
  background.addColorStop(0,'#254956');background.addColorStop(1,'#091c26');
  ctx.fillStyle=background;ctx.fillRect(0,0,width,height);
  polygons=[];
  for(const {block,normal,corners} of surfaces){
   const facing=transform(normal)[2];
   if(facing<.001)continue;
   const points=corners.map(point=>{const [x,y,z]=transform(point);return [width/2+x*41,height/2-y*41,z];});
   polygons.push({block,facing,points,z:points.reduce((sum,point)=>sum+point[2],0)/4});
  }
  polygons.sort((a,b)=>a.z-b.z);
  for(const {block,facing,points} of polygons){
   ctx.beginPath();
   points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
   ctx.closePath();ctx.globalAlpha=.66+facing*.34;
   ctx.fillStyle=block===selected?'#fff3da':block.color;
   ctx.fill();
  }
  ctx.globalAlpha=1;
 }
 function animate(now){
  if(!active)return;
  if(spinning){yaw+=Math.min(now-(last??now),40)*.00035;draw();}
  last=now;frame=requestAnimationFrame(animate);
 }
 function choose(event){
  const bounds=canvas.getBoundingClientRect();
  const x=(event.clientX-bounds.left)*canvas.width/bounds.width;
  const y=(event.clientY-bounds.top)*canvas.height/bounds.height;
  const hit=polygons.findLast(({points})=>{
   const signs=points.map(([ax,ay],index)=>{const [bx,by]=points[(index+1)%4];return (bx-ax)*(y-ay)-(by-ay)*(x-ax);});
   return signs.every(value=>value>=0)||signs.every(value=>value<=0);
  });
  selected=hit?.block;
  blockText.textContent=selected?'Ley del bloque · '+formatter.format(selected.grade)+' % Cu':'';
  draw();
 }
 face.addEventListener('change',()=>{
  [,,yaw,pitch]=faceData[face.value];
  selected=undefined;blockText.textContent='';pause();updateFace();draw();
 });
 motion.addEventListener('change',event=>{if(event.matches)pause();});
 toggle.addEventListener('click',()=>{spinning=!spinning;updateSpin();});
 canvas.addEventListener('pointerdown',event=>{
  if(!event.isPrimary||event.button!==0)return;
  gesture={x:event.clientX,y:event.clientY,moved:false};pause();canvas.setPointerCapture(event.pointerId);
 });
 canvas.addEventListener('pointermove',event=>{
  if(!event.isPrimary||!gesture)return;
  const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
  if(!gesture.moved&&Math.hypot(dx,dy)<4)return;
  yaw+=dx*.013;pitch=Math.max(-Math.PI/2,Math.min(Math.PI/2,pitch+dy*.013));
  gesture={x:event.clientX,y:event.clientY,moved:true};draw();
 });
 canvas.addEventListener('pointerup',event=>{if(event.isPrimary){if(gesture&&!gesture.moved)choose(event);gesture=undefined;}});
 canvas.addEventListener('pointercancel',()=>{gesture=undefined;});
 const views={pit:['/minesecuencecontrol/pages/tajo.webp','Bancos, rampa y corte del yacimiento'],mine:['/minesecuencecontrol/pages/subterranea.webp','Rampa, niveles y galerías'],model:['/minesecuencecontrol/pages/bloques.webp','Modelo de bloques de cobre']};
 const tabs=document.querySelectorAll('[data-view]');
 for(const tab of tabs)tab.addEventListener('click',()=>{
  const kind=tab.dataset.view;
  for(const button of tabs)button.setAttribute('aria-pressed',button===tab);
  active=kind==='model'&&Boolean(ctx);info.hidden=kind!=='model';toggle.hidden=!ctx;
  canvas.hidden=!active;picture.hidden=active;caption.hidden=active;
  if(!active){picture.src=views[kind][0];picture.alt=views[kind][1];caption.textContent=views[kind][1];}
  cancelAnimationFrame(frame);
  if(active){last=undefined;draw();frame=requestAnimationFrame(animate);}
 });
 updateFace();updateSpin();
}

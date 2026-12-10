const lesson=(id,title,text,extras={})=>({id,title,text,files:[],...extras});
const module=(id,title,...lessons)=>({id,title,lessons});
export const seed=[
 {id:'planificacion',title:'Planificación minera a cielo abierto',area:'Planificación minera',image:'/tajo.webp',
  description:'Interpreta un modelo de bloques, programa la extracción y compara el plan con la ejecución.',
  materials:'Guía PDF y ejercicio de ley ponderada en Excel.',
  modules:[
   module('bloques','Del modelo de bloques al plan',lesson('modelo','Interpretar un modelo de bloques',
    'En este yacimiento simulado, un bloque de 10 × 10 × 5 m ocupa 500 m³. Con densidad de 2,7 t/m³ tiene 1.350 t de material. A 0,64 % Cu, contiene 8,64 t de cobre antes de recuperación.\n\nAplica una ley de corte de 0,25 % Cu en la planilla y pondera la ley por tonelaje.',
    {sample:true,videoFile:{id:'sample-video',name:'clase.mp4'},files:[{id:'sample-pdf',name:'Guía del ejercicio.pdf'},{id:'sample-xlsx',name:'Ejercicio de bloques.xlsx'}]})),
   module('secuencia','Secuencia de extracción',lesson('frentes','Frentes disponibles','Identifica las dependencias entre frentes y contrasta la capacidad de equipos con los objetivos de extracción.')),
   module('programa','Programa semanal',lesson('mezcla','Mezcla y alimentación','Compara el tonelaje y la ley ponderada de distintas mezclas de mineral.'))
 ]},
 {id:'gemelos',title:'Gemelos digitales aplicados a minería',area:'Tecnología minera',image:'/subterranea.webp',
  description:'Relaciona datos de terreno con un modelo de operación y evalúa escenarios de disponibilidad de frentes.',
  materials:'Casos de actualización y simulación de escenarios.',
  modules:[module('operacion','Del modelo digital a la operación',lesson('escenarios','Actualizar un escenario operativo','Define las entradas, la frecuencia de actualización y las métricas de comparación.'))]},
 {id:'minecontrol',title:'Control de cumplimiento con MineControl AI',area:'Datos y operación',image:'/bloques.webp',
  description:'Investiga desviaciones en la alimentación a planta y estima el efecto de ajustar el programa.',
  materials:'Reporte interactivo con datos simulados.',
  modules:[module('control','Indicadores y desviaciones',lesson('reporte','Analizar el cumplimiento semanal','Compara tonelaje y ley planificados con los valores reales. Revisa la composición por frente antes de proponer un cambio.'))]}
];

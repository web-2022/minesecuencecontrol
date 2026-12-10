export const coverLimit=5*1024*1024;
export const courseImage=course=>course.cover?'/portada/'+course.id+'/'+course.cover.id:course.image;
export const coverRoute=/^\/portada\/([a-z0-9-]{1,64})\/([a-z0-9-]{1,64})$/;

export function coverExtension(bytes){
 if(bytes.length<16)return '';
 if([137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value))return 'png';
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpg';
 const text=String.fromCharCode(...bytes);
 if(text.startsWith('RIFF')&&text.slice(8,12)==='WEBP'&&['VP8 ','VP8L','VP8X'].includes(text.slice(12,16)))return 'webp';
 return '';
}

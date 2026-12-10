const backend='https://minesequence-control-academy.victorgamarra1029.chatgpt.site/pages-api';
export const sessionKey='minesequence.student.access';
function token(){try{return sessionStorage.getItem(sessionKey);}catch{return null;}}
export async function apiFetch(path,options={}){
 const headers=new Headers(options.headers);
 const access=token();
 if(access)headers.set('Authorization','Bearer '+access);
 const response=await fetch(backend+path,{...options,headers,credentials:'omit'});
 if(response.status===401&&access){
  sessionStorage.removeItem(sessionKey);
 }
 return response;
}

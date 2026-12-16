export default {
 async fetch(request,env){
  const headers={"Access-Control-Allow-Origin":"*","Content-Type":"application/octet-stream","X-Content-Type-Options":"nosniff"};
  const match=/^\/controller-packs\/([a-f0-9]{64}\.pack)$/.exec(new URL(request.url).pathname);
  if(!match||request.method!=="GET")return new Response(null,{status:404,headers});
  const object=await env.FINISHES.get(match[1]);
  if(!object)return new Response(null,{status:404,headers});
  return new Response(object.body,{headers:{...headers,"Cache-Control":"public,max-age=31536000,immutable","Content-Length":String(object.size)}})
 }
}

import hashes from "./pack-hashes.json";
async function verified(bytes,hash){
 const digest=await crypto.subtle.digest("SHA-256",bytes);
 if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")!==hash)throw Error("Finish integrity check failed");
 return bytes
}
export async function loadFinish(id){
 if(!Object.hasOwn(hashes,id))throw Error("Unknown finish");
 const hash=hashes[id];
 if(!parent.__TAURI_INTERNALS__||location.port){
  const r=await fetch("./"+id+".pack");
  if(!r.ok)throw Error("Finish unavailable");
  return verified(await r.arrayBuffer(),hash)
 }
 try{return await verified(await parent.__TAURI_INTERNALS__.invoke("live_pack",{id}),hash)}
 catch(err){if(!String(err).includes("Missing ControllerPacks"))throw err}
 const url="https://api.voltgeist.app/controller-packs/"+hash+".pack";
 const store=await caches.open("voltgeist-finishes-v1");
 const prior=await store.match(url);
 if(prior){
  try{return await verified(await prior.arrayBuffer(),hash)}
  catch{await store.delete(url)}
 }
 const response=await fetch(url,{redirect:"error",credentials:"omit",signal:AbortSignal.timeout(45000)});
 if(!response.ok)throw Error("Model download unavailable");
 const bytes=await verified(await response.arrayBuffer(),hash);
 await store.put(url,new Response(bytes));
 return bytes
}

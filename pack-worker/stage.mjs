import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
const hashes=JSON.parse(readFileSync("../live-src/pack-hashes.json"));
for(const [id,hash] of Object.entries(hashes)){
 const path="../public/live/"+id+".pack";
 if(createHash("sha256").update(readFileSync(path)).digest("hex")!==hash)throw Error(id);
 if(process.argv.includes("--publish")){
  const result=spawnSync("npx",["wrangler","r2","object","put","voltgeist-finishes/"+hash+".pack","--file",path,"--remote"],{stdio:"inherit",shell:process.platform==="win32"});
  if(result.status!==0)throw Error(id)
 }
}

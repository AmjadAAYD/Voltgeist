import {mkdirSync,copyFileSync,unlinkSync,readdirSync} from "node:fs";
const dir="target/release/ControllerPacks";
mkdirSync(dir,{recursive:true});
for(const file of readdirSync("dist/live").filter(s=>s.endsWith(".pack"))){
 copyFileSync("dist/live/"+file,dir+"/"+file);
 unlinkSync("dist/live/"+file);
}


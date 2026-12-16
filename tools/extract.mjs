import fs from "node:fs"
import assert from "node:assert/strict"
import { scan } from "./messages.mjs"
const catalogs=JSON.parse(fs.readFileSync("src/messages.json","utf8"))
const sources=new Set(['Eco on','Eco off','Disabled','Turbo for','D-pad Up','D-pad Down','D-pad Left','D-pad Right','View','Menu','Tactical','Bumper jumper','Swap A / B and X / Y','Correct drift','Raw input','Invert Y','Swap sticks','Full','Short','Medium','unsaved edits',"Media standby","Connect Controller","Analog Curve","Screen Art","Curated Pack","Player","Profiles","Sticks","Lighting","Game links","Precision lab","On controller","Onboard","Resolution","Motion","X01 inputs","Left stick","Right stick"])
for(const file of fs.readdirSync("src",{recursive:true})){
 if(file.endsWith(".tsx"))scan(file,fs.readFileSync("src/"+file,"utf8"),s=>sources.add(s))
}
const codes=["AR","DE","ES","FR","IT","JA","KO","PL","PT","RU","TR","ZH"]
assert.deepEqual(Object.keys(catalogs).sort(),codes)
for(const code of codes){
 const dict=catalogs[code]
 const missing=[...sources].filter(s=>!dict[s]?.trim())
 assert.deepEqual(missing,[],code+" missing translations: "+missing.slice(0,10))
 for(const part of ["stick","trigger"])assert.notEqual(dict["Left "+part],dict["Right "+part])
 const same=[...sources].filter(s=>dict[s]===s)
 console.log(code,sources.size,"catalog entries checked,",same.length,"identical to source (includes names and units)")
}

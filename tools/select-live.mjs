import {readFileSync,writeFileSync,existsSync,readdirSync,unlinkSync} from 'node:fs'
import {resolve} from 'node:path'
const dir=resolve('dist/live')
const read=file=>readFileSync(file,'utf8')
const catalog=JSON.parse(read('public/live/catalog.js').trim().slice(14,-1))
const available=catalog.flatMap(m=>m.finishes.map((f,i)=>[m.model+'/'+f.id,m.k+'_'+i+'.pack']))
const wanted=process.argv.slice(2)
if(!wanted.length){console.log(available.map(([id])=>id).join('\n'));process.exit()}
for(const id of wanted)if(!available.some(([key])=>key===id))throw Error('Unknown finish '+id)
const keep=available.filter(([key])=>wanted.includes(key)).map(([,file])=>file)
for(const f of keep)if(!existsSync(resolve(dir,f)))throw Error('Build the full frontend first')
writeFileSync(resolve(dir,'installed.json'),JSON.stringify(wanted))
for(const [,file] of available)if(!keep.includes(file)&&readdirSync(dir).includes(file))unlinkSync(resolve(dir,file))
console.log('Included '+keep.length+' finishes in dist')

// Run only inside an isolated build checkout. Preserve the public tag spelling
// while translating it to three numeric components for Windows Installer.
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'

export function fromTag(tag){
 const m=/^[vV]?(\d+)\.(\d+)(?:\.(\d+))?(-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/.exec(tag)
 if(!m)throw Error('Expected a release tag such as v0.029, v0.029.1 or v1.2.3-beta.1')
 const parts=[Number(m[1]),Number(m[2]),Number(m[3]||0)]
 if(parts.some((n,i)=>n>(i===2?65535:255)))throw Error('Version exceeds MSI numeric limits')
 return {publicVersion:tag.replace(/^[vV]/,''),binary:parts.join('.'),version:parts.join('.')+(m[4]||'')}
}

export function stamp(tag){
 const {publicVersion,binary,version}=fromTag(tag)
 const json=file=>JSON.parse(fs.readFileSync(file,'utf8'))
 const config=json('src-tauri/tauri.conf.json')
 const replacement=new Map()
 // Change version labels only. Numeric calibration and historical tests stay untouched.
 const fields=['src/bridge.ts','src/views/ToolsHubView.tsx','src/views/ps5/PS5SettingsView.tsx','src-tauri/src/lib.rs']
 for(const file of fields){
  const src=fs.readFileSync(file,'utf8')
  if(!src.includes('0.028'))throw Error('Review version fields in '+file)
  // Restrict replacements to labels and version strings, never tuning values.
  replacement.set(file,src.replace(/(?<=[V"/])0\.028(?=["' )\u00a0]|$)/g,publicVersion))
 }
 const updater='crates/voltgeist-protocol/src/updater.rs'
 const source=fs.readFileSync(updater,'utf8')
 const line='pub const CURRENT_APP_VERSION: &str = "0.028";'
 if(!source.includes(line))throw Error('Review the updater version field')
 replacement.set(updater,source.replace(line,line.replace('0.028',publicVersion)))
 config.version=version
 config.bundle.windows.wix.version=binary
 replacement.set('src-tauri/tauri.conf.json',JSON.stringify(config,null,2)+'\n')
 const manifest=fs.readFileSync('src-tauri/Cargo.toml','utf8')
 replacement.set('src-tauri/Cargo.toml',manifest.replace(/^version = "[^"]+"/m,'version = "'+version+'"'))
 for(const [file,value] of replacement)fs.writeFileSync(file,value)
 console.log('Voltgeist',publicVersion,'package',version,'MSI',binary)
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)stamp(process.env.TAG)

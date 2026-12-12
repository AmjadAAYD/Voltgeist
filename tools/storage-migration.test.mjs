import {test} from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import vm from "node:vm"
import ts from "typescript"

const source = readFileSync(new URL("../src/lib/storageMigration.ts", import.meta.url), "utf8")
const script = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText

test("storage migration completes after a failed write and never overwrites current settings", () => {
  const old = {
    x20ctl_art_pools_v1: "cache",
    x20ctl_ui_theme: "old",
    "x20ctl.local-setups.v1": '[{"name":"racing"}]',
    "x20ctl.gamesir.hw.v1": '{"bank":2}',
    x20ctl_studio_config_v2: '{"macro":[1,2],"curve":[0,0.4,1]}',
    x20ctl_ui_lang: "fr",
    x20ctl_cached_identity: "fixture"
  }
  const values = new Map(Object.entries({...old,voltgeist_ui_theme:"current"}))
  let full = true
  const localStorage = {
    get length(){return values.size},
    key:i=>[...values.keys()][i],
    getItem:key=>values.get(key)??null,
    setItem(key,value){
      if(full && key === "voltgeist.gamesir.hw.v1") throw Error("quota")
      values.set(key,value)
    }
  }
  const launch = () => vm.runInNewContext(script,{window:{localStorage},exports:{}})
  launch()
  assert.equal(values.get("voltgeist_ui_theme"),"current")
  assert.equal(values.get("voltgeist_ui_lang"),"fr")
  assert.equal(values.get("voltgeist_studio_config_v2"),old.x20ctl_studio_config_v2)
  assert.equal(values.has("voltgeist_storage_migrated_v1"),false)
  full=false
  launch()
  for(const [key,value] of Object.entries(old)){
    assert.equal(values.get(key),value)
    if(key!=="x20ctl_ui_theme")assert.equal(values.get(key.replace("x20ctl","voltgeist")),value)
  }
  assert.equal(values.get("voltgeist_storage_migrated_v1"),"1")
  values.delete("voltgeist.local-setups.v1")
  launch()
  assert.equal(values.has("voltgeist.local-setups.v1"),false)
})

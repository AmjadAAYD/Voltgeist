import ts from "typescript"
import {scan} from "./messages.mjs"
// Only rewrite presentation literals. Never transform stored values, API payloads or user text.
export default function localize(){
 return {name:"voltgeist-messages",enforce:"pre",transform(code,id){
  if(!/\/src\/.*\.tsx$/.test(id)||id.includes("/node_modules/"))return
  const edits=[]
  scan(id,code,(s,n,tree)=>{
   let p=n.parent
   if(ts.isTemplateLiteralToken(n)){
    const a=n.getStart(tree)+1
    const b=n.end-(ts.isTemplateTail(n)?1:2)
    const raw=code.slice(a,b)
    if(raw.trim()===s)edits.push([a,b,raw.replace(s,()=>'$'+'{__vgText('+JSON.stringify(s)+')}')])
    return
   }
   if(ts.isArrayLiteralExpression(p)||ts.isCallExpression(p)&&p.expression.getText(tree)==="uiText")return
   if(ts.isPropertyAssignment(p)){
    while(p&&!ts.isFunctionLike(p))p=p.parent
    if(!p)return
   }
   if(/^(?:ms|Hz|mm|bit|deg|Xbox|Steam|Discord|GameSir|Voltgeist|Windows|Linux|Bluetooth|YouTube|Tab|Shift|Esc|Enter|Ctrl|Space|Alt|Del|Home|End|Backspace|EasySMX|KeyLinker|GitHub|Twitch|Spotify|PlayStation|Nintendo|8BitDo)\)?$/.test(s))return
   let val="__vgText("+JSON.stringify(s)+")"
   let start=n.getStart(tree)
   if(ts.isJsxText(n)){
    start=n.pos
    const raw=n.text
    const gap=x=>x&&!/[\r\n]/.test(x)?" ":""
    val=gap(raw.match(/^\s*/)[0])+"{"+val+"}"+gap(raw.match(/\s*$/)[0])
   }else if(ts.isJsxAttribute(n.parent))val="{"+val+"}"
   edits.push([start,n.end,val])
  })
  if(!edits.length)return
  for(const [a,b,v] of edits.reverse())code=code.slice(0,a)+v+code.slice(b)
  return {code:'import { uiText as __vgText } from "/src/uiText.ts";\n'+code,map:null}
 }}
}

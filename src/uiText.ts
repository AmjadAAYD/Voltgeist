import { LANGUAGES, type AppLang } from "./i18n";
import messages from "./messages.json";

const catalogs: Record<string,Record<string,string>> = messages;
export function uiText(source:string,code=current) {
  if(code==="EN")return source;
  const dict=catalogs[code];
  return Object.hasOwn(dict??{},source)?dict[source]||source:source;
}

function read():AppLang {
  const value=localStorage.getItem("voltgeist_ui_lang") as AppLang;
  return LANGUAGES.includes(value)?value:"EN";
}
let current=read();
export function applyLocale(lang=read()){
  current=lang;
  const root=document.documentElement;
  root.lang=lang==="PT"?"pt-BR":lang==="ZH"?"zh-CN":lang.toLowerCase();
  root.dir=lang==="AR"?"rtl":"ltr";

}
applyLocale();
window.addEventListener("storage",event=>{
  if(event.key==="voltgeist_ui_lang")applyLocale();
});

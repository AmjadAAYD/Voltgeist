const models:Record<string,string[]>={"x20_pro": ["native", "white"], "gamesir_cyclone_2": ["native", "phantom_white"], "gamesir_g7_pro_8k": ["native"], "eightbitdo_ultimate_2_wireless": ["native", "evernight", "green"], "d10": ["native", "green", "purple"], "dune": ["native", "black"], "eightbitdo_pro_2": ["native", "g_classic", "gray", "jade_green", "translucent_purple", "transparent_blue"], "eightbitdo_ultimate_24g": ["native"], "eightbitdo_ultimate_2c": ["native"], "eightbitdo_ultimate_3mode": ["native", "jade", "white"], "eightbitdo_ultimate_bt": ["native"], "gamesir_g7_pro": ["shadow_ember", "native"], "gamesir_g7_se": ["violet", "ember_orange", "cobalt_blue", "native"], "gamesir_tarantula_pro_8k": ["native", "menard", "stealth_black", "white"], "x01": ["native", "white"], "x05_pro": ["native", "purple", "white"], "x10": ["native", "silver"], "x15": ["native", "starfield", "wukong"], "x20": ["black", "native"]}
import {useEffect,useState} from 'react';
let installed:Promise<string[]|null>|undefined;
export function useLiveModel(model:string,finish:string|null){
 const [allowed,setAllowed]=useState<string[]|null|undefined>();
 useEffect(()=>{
  installed??=fetch('/live/installed.json').then(r=>r.json()).then(v=>Array.isArray(v)?v:null).catch(()=>null);
  let active=true;
  void installed.then(v=>{if(active)setAllowed(v)});
  return ()=>{active=false};
 },[]);
 return allowed===undefined?undefined:(!allowed||allowed.includes(model+'/'+(finish||'native')))&&hasLiveModel(model,finish);
}
const hasLiveModel=(model:string,finish:string|null)=>models[model]?.includes(finish||"native")??false;

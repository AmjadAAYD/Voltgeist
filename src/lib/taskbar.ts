import {useEffect,useSyncExternalStore} from "react"

export const windowsTaskbar = /Windows NT 10\.0/.test(navigator.userAgent)
export type Indicator = "tabs" | "battery" | "off"
const key = "voltgeist.taskbar.indicator"
const saved = localStorage.getItem(key)
let mode:Indicator = saved==="battery" || saved==="off" ? saved : "tabs"
const positions = new Map<number,number>()
const listeners = new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
function publish(){listeners.forEach(fn=>fn())}
export function chooseIndicator(next:Indicator){
  localStorage.setItem(key,next)
  mode=next
  publish()
}
export function useIndicator(){return useSyncExternalStore(subscribe,()=>mode)}
// The settings sheet takes priority over the page underneath it.
export function useTabPosition(index:number,count:number,layer=0){
  const percent=Math.round(100*(index+1)/count)
  useEffect(()=>{
    if(!windowsTaskbar || index<0 || count<1)return
    positions.set(layer,percent)
    publish()
    return ()=>{positions.delete(layer); publish()}
  },[percent,layer,index,count])
}
export function useTaskbarPercent(){
  return useSyncExternalStore(subscribe,()=>!windowsTaskbar || mode==="battery" ? null :
    mode==="off" ? 0 : positions.get(1) ?? positions.get(0) ?? 0)
}

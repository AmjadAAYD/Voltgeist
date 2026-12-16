(() => {
  const scene=document.getElementById("vg-arrival");
  const params=new URLSearchParams(location.search);
  let current=-1, worker, timer, sent=false, frame=0;
  function reveal(){
    if(sent||!window.__TAURI_INTERNALS__)return;
    sent=true;window.__TAURI_INTERNALS__.invoke("first_frame");
  }
  function stop(){
    worker?.terminate();
    worker=null;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    scene.replaceChildren();
  }
  function draw(preview=false){
    stop();
    const mode=localStorage.getItem("voltgeist.arrival");
    current=/^[0-4]$/.test(mode)?Number(mode):preview?(current+1)%5:Number(localStorage.getItem("voltgeist.nextArrival")||0)%5;
    if(!preview && !/^[0-4]$/.test(mode))localStorage.setItem("voltgeist.nextArrival",String((current+1)%5));
    delete scene.dataset.frames;delete scene.dataset.engine;
    scene.dataset.scene=["flow","cascade","ascent","crosscurrent","tide"][current];
    const canvas=document.createElement("canvas");
    const scale=Math.min(devicePixelRatio,2560/Math.max(1,innerWidth),1440/Math.max(1,innerHeight));
    canvas.width=Math.max(1,Math.round(innerWidth*scale));
    canvas.height=Math.max(1,Math.round(innerHeight*scale));
    scene.replaceChildren(canvas);
    const ready=()=>{clearTimeout(timer);requestAnimationFrame(()=>requestAnimationFrame(reveal));};
    // A drawing surface remains available even on machines without hardware WebGL.
    function fallback(){
      worker?.terminate();worker=null;
      const surface=canvas.cloneNode();
      scene.replaceChildren(surface);
      const ctx=surface.getContext("2d"),w=surface.width,h=surface.height;
      ctx.fillStyle="#b9e5ff";
      function paint(ms){
        const t=ms*.001;
        ctx.clearRect(0,0,w,h);
        for(let i=0;i<460;i++){
          const lane=i%3,depth=(i*.75487766)%1;
          const x=((i*.618034+t*(.035+.064*depth))%1)*1.2-.1;
          const a=x*5.8-t*1.15+lane*.52+current;
          const y=.52+.19*Math.sin(a)+.15*(depth-.5)+.08*Math.cos(x*8+t+current);
          ctx.globalAlpha=(.21+.55*depth)*Math.min(1,Math.max(0,Math.min(x,1-x)*7));
          ctx.beginPath();
          ctx.arc(w*x,h*y,.45+depth*1.65,0,Math.PI*2);
          ctx.fill();
        }
        frame=requestAnimationFrame(paint);
      }
      frame=requestAnimationFrame(paint);ready();
    }
    if(matchMedia("(prefers-reduced-motion:reduce)").matches){ready();return}
    try{
      worker=new Worker("/arrival-motion.js");
      worker.onerror=fallback;
      worker.onmessage=({data})=>{
        if(data==="fallback"){fallback();return}
        if(data==="ready"){scene.dataset.engine="webgl";ready()}
        else scene.dataset.frames=JSON.stringify(data);
      };
      const surface=canvas.transferControlToOffscreen();
      worker.postMessage({surface,mode:current},[surface]);
      timer=setTimeout(reveal,440);
    }catch{fallback()}
  }
  if(params.get("popover")==="1"||params.get("skipIntro")==="1"||localStorage.getItem("voltgeist_intro_at_launch")==="0"){
    scene.hidden=true;requestAnimationFrame(()=>requestAnimationFrame(reveal));setTimeout(reveal,250);
  }else draw();
  window.addEventListener("voltgeist-preview-intro",()=>draw(true));
  new MutationObserver(()=>{
    if(scene.hidden)stop();else if(!scene.firstChild)draw(true);
  }).observe(scene,{attributes:true,attributeFilter:["hidden"]});
})();

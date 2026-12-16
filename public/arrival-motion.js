// All coordinates are evaluated in the vertex shader each frame. A single draw
// batches dust, light scattering and the moving foreground. No image textures.
self.onmessage=({data:{surface,mode}})=>{
 const gl=surface.getContext("webgl2",{alpha:false,antialias:false,depth:false,powerPreference:"low-power"});
 if(!gl){postMessage("fallback");return}
 let program=gl.createProgram();
 function shader(kind,src){
   const sh=gl.createShader(kind);
   gl.shaderSource(sh,"#version 300 es\nprecision highp float;\n"+src);
   gl.compileShader(sh);
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
   gl.attachShader(program,sh);
   gl.deleteShader(sh);
 }
 // Render the drifting atmospheric light at quarter resolution, then bilinear
 // sample it beneath full-resolution, independently moving lens particles.
 function link(){
   gl.linkProgram(program);
   if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 }
 const quad=`
 out vec2 uv;
 void main(){
   uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
   gl_Position=vec4(uv*2.-1.,0.,1.);
 }`;
 shader(gl.VERTEX_SHADER,quad);
 shader(gl.FRAGMENT_SHADER,`
 in vec2 uv;
 out vec4 color;
 uniform float t;
 const int mode=${mode};
 float noise(vec2 p){
   // Hash absolute integer corners, so both cells sharing an edge get
   // identical values even for negative coordinates and rotated octaves.
   highp ivec2 g=ivec2(floor(p));
   vec2 f=fract(p);
   f=f*f*f*(f*(f*6.-15.)+10.);
   highp uvec4 x=uvec4(g.x)+uvec4(0u,1u,0u,1u);
   highp uvec4 y=uvec4(g.y)+uvec4(0u,0u,1u,1u);
   highp uvec4 a=(x*0x9e3779b1u)^(y*0x85ebca77u);
   a^=a>>16u;a*=0x7feb352du;a^=a>>15u;a*=0x846ca68bu;a^=a>>16u;
   vec4 h=vec4(a>>8u)*(1./16777216.);
   return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
 }
 float cloud(vec2 p){
   float n=0.;
   mat2 m=mat2(1.72,1.16,-1.16,1.72);
   float a=.52;
   for(int j=0;j<4;j++){n+=a*noise(p);p=m*p+2.4;a*=.49;}
   return n;
 }
 void main(){
   vec2 p=(uv-.5)*vec2(1.73,1.);
   float k=float(mode),f=t*.46;
   vec2 drift=vec2(f*.29,-f*.26);
   if(mode==1)drift=vec2(-.32*f,.19*f);
   if(mode==2)drift=vec2(0.,-.46*f);
   if(mode==3)drift=vec2(.33*sin(f),.22*cos(f));
   if(mode==4)drift=vec2(-.29*f,-.11*f);
   vec2 z=p*1.8+vec2(3.4+k*13.,7.1);
   vec2 warp=vec2(cloud(z+drift),cloud(z.yx-drift+6.1));
   float fog=cloud(z+warp*1.1+drift*.65);
   float fold=p.y-.31*p.x+.56*(warp.x-.5)+.21*sin(p.x*3.7-f*1.6+k)-.07;
   float veil=exp(-abs(fold)*7.)*(.18+.82*fog);
   float bloom=smoothstep(.02,1.86,t);
   float pool=exp(-2.6*length(p-vec2(.61*sin(f*2.-1.),.14*cos(f*3.))));
   vec3 base=mix(vec3(.025,.062,.151),vec3(.112,.183,.34),bloom);
   base+=vec3(.13,.21,.34)*fog*(.56+.74*bloom);
   base+=vec3(.048,.117,.165)*(pool+.78*veil);
   base+=vec3(.12,.065,.078)*smoothstep(-.4,.74,p.x)*bloom;
   base+=vec3(.045,.072,.09)*exp(-abs(fold)*32.)*warp.y;
   color=vec4(base*(1.-.28*dot(p,p)),1.);
 }`);
 link();
 const sky=program,skyTime=gl.getUniformLocation(sky,"t");
 const width=Math.ceil(surface.width/4),height=Math.ceil(surface.height/4);
 const tex=gl.createTexture();
 gl.bindTexture(gl.TEXTURE_2D,tex);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 const fb=gl.createFramebuffer();
 gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
 gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
 program=gl.createProgram();
 shader(gl.VERTEX_SHADER,quad);
 shader(gl.FRAGMENT_SHADER,`
 in vec2 uv;out vec4 color;uniform sampler2D sky;
 void main(){
   float d=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
   color=texture(sky,uv)+vec4(vec3((d-.5)/255.),0.);
 }`);
 link();const composite=program;
 program=gl.createProgram();
 shader(gl.VERTEX_SHADER,`
 uniform float time,aspect,scale;
 out vec3 tint;
 out float core;
 const int mode=${mode};
 const float tau=6.2831853;
 mat2 turn(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
 float hash(float x){
   highp uint a=floatBitsToUint(x);
   a^=a>>16;a*=0x7feb352du;a^=a>>15;a*=0x846ca68bu;a^=a>>16;
   return float(a)*(1./4294967296.);
 }
 void main(){
   int n=gl_VertexID;
   float i=float(n),u=hash(i+.32),v=hash(i+61.83),w=hash(i+888.7),q=hash(i+5.31);
   float t=time, pulse=smoothstep(.15,1.65,t), open=smoothstep(1.68,3.16,t);
   float depth=w, size;
   vec2 p;
   core=0.;
   vec3 ice=vec3(.66,.86,1.), blue=vec3(.035,.26,1.);
   if(n<340){
     // Near and far motes travel separately, passing through the focus plane.
     float z=fract(w+.08*t+.085*open);
     float focus=abs(z-.56+.14*sin(t));
     float speed=.13+.5*z*z;
     p=vec2((u*2.-1.)*aspect,(v*2.-1.)*1.3);
     p.x+=speed*(.3*t-.4)+.065*sin(v*7.+t);
     p.y+=speed*(.55*t-.6)+.07*cos(u*7.+t*1.4);
     p*=1.+.25*open;
     float lens=pow(z,12.);
     size=2.+q*5.+lens*84.+focus*focus*14.;
     tint=mix(ice,vec3(1.,.85,.64),step(.93,q))*(.36+.64*pow(.5+.5*sin(q*tau+t*1.7),3.));
     tint*=.68*smoothstep(.0,.19,z)*(1.-smoothstep(.91,1.,z));
     core=.35+.55*lens;
   }else{
     // Travelling folds on a continuous surface. Each row has independent depth.
     float sheet=float(n%3);
     float x=(u*2.-1.)*(aspect+.8)+.42*(t-1.4);
     float d=v*2.-1.;
     float phase=sheet*.63+1.58*x-1.45*t+d*.82;
     float y=.29*sin(phase)+.1*sin(2.6*x+1.3*t+d)+.16*x-.15;
     if(mode==1)y=.38*cos(1.75*x+t*1.6+sheet*.72+d)-.17*x-.14;
     if(mode==2)y=.24*sin(phase*1.5)-.38+.48*pulse+.25*x;
     if(mode==3)y=.4*sin(x*1.25+t*1.45+d+sheet*.57)+.28*cos(x*2.2-t)-.24;
     if(mode==4)y=.24*cos(x*2.4+t+d)+.35*x*sin(1.3*t+sheet*.53)-.16;
     float bend=.16+.12*cos(phase+t+d);
     y+=bend*d+.065*d*d+.032*(q-.5);
     p=vec2(x,y-.42*open);
     float crest=pow(.5+.5*cos(phase-1.8*t),3.);
     tint=mix(blue,ice,.15+.54*crest+.23*(1.-abs(d)));
     float energy=(.24+.76*pow(1.-abs(d),2.))*(.44+.56*pulse);
     size=1.6+q*2.4;
     tint*=energy*(.04+.52*pow(w,12.));
     if(n%5==0){
       size=62.+89.*w;
       tint=mix(blue,ice,.06+.48*crest)*energy*.026;
     }
     if(n%61==0){
       p.y+=.19*d;
       size=12.+38.*w;
       tint=ice*(.25+.64*crest);
       core=.94;
     }
     if(n<370){
       // Broad pools of blue light behind the moving surface.
       p=vec2((u-.5)*aspect*2.6+.42*sin(t+v),.42*cos(3.*u+1.5*t)-.16+.7*d);
       size=245.+w*360.;
       tint=mix(vec3(.015,.16,.52),vec3(.06,.31,.61),v)*(.029+.031*pulse);
       core=0.;
     }
   }
   gl_Position=vec4(p.x/aspect,p.y,0.,1.);
   gl_PointSize=max(1.,size*scale);
 }`);
 shader(gl.FRAGMENT_SHADER,`
 in vec3 tint;
 in float core;
 out vec4 color;
 void main(){
   vec2 d=gl_PointCoord*2.-1.;
   float g=max(0.,1.-dot(d,d));
   float f=g*g*g;
   color=vec4(tint*mix(f,.22*f+pow(g,58.),core),1.);
 }`);
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 gl.useProgram(program);
 gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
 gl.uniform1f(gl.getUniformLocation(program,"aspect"),surface.width/surface.height);
 gl.uniform1f(gl.getUniformLocation(program,"scale"),surface.height/1080);
 const clock=gl.getUniformLocation(program,"time");
 gl.clearColor(.009,.026,.066,1);
 let first,previous,frames=0,worst=0;
 function paint(ms){
   first??=ms;
   const elapsed=ms-first;
   gl.disable(gl.BLEND);
   gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
   gl.viewport(0,0,width,height);
   gl.useProgram(sky);
   gl.uniform1f(skyTime,elapsed/1000);
   gl.drawArrays(gl.TRIANGLES,0,3);
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);
   gl.viewport(0,0,surface.width,surface.height);
   gl.useProgram(composite);
   gl.drawArrays(gl.TRIANGLES,0,3);
   gl.enable(gl.BLEND);
   gl.useProgram(program);
   gl.uniform1f(clock,elapsed/1000);
   gl.drawArrays(gl.POINTS,0,9200);
   if(!frames)postMessage("ready");
   if(previous!==undefined)worst=Math.max(worst,ms-previous);
   if(frames && frames%20===0)postMessage({frames,elapsed,worst});
   previous=ms;frames++;
   self.requestAnimationFrame(paint);
 }
 self.requestAnimationFrame(paint);
};

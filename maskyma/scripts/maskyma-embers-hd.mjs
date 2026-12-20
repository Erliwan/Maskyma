// Instanced ember quads on the spectral renderer's shared WebGL2 context/framebuffer.
// Instance layout: position(2), radii(2), rotation cos/sin(2), RGB(3), alpha, glow, heat.
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec4 aShape;
layout(location=1) in vec2 aRotation;
layout(location=2) in vec3 aColor;
layout(location=3) in vec3 aLight;
uniform mat3 uTransform;
uniform vec2 uOutput;
out vec2 vLocal;
flat out vec3 vColor,vLight;
void main(){
 vec2 corners[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(-1,1),vec2(1,-1),vec2(1,1));
 vLocal=corners[gl_VertexID]*4.5;
 vec2 p=vLocal*aShape.zw;
 p=vec2(p.x*aRotation.x-p.y*aRotation.y,p.x*aRotation.y+p.y*aRotation.x);
 vec2 screen=(uTransform*vec3(aShape.xy+p,1)).xy;
 gl_Position=vec4(screen/uOutput*vec2(2,-2)+vec2(-1,1),0,1);
 vColor=aColor;vLight=aLight;
}`;
const fragment=`#version 300 es
precision highp float;
in vec2 vLocal;
flat in vec3 vColor,vLight;
out vec4 result;
void main(){
 float angle=atan(vLocal.y,vLocal.x);
 float edge=length(vLocal)*(1.0+.08*sin(angle*3.0)+.045*cos(angle*5.0));
 float aa=max(.035,fwidth(edge));
 float body=1.0-smoothstep(1.0-aa,1.0+aa,edge);
 float halo=exp(-dot(vLocal,vLocal)*.22)*.52*vLight.y;
 halo*=1.0-smoothstep(3.6,4.4,length(vLocal));
 float hot=exp(-dot(vLocal*vec2(1.6,1.2),vLocal*vec2(1.6,1.2)))*max(0.0,vLight.z);
 vec3 rgb=mix(vColor,vec3(1.0,.96,.83),hot*.85);
 float alpha=clamp((body*.9+halo*(1.0-body))*vLight.x,0.0,1.0);
 result=vec4(rgb*alpha,alpha);
}`;
function prepare(gl){
 const program=gl.createProgram(),shaders=[];
 let buffer=null,vao=null;
 try{
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
   const s=gl.createShader(type);shaders.push(s);gl.shaderSource(s,source);gl.compileShader(s);
   if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(program,s);
  }
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  vao=gl.createVertexArray();buffer=gl.createBuffer();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,1300*12*4,gl.DYNAMIC_DRAW);
  for(const [location,size,offset] of [[0,4,0],[1,2,4],[2,3,6],[3,3,9]]){
   gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,size,gl.FLOAT,false,48,offset*4);gl.vertexAttribDivisor(location,1);
  }
  return {program,buffer,vao,transform:gl.getUniformLocation(program,'uTransform'),output:gl.getUniformLocation(program,'uOutput')};
 }catch(e){gl.deleteProgram(program);if(buffer)gl.deleteBuffer(buffer);if(vao)gl.deleteVertexArray(vao);throw e;}
 finally{for(const s of shaders)gl.deleteShader(s);gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);}
}
export function releaseEmberGPU(r){
 if(!r.embers)return;
 const {gl,embers:e}=r;gl.deleteProgram(e.program);gl.deleteBuffer(e.buffer);gl.deleteVertexArray(e.vao);r.embers=null;
}
export function drawEmberGPU(r,ctx,data,count,ratio){
 const {gl,canvas}=r,w=ctx.canvas.width,h=ctx.canvas.height;
 const rw=Math.max(1,Math.round(w*ratio)),rh=Math.max(1,Math.round(h*ratio));
 const e=r.embers||(r.embers=prepare(gl)),t=ctx.getTransform();
 try{
  gl.bindFramebuffer(gl.FRAMEBUFFER,r.framebuffer);gl.viewport(0,0,rw,rh);
  gl.enable(gl.SCISSOR_TEST);gl.scissor(0,0,rw,rh);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(e.program);gl.bindVertexArray(e.vao);gl.bindBuffer(gl.ARRAY_BUFFER,e.buffer);
  gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,count*12);
  gl.uniformMatrix3fv(e.transform,false,new Float32Array([t.a,t.b,0,t.c,t.d,0,t.e,t.f,1]));gl.uniform2f(e.output,w,h);
  gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  gl.drawArraysInstanced(gl.TRIANGLES,0,6,count);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,r.framebuffer);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
  gl.clear(gl.COLOR_BUFFER_BIT);gl.blitFramebuffer(0,0,rw,rh,0,0,rw,rh,gl.COLOR_BUFFER_BIT,gl.NEAREST);
  return {canvas,x:0,y:canvas.height-rh,width:rw,height:rh};
 }finally{gl.disable(gl.SCISSOR_TEST);gl.disable(gl.BLEND);gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);}
}

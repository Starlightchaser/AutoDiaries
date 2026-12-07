const VERTEX=`attribute vec2 a_position;varying vec2 v_uv;void main(){v_uv=a_position*.5+.5;gl_Position=vec4(a_position,0.,1.);}`;
const FRAGMENT=`
precision highp float;
uniform vec2 u_resolution;uniform vec2 u_imageSize;uniform float u_time;uniform sampler2D u_image;varying vec2 v_uv;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 dropLayer(vec2 uv,float scale,float speed,float seed){
  vec2 q=uv*scale;float column=floor(q.x);q.y+=u_time*speed*(.5+hash(vec2(column,seed)));
  vec2 cell=floor(q),p=fract(q)-.5;vec2 center=vec2(hash(cell+seed),hash(cell+seed+7.))-.5;
  p-=center*.55;float size=.07+.17*hash(cell+seed+23.);vec2 e=p/vec2(1.,1.25);
  float d=length(e),body=1.-smoothstep(size*.87,size,d);
  float trail=(1.-smoothstep(.009,.025,abs(p.x)))*smoothstep(0.,.45,p.y)*(1.-smoothstep(.3,.49,p.y))*.22;
  float rim=(1.-smoothstep(.015,.04,abs(d-size*.88)))*body;
  vec2 normal=e/max(size,.001);float light=max(0.,dot(normal,normalize(vec2(-.5,.8))));
  return vec3(normal*body*(size/scale)*.95,body+trail+rim*light*.2);
}
vec2 coverUV(vec2 uv){
  float viewAspect=u_resolution.x/u_resolution.y,imgAspect=u_imageSize.x/u_imageSize.y;
  vec2 s=viewAspect>imgAspect?vec2(1.,imgAspect/viewAspect):vec2(viewAspect/imgAspect,1.);
  return (uv-.5)*s+.5;
}
vec3 scene(vec2 uv,float blur){
  vec2 texel=vec2(blur)/u_resolution;vec3 c=texture2D(u_image,coverUV(uv)).rgb*.24;
  c+=texture2D(u_image,coverUV(uv+vec2(texel.x,texel.y))).rgb*.095;
  c+=texture2D(u_image,coverUV(uv+vec2(-texel.x,texel.y))).rgb*.095;
  c+=texture2D(u_image,coverUV(uv+vec2(texel.x,-texel.y))).rgb*.095;
  c+=texture2D(u_image,coverUV(uv-texel)).rgb*.095;
  c+=texture2D(u_image,coverUV(uv+vec2(texel.x*2.,0.))).rgb*.095;
  c+=texture2D(u_image,coverUV(uv-vec2(texel.x*2.,0.))).rgb*.095;
  c+=texture2D(u_image,coverUV(uv+vec2(0.,texel.y*2.))).rgb*.095;
  c+=texture2D(u_image,coverUV(uv-vec2(0.,texel.y*2.))).rgb*.095;return c;
}
void main(){
  vec2 uv=v_uv,aspectUV=uv*vec2(u_resolution.x/u_resolution.y,1.);
  vec3 a=dropLayer(aspectUV,22.,.025,1.),b=dropLayer(aspectUV,42.,.05,9.),c=dropLayer(aspectUV,12.,.13,17.);
  float mask=clamp(a.z+b.z+c.z,0.,1.);vec2 shift=(a.xy+b.xy+c.xy)*1.15;
  vec3 color=scene(uv+shift,mix(7.,.8,mask));
  float shine=dot(shift,vec2(-8.,12.));color+=shine*mask;
  color*=1.-mask*.10;color=mix(color,vec3(.12,.17,.21),.10);
  float vignette=smoothstep(.85,.2,length((uv-.5)*vec2(1.1,1.)));color*=mix(.67,1.,vignette);
  gl_FragColor=vec4(color,1.);
}`;

export class SceneBackground{
  constructor(canvas,backdrop){this.canvas=canvas;this.backdrop=backdrop;this.mode='dark';this.frame=0;this.program=null;this.started=performance.now();this.imageSerial=0;window.addEventListener('resize',()=>this.resize());document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelAnimationFrame(this.frame);else if(this.mode==='rain')this.draw()})}
  async set(mode,url){
    this.mode=mode;cancelAnimationFrame(this.frame);document.body.dataset.scene=mode;
    this.canvas.hidden=mode!=='rain';this.backdrop.style.backgroundImage=mode==='dark'?'none':`url("${url}")`;
    if(mode!=='rain')return;
    const serial=++this.imageSerial;
    try{
      if(!this.gl)this.init();
      const image=new Image();image.src=url;await image.decode();if(serial!==this.imageSerial||this.mode!=='rain')return;
      const max=2048,ratio=Math.min(1,max/Math.max(image.width,image.height));
      const source=document.createElement('canvas');source.width=Math.round(image.width*ratio);source.height=Math.round(image.height*ratio);source.getContext('2d').drawImage(image,0,0,source.width,source.height);
      const gl=this.gl;gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
      gl.uniform2f(this.uniforms.imageSize,source.width,source.height);this.resize();this.draw();
    }catch(error){console.warn('雨滴背景回退为静态风景',error);this.canvas.hidden=true;document.body.classList.add('rain-fallback')}
  }
  init(){
    const gl=this.canvas.getContext('webgl',{alpha:false,antialias:false,powerPreference:'low-power'});if(!gl)throw new Error('WebGL unavailable');
    const compile=(type,text)=>{const s=gl.createShader(type);gl.shaderSource(s,text);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s};
    const p=gl.createProgram();gl.attachShader(p,compile(gl.VERTEX_SHADER,VERTEX));gl.attachShader(p,compile(gl.FRAGMENT_SHADER,FRAGMENT));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));gl.useProgram(p);
    const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);const a=gl.getAttribLocation(p,'a_position');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
    this.texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    this.uniforms={resolution:gl.getUniformLocation(p,'u_resolution'),imageSize:gl.getUniformLocation(p,'u_imageSize'),time:gl.getUniformLocation(p,'u_time')};this.gl=gl;this.program=p;
  }
  resize(){if(!this.gl)return;const dpr=Math.min(devicePixelRatio||1,1.25);this.canvas.width=Math.round(innerWidth*dpr);this.canvas.height=Math.round(innerHeight*dpr);this.gl.viewport(0,0,this.canvas.width,this.canvas.height);this.gl.uniform2f(this.uniforms.resolution,this.canvas.width,this.canvas.height)}
  draw(){
    cancelAnimationFrame(this.frame);if(this.mode!=='rain'||document.hidden||!this.gl)return;
    const now=performance.now();if(!this.last||now-this.last>33){this.last=now;this.gl.uniform1f(this.uniforms.time,(now-this.started)/1000);this.gl.drawArrays(this.gl.TRIANGLES,0,6)}
    this.frame=requestAnimationFrame(()=>this.draw());
  }
}

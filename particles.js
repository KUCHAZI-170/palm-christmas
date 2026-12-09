// GPU points form the tree and snow; thin triangle ribbons keep the garland solid on phones.
export class ParticleTree {
  constructor(canvas,{onError}={}) {
    this.canvas=canvas;this.gl=canvas.getContext('webgl',{alpha:false,antialias:false,powerPreference:'low-power'});
    this.amount=0;this.target=0;this.turn=0;this.handTurn=0;this.reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;this.elapsed=0;this.last=0;this.visible=true;
    // Pinch-to-photo: 0 = normal tree/stardust, 1 = every particle gathered
    // into a small random ring at screen centre, ready to hand off to the photo.
    this.collect=0;this.collectTarget=0;
    // After stardust collapses back into a tree the garland is revealed from
    // the base upward along its helix, led by a bright teal climbing cap.
    // `?rise=` tunes the climb speed (units per second) for quick visual checks.
    this.reveal=1;this.revealing=false;
    const params=new URLSearchParams(location.search);
    const rise=Number(params.get('rise'));
    this.riseSpeed=(rise>0&&rise<5)?rise:.34;
    // Progress along the garland where its final fade-out begins (1 = no fade).
    // Only the very tip dissolves; the rest of the garland keeps its full glow.
    // `?tail=` in the URL allows quick visual tuning without rebuilding.
    const tail=Number(params.get('tail'));
    this.tailStart=(tail>0&&tail<1)?tail:0.96;
    if(!this.gl){onError?.();return;}
    try{this.init();}catch(error){console.error('Particle renderer:',error);onError?.();return;}
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(canvas);
    this.visibility=()=>{this.visible=!document.hidden;this.last=0;if(this.visible&&!this.frame)this.frame=requestAnimationFrame(t=>this.draw(t));};
    document.addEventListener('visibilitychange',this.visibility);
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();cancelAnimationFrame(this.frame);onError?.();});
    this.frame=requestAnimationFrame(t=>this.draw(t));
  }
  init(){
    const gl=this.gl;
    const vertex=`
      attribute vec3 aPosition; attribute vec3 aBurst; attribute vec4 aMeta;
      uniform float uTime,uBurst,uAspect,uScale,uRotation,uDpr,uMotion,uLean,uCollect;
      varying float vAlpha,vKind,vSeed;
      void main(){
        float kind=aMeta.z; vec3 p=aPosition;
        if(kind>4.5){
          // Full-screen stardust: positions are already in clip space, so the
          // burst reaches every edge regardless of the tree's projection.
          vec2 q=aPosition.xy;
          q.x+=sin(uTime*.15+aMeta.w*30.0)*.012;
          q.y+=cos(uTime*.12+aMeta.w*23.0)*.012;
          if(uCollect>0.001){
            float ang=aMeta.w*6.2831853;
            q=mix(q,vec2(cos(ang),sin(ang))*sqrt(fract(aMeta.w*131.7))*.058,uCollect);
          }
          gl_Position=vec4(q,0.0,1.0);
          gl_PointSize=clamp(aMeta.x*uDpr*1.5,0.8,6.0)*(1.0-uCollect*.45);
          float twinkle=.65+.35*sin(uTime*(.8+aMeta.w)+aMeta.w*90.0);
          vAlpha=aMeta.y*smoothstep(.04,.55,uBurst)*mix(1.0,twinkle,uMotion)*(1.0-uCollect);
          vKind=5.0;vSeed=aMeta.w;
          return;
        }
        if(kind>3.5){
          p.y=mod(p.y+3.8-uTime*(0.10+aMeta.w*.13),7.6)-3.8;
          p.x+=sin(uTime*.18+aMeta.w*40.0)*.13;
        }else{
          float progress=smoothstep(0.0,1.0,uBurst);
          vec3 destination=aBurst;
          destination.x+=sin(uTime*.19+aMeta.w*30.0)*.13;
          destination.y+=cos(uTime*.23+aMeta.w*17.0)*.13;
          p=mix(p,destination,progress);
          float rotation=(kind>2.5&&kind<2.9)?0.0:uRotation*(kind>2.9?.2:1.0);
          p.xz=mat2(cos(rotation),-sin(rotation),sin(rotation),cos(rotation))*p.xz;
          // 整树朝手的方向倾斜：绕树根支点旋转 xy 平面。绕竖直轴的自转在
          // 径向对称的粒子云上几乎不可见，倾斜才是肉眼可辨的"转向"反馈；
          // 爆散时随 progress 渐隐，星尘不被带走。
          float lean=uLean*(1.0-progress);
          vec2 rp=p.xy-vec2(0.0,-1.45);
          p.xy=vec2(0.0,-1.45)+vec2(cos(lean)*rp.x+sin(lean)*rp.y,-sin(lean)*rp.x+cos(lean)*rp.y);
          p.y+=sin(uTime*.6+aMeta.w*15.0)*.006*uMotion*(1.0-progress);
        }
        float depth=6.0-p.z;
        vec2 clip=vec2(p.x*uScale/uAspect/depth,(p.y+.04)*uScale/depth);
        if(uCollect>0.001){
          float ang=aMeta.w*6.2831853;
          clip=mix(clip,vec2(cos(ang),sin(ang))*sqrt(fract(aMeta.w*131.7))*.058,uCollect);
        }
        gl_Position=vec4(clip,0.0,1.0);
        gl_PointSize=clamp(aMeta.x*uDpr*5.4/depth,0.8,38.0)*(1.0-uCollect*.45);
        float twinkle=.7+.3*sin(uTime*(.7+aMeta.w)+aMeta.w*120.0);
        vAlpha=aMeta.y*mix(1.0,twinkle,uMotion);
        if(kind>.5&&kind<1.5)vAlpha*=mix(.08,1.0,smoothstep(0.0,.25,uBurst));
        vAlpha*=1.0-uCollect;
        vKind=kind;vSeed=aMeta.w;
      }`;
    const fragment=`
      precision mediump float;varying float vAlpha,vKind,vSeed;
      void main(){
        vec2 q=gl_PointCoord*2.0-1.0;float r=length(q);if(r>1.0)discard;
        float core=exp(-r*r*4.0);float alpha=core*.88+exp(-r*r*1.7)*.12;
        if(vKind>3.5)alpha=exp(-r*r*3.5)*.7;
        else if(vKind>1.5&&vKind<2.5){
          float solid=1.0-smoothstep(.16,.34,r);
          float rays=exp(-abs(q.x)*35.0-abs(q.y)*4.0)+exp(-abs(q.y)*35.0-abs(q.x)*4.0);
          alpha=solid*.98+exp(-r*r*6.0)*.25+rays*.2;
        }
        else if(vKind>2.5&&vKind<2.9)alpha=core*.8+exp(-abs(q.x)*28.0-abs(q.y)*3.0)*.22+exp(-abs(q.y)*28.0-abs(q.x)*3.0)*.22;
        vec3 color=mix(vec3(.58,.78,.91),vec3(.95,.99,1.0),vSeed*.65+.35);
        if(vKind>1.5&&vKind<2.5)color=vec3(.96,.99,1.0);
        gl_FragColor=vec4(color,alpha*vAlpha);
      }`;
    const compile=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
    this.program=gl.createProgram();gl.attachShader(this.program,compile(gl.VERTEX_SHADER,vertex));gl.attachShader(this.program,compile(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(this.program);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));gl.useProgram(this.program);
    const positions=[],burst=[],meta=[];
    let seed=23713;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
    const add=(x,y,z,size,alpha,kind)=>{
      positions.push(x,y,z);const angle=random()*Math.PI*2,cos=random()*2-1,sin=Math.sqrt(1-cos*cos),radius=1.5+random()*2.7;
      burst.push(Math.cos(angle)*sin*radius,cos*radius*.79,Math.sin(angle)*sin*radius);
      meta.push(size,alpha,kind,random());
    };
    const mobile=matchMedia('(max-width: 640px)').matches;const count=mobile?22000:40000;
    // Tiered branches prevent the tree from becoming a featureless solid cone.
    for(let i=0;i<count;i++){
      const t=Math.pow(random(),.67),y=1.39-t*2.72,angle=random()*Math.PI*2;
      const tier=(t*7)%1,edge=(.68+.32*Math.pow(tier,.4));
      const radius=(.025+t*1.27)*edge*Math.pow(random(),.26);
      add(Math.cos(angle)*radius,y,Math.sin(angle)*radius,1.2+random()*1.45,.36+random()*.36,0);
    }
    // Irregular, brighter pinpoints nestled among the branches.
    for(let i=0;i<(mobile?240:420);i++){
      const t=Math.pow(random(),.65),r=(.025+t*1.23)*(.78+random()*.22),a=random()*Math.PI*2;
      const size=random()<.13?15+random()*6:5+Math.pow(random(),1.7)*8;
      add(Math.cos(a)*r,1.39-t*2.72,Math.sin(a)*r,size,.92+random()*.08,2);
    }
    // These points take over from the solid filaments during the explosion.
    const ribbons=mobile?3600:6200;
    for(let i=0;i<ribbons;i++){
      const t=i/ribbons,a=t*Math.PI*2*5.15+.3,r=.032+t*1.3;
      const strand=(i%4)*.006;
      add(Math.cos(a)*r,1.44-t*2.82+strand+(random()-.5)*.009,Math.sin(a)*r,1.7+random()*.8,.9+random()*.1,1);
    }
    // Fill a true five-point star with glitter, plus its bright outline.
    const vertices=Array.from({length:10},(_,i)=>{const a=Math.PI/2+i*Math.PI/5,r=i%2?.095:.225;return [Math.cos(a)*r,Math.sin(a)*r];});
    for(let i=0;i<1600;i++){
      const edge=i%10,a=vertices[edge],b=vertices[(edge+1)%10],u=random();
      const k=i<650?1:Math.sqrt(random());
      add((a[0]*(1-u)+b[0]*u)*k,1.76+(a[1]*(1-u)+b[1]*u)*k,(random()-.5)*.035,1.05+random()*1.1,.6+random()*.4,2.7);
    }
    add(0,1.77,.01,20,.23,2.7);
    // Ground rings are actual 3D circles viewed at a shallow elevation.
    for(let ring=0;ring<4;ring++)for(let i=0;i<(mobile?1000:1700);i++){
      const a=random()*Math.PI*2,r=1.4+ring*.33+(random()-.5)*.018;
      add(Math.cos(a)*r,-1.43+Math.sin(a)*r*.115,Math.sin(a)*r,1.2+random()*1.6,.28+random()*.4,3);
    }
    for(let i=0;i<(mobile?300:650);i++)add((random()-.5)*12,(random()-.5)*7.6,(random()-.5)*6,.8+Math.pow(random(),5)*17,.12+random()*.4,4);
    // Extra stardust fades in during the burst to keep the full screen dense.
    for(let i=0;i<(mobile?9000:15000);i++){
      const size=random()<.08?3.2+random()*2.2:.7+Math.pow(random(),2)*2.4;
      add((random()*2-1)*1.08,(random()*2-1)*1.08,0,size,.18+random()*.52,5);
    }
    this.count=meta.length/4;this.pointAttributes=[];
    for(const [name,data,size] of [['aPosition',positions,3],['aBurst',burst,3],['aMeta',meta,4]]){
      const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);const location=gl.getAttribLocation(this.program,name);this.pointAttributes.push({buffer,location,size});
    }
    this.uniforms={};for(const key of ['uTime','uBurst','uAspect','uScale','uRotation','uDpr','uMotion','uLean','uCollect'])this.uniforms[key]=gl.getUniformLocation(this.program,key);
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);gl.clearColor(5/255,7/255,8/255,1);
    this.initRibbon(compile);
    this.initAurora(compile);
    this.resize();
  }
  initRibbon(compile){
    const gl=this.gl;
    const vertex=`
      attribute vec3 aPosition,aPrevious,aNext;attribute vec2 aEdge;attribute float aProgress;
      uniform float uAspect,uScale,uRotation,uWidth,uOpacity,uBurst,uTailStart,uLean,uReveal,uCollect;uniform vec2 uViewport;
      varying float vEdge,vAlpha,vHead;
      vec3 rotate(vec3 p){p.xz=mat2(cos(uRotation),-sin(uRotation),sin(uRotation),cos(uRotation))*p.xz;return p;}
      vec2 project(vec3 p){return vec2(p.x*uScale/uAspect,(p.y+.04)*uScale)/(6.0-p.z);}
      void main(){
        vec3 p=rotate(aPosition);
        vec2 rp=p.xy-vec2(0.0,-1.45);
        p.xy=vec2(0.0,-1.45)+vec2(cos(uLean)*rp.x+sin(uLean)*rp.y,-sin(uLean)*rp.x+cos(uLean)*rp.y);
        vec2 center=project(p);
        vec2 tangent=(project(rotate(aNext))-project(rotate(aPrevious)))*uViewport;
        vec2 normal=normalize(vec2(-tangent.y,tangent.x));
        // aProgress: 0 at tree top, 1 at the base. The reveal head slides from
        // base (1) to top (0); only the stretch beyond the head is lit, so the
        // ribbon appears to spiral slowly upward. A teal, slightly wider cap
        // rides the head like the glowing tip in the reference clips.
        float head=1.0-uReveal*1.03;
        float d=aProgress-head;
        float shown=smoothstep(-0.012,0.02,d);
        float cap=1.0-smoothstep(0.0,0.045,max(0.0,d));
        center+=normal*aEdge.x*uWidth*(1.0+cap*2.4)/uViewport;
        gl_Position=vec4(center,0.0,1.0);vEdge=aEdge.x;vHead=cap;
        float front=mix(.10,1.0,smoothstep(-.10,.15,p.z));
        // The last stretch of the garland dissolves into the night instead of
        // ending with a hard cut. Only alpha fades: colour, width, glow and
        // the three parallel strands stay exactly as they were. The easing keeps
        // the taper bright for most of its length, then lets it slip away at the
        // very tip (additive blending makes a plain ramp look abruptly clipped).
        float tail=pow(1.0-smoothstep(uTailStart,1.0,aProgress),0.7);
        vAlpha=uOpacity*aEdge.y*front*tail*shown*(1.0-smoothstep(0.0,.22,uBurst))*(1.0-uCollect);
      }`;
    const fragment=`precision mediump float;varying float vEdge,vAlpha,vHead;
      void main(){float edge=1.0-smoothstep(.65,1.0,abs(vEdge));vec3 col=mix(vec3(.86,.96,1.0),vec3(.20,1.0,.82),vHead);gl_FragColor=vec4(col,edge*vAlpha*(1.0+vHead*.5));}`;
    const program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    const positions=[],previous=[],next=[],edges=[],progress=[],steps=1280;
    const point=(t,strand)=>{t=Math.max(0,Math.min(1,t));const angle=t*Math.PI*2*5.15+.3,r=.032+t*1.3+Math.abs(strand)*.003;return [Math.cos(angle)*r,1.44-t*2.82+strand*.016,Math.sin(angle)*r];};
    for(const strand of [-1,0,1])for(let i=0;i<steps;i++){
      for(const [j,side] of [[i,-1],[i,1],[i+1,-1],[i+1,-1],[i,1],[i+1,1]]){
        positions.push(...point(j/steps,strand));previous.push(...point((j-1)/steps,strand));next.push(...point((j+1)/steps,strand));edges.push(side,strand===0?1:.42);progress.push(j/steps);
      }
    }
    const attributes=[];for(const [name,data,size] of [['aPosition',positions,3],['aPrevious',previous,3],['aNext',next,3],['aEdge',edges,2],['aProgress',progress,1]]){
      const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);attributes.push({buffer,location:gl.getAttribLocation(program,name),size});
    }
    const uniforms={};for(const key of ['uAspect','uScale','uRotation','uWidth','uOpacity','uBurst','uViewport','uTailStart','uLean','uReveal','uCollect'])uniforms[key]=gl.getUniformLocation(program,key);
    this.ribbon={program,attributes,uniforms,count:positions.length/3};
  }
  // Aurora: layered volumetric curtains. Each layer is a domain-warped ribbon
  // with a sharp lower hem and a soft upward haze; composited far-to-near with
  // occlusion so the sky reads as depth instead of a flat glowing sheet.
  initAurora(compile){
    const gl=this.gl;
    const vertex=`
      attribute vec2 aPos;varying vec2 vUv;
      void main(){vUv=vec2(aPos.x*.5+.5,(aPos.y+.18)/1.18);gl_Position=vec4(aPos,0.0,1.0);}`;
    const fragment=`
      #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
      #else
      precision mediump float;
      #endif
      varying vec2 vUv;uniform float uTime,uAurora,uAspect;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);}
      float fbm(vec2 p){float v=0.0,a=0.5;for(int i=0;i<3;i++){v+=a*noise(p);p=p*2.03+vec2(3.1,1.7);a*=0.5;}return v;}
      // One curtain: a spiral arm curling out of a vortex, with radial light
      // filaments. depth 0 = far (dim, violet), 1 = near (bright, teal).
      vec3 curtain(vec2 uv,float depth,float t){
        float ax=max(uAspect,.8);vec2 p=vec2((uv.x-.5)*ax,uv.y);
        float drift=t*(.035+.10*depth);
        // 2D domain warp keeps the curl organic instead of a perfect spiral.
        vec2 w=vec2(fbm(vec2(p.x*1.30+drift,p.y*1.20+depth*3.7+t*.04)),
                    fbm(vec2(p.x*2.05-drift*.7,p.y*1.85+depth*6.1-t*.03+8.3)));
        vec2 wp=p+vec2((w.x-.5)*.75,(w.y-.5)*.75);
        vec2 q=wp-vec2(.02*ax,.56);float r=length(q)+.002,a=atan(q.y,q.x);
        // Three near-parallel arms stack into one thick, curled ribbon.
        float s=a+r*mix(5.0,6.2,depth)-t*.10+depth*.85+(w.x-.5)*1.3+(w.y-.5)*.6;
        float c=max(0.0,cos(s));
        // Perspective: tight and sharp at the vortex, broad and hazy far out.
        float k=mix(11.0,4.0,clamp(r*1.5,0.0,1.0));
        float arm=pow(c,k)+pow(c,k*7.0)*.55;            // soft body + sharp white hem
        float radial=exp(-r*mix(1.9,1.0,depth));
        // Radial filaments run along the curtain and fan out with the curl.
        float rays=.70+.30*pow(max(0.0,sin(a*(46.0+depth*26.0)+w.y*9.0+t*.22)),2.0);
        float body=arm*radial*rays;
        vec3 col=mix(vec3(.14,.28,.68),vec3(.18,1.0,.66),pow(depth,.8));
        return col*body*mix(.38,1.40,depth);
      }
      void main(){
        float t=uTime,ax=max(uAspect,.8);vec3 sum=vec3(0.0);float trans=1.0;
        // Far-to-near compositing: nearer curtains partially occlude the dimmer ones.
        for(int i=0;i<3;i++){
          float depth=(float(i)+.5)/3.0;
          vec3 c=curtain(vUv,depth,t);
          float alpha=clamp(max(max(c.r,c.g),c.b)*.9,0.0,.85);
          sum+=c*trans;trans*=(1.0-alpha*.55);
        }
        // Deep blue night sky behind the curtains (additive over black).
        sum+=vec3(.012,.034,.072)*smoothstep(.0,.35,vUv.y);
        // Sparse stars in the dark gaps reinforce the night-sky depth.
        vec2 sc=vUv*vec2(170.0*ax,150.0);vec2 cell=floor(sc);float h=hash(cell);
        float star=step(.9958,h)*pow(max(0.0,1.0-length(fract(sc)-.5)*2.0),6.0);
        sum+=vec3(.62,.78,1.0)*star*(.6+.4*sin(t*2.0+h*90.0))*.5*(1.0-clamp(sum.g*1.8,0.0,1.0));
        // Diffuse glow at the very top.
        sum+=vec3(.05,.24,.22)*exp(-pow((1.0-vUv.y)*2.4,2.0))*.11;
        sum=sum/(1.0+sum*.5);
        float mask=smoothstep(.0,.18,vUv.y)*(1.0-smoothstep(.93,1.0,vUv.y)*.10);
        mask*=smoothstep(.0,.16,vUv.x)*(1.0-smoothstep(.84,1.0,vUv.x)*.35);
        gl_FragColor=vec4(sum*mask*uAurora*1.05,1.0);
      }`;
    const program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-0.18,1,-0.18,-1,1,-1,1,1,-0.18,1,1]),gl.STATIC_DRAW);
    const uniforms={};for(const key of ['uTime','uAurora','uAspect'])uniforms[key]=gl.getUniformLocation(program,key);
    this.aurora={program,buffer,location:gl.getAttribLocation(program,'aPos'),uniforms};
  }
  // Five attribute slots are used by the ribbon (position/previous/next/edge/progress),
  // so clear the whole guaranteed range before rebinding for a different program.
  bindAttributes(attributes){const gl=this.gl;for(let i=0;i<8;i++)gl.disableVertexAttribArray(i);for(const {buffer,location,size}of attributes){gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,size,gl.FLOAT,false,0,0);}}
  resize(){
    const r=this.canvas.getBoundingClientRect();this.dpr=Math.min(devicePixelRatio||1,1.8);
    this.width=r.width;this.height=r.height;
    this.canvas.width=Math.round(r.width*this.dpr);this.canvas.height=Math.round(r.height*this.dpr);
    this.gl.viewport(0,0,this.canvas.width,this.canvas.height);
  }
  setBurst(value){
    this.target=value?1:0;
    // 爆散瞬间把彩带收回（星尘接管画面）；恢复时保持收起，等粒子基本聚拢
    // （amount 降到阈值以下）再让丝带从树底沿螺旋缓缓爬升到树顶。
    if(value){this.reveal=0;this.revealing=false;}
    else if(this.reveal<1)this.revealing=true;
  }
  setCollect(value){this.collectTarget=value?1:0;}
  draw(now){
    this.frame=0;if(!this.visible)return;
    const dt=this.last?Math.min((now-this.last)/1000,.06):.016;this.last=now;
    if(!this.reduced)this.elapsed+=dt;
    this.amount+=(this.target-this.amount)*(1-Math.exp(-dt*(this.reduced?9:2.5)));
    this.turn+=(this.handTurn-this.turn)*(1-Math.exp(-dt*4));
    this.collect+=(this.collectTarget-this.collect)*(1-Math.exp(-dt*(this.reduced?12:4.5)));
    // 粒子基本聚拢后才开始爬升；reduced-motion 下直接呈现完整彩带。
    if(this.revealing){
      if(this.reduced)this.reveal=1;
      else if(this.amount<.28)this.reveal=Math.min(1,this.reveal+dt*this.riseSpeed);
      if(this.reveal>=1)this.revealing=false;
    }
    const gl=this.gl,u=this.uniforms,t=this.amount,dpr=this.dpr,W=this.canvas.width,H=this.canvas.height;
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Tree and stardust both cover the whole viewport in every state, so no
    // empty black bands are left above or below the scene.
    const vh=H;
    const aspect=W/vh,scale=Math.min(2.95,aspect*4.15);

    // Aurora fills the top half of the screen and fades out as the tree bursts.
    const aurora=1.0-Math.min(1.0,t/.55);
    if(aurora>.001&&this.aurora){
      const a=this.aurora,au=a.uniforms;
      gl.viewport(0,0,W,H);gl.useProgram(a.program);
      for(let i=0;i<8;i++)gl.disableVertexAttribArray(i);
      gl.bindBuffer(gl.ARRAY_BUFFER,a.buffer);gl.enableVertexAttribArray(a.location);gl.vertexAttribPointer(a.location,2,gl.FLOAT,false,0,0);
      gl.uniform1f(au.uTime,this.elapsed);gl.uniform1f(au.uAurora,aurora*(1-this.collect*.75));gl.uniform1f(au.uAspect,this.width/this.height);
      gl.drawArrays(gl.TRIANGLES,0,6);
    }

    gl.viewport(0,0,W,H);
    gl.useProgram(this.program);this.bindAttributes(this.pointAttributes);
    gl.uniform1f(u.uTime,this.elapsed);gl.uniform1f(u.uBurst,t);gl.uniform1f(u.uAspect,aspect);
    gl.uniform1f(u.uScale,scale);    gl.uniform1f(u.uRotation,this.elapsed*.075+this.turn);
    gl.uniform1f(u.uLean,this.turn*.12);
    gl.uniform1f(u.uDpr,dpr);gl.uniform1f(u.uMotion,this.reduced?0:1);gl.uniform1f(u.uCollect,this.collect);gl.drawArrays(gl.POINTS,0,this.count);
    if(t<.23){
      const ribbon=this.ribbon,v=ribbon.uniforms;gl.useProgram(ribbon.program);this.bindAttributes(ribbon.attributes);
      gl.uniform1f(v.uAspect,aspect);gl.uniform1f(v.uScale,scale);gl.uniform1f(v.uRotation,this.elapsed*.075+this.turn);gl.uniform1f(v.uLean,this.turn*.12);
      gl.uniform1f(v.uBurst,t);gl.uniform1f(v.uTailStart,this.tailStart);gl.uniform1f(v.uReveal,this.reveal);gl.uniform1f(v.uCollect,this.collect);gl.uniform2f(v.uViewport,W/dpr,vh/dpr);
      for(const [width,opacity]of [[8,.06],[3.4,.18],[1.2,1.]]){gl.uniform1f(v.uWidth,width);gl.uniform1f(v.uOpacity,opacity);gl.drawArrays(gl.TRIANGLES,0,ribbon.count);}
    }
    this.canvas.dataset.mode=this.collect>.5?'photo':(this.target?'stardust':'tree');
    this.frame=requestAnimationFrame(t=>this.draw(t));
  }
  dispose(){cancelAnimationFrame(this.frame);this.resizeObserver?.disconnect();document.removeEventListener('visibilitychange',this.visibility);}
}

/* Splagent / local mesh editor. All distances in metres, Y up.
   apartment.js contains indexed geometry and the original maps from
   scannetpp_2a1b555966.glb. Two dense kitchen items stream fine detail on demand. */
// Each editor owns its own camera, selections and undo history.
function createSplagentEditor(root, scene, session) {
  'use strict';
  const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
  const mix=(a,b,t)=>a+(b-a)*t;
  function ease(t){t=clamp(t,0,1);return t*t*(3-2*t);}
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const rad=Math.PI/180;
  // Material slots share immutable textures across objects and undo records.
  const surfacesBook=[{name:'Original'}];
  const presets={
    dining:[-2.26,-.77,-1.13,-34,27,3.37],
    tabletop:[-2.04,-.355,-1.36,32,31,1.02],
    entryway:[4.33,-.43,2.60,-110,14,2.67],
    living:[-3.11,-.44,.94,162,25,4.05],
    bedroom:[1.21,-.70,-1.71,76,34,4.14],
    apartment:[0,-.46,0,-13,62,11.38]
  };
  // Each camera is represented by a target, azimuth, elevation and distance.
  function camera(pose,width,height) {
    const [x,y,z,az,el,d0]=pose, a=az*rad,b=el*rad;
    const c=Math.cos(a),s=Math.sin(a);
    // Blend into a width-constrained framing for full-apartment views.
    const fit=mix(1.34,1.94,ease((d0-6)/4));
    const frameFit=Math.max(1,fit*height/width);
    const d=room?d0:d0*frameFit;
    // Keep the eye on the visible side of the floor when looking up.
    const pitch=Math.max(b,Math.asin(clamp((-1.237-y)/d,-1,0)));
    const l=Math.cos(pitch),h=Math.sin(pitch);
    const right=[c,0,-s],up=[-s*h,l,-c*h],forward=[-s*l,-h,-c*l];
    const eye=[x-d*forward[0],y-d*forward[1],z-d*forward[2]];
    const k=height*.5/Math.tan(21*rad)/(room?frameFit:1);
    function project(x,y,z) {
      const v=[x-eye[0], y-eye[1], z-eye[2]], q=dot(v,forward);
      return [width*.5+dot(v,right)*k/q,height*.5-dot(v,up)*k/q,q];
    }
    function plane(px,py,y) {
      const v=forward.map((f,i)=>f+(right[i]*(px-width/2)+up[i]*(height/2-py))/k);
      if(v[1]>=-.005)return null;
      const t=(y-eye[1])/v[1];
      return [eye[0]+v[0]*t,eye[2]+v[2]*t];
    }
    return {eye,right,up,forward,k,width,height,project,plane};
  }
  // The standalone preview carries the same data in inert JSON blocks.
  async function asset(path,read){
    const block=document.getElementById('splagent-'+path);
    if(block)return JSON.parse(block.textContent);
    const tag=document.createElement('script');
    tag.src=root.dataset.src.replace('apartment.js',path);
    const unavailable=()=>new Error('Cannot read '+path+'. '+(location.protocol==='file:'?
      'Open the single-file preview or extract the entire ZIP before opening index.html.':
      'Check your connection and retry.'));
    try{
      await new Promise((ok,fail)=>{
        tag.onload=ok;tag.onerror=()=>fail(unavailable());document.head.appendChild(tag);
      });
      const value=read(tag);
      if(!value)throw unavailable();
      return value;
    }finally{tag.remove();}
  }
  let fallback;
  async function inflate(data){
    const raw=atob(data),compressed=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)compressed[i]=raw.charCodeAt(i);
    if(!fallback&&typeof DecompressionStream==='function'){
      try{
        const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      }catch(error){console.warn('Retrying mesh decompression in JavaScript',error);}
    }
    fallback??=window.fflate||asset('fflate-0.8.2.js',()=>window.fflate);
    return (await fallback).unzlibSync(compressed);
  }
  function unpackParts(bytes,parts){
    return parts.map(([offset,count,ni,tex,glass,alpha,rough,metal,lo,span,uvRange,keepOriginal])=>{
      // Byte planes and delta-coded indices. Coordinates are local to each
      // primitive's bounds so small objects retain sub-millimetre detail.
      const v=new Float32Array(count*11),q=new Uint8Array(16),idx=new Uint16Array(ni);
      for(let i=0;i<count;i++){
        for(let k=0;k<16;k++)q[k]+=bytes[offset+i+k*count];
        const a=i*11;
        for(let k=0;k<3;k++){
          v[a+k]=lo[k]+span[k]*(q[k*2]+q[k*2+1]*256)/65535;
          v[a+3+k]=(q[6+k]>127?q[6+k]-256:q[6+k])/127;
          v[a+6+k]=q[9+k]/255;
        }
        v[a+9]=(q[12]+256*q[13])/65535;v[a+10]=(q[14]+256*q[15])/65535;
      }
      if(uvRange)for(let k=0;k<v.length;k+=11){
        v[k+9]=uvRange[0]+uvRange[2]*v[k+9];
        v[k+10]=uvRange[1]+uvRange[3]*v[k+10];
      }
      let j=offset+16*count,previous=0;
      for(let i=0;i<ni;i++){
        let n=bytes[j++];
        if(n&128){
          n=(n&127)|(bytes[j++]<<7);
          if(n&16384)n=(n&16383)|(bytes[j++]<<14);
        }
        previous+=(n>>>1)^-(n&1);
        if(previous<0||previous>=count||j>bytes.length)throw Error('Damaged mesh buffer');
        idx[i]=previous;
      }
      return {v,idx,tex,glass,alpha,rough,metal,keepOriginal,repeat:!!uvRange};
    });
  }
  async function unpack(file,progress){
    const shapes=[];
    let current=-1,bytes;
    for(const [id,[name,box,parts,chunk,triangles]] of file.nodes.entries()){
      if(current!==chunk){
        bytes=await inflate(file.chunks[chunk]);current=chunk;
        if(progress)progress((chunk+1)/file.chunks.length);
      }
      const x=(box[0]+box[3])*.5,z=(box[2]+box[5])*.5;
      const batches=unpackParts(bytes,parts);
      const detail=triangles>batches.reduce((a,b)=>a+b.idx.length/3,0);
      shapes.push({id,name,box,x,z,batches,triangles,detail,w:box[3]-box[0],h:box[4]-box[1],d:box[5]-box[2]});
    }
    return shapes;
  }
  async function loadFineMesh(file,s){
    const key='detail'+s.id;
    if(!file[key])file[key]=await asset('detail-'+s.id+'.js',()=>file[key]);
    const {parts,data}=file[key],batches=unpackParts(await inflate(data),parts);
    if(batches.reduce((n,b)=>n+b.idx.length,0)!==s.triangles*3)throw Error('Incomplete detail mesh');
    s.fine=batches;
  }
  function projected(cam,d){
    const {s,t}=d;
    const [x,y,z]=cam.project(d.o.x,(s.box[1]+s.box[4])*.5+t.y,d.o.z);
    const radius=.5*Math.hypot(s.w,s.h,s.d);
    const rx=cam.width/(cam.k*2),ry=cam.height/(cam.k*2);
    const visible=z+radius>.018&&
      (z<=radius||(Math.abs(x-cam.width*.5)<=cam.width*.5+cam.k*radius*Math.hypot(1,rx)/z&&
                   Math.abs(y-cam.height*.5)<=cam.height*.5+cam.k*radius*Math.hypot(1,ry)/z));
    const pixels=cam.k*2*radius/Math.max(.018,z);
    return {visible,z,pixels};
  }

  // One independently pickable entry per exported mesh. The shell is the
  // floor material target, never a draggable object.
  const range=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i);
  const sections=[
    ['Bedroom',[31,171,172,29,28,179,177,178,30,27,168,32,173,174,175,33,34,97,98,99,169]],
    ['Dining',[57,...range(58,63),129,130,131,132]],
    ['Living room',[80,81,108,109,82,110,111,115,118,3,83,84,127,128,85,126,112,114,113,116,117,100,103,104]],
    ['Kitchen',[76,77,78,79,96,...range(133,157),...range(119,124),0,1,2,...range(5,7),...range(9,18),21,22]],
    ['Entrance',[72,73,74,75,19,20,160,101,102,158,159,...range(161,167)]],
    ['Fixtures',[...range(35,38),125,170,55,56,...range(105,107),...range(64,71)]],
    ['Panels, switches & sockets',[4,8,...range(23,26),...range(39,54),...range(86,95)]]
  ];
  const movable={
    57:'Dining table',58:'Chair 1',59:'Chair 2',60:'Chair 3',61:'Chair 4',62:'Chair 5',63:'Chair 6',
    129:'Carafe',130:'Glass 1',131:'Glass 2',132:'Placemat',
    80:'Armchair',81:'Sofa',82:'Coffee table',83:'TV stand',84:'Television',85:'Floor lamp',126:'Rug',
    177:'Upper basket',178:'Lower basket',179:'Top drawer',31:'Bed',29:'Bedside table 1',30:'Bedside table 2',28:'Bedside lamp 1',27:'Bedside lamp 2',
    171:'Pillow 1',172:'Pillow 2',32:'Dresser',72:'Console table',168:'Bedside rug',
    33:'Bedroom cabinet',34:'Vacuum cleaner',97:'Picture above bed 1',98:'Picture above bed 2',
    99:'Picture above dresser',169:'Bedroom curtain',173:'Dresser ornament',174:'Vase',175:'Dried flowers',
    108:'Cushion 1',109:'Cushion 2',112:'Houseplant',113:'Living room curtain',114:'Plant stand',
    76:'Kitchen cabinets',77:'Oven',78:'Cooktop',79:'Sink',96:'Upper cabinets',
    100:'Living room picture',110:'Tray',127:'Media device 1',128:'Media device 2',
    125:'Living room curtain rail',170:'Bedroom curtain rail',73:'Hall cabinet',164:'Doormat'
  };
  const names={accesspanels:'Access panel',ceilinglights:'Ceiling light',controls:'Switch',detectors:'Detector',
    doors:'Door',glazing:'Window',hallwall:'Hall fixture',sockets:'Socket',wallart:'Wall decoration',wallvents:'Vent'};
  const sectionsById=new Map();
  for(const [section,ids] of sections)for(const id of ids)sectionsById.set(id,section);
  function nameOf(s){
    if(s.title)return s.title;
    if(movable[s.id])return movable[s.id];
    const m=/^lay_(.+)_(.+)$/.exec(s.name);
    return m?(names[m[1]]||'Fixture')+' '+m[2]:sectionsById.get(s.id)+' item '+(s.id+1);
  }
  const get=(items,id)=>items.find(o=>o.id===id);
  function original(shapes) {
    return shapes.filter(s=>!s.library).map(s=>({id:s.id,src:s.id,parent:[129,130,131,132].includes(s.id)?57:null,
      x:s.x,z:s.z,a:0,lift:0,finish:0,carry:false,hidden:[35,36,37,38,125,170].includes(s.id),
      label:s.id===176?'':nameOf(s)}));
  }
  function onTable(o,t){
    if(!t||t.hidden||o.parent!==t.id)return false;
    const c=Math.cos(t.a),l=Math.sin(t.a),x=o.x-t.x,z=o.z-t.z;
    return t.deck!==false && Math.abs(x*c-z*l)<(t.halfW||.465) && Math.abs(x*l+z*c)<(t.halfD||.81);
  }
  function group(items,id) {
    const base=get(items,id);
    if(!base.carry)return [base];
    return [base,...items.filter(o=>!o.hidden&&onTable(o,base))];
  }
  // An editable pose is separate from the immutable, shared vertex buffers.
  const offset=o=>(o.elevation||0)+(o.supportY||0);
  const yawOf=o=>o.a+(o.mountYaw||0);
  function trans(o,s) {
    const c=Math.cos(yawOf(o)),l=Math.sin(yawOf(o));
    return {c,l,x:o.x-c*s.x-l*s.z,y:o.lift+offset(o),z:o.z+l*s.x-c*s.z};
  }
  function visible(items,shapes,overview,selected) {
    const draws=[];
    for(const o of items){
      if(o.hidden)continue;
      if(overview&&selected!==o.id&&(o.src===113||o.src===169||shapes[o.src].overhead))continue;
      const s=shapes[o.src], t=trans(o,s);
      draws.push({s,t,o,key:o.label?o.id:null,active:o.id===selected});
    }
    return draws;
  }
  function constrain(o,x,z,items,shapes) {
    const s=shapes[o.src], c=Math.abs(Math.cos(yawOf(o))),l=Math.abs(Math.sin(yawOf(o)));
    if(o.parent!==null&&onTable(o,get(items,o.parent))){
      const p=get(items,o.parent), b=shapes[p.src],ca=Math.cos(p.a),sa=Math.sin(p.a);
      const dx=x-p.x,dz=z-p.z;
      const rc=Math.abs(Math.cos(o.a-p.a)),rs=Math.abs(Math.sin(o.a-p.a));
      const mx=Math.max(0,((p.halfW*2||b.w)-s.w*rc-s.d*rs)*.5-.005), mz=Math.max(0,((p.halfD*2||b.d)-s.d*rc-s.w*rs)*.5-.005);
      const u=clamp(ca*dx-sa*dz,-mx,mx),v=clamp(sa*dx+ca*dz,-mz,mz);
      return [p.x+ca*u+sa*v,p.z-sa*u+ca*v];
    }
    const w=(s.w*c+s.d*l)/2,d=(s.d*c+s.w*l)/2;
    const [left,,back,right,,front]=room?.bounds||[-4.86,0,-3.23,4.86,0,3.40];
    return [clamp(x,left+w,right-w),clamp(z,back+d,front-d)];
  }
  function transformGroup(items,saved,id,x,z,yaw,lift) {
    const base=get(saved,id),a=yaw-base.a,c=Math.cos(a),l=Math.sin(a);
    for(const src of group(saved,id)){
      const o=get(items,src.id),dx=src.x-base.x,dz=src.z-base.z;
      o.x=x+c*dx+l*dz; o.z=z-l*dx+c*dz; o.a=src.a+a; o.lift=lift;
    }
  }
  function uniqueLabel(items,name,except){
    const labels=new Set(items.filter(o=>o!==except).map(o=>o.label));
    if(!labels.has(name))return name;
    let n=2;while(labels.has(name+' '+n))n++;
    return name+' '+n;
  }
  function duplicate(items,id,key) {
    const o=get(items,id);
    items.push({...o,id:key,carry:false,label:uniqueLabel(items,o.label.split(' · copy')[0]+' · copy')});
    return key;
  }

  // Short anticipation, lift without horizontal displacement, glide, then settle.
  function pickup(t){
    // A small vertical overshoot makes the pickup read before the glide.
    return t<.69?1.17*ease(t/.69):1.17-.17*ease((t-.69)/.31);
  }
  function hop(t,height) {
    const move=ease((t-.26)/.53);
    const lift=t<.26?pickup(t/.26):t<.79?1+.19*Math.sin(Math.PI*move):
      1-ease((t-.79)/.13)+.125*Math.sin(Math.PI*clamp((t-.92)/.08,0,1));
    return {move,lift:height*lift};
  }

  // The second batch on each dining chair is its metal frame.
  const paintable=(shape,batch)=>!batch.keepOriginal&&!batch.glass&&(shape.id<58||shape.id>63||batch===shape.batches[0]);

  // Single-pass forward shading with a filtered directional shadow map.
  const vs=`#version 300 es
  layout(location=0) in vec3 position;
  layout(location=1) in vec3 normal;
  layout(location=2) in vec3 color;
  layout(location=3) in vec2 uv;
  uniform vec3 eye, rightAxis, upAxis, forwardAxis, offset;
  uniform vec2 projection, rotation, outlineSize;
  uniform int pass;
  out vec3 P,N,C,S,localPos;
  out vec2 texcoord;
  void main(){
    mat2 R=mat2(rotation.x,-rotation.y,rotation.y,rotation.x);
    localPos=position;P=position; P.xz=R*P.xz; P+=offset;
    N=normal; N.xz=R*N.xz;
    C=color; texcoord=uv;
    vec3 d=P-eye;
    float depth=dot(d,forwardAxis);
    S=vec3((P.x+.36*P.y)/5.7,(P.z-.28*P.y)/4.3,-P.y*.55);
    if(pass==1) gl_Position=vec4(S,1.);
    else gl_Position=vec4(dot(d,rightAxis)*projection.x,dot(d,upAxis)*projection.y,
                           depth*1.00035-0.037,depth);
    if(pass==3){
      float a=float(gl_InstanceID)*.7853981634;
      gl_Position.xy+=outlineSize*vec2(cos(a),sin(a))*depth;
    }
  }`;
  const fs=`#version 300 es
  precision highp float;
  precision highp int;
  in vec3 P,N,C,S,localPos;
  uniform float tile, sheen;
  uniform vec4 printUV;
  uniform ivec2 printAxis;
  in vec2 texcoord;
  uniform highp sampler2D shade, surface, room;
  uniform vec4 optics;
  uniform vec3 eye, rightAxis, upAxis;
  uniform int pass, item, textured, glass;
  out vec4 result;
  float shadow(){
    vec3 st=S*.5+.5;
    float count=0.;
    for(int x=-1;x<=1;x++){
      for(int y=-1;y<=1;y++){
        float sampleZ=texture(shade,st.xy+vec2(float(x),float(y))*.00095).r;
        count+=smoothstep(.0012,.004,st.z-sampleZ);
      }
    }
    return count/9.;
  }
  void main(){
    if(pass==1){result=vec4(1.);return;}
    if(pass==2){result=vec4(float(item%256),float(item/256),0.,255.)/255.;return;}
    if(pass==3){result=vec4(vec3(1.,.992,.967)*.89,.89);return;}
    vec3 albedo=C;
    if(tile>0.){
      // Project each face in the original mesh's frame. The pattern moves
      // with the object instead of sliding through it on rotation.
      vec3 n=abs(cross(dFdx(localPos),dFdy(localPos)));
      vec2 uv=n.y>=max(n.x,n.z)?localPos.xz:(n.x>n.z?localPos.zy:localPos.xy);
      uv*=vec2(tile,-tile);
      if(printUV.x!=0.){
        uv=vec2(localPos[printAxis.x],localPos[printAxis.y])*printUV.xy+printUV.zw;
        uv=clamp(uv,vec2(.002),vec2(.998));
      }
      albedo=texture(surface,uv).rgb;
    }else if(textured==1) albedo*=texture(surface,texcoord).rgb;
    vec3 n=normalize(N+vec3(1e-6)), view=normalize(eye-P);
    if(dot(n,view)<0.)n=-n;
    vec3 sun=normalize(vec3(-.36,1.,.28));
    float lambert=max(0.,dot(n,sun));
    float occ=shadow();
    float rim=pow(1.-clamp(dot(n,view),0.,1.),3.);
    vec3 col=albedo*(.78+.080*n.y+.255*lambert)*(1.-.218*occ);
    col+=.014+.034*rim;
    if(sheen>0. && glass==0){
      vec3 r=reflect(-view,n);
      float spec=pow(max(0.,dot(r,sun)),32.);
      float stripe=1.-smoothstep(.03,.24,abs(r.x+.46));
      col+=sheen*(.45*spec+.25*stripe+.12*rim)*(.44+.56*albedo);
    }
    if(glass==1){
      // Low-roughness dielectric. Sample the already rendered room at a
      // refracted offset. The glTF transmission and alpha controls stay distinct.
      float nv=clamp(dot(n,view),0.,1.);
      float grazing=pow(1.-nv,3.);
      float fr=.04+.96*pow(1.-nv,5.);
      vec3 r=reflect(-view,n);
      vec2 uv=gl_FragCoord.xy/vec2(textureSize(room,0));
      vec2 slope=vec2(dot(n,rightAxis),dot(n,upAxis));
      vec2 bend=clamp(optics.w/max(.06,length(P-eye)),0.,.037)*slope*(.32+.68*nv);
      vec4 behind=texture(room,clamp(uv-bend,vec2(.001),vec2(.999)));
      vec4 direct=texture(room,uv);
      vec3 sky=vec3(.943,.944,.898);
      vec3 through=behind.rgb+(1.-behind.a)*sky;
      vec3 clear=direct.rgb+(1.-direct.a)*sky;
      vec3 tint=mix(vec3(1.),C,.38+.39*grazing);
      float soft=optics.z*.45+.003;
      float pane=(1.-smoothstep(.056,.067+soft,abs(r.x+.50)))*(1.-smoothstep(.73,.83,abs(r.y-.13)));
      float strip=(1.-smoothstep(.013,.029+soft,abs(r.x-.46)))*(1.-smoothstep(.64,.86,abs(r.y+.04)));
      float horizon=1.-smoothstep(.012,.065+soft,abs(r.y-.24));
      float glint=pow(max(0.,dot(r,sun)),max(10.,2./max(.003,optics.z*optics.z)));
      vec3 env=mix(vec3(.096,.126,.136),vec3(.98,.992,1.),smoothstep(-.4,.74,r.y));
      float weight=.55+.45*optics.y;
      vec3 body=mix(col,through*tint*(1.-.16*grazing),optics.x);
      vec3 filtered=mix(body,env,fr+.12*grazing);
      filtered+=vec3(.98,1.,1.)*(.25*pane+.38*strip+.105*horizon+.7*glint+.06*grazing);
      col=mix(clear,filtered,weight);
    }
    result=vec4(col,1.);
  }`;
  function gpu(gl,shapes,textures){
    function shader(which,src){
      const s=gl.createShader(which); gl.shaderSource(s,src);gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
      return s;
    }
    const prog=gl.createProgram();
    gl.attachShader(prog,shader(gl.VERTEX_SHADER,vs));
    gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,fs));
    gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const u={};
    for (const name of 'pass item outlineSize tile sheen printAxis printUV surface shade room optics glass textured eye rightAxis upAxis forwardAxis offset projection rotation'.split(' '))
      u[name]=gl.getUniformLocation(prog,name);
    gl.uniform1i(u.shade,1);gl.uniform1i(u.surface,0);gl.uniform1i(u.room,2);
    const meshBuffers=new WeakMap();
    function uploadBatch(batch){
      if(meshBuffers.has(batch))return meshBuffers.get(batch);
      const vao=gl.createVertexArray();gl.bindVertexArray(vao);meshBuffers.set(batch,vao);
      for(const [target,data] of [[gl.ARRAY_BUFFER,batch.v],[gl.ELEMENT_ARRAY_BUFFER,batch.idx]]){
        gl.bindBuffer(target,gl.createBuffer());gl.bufferData(target,data,gl.STATIC_DRAW);
      }
      for(let j=0;j<4;j++){
        gl.enableVertexAttribArray(j);gl.vertexAttribPointer(j,j===3?2:3,gl.FLOAT,false,44,j*12);
      }
      return vao;
    }
    function upload(img){
      const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      return t;
    }
    const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
    const maps=textures.map(upload);
    const room=gl.createTexture();
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,room);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);
    for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
    let roomW=1,roomH=1;
    function captureRoom(){
      gl.activeTexture(gl.TEXTURE2);
      if(roomW!==gl.canvas.width||roomH!==gl.canvas.height){
        roomW=gl.canvas.width;roomH=gl.canvas.height;
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,roomW,roomH,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      }
      gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,roomW,roomH);
      gl.activeTexture(gl.TEXTURE0);
    }
    const depth=gl.createTexture(), buffer=gl.createFramebuffer(),size=2048;
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,depth);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,size,size,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0);
    gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Shadow buffer unavailable');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.enable(gl.DEPTH_TEST);gl.disable(gl.DITHER);
    let lastCam,lastDraws,shadowKey;
    function pass(type){
      const shadow=type===1;
      gl.bindFramebuffer(gl.FRAMEBUFFER,shadow?buffer:null);
      gl.viewport(0,0,shadow?size:gl.canvas.width,shadow?size:gl.canvas.height);
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,shadow?maps[0]:depth);
      gl.activeTexture(gl.TEXTURE0);
      if(type===0){
        gl.enable(gl.STENCIL_TEST);gl.clearStencil(0);gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);
      }
      gl.clearColor(0,0,0,0);gl.clear(gl.DEPTH_BUFFER_BIT|(shadow?0:gl.COLOR_BUFFER_BIT));
      gl.uniform1i(u.pass,type);
      const transparent=[];
      for(const d of lastDraws){
        if(!shadow&&!d.bounds.visible)continue;
        const {s,t,active,key,o}=d;
        const replacement=o.finish?surfacesBook[o.finish]:null;

        gl.uniform3f(u.offset,t.x,t.y,t.z); gl.uniform2f(u.rotation,t.c,t.l);
        if(type===0)gl.stencilFunc(gl.ALWAYS,active?1:0,255);
        gl.uniform1i(u.item,key==null?0:key+1);
        for(const b of s.batches){
          const paint=paintable(s,b)?replacement:null;
          if(b.glass&&!paint&&type!==2){
            if(!shadow)transparent.push({d,b});
            continue;
          }
          if(type===0) {
            gl.uniform1f(u.tile,paint?.scale||0);
            gl.uniform1f(u.sheen,paint?.sheen||0);
            if(paint?.print){
              const [a,b,x,y,z,w]=printBounds(s);
              gl.uniform2i(u.printAxis,a,b);gl.uniform4f(u.printUV,x,y,z,w);
            }else gl.uniform4f(u.printUV,0,0,0,0);
            gl.bindTexture(gl.TEXTURE_2D,maps[paint?.map??b.tex]||maps[0]);
            gl.uniform1i(u.textured,b.tex>=0?1:0);gl.uniform1i(u.glass,paint?0:b.glass);
          }
          gl.bindVertexArray(uploadBatch(b));gl.drawElements(gl.TRIANGLES,b.idx.length,gl.UNSIGNED_SHORT,0);
        }
      }
      if(type===0){
        if(transparent.length){
          transparent.sort((a,b)=>b.d.bounds.z-a.d.bounds.z);
          let previous=null;
          gl.uniform1i(u.glass,1);gl.uniform1f(u.tile,0);gl.uniform1i(u.textured,0);
          for(const {d,b} of transparent){
            const {s,t,active}=d;
            if(!previous||(previous!==d&&d.bounds.pixels>48&&s.id>=129&&s.id<=131))captureRoom();
            previous=d;
            gl.stencilFunc(gl.ALWAYS,active?1:0,255);
            gl.uniform3f(u.offset,t.x,t.y,t.z);gl.uniform2f(u.rotation,t.c,t.l);
            gl.uniform4f(u.optics,b.glass,b.alpha,b.rough,s.id>=129&&s.id<=131 ? .022 : .002);
            gl.bindVertexArray(uploadBatch(b));gl.drawElements(gl.TRIANGLES,b.idx.length,gl.UNSIGNED_SHORT,0);
          }
        }
        // Stencil protects the original surface. Depth testing hides the
        // narrow outside stroke wherever another object is in front.
        gl.stencilFunc(gl.EQUAL,0,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.INCR);
        gl.depthMask(false);gl.depthFunc(gl.LEQUAL);gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1i(u.pass,3);
        gl.uniform2f(u.outlineSize,2.7/lastCam.width,2.7/lastCam.height);
        for(const {s,t,active,bounds} of lastDraws)if(active&&bounds.visible){
          gl.uniform3f(u.offset,t.x,t.y,t.z);gl.uniform2f(u.rotation,t.c,t.l);
          for(const b of s.batches){
            gl.bindVertexArray(uploadBatch(b));
            gl.drawElementsInstanced(gl.TRIANGLES,b.idx.length,gl.UNSIGNED_SHORT,0,8);
          }
        }
        gl.disable(gl.BLEND);gl.disable(gl.STENCIL_TEST);gl.depthMask(true);gl.depthFunc(gl.LESS);
      }
    }
    function render(cam,draws){
      lastCam=cam;lastDraws=draws;
      for(const d of lastDraws)d.bounds=projected(cam,d);
      gl.uniform3fv(u.eye,cam.eye);gl.uniform3fv(u.rightAxis,cam.right);gl.uniform3fv(u.upAxis,cam.up);
      gl.uniform3fv(u.forwardAxis,cam.forward);gl.uniform2f(u.projection,2*cam.k/cam.width,2*cam.k/cam.height);
      const key=draws.map(d=>[d.o.id,d.o.src,d.t.y,d.t.c,d.t.l,d.o.x,d.o.z,d.o.a,d.o.lift,d.o.finish,d.s.batches.length].join(',')).join('/');
      if(shadowKey!==key){pass(1);shadowKey=key;}
      pass(0);
    }
    function pick(x,y){
      if(!lastCam) return null;
      const w=gl.canvas.width,h=gl.canvas.height;
      const px=clamp(Math.floor(x*w/lastCam.width),0,w-1),py=clamp(h-1-Math.floor(y*h/lastCam.height),0,h-1);
      const p=new Uint8Array(4);gl.enable(gl.SCISSOR_TEST);gl.scissor(px,py,1,1);
      pass(2);gl.readPixels(px,py,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);gl.disable(gl.SCISSOR_TEST);
      pass(0);
      const value=p[0]+256*p[1];return value?value-1:null;
    }
    return {render,pick,addTexture:img=>maps.push(upload(img))-1};
  }

  // Match the glass pass on computers without WebGL2. Use the actual opaque
  // color buffer behind the object, rather than a constant glass color.
  function shadeGlass(pix,bg,q,x,y,W,H,kx,ky,R,U,F,nx,ny,nz,z,batch,thickness){
    const u=(x-W/2)/kx,v=(H/2-y)/ky;
    const lens=1/Math.sqrt(1+u*u+v*v);
    const vx=-(F[0]+u*R[0]+v*U[0])*lens,vy=-(F[1]+u*R[1]+v*U[1])*lens,vz=-(F[2]+u*R[2]+v*U[2])*lens;
    const side=nx*vx+ny*vy+nz*vz;
    const scale=(side<0?-1:1)/Math.sqrt(nx*nx+ny*ny+nz*nz+1e-12);
    nx*=scale;ny*=scale;nz*=scale;
    const nv=clamp(side*scale,0,1),g=(1-nv)**3,fr=.04+.96*(1-nv)**5;
    const rx=2*nv*nx-vx,ry=2*nv*ny-vy,rz=2*nv*nz-vz;
    const angle=Math.min(.037,thickness*z*lens)*(.32+.68*nv);
    const bx=clamp(Math.round(x-W*angle*(nx*R[0]+ny*R[1]+nz*R[2])),0,W-1);
    const by=clamp(Math.round(y+H*angle*(nx*U[0]+ny*U[1]+nz*U[2])),0,H-1);
    const behind=4*(bx+by*W);
    const soft=batch.rough*.45+.003;
    const pane=(1-ease((Math.abs(rx+.5)-.056)/(.011+soft)))*(1-ease((Math.abs(ry-.13)-.73)/.1));
    const strip=(1-ease((Math.abs(rx-.46)-.013)/(.016+soft)))*(1-ease((Math.abs(ry+.04)-.64)/.22));
    const horizon=1-ease((Math.abs(ry-.24)-.012)/(.053+soft));
    const glint=Math.max(0,(-.36*rx+ry+.28*rz)*.91)**Math.max(10,2/Math.max(.003,batch.rough**2));
    const gloss=.25*pane+.38*strip+.105*horizon+.7*glint+.06*g;
    const sky=[.943,.944,.898],low=[.096,.126,.136];
    for(let k=0;k<3;k++){
      const through=bg[behind+k]/255+(1-bg[behind+3]/255)*sky[k];
      const direct=bg[q*4+k]/255+(1-bg[q*4+3]/255)*sky[k];
      const tint=mix(1,batch.v[6+k],.38+.39*g);
      const env=mix(low[k],.98+.01*k,ease((ry+.4)/1.14));
      const body=through*tint*(1-.16*g);
      const shaded=mix(body,env,fr+.12*g)+gloss;
      pix[q*4+k]=255*mix(direct,shaded,.55+.45*batch.alpha);
    }
    pix[q*4+3]=255;
  }

  // Canvas renderer for devices without WebGL2. The same geometry, camera and
  // selection IDs are used in both paths.
  function software(canvas,textures){
    const ctx=canvas.getContext('2d');
    let ids,cam;
    const tmp=new Float32Array(65540*8);
    function render(view,draws){
      cam=view;
      const W=canvas.width,H=canvas.height,im=ctx.createImageData(W,H),pix=im.data;
      ids=new Int32Array(W*H).fill(-1);
      const depth=new Float32Array(W*H),{eye,right:R,up:U,forward:F}=cam;
      const surfaces=new Uint8Array(W*H);
      const kx=cam.k*W/cam.width,ky=cam.k*H/cam.height;
      const opaque=[],transparent=[];
      for(const d of draws){
        const {visible,z}=projected(cam,d);if(!visible)continue;
        for(const batch of d.s.batches){
          const glass=batch.glass;
          (glass?transparent:opaque).push({d,batch,z});
        }
      }
      let bg,previous;
      transparent.sort((a,b)=>b.z-a.z);
      for(const {d,batch} of opaque.concat(transparent)){
          const {s,t,o,key}=d;
          const {v,idx,tex,glass:glazed}=batch;
          const replacement=o.finish&&paintable(s,batch)?surfacesBook[o.finish]:null;
          const img=textures[replacement?.map??tex],p=tmp,glass=glazed&&!replacement;
          if(glass&&(!bg||(previous!==d&&s.id>=129&&s.id<=131))){
            if(!bg)bg=new Uint8ClampedArray(pix.length);
            bg.set(pix);previous=d;
          }
          const tile=replacement?.scale||0,print=replacement?.print?printBounds(s):null;
          const uv=(a,b,c,axis)=>{
            for(const k of [a,b,c]){
              const j=k/8*11,iz=p[k+2]>0?p[k+2]:1;
              if(print){
                p[k+6]=clamp(v[j+print[0]]*print[2]+print[4],.002,.998)*iz;
                p[k+7]=clamp(v[j+print[1]]*print[3]+print[5],.002,.998)*iz;
              }else{
                p[k+6]=v[j+(axis===0?2:0)]*tile*iz;
                p[k+7]=-v[j+(axis===1?2:1)]*tile*iz;
              }
            }
          };
          for(let i=0,j=0;i<v.length;i+=11,j+=8){
            const x=t.c*v[i]+t.l*v[i+2]+t.x-eye[0],y=v[i+1]+t.y-eye[1],z=t.c*v[i+2]-t.l*v[i]+t.z-eye[2];
            const q=x*F[0]+y*F[1]+z*F[2];
            if(q<.019){
              p[j]=(x*R[0]+y*R[1]+z*R[2])*kx;p[j+1]=-(x*U[0]+y*U[1]+z*U[2])*ky;
              p[j+2]=q-.019;p[j+6]=v[i+9];p[j+7]=v[i+10];continue;
            }
            p[j]=W/2+(x*R[0]+y*R[1]+z*R[2])*kx/q;
            p[j+1]=H/2-(x*U[0]+y*U[1]+z*U[2])*ky/q;
            p[j+2]=1/q;
            const nx=t.c*v[i+3]+t.l*v[i+5],ny=v[i+4],nz=t.c*v[i+5]-t.l*v[i+3];
            if(glass){
              p[j+3]=nx;p[j+4]=ny;p[j+5]=nz;
            }else{
              const vdot=nx*x+ny*y+nz*z,sgn=vdot>0?-1:1;
              const light=Math.max(0,sgn*(-.36*nx+ny+.28*nz)*.91);
              const rim=Math.max(0,1-Math.abs(vdot)/Math.sqrt(x*x+y*y+z*z))**3;
              let lum=.78+.08*ny*sgn+.255*light;
              if(replacement?.sheen){
                const rx=(x-2*vdot*nx)/Math.sqrt(x*x+y*y+z*z);
                lum+=replacement.sheen*(.28*(1-ease((Math.abs(rx+.46)-.03)/.21))+.15*rim);
              }
              for(let c=0;c<3;c++)p[j+3+c]=(replacement?1:v[i+6+c])*lum+.014+.034*rim;
            }
            p[j+6]=v[i+9]/q;p[j+7]=v[i+10]/q;
          }
          for(let i=0;i<idx.length;i+=3){
            const a=idx[i]*8,b=idx[i+1]*8,c=idx[i+2]*8;
            if(tile){
              const j=idx[i]*11,k=idx[i+1]*11,m=idx[i+2]*11;
              const ax=v[k]-v[j],ay=v[k+1]-v[j+1],az=v[k+2]-v[j+2];
              const bx=v[m]-v[j],by=v[m+1]-v[j+1],bz=v[m+2]-v[j+2];
              const nx=Math.abs(ay*bz-az*by),ny=Math.abs(az*bx-ax*bz),nz=Math.abs(ax*by-ay*bx);
              uv(a,b,c,ny>=Math.max(nx,nz)?1:nx>nz?0:2);
            }
            if(p[a+2]>0&&p[b+2]>0&&p[c+2]>0)triangle(a,b,c);
            else if(p[a+2]>0||p[b+2]>0||p[c+2]>0){
              // Clip triangles crossing the near plane, particularly the room floor.
              let j=65536*8;
              const polygon=[];
              for(const [m,n] of [[a,b],[b,c],[c,a]]){
                const inside=p[m+2]>0;
                if(inside)polygon.push(m);
                if(inside===(p[n+2]>0))continue;
                const f=inside?m:n,g=inside?n:m,dist=1/p[f+2];
                const k=(dist-.019)/(dist-.019-p[g+2]);
                p[j]=W/2+mix((p[f]-W/2)*dist,p[g],k)/.019;
                p[j+1]=H/2+mix((p[f+1]-H/2)*dist,p[g+1],k)/.019;
                p[j+2]=1/.019;
                for(let l=3;l<6;l++)p[j+l]=p[f+l];
                for(let l=6;l<8;l++)p[j+l]=mix(p[f+l]*dist,p[g+l],k)/.019;
                polygon.push(j);j+=8;
              }
              triangle(polygon[0],polygon[1],polygon[2]);
              if(polygon.length===4)triangle(polygon[0],polygon[2],polygon[3]);
            }
          }
          function triangle(a,b,c){
            const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
            const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(W-1,Math.floor(Math.max(ax,bx,cx)));
            const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy))),y1=Math.min(H-1,Math.floor(Math.max(ay,by,cy)));
            if(x0>x1||y0>y1)return;
            const area=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
            if(!area)return;
            const dx=(by-cy)/area,dy=(cx-bx)/area,ex=(cy-ay)/area,ey=(ax-cx)/area;
            for(let y=y0;y<=y1;y++){
              let u=(x0-cx)*dx+(y-cy)*dy,w=(x0-cx)*ex+(y-cy)*ey;
              for(let x=x0;x<=x1;x++,u+=dx,w+=ex){
                const h=1-u-w,q=y*W+x;
                if(u<0||w<0||h<0)continue;
                const z=u*p[a+2]+w*p[b+2]+h*p[c+2];
                if(z<=depth[q])continue;
                depth[q]=z;ids[q]=key??-1;
                surfaces[q]=s.id===176?(batch.keepOriginal?0:1):(o.id===57||s.id===132)?2:0;
                if(glass){
                  shadeGlass(pix,bg,q,x,y,W,H,kx,ky,R,U,F,
                    u*p[a+3]+w*p[b+3]+h*p[c+3],u*p[a+4]+w*p[b+4]+h*p[c+4],u*p[a+5]+w*p[b+5]+h*p[c+5],
                    z,batch,s.id>=129&&s.id<=131 ? .022 : .002);
                  continue;
                }
                let sample=0;
                if(img){
                  let tu=(u*p[a+6]+w*p[b+6]+h*p[c+6])/z,tv=(u*p[a+7]+w*p[b+7]+h*p[c+7])/z;
                  if(tile||batch.repeat){tu-=Math.floor(tu);tv-=Math.floor(tv);}
                  sample=4*(Math.min(img.height-1,Math.max(0,tv*img.height|0))*img.width+Math.min(img.width-1,Math.max(0,tu*img.width|0)));
                }
                for(let k=0;k<3;k++)pix[q*4+k]=(u*p[a+3+k]+w*p[b+3+k]+h*p[c+3+k])*(img&&!glass?img.data[sample+k]:255);
                pix[q*4+3]=255;
              }
            }
          }
      }
      // Project a soft footprint onto the floor or tabletop, leaving foreground
      // objects untouched. WebGL uses the scene's actual geometry for shadows.
      for(const {o,s} of draws){
        if(!o.label||s.role===126||s.role===168||o.src===126||o.src===132||(o.parent===null&&s.box[1]>-1.11))continue;
        const surface=o.parent===null?1:2;
        const gap=Math.max(0,o.lift+(o.elevation||0)),y=s.box[1]+(o.supportY||0),spread=1+gap*1.5;
        const [cx,cy,cz]=cam.project(o.x,y,o.z);
        if(cz<.05)continue;
        const w=Math.min(W,Math.max(3,Math.max(s.w,s.d)*kx*spread*.83/cz));
        const h=Math.min(H,w*Math.max(.2,Math.abs(F[1])));
        const alpha=(room ? .155 : .32)/(1+gap*6);
        for(let v=Math.max(0,Math.floor(cy-h));v<Math.min(H,cy+h);v++)
          for(let u=Math.max(0,Math.floor(cx-w));u<Math.min(W,cx+w);u++){
            const q=v*W+u;if(surfaces[q]!==surface)continue;
            const falloff=1-((u-cx)/w)**2-((v-cy)/h)**2;
            if(falloff>0)for(let k=0;k<3;k++)pix[4*q+k]*=1-alpha*falloff*falloff;
          }
      }
      const target=draws.find(d=>d.active)?.key;
      if(target!=null){
        const edge=new Uint8Array(W*H),r=1.35*W/cam.width,n=Math.ceil(r+.5);
        for(let i=0;i<ids.length;i++)if(ids[i]===target){
          if(ids[i-1]===target&&ids[i+1]===target&&ids[i-W]===target&&ids[i+W]===target)continue;
          const x=i%W,y=(i-x)/W;
          for(let t=-n;t<=n;t++)for(let u=-n;u<=n;u++){
            const j=i+t*W+u;
            if(x+u<0||x+u>=W||y+t<0||y+t>=H||ids[j]===target||depth[j]>depth[i]+.005)continue;
            edge[j]=Math.max(edge[j],227*clamp(r+.5-Math.hypot(u,t),0,1));
          }
        }
        for(let i=0;i<edge.length;i++)if(edge[i]){
          const j=i*4,a=edge[i]/255;
          if(!pix[j+3]){pix[j]=255;pix[j+1]=253;pix[j+2]=247;pix[j+3]=edge[i];}
          else for(let c=0;c<3;c++)pix[j+c]=mix(pix[j+c],c===0?255:c===1?253:247,a);
        }
      }
      ctx.putImageData(im,0,0);
    }
    function pick(x,y){
      if(!cam)return null;
      const k=ids[Math.floor(x*canvas.width/cam.width)+canvas.width*Math.floor(y*canvas.height/cam.height)];
      return k>=0?k:null;
    }
    return {render,pick,addTexture:img=>textures.push(pixels(img))-1};
  }

  // Draw only the selection cue and the transient effects in screen space.
  // The actual lift, translation, rotation and shadow are in world space.
  function tip(o,s){
    // Emit pickup sparkles from the chair back, away from the table.
    const back={58:[0,.225],59:[-.236,0],60:[-.232,0],61:[.232,0],62:[.232,0],63:[0,-.226]};
    const [x,z]=back[o.src]||[0,0],c=Math.cos(o.a),l=Math.sin(o.a);
    return [o.x+c*x+l*z,s.box[4]+o.lift+offset(o),o.z-l*x+c*z];
  }
  function effects(ctx,cam,bursts,now){
    const W=cam.width,H=cam.height;
    ctx.clearRect(0,0,W,H);
    function disc(x,y,r,fill,stroke,line=1.5){
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();
      if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke();}
    }
    function star(x,y,r,a,fill){
      ctx.save();ctx.translate(x,y);ctx.rotate(a);ctx.beginPath();ctx.moveTo(0,-r*1.25);
      ctx.quadraticCurveTo(.15*r,-.16*r,r,0);
      ctx.quadraticCurveTo(.15*r,.16*r,0,r*1.25);
      ctx.quadraticCurveTo(-.15*r,.16*r,-r,0);
      ctx.quadraticCurveTo(-.15*r,-.16*r,0,-r*1.25);
      ctx.closePath();ctx.lineJoin='round';ctx.strokeStyle='#fffef5';ctx.lineWidth=2.1;
      ctx.stroke();ctx.fillStyle=fill;ctx.fill();ctx.restore();
    }
    for(const b of bursts){
      const t=clamp((now-b.time)/b.duration,0,1);
      const [x,y,z]=cam.project(b.x,b.y,b.z);
      if(z<=.02||t===0||t===1)continue;
      const r=clamp(b.r*cam.k/z,24,110);
      const f=1-(1-t)**3,fade=1-ease((t-.42)/.58);
      ctx.save();ctx.globalAlpha=fade;
      if(b.kind==='land'){
        for(let i=0;i<8;i++){
          const a=i*Math.PI/4+.22,xx=x+Math.cos(a)*r*(.61+f*.80),yy=y+Math.sin(a)*r*.44*(.6+f*.8)-f*15;
          const size=(i%2?8:11)*Math.sin(Math.PI*t)**.6;
          ctx.save();ctx.translate(xx,yy);ctx.scale(size,size);
          ctx.beginPath();ctx.moveTo(-.77,.44);
          ctx.bezierCurveTo(-1.6,.18,-1.24,-.69,-.69,-.58);
          ctx.bezierCurveTo(-.59,-1.5,.51,-1.39,.59,-.57);
          ctx.bezierCurveTo(1.37,-.78,1.52,.29,.78,.44);
          ctx.quadraticCurveTo(0,.66,-.77,.44);
          ctx.fillStyle='#fffdf2';ctx.fill();ctx.strokeStyle='#f8c18c';ctx.lineWidth=.14;ctx.stroke();
          ctx.restore();
        }
      }
      const cols=['#ffbf43','#ffa384','#ffe8b3','#ffd95e'];
      for(let i=0;i<4;i++){
        const sign=i%2?1:-1,far=i<2;
        const xx=x+sign*((far ? .7 : .32)*r+f*(far?25:17));
        const yy=y-(b.kind==='land'?0:5)-(far?28:51)*f+(i%2?7:-5)+t*t*10;
        const size=Math.sin(Math.PI*t)**.56*(far?13:8);
        star(xx,yy,size,sign*(t*.8-.25),cols[i]);
        disc(xx+7*sign,yy+15,size*.22,'#fff8dd','#fff',1);
      }
      ctx.restore();
    }
  }

  // The five base colours for oak, suede, cement, rose and oxblood were
  // sampled from the local BlenderKit catalogue. Textures are generated here.
  const finishes=[
    ['Oak','plank','c19673',.54,'Polished oak'],
    ['Walnut','plank','79523c',.48,'Walnut'],
    ['Ivory','marble','ece9e1',.58,'Ivory marble'],
    ['Rose','marble','d0a3a4',.66,'Pink marble'],
    ['Cement','stone','b2afad',.68,'Concrete'],
    ['Linen','weave','e7d9bb',2.4,'Natural linen'],
    ['Denim','weave','496781',2.4,'Denim'],
    ['Sage','weave','94ac94',2.4,'Sage weave'],
    ['Cognac','hide','ad5e37',1.8,'Cognac leather'],
    ['Ash','plank','e0cba9',.47,'Whitewashed ash'],
    ['Teak','plank','aa6135',.47,'Oiled teak'],
    ['Ebony','plank','3b302b',.5,'Dark stained wood'],
    ['Chalk','lacquer','f3f1e8',.8,'Chalk white'],
    ['Ink','metal','292c31',1.4,'Blackened steel'],
    ['Brass','metal','c59b5e',1.4,'Brushed brass'],
    ['Suede','hide','1c4565',1.75,'Blue suede'],
    ['Oxblood','hide','783421',1.75,'Leather'],
    ['Cobalt','weave','214cb8',2,'Cobalt cotton'],
    ['Red','weave','d7392f',2,'Vermilion wool'],
    ['Sun','weave','f4b121',2,'Sunflower yellow'],
    ['Mist','weave','edeae3',2,'Ivory bouclé'],
    ['Moss','weave','475c44',2,'Moss wool'],
    ['Mint','weave','9cd7bb',2,'Mint cotton'],
    ['Petal','weave','f7a5bd',2,'Blush pink'],
    ['Pool','weave','2797a8',2,'Turquoise canvas'],
    ['Stone','stone','c2af97',.8,'Sandstone'],
    ['Clay','stone','bf6448',1,'Terracotta'],
    ['Smoke','weave','767575',2.4,'Graphite linen'],
    ['Jade','weave','236257',2,'Deep jade']
  ];
  const zones={
    floor:[176],seating:[58,59,60,61,62,63,80,81,108,109],
    cabinets:[29,30,179,32,33,72,73,76,83,96],bedding:[31,171,172],
    tables:[57,82],rugs:[126,168,164],curtains:[113,169]
  };
  const namesToIds=new Map(finishes.map(([key],i)=>[key,i+1]));
  // Each room has a material schedule. Accents refer to individual source
  // objects, so independent furniture copies inherit the same treatment.
  function look(name,zh,motif,scheme,accents={}){
    const [floor,wood,table,sofa,chair,dining,bed,accent,trim,curtain]=scheme.split(' ');
    const plan=new Map();
    function set(ids,key){
      if(!namesToIds.has(key))throw Error('Missing finish '+key);
      for(const src of ids)plan.set(src,namesToIds.get(key));
    }
    set(zones.floor,floor);set(zones.cabinets,wood);set(zones.tables,table);
    set([81],sofa);set([80],chair);set(range(58,63),dining);set([31],bed);
    set([108,171,132,174],accent);set([109,172],chair);
    set([85,114,110],trim);set(zones.curtains,curtain);
    for(const [key,ids] of Object.entries(accents))set(ids,key);
    const palette=[floor,sofa,chair,accent,trim].map(key=>'#'+finishes[namesToIds.get(key)-1][2]);
    const note=[176,81,80].map(id=>finishes[plan.get(id)-1][4]).join(' · ');
    return {name,zh,motif,plan,palette,note};
  }
  const looks=[
    {name:'Original',zh:'原始房间',plan:new Map(),palette:['#b17f4b','#8b8b8c','#1f4140','#f4e9d8','#523623'],note:'Restore the captured finishes and keep the layout.'},
    look('Nordic','北欧风','pine','Ash Chalk Ash Mist Sage Sage Mist Denim Ash Mist',{Ash:[29,30,32,83],Mist:[58,63]}),
    look('Bauhaus','包豪斯风','blocks','Cement Chalk Ink Cobalt Red Cobalt Mist Sun Ink Mist',{Red:[58,61,109,179],Sun:[59,63,96],Ink:[62,83],Chalk:[82]}),
    look('Japandi','日式北欧','sun','Oak Walnut Walnut Linen Moss Linen Linen Clay Ebony Linen',{Ash:[96],Stone:[82]}),
    look('Mid-century','世纪中叶现代','mobile','Walnut Teak Teak Jade Sun Cognac Sage Cognac Brass Linen',{Walnut:[82,96],Jade:[58,63]}),
    look('American Retro','美式复古','plaid','Walnut Ebony Walnut Oxblood Moss Cognac Suede Linen Brass Linen',{Moss:[76],Walnut:[96,83],Oxblood:[58,63]}),
    look('Modern Luxe','现代轻奢','fan','Ivory Ebony Ivory Mist Suede Suede Mist Brass Brass Smoke',{Brass:[82,179],Ivory:[96],Suede:[171],Rose:[132]}),
    look('Natural Wood','原木风','rings','Ash Oak Oak Linen Sage Linen Mist Moss Oak Linen',{Oak:[29,30,96],Ash:[82,83,32],Linen:[109,172]}),
    look('Wabi-Sabi','侘寂风','ink','Stone Oak Stone Linen Smoke Linen Linen Clay Walnut Linen',{Walnut:[82,83],Stone:[96],Smoke:[58,63],Clay:[174,108]}),
    look('French Vintage','法式中古','fleur','Oak Walnut Ivory Sage Oxblood Linen Mist Rose Brass Linen',{Chalk:[96,76,179],Walnut:[82],Mist:[109,172],Oxblood:[58,63]})
  ];

  // Artwork and woven motifs are made on demand. Map a single print into
  // the mesh bounds, keeping it registered when the piece moves or rotates.
  function printBounds(s){
    const b=s.box;
    if(s.id===100)return [0,1,-1/s.w,-1/s.h,b[3]/s.w,b[4]/s.h];
    if(s.id===97||s.id===98)return [2,1,1/s.d,-1/s.h,-b[2]/s.d,b[4]/s.h];
    return [0,2,1/s.w,-1/s.d,-b[0]/s.w,b[5]/s.d];
  }
  function makePrint(style,rug){
    const cv=document.createElement('canvas'),c=cv.getContext('2d');
    cv.width=480;cv.height=rug?640:300;
    const W=cv.width,H=cv.height;
    c.scale(W/480,H/300);
    const [floor,sofa,chair,accent,trim]=style.palette;
    const paper='#f4ecda',ink='#292b2a',red='#d43f2d',blue='#1e4eb1',gold='#f3b92f';
    const box=(x,y,w,h,t)=>{c.fillStyle=t;c.fillRect(x,y,w,h);};
    const dot=(x,y,r,t)=>{c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=t;c.fill();};
    function arc(x,y,r,a,b,t,l){
      c.beginPath();c.arc(x,y,r,a*Math.PI,b*Math.PI);c.strokeStyle=t;c.lineWidth=l;c.stroke();
    }
    function line(x,y,u,v,t,l){
      c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.strokeStyle=t;c.lineWidth=l;c.stroke();
    }
    function bloom(x,y,r,t){
      for(let j=0;j<6;j++){
        const a=j*Math.PI/3;dot(x+Math.cos(a)*r,y+Math.sin(a)*r,r*.62,t);
      }
      dot(x,y,r*.54,gold);
    }
    const border=(width,t,inset)=>{
      c.lineWidth=width;c.strokeStyle=t;c.strokeRect(inset,inset,480-inset*2,300-inset*2);
    };
    const mode=style.motif;
    box(0,0,480,300,paper);
    if(mode==='blocks'){
      box(36,34,132,126,blue);dot(236,97,62,red);box(302,165,144,97,gold);
      arc(244,161,75,0,1,ink,43);box(34,161,133,9,ink);
      for(let i=0;i<6;i++)box(325+i*20,42,8,105,ink);
    }else if(mode==='pine'||mode==='sun'){
      dot(mode==='sun'?229:343,mode==='sun'?142:92,mode==='sun'?95:36,mode==='pine'?'#d9b677':red);
      for(let j=0;j<4;j++){
        c.fillStyle=[floor,chair,accent,trim][j];
        c.beginPath();c.moveTo(0,300);
        for(let x=0;x<=480;x+=2){
          const y=136+j*40+Math.sin(x*.019+1.5*j)*23+Math.sin(x*.031-j)*13;
          c.lineTo(x,y);
        }
        c.lineTo(480,300);c.fill();
      }
    }else if(mode==='fleur'){
      box(0,0,480,300,'#ddd4ba');
      for(let i=0;i<6;i++)for(let j=0;j<4;j++){
        const x=i*80+29+j%2*20,y=36+j*77;
        line(x,y+21,x+13,y-19,'#516744',3);
        arc(x+5,y+4,10,0,1.3,'#6d814f',6);
        bloom(x+9,y-12,7,chair);
      }
    }else if(mode==='mobile'){
      for(let j=0;j<5;j++){
        const x=75+j*83,y=85+j%3*58;
        line(x,24,x,y,ink,4);dot(x,y,35,[accent,sofa,chair,trim,ink][j]);
        line(x,y+37,x,264,ink,2);
      }
    }else if(mode==='fan'){
      box(0,0,480,300,chair);
      for(let j=0;j<3;j++)for(let i=0;i<5;i++)
        for(let r=15;r<=68;r+=12)arc(i*130+j%2*65,100+j*100,r,1,2,trim,3);
    }else if(mode==='plaid'){
      box(0,0,480,300,sofa);c.globalAlpha=.72;
      for(let i=0;i<480;i+=73)for(const [w,x,t] of [[22,0,chair],[6,24,ink],[3,53,paper],[2,60,trim]]){
        box(i+x,0,w,300,t);box(0,i+x,480,w,t);
      }
      c.globalAlpha=1;
    }else if(mode==='rings'||mode==='ink'){
      for(let i=0;i<20;i++){
        c.globalAlpha=mode==='rings'?.67:.21;
        arc(243+7*Math.cos(i),148+4*Math.sin(i),mode==='rings'?14+i*6:102+9*Math.sin(i*12),.33+i*.009,2.18-i*.011,mode==='rings'?floor:ink,mode==='rings'?2:7);
      }
      c.globalAlpha=1;
    }
    if(rug){
      c.globalAlpha=['ink','sun','pine','rings'].includes(mode)?.65:.18;
      box(0,0,480,300,paper);c.globalAlpha=1;
      border(7,paper,7);border(3,trim,15);border(1.5,trim,20);
    }else{border(26,paper,13);border(9,trim,5);}
    const img=c.getImageData(0,0,W,H),d=img.data;
    let seed=976;
    for(let i=0;i<d.length;i+=4){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const grain=(seed/4294967296-.5)*(rug?26:9)+(rug&&((i/4/W|0)%3===0)?-8:0);
      for(let a=0;a<3;a++)d[i+a]+=grain;
    }
    c.putImageData(img,0,0);return cv;
  }

  function makePattern(type,hex){
    const n=type==='plank'||type==='marble'?384:192,canvas=document.createElement('canvas');
    canvas.width=n;canvas.height=n;
    const c=canvas.getContext('2d'),img=c.createImageData(n,n),d=img.data;
    const color=hex.match(/../g).map(a=>parseInt(a,16));
    let seed=parseInt(hex,16);
    const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)-.5;
    const samples=Float32Array.from({length:65536},rand);
    const noise=(x,y,nx,ny)=>{
      const u=x*nx,v=y*ny,X=Math.floor(u),Y=Math.floor(v),a=ease(u-X),b=ease(v-Y);
      const ix=(X%nx+nx)%nx,iy=(Y%ny+ny)%ny,jx=(ix+1)%nx,jy=(iy+1)%ny;
      return mix(mix(samples[ix+iy*256],samples[jx+iy*256],a),mix(samples[ix+jy*256],samples[jx+jy*256],a),b);
    };
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const u=i/n,v=j/n;
      let amount=0;
      if(type==='plank'){
        const board=j>>5,x=(i+board*145)%n,grain=v+noise(u,v,4,8)*.024+noise(u,v,7,18)*.006;
        const seam=j%32===0||x===0;
        amount=noise(u,grain,3,121)*32+noise(u,grain,6,47)*18+noise(u,grain,3,15)*26+
          Math.sin(grain*814+noise(u,v,4,11)*8)*4+samples[board+57]*26+rand()*9;
        if(seam)amount-=30;else if(j%32===1)amount+=6;
        amount*=.73;
      }else if(type==='marble'){
        const drift=noise(u,v,3,3)+.33*noise(u,v,7,7)+.095*noise(u,v,17,17)+.038*noise(u,v,51,51)+rand()*.018;
        const vein=Math.abs(Math.sin(Math.PI*(u+v+drift*1.65)));
        amount=drift*27+noise(u,v,31,31)*7+rand()*8-45*Math.exp(-vein*19)-12*Math.exp(-vein*4);
      }else if(type==='metal'){
        amount=samples[j]*9+rand()*4+noise(u,v,3,7)*5;
      }else if(type==='lacquer'){
        amount=rand()*3+noise(u,v,3,4)*2;
      }else if(hex==='bf6448'){
        const edge=Math.min(i%48,j%48);
        amount=rand()*12+noise(u,v,13,16)*20+samples[Math.floor(j/48)*8+Math.floor(i/48)]*16;
        if(!edge)amount=52;
      }else if(type==='weave'){
        amount=rand()*17+samples[i%256]*7+samples[256+j%256]*8+((i%3===0||j%3===0)?-7:5);
      }else{
        amount=rand()*19+noise(u,v,5,5)*16+noise(u,v,47,47)*13+noise(u,v,119,119)*13;
        if(type==='hide')amount+=Math.cos(noise(u,v,80,80)*11)*7;
        else if(rand()>.485)amount-=38;
      }
      const k=(j*n+i)*4;
      for(let a=0;a<3;a++)d[k+a]=color[a]+amount;
      d[k+3]=255;
    }
    c.putImageData(img,0,0);return canvas;
  }

  // Local imports are data only. Read packed color images from ordinary
  // little-endian 64-bit Blender files without opening or executing the scene.
  function packedColor(bytes){
    const ascii=new TextDecoder('latin1');
    if(!ascii.decode(bytes.subarray(0,12)).startsWith('BLENDER-v'))return null;
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    let slot='',best=null,rank=-1;
    for(let off=12;off+24<=bytes.length;){
      const size=view.getUint32(off+4,true),a=off+24,b=a+size;
      if(b>bytes.length)break;
      const code=ascii.decode(bytes.subarray(off,off+2));
      if(code==='IM')slot=ascii.decode(bytes.subarray(a,Math.min(b,a+1300))).replaceAll('\0',' ');
      else if(code!=='DA')slot='';
      if(code==='DA'&&size>300&&((bytes[a]===255&&bytes[a+1]===216&&bytes[a+2]===255)||
        (bytes[a]===137&&bytes[a+1]===80&&bytes[a+2]===78&&bytes[a+3]===71))){
        const score=/(base.?colou?r|diffuse|albedo|[_ .]col(our|or)?[_. 0-9])/i.test(slot)?5:
          /normal|rough|height|displace|specular|metallic|[_ .]ao[_. ]|gloss|bump|opacity/i.test(slot)?-1:0;
        if(score>rank){rank=score;best=bytes.subarray(a,b);}
      }else if(slot&&size<2048&&size>12&&code==='DA'){
        const text=ascii.decode(bytes.subarray(a,b));
        if(/\.(png|jpe?g)/i.test(text))slot+=' '+text.replaceAll('\0',' ');
      }
      off=b;
    }
    return best;
  }
  async function importTexture(file){
    const blend=/\.blend$/i.test(file.name);
    if(file.size>128*1024*1024)throw Error('Choose a file under 128 MB.');
    let blob=file;
    if(blend){
      const bytes=packedColor(new Uint8Array(await file.arrayBuffer()));
      if(!bytes)throw Error('No packed base color found. Use an uncompressed Blender 4 file or export its color map as PNG or JPG.');
      blob=new Blob([bytes],{type:bytes[0]===137?'image/png':'image/jpeg'});
    }else if(!/\.(jpe?g|png|webp)$/i.test(file.name))throw Error('Choose a PNG, JPG, WebP or .blend file.');
    const image=new Image(),url=URL.createObjectURL(blob);
    try{
      image.src=url;await image.decode();
      const sc=Math.min(1,1024/Math.max(image.width,image.height));
      const cv=document.createElement('canvas');
      cv.width=Math.max(1,Math.round(image.width*sc));cv.height=Math.max(1,Math.round(image.height*sc));
      cv.getContext('2d').drawImage(image,0,0,cv.width,cv.height);return cv;
    }finally{URL.revokeObjectURL(url);}
  }

  // Controls
  let room=null;
  const $=s=>root.querySelector(s),btn=a=>$('[data-act="'+a+'"]');
  const icons={
    orbit:'M4 10Q7 6 14 7Q22 8 22 12Q22 17 12 17Q2 17 2 12M4 5v5h5M12 3v2m0 14v2M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    pan:'M7 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-13 4l-3-5q-1-3 2-2l2 2',
    move:'M2 12h20M12 2v20M5 9l-3 3 3 3M19 9l3 3-3 3M9 5l3-3 3 3M9 19l3 3 3-3',
    left:'M4 4v6h6M4 10a8.3 8.3 0 1 1 2 8M12 10v4',
    right:'M20 4v6h-6m6 0a8.3 8.3 0 1 0-2 8M12 10v4',
    undo:'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',
    reset:'M4 10A8.3 8.3 0 1 1 6 18M4 4v6h6',
    full:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
    home:'M2.5 11 12 3l9.5 8M5 10v10h5v-6h4v6h5V10',
    plus:'M5 12h14M12 5v14',minus:'M5 12h14',
    cube:'M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
    focus:'M4 9V5q0-1 1-1h4m6 0h4q1 0 1 1v4M4 15v4q0 1 1 1h4m6 0h4q1 0 1-1v-4M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    turn:'M20 10A8.3 8.3 0 1 0 18 18M20 4v6h-6',
    copy:'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM4 15q-1 0-1-2V5q0-2 2-2h8q2 0 2 1',
    delete:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
    hide:'M3 3l18 18M9 5.5Q17 4 22 12q-1 2-3 3.8M6 7Q3 9 2 12q6 9 14 6M9 10a3 3 0 0 0 5 5',
    show:'M2 12q10-14 20 0-10 14-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    chair:'M6 12 5 6q0-3 3-3h8q3 0 3 3l-1 6M6 12h12q2 0 2 2t-2 2H6q-2 0-2-2t2-2ZM7 16l-1 5m11-5 1 5',
    jug:'M9 3h6l-1 3v3c0 3 4 5 4 9q0 3-6 3t-6-3c0-4 4-6 4-9V6L9 3ZM8 14q2-1 4 0t4 0',
    glass:'M5 5h12l-2 15H7L5 5ZM6 12q2-2 5 0t5 0M19 3v6m-3-3h6'
  };
  function icon(el,key){
    const fill=({chair:'#a1d9bf',jug:'#ffcf98',glass:'#b6e2eb'})[key]||'none';
    el.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="'+fill+'" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[key]+'"/></svg>';
  }
  root.querySelectorAll('[data-icon]').forEach(n=>icon(n,n.dataset.icon));
  const loader=$('.ed-loader'),stage=$('.ed-stage'),fx=$('.ed-effects'),select=$('.ed-selection select'),note=$('.ed-note');
  const ctx=fx.getContext('2d'),reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let canvas=$('.ed-world');
  function pixels(img){
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
    const context=c.getContext('2d');context.drawImage(img,0,0);
    return context.getImageData(0,0,img.width,img.height);
  }
  async function load(){
    const primary=scene==='scannet-01';
    const data=primary
      ? (window.SplagentApartment??=await asset('apartment.js',()=>window.SplagentApartment))
      : await asset('rooms/'+scene+'.js',tag=>tag.roomData);
    if(!root.isConnected)return;
    room=data.room;
    const [shapes,images]=await Promise.all([unpack(data,p=>{loader.textContent='Preparing the room · '+Math.round(p*100)+'%';}),Promise.all(data.textures.map(async src=>{
      const img=new Image();img.src='data:image/jpeg;base64,'+src;await img.decode();return img;
    }))]);
    if(!root.isConnected)return;
    if(room){
      // Original apartment actions use fixed IDs 0–179. Keep the floor at
      // 176, and allocate a separate ID range for the other rooms' objects.
      const objects=shapes.splice(0);
      const shell=objects.shift();
      if(shell.name!=='room_shell')throw Error('Missing room shell');
      shell.id=176;shapes[shell.id]=shell;room.bounds=shell.box;
      sections.length=0;sectionsById.clear();
      const groups={Furniture:[],Objects:[],Fixtures:[]};
      for(const s of objects){
        const [title,role,category,overhead]=room.meta[s.id];
        s.title=title;s.role=role;s.overhead=overhead;
        s.id+=200;shapes[s.id]=s;
        groups[category].push(s.id);sectionsById.set(s.id,category);
      }
      sections.push(...Object.entries(groups));
      Object.assign(presets,room.views);
      $('.ed-try').hidden=true;
      const views=$('.ed-views');
      for(const button of views.children)button.hidden=true;
      for(const key of Object.keys(room.views)){
        let button=views.querySelector('[data-view="'+key+'"]');
        if(!button){
          button=document.createElement('button');button.dataset.view=key;
          button.textContent=({living:'Living room',kitchen:'Kitchen'})[key];
        }
        button.hidden=false;views.appendChild(button);
      }
    }
    let engine,fast=false;
    try{
      const gl=canvas.getContext('webgl2',{alpha:true,stencil:true,antialias:true,preserveDrawingBuffer:true});
      if(gl&&!gl.getContextAttributes().stencil)throw Error("Stencil unavailable");
      if(gl){engine=gpu(gl,shapes,images);fast=true;}
    }catch(error){
      console.warn('Using the Canvas renderer',error);
      const next=canvas.cloneNode();canvas.replaceWith(next);canvas=next;
    }
    if(!engine)engine=software(canvas,images.map(pixels));
    mount(shapes,engine,fast);
  }
  function mount(shapes,engine,fast){
    const defaults=room?Object.fromEntries(Object.entries(room.defaults).map(([v,id])=>[v,id+200])):{dining:59,tabletop:129,living:82,entryway:73,bedroom:28,apartment:57};
    // Camera presets and demos refer to original IDs. Never reuse them after deletion.
    let nextItemId=shapes.length;
    let roomStyle=looks[0];
    let items=original(shapes),selected=defaults.apartment,pose=presets.apartment.slice(),view='apartment',cam;
    let animation=null,hand=null,pinch=null,history=[],bursts=[],dirty=true,ticket=0,onscreen=true;
    let W=0,H=0,noticeTimer,mode='orbit',reveal=false;
    function setMode(next){
      mode=next;
      for(const key of ['orbit','pan','move'])btn(key).setAttribute('aria-pressed',String(mode===key));
      canvas.style.cursor=mode==='pan'?'all-scroll':mode==='move'?'move':'grab';
      $('.ed-help').textContent=mode==='move'?'Drag to move · Shift-drag up or down to change height · Escape returns to Orbit':
        mode==='pan'?'Drag to pan · Scroll or pinch to zoom · Escape returns to Orbit':
        'Drag anywhere to orbit · Right-drag or Shift-drag to pan · Double-click to focus · Select Move object to drag furniture';
    }
    const points=new Map(),slider=$('#ed-yaw'),degrees=$('#ed-deg'),carry=$('#ed-carry');
    let turning=null;
    const angleOf=o=>Math.round((((-o.a/rad)%360+360)%360)*10)/10;
    function setAngle(value,typing=false){
      slider.value=String(value);slider.setAttribute('aria-valuetext',value+' degrees');
      if(!typing)degrees.value=String(value);
      btn('zero').disabled=!available(chosen())||value%360===0;
    }
    function previewAngle(field){
      const raw=field.valueAsNumber;
      if(!Number.isFinite(raw)||hand||pinch)return;
      if(!turning){
        finish();
        if(!available(chosen()))return;
        turning=snapshot();bursts=[];toast('');
      }
      const base=get(turning,selected);
      const deg=raw===360?360:Math.round(((raw%360+360)%360)*10)/10;
      const yaw=deg===360?0:-deg*rad;
      transformGroup(items,turning,selected,base.x,base.z,yaw,0);
      setAngle(deg,field===degrees);refresh();
    }
    function commitAngle(cancel=false){
      if(turning){
        const prev=get(turning,selected);
        if(cancel||angleOf(prev)===angleOf(chosen()))items=turning;
        else remember(turning);
        turning=null;btn('undo').disabled=!history.length;
      }
      setAngle(angleOf(chosen()));refresh();
    }
    for(const field of [slider,degrees]){
      field.addEventListener('input',()=>previewAngle(field));
      field.addEventListener('change',()=>commitAngle(!Number.isFinite(field.valueAsNumber)));
      field.addEventListener('blur',()=>commitAngle(!Number.isFinite(field.valueAsNumber)));
      field.addEventListener('keydown',e=>{
        if(e.key==='Escape'||e.key==='Enter'){
          e.preventDefault();e.stopPropagation();commitAngle(e.key==='Escape'||!Number.isFinite(field.valueAsNumber));field.blur();
        }
      });
    }
    slider.addEventListener('pointercancel',()=>commitAngle(true));
    carry.addEventListener('change',()=>{if(ready()&&chosen().id===57)chosen().carry=carry.checked;});
    const vertical=$('#ed-height'),cm=$('#ed-cm'),level=()=>Math.round((chosen().elevation||0)*100);
    let lifting=null;
    function limits(o){
      const s=shapes[o.src],y=o.supportY||0;
      return [Math.min(0,Math.ceil((-1.245-s.box[1]-y)*100)),Math.max(0,Math.floor((1.41-s.box[4]-y)*100))];
    }
    function syncLevel(typing=false){
      const o=chosen(),[lo,hi]=limits(o);
      for(const field of [vertical,cm]){
        field.disabled=!available(o);
        field.min=lo;field.max=hi;
        if(!typing||field!==cm)field.value=level();
      }
      vertical.setAttribute('aria-valuetext',level()+' cm');
      btn('level').disabled=!available(o)||!level();
    }
    function changeLevel(o,value,typing=false){
      const next=clamp(Math.round(value),...limits(o))/100;
      const dy=next-(o.elevation||0);
      o.elevation=next;
      if(o.id===57&&o.carry)for(const child of items)if(onTable(child,o))child.supportY=(child.supportY||0)+dy;
      syncLevel(typing);refresh();
    }
    function commitLevel(cancel=false){
      if(!lifting)return;
      if(cancel||level()===Math.round((get(lifting,selected).elevation||0)*100))items=lifting;
      else remember(lifting);
      lifting=null;btn('undo').disabled=!history.length;syncLevel();refresh();
    }
    for(const field of [vertical,cm]){
      field.addEventListener('input',()=>{
        if(!Number.isFinite(field.valueAsNumber)||hand||pinch||!available(chosen()))return;
        if(!lifting){finish();lifting=snapshot();}
        changeLevel(chosen(),field.valueAsNumber,field===cm);
      });
      field.addEventListener('change',()=>commitLevel(!Number.isFinite(field.valueAsNumber)));
      field.addEventListener('blur',()=>{commitLevel(!Number.isFinite(field.valueAsNumber));syncLevel();});
      field.addEventListener('keydown',e=>{
        if(e.key==='Escape'||e.key==='Enter'){
          e.preventDefault();e.stopPropagation();commitLevel(e.key==='Escape'||!Number.isFinite(field.valueAsNumber));field.blur();
        }
      });
    }
    vertical.addEventListener('pointercancel',()=>commitLevel(true));
    let menuSize=0;
    const menuOptions=new Map();
    function syncMenu(){
      if(menuSize!==items.length||items.some(o=>o.label&&menuOptions.get(o.id)?.dataset.src!==String(o.src))){
        menuSize=items.length;menuOptions.clear();
        const categories=[];
        for(const [section,ids] of sections){
          const group=document.createElement('optgroup');group.label=section;
          const entries=[];
          for(const src of ids)for(const obj of items)if(obj.src===src){
            const opt=document.createElement('option');opt.value=String(obj.id);opt.dataset.src=String(src);
            menuOptions.set(obj.id,opt);entries.push(opt);
          }
          if(entries.length){group.replaceChildren(...entries);categories.push(group);}
        }
        const prompt=new Option('Choose an object','');
        prompt.disabled=true;prompt.hidden=true;
        select.replaceChildren(prompt,...categories);
      }
      for(const obj of items)if(obj.label){
        const opt=menuOptions.get(obj.id),name=obj.label+(obj.hidden?' (hidden)':'');
        if(opt.textContent!==name)opt.textContent=name;
      }
      select.value=selected===null?'':String(selected);
    }
    // A cleared selection leaves the camera in place and cannot affect another object.
    const emptySelection={id:null,src:176,label:'',a:0,hidden:true,carry:false};
    const chosen=()=>get(items,selected)||emptySelection;
    const canDelete=o=>!!o?.label;
    const exists=id=>!!get(items,id);
    const available=o=>o&&!o.hidden;
    const snapshot=()=>items.map(o=>({...o,lift:0}));
    function remember(before=snapshot()){
      history.push({items:before,selected,view,pose:pose.slice(),reveal,roomStyle});
      if(history.length>40)history.shift();
    }
    function toast(text){
      clearTimeout(noticeTimer);note.textContent=text;note.classList.toggle('ed-show',!!text);
      if(text)noticeTimer=setTimeout(()=>note.classList.remove('ed-show'),1450);
    }
    function ui(){
      const o=chosen(),off=!available(o);
      syncMenu();syncLibrary();syncLevel();
      btn('delete').disabled=!canDelete(o);
      btn('delete').title=canDelete(o)?'Delete '+o.label+' (Delete or Backspace)':'Select an object to delete';
      btn('hide').disabled=!o.label;
      const noTop=!exists(57)||get(items,57).deck===false;
      btn('chair').disabled=!exists(59);
      btn('glass').disabled=noTop||!exists(130);
      btn('jug').disabled=noTop||!exists(129);
      $('[data-view="tabletop"]').disabled=noTop;
      $('.ed-bedparts').hidden=get(items,29)?.src!==29||view!=='bedroom'&&![29,177,178,179].includes(o.src);
      $('.ed-sofaparts').hidden=get(items,81)?.src!==81||!exists(108)&&!exists(109)||!reveal&&view!=='living'&&![81,108,109].includes(o.src);
      $('.ed-sofaparts small').hidden=!reveal;
      btn('reveal').textContent=reveal?'Show sofa':'Hide sofa temporarily';
      for(const [a,id] of [['cushion1',108],['cushion2',109]]){
        btn(a).disabled=!exists(id);
        btn(a).setAttribute('aria-pressed',String(selected===id));
      }
      for(const [a,id,label] of [['upper',177,'upper basket'],['lower',178,'lower basket'],['drawer',179,'drawer']]){
        btn(a).disabled=!exists(id);
        if(!exists(id))continue;
        const moved=storageOut(id);
        btn(a).textContent=(a==='drawer'?(moved?'Close ':'Open '):(moved?'Return ':'Pull out '))+label;
      }
      for(const k of ['copy','focus'])btn(k).disabled=off;
      slider.disabled=degrees.disabled=off;
      setAngle(angleOf(o));carry.checked=o.carry;
      $('.ed-carry').hidden=off||o.id!==57||o.deck===false||target.value!=='object';
      syncMaterials();
      btn('undo').disabled=!history.length;
      btn('hide').querySelector('span').textContent=off?'Show':'Hide';
      icon(btn('hide').querySelector('i'),off?'show':'hide');
      btn('chair').querySelector('span').textContent=isOut()?'Tuck chair in':'Pull out a chair';
      btn('jug').querySelector('span').textContent=jugAway()?'Return the carafe':'Move the carafe';
      root.querySelectorAll('[data-view]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.view===view)));
      refresh();
    }
    function drawScene(){
      cam=camera(pose,W,H);
      const draws=visible(items,shapes,view==='apartment',selected).filter(d=>!reveal||d.o.id!==81);
      for(const d of draws){
        const s=d.s;
        if(s.library||!s.detail)continue;
        const bounds=projected(cam,d);
        if(bounds.visible&&(bounds.pixels>78||d.active)){
          if(s.fine)d.s={...s,batches:s.fine};
          else if(!s.loading){
            s.loading=true;
            loadFineMesh(window.SplagentApartment,s).then(refresh).catch(err=>{
              console.warn('Detail mesh unavailable',err);
              toast('Could not load additional kitchen detail.');
              setTimeout(()=>{s.loading=false;},10000);
            });
          }
        }
      }
      engine.render(cam,draws);dirty=false;
    }
    function resize(){
      W=stage.clientWidth;H=stage.clientHeight;if(!W||!H)return;
      const scale=fast?Math.min(window.devicePixelRatio||1,2,2100/W):Math.min(1.25,850/W);
      const ratio=Math.min(window.devicePixelRatio||1,2);
      canvas.width=Math.round(W*scale);canvas.height=Math.round(H*scale);
      fx.width=Math.round(W*ratio);fx.height=Math.round(H*ratio);
      ctx.setTransform(fx.width/W,0,0,fx.height/H,0,0);refresh();
    }
    function refresh(){dirty=true;schedule();}
    function schedule(){if(!ticket&&onscreen)ticket=requestAnimationFrame(frame);}
    function frame(time){
      ticket=0;if(!W||!H||!onscreen)return;
      if(animation){
        const t=clamp((time-animation.start)/animation.ms,0,1);
        animation.step(t);
        if(t===1)finish();
        dirty=true;
      }
      if(hand?.mode==='move')follow(time);
      if(dirty)drawScene();
      bursts=bursts.filter(b=>time-b.time<b.duration);
      effects(ctx,cam,bursts,time);
      if(animation||bursts.length||hand?.mode==='move')schedule();
    }
    function finish(){
      if(!animation)return;
      const a=animation;animation=null;a.step(1);a.done();refresh();
    }
    function animate(ms,step,done){
      animation={ms,start:performance.now(),step,done};
      if(reduce.matches)finish();else refresh();
    }
    function particles(o,kind){
      if(reduce.matches)return;
      const s=shapes[o.src];
      const [x,y,z]=kind==='land'?[o.x,s.box[1],o.z]:tip(o,s);
      bursts.push({kind,x,y,z,r:Math.max(s.w,s.d)*.57,
        time:performance.now(),duration:kind==='land'?540:440});
      schedule();
    }
    function height(o){
      const s=shapes[o.src];
      if(o.src>=177&&o.src<=179)return .006;
      return clamp(.155*s.h+.075*Math.max(s.w,s.d),.038,.21);
    }
    function travel(id,x,z,a,hide=false){
      const base=snapshot(),o=get(base,id),h=height(o);
      particles(o,'up');
      let landed=false;
      animate(hide?320:900,t=>{
        const {move,lift}=hide?{move:0,lift:ease(t)*h}:hop(t,h);
        transformGroup(items,base,id,mix(o.x,x,move),mix(o.z,z,move),mix(o.a,a,move),lift);
        if(!hide&&t>=.92&&!landed){particles(get(items,id),'land');landed=true;}
      },()=>{
        transformGroup(items,base,id,x,z,a,0);
        if(hide)get(items,id).hidden=true;
        ui();
      });
    }
    function setView(name,pick=true){
      reveal=false;view=name;pose=presets[name].slice();
      if(pick)selected=available(get(items,defaults[name]))?defaults[name]:null;
      if(exists(57)&&(name==='tabletop'||name==='dining')){
        const t=get(items,57);
        if(name==='tabletop')pose[1]+=offset(t)+shapes[t.src].box[4]-shapes[57].box[4];
        pose[0]+=t.x-shapes[57].x;pose[2]+=t.z-shapes[57].z;
      }
      ui();
    }
    function center(o){
      if([108,109].includes(o.src)&&exists(81))reveal=true;
      setMode('orbit');
      const s=shapes[o.src],r=Math.max(s.w,s.h,s.d);
      pose=[o.x,(s.box[1]+s.box[4])*.5+offset(o),o.z,pose[3],clamp(pose[4],15,40),clamp(r*2.15,.28,6.1)];
      refresh();
    }
    function restore(){
      const old=history.pop();if(!old)return;
      ({items,selected,view,pose,reveal,roomStyle}=old);bursts=[];toast('Edit undone');ui();
    }
    function show(o){
      o.hidden=false;
    }
    // A copy starts at the source, then hops to a nearby free position.
    function copyObject(o){
      const s=shapes[o.src],d=Math.max(s.w,s.d)*1.12+.033;
      const id=duplicate(items,o.id,nextItemId++),dst=get(items,id);
      let best=[o.x,o.z],score=-Infinity;
      for(const step of [1,1.55,2.1,2.75,3.55,4.35])for(let i=0;i<16;i++){
        const a=(i*22.5-pose[3])*rad;
        const [x,z]=constrain(dst,o.x+Math.cos(a)*d*step,o.z+Math.sin(a)*d*step,items,shapes);
        const dist=Math.hypot(x-o.x,z-o.z);
        let value=-Math.abs(dist-d)-.001*i;
        for(const target of items){
          if(target.id===id||target.parent!==o.parent||!target.label||!available(target))continue;
          if([126,132].includes(target.src)&&target.src!==o.src)continue;
          const other=shapes[target.src],sep=.52*(Math.max(other.w,other.d)+Math.max(s.w,s.d));
          value-=12*Math.max(0,sep+.012-Math.hypot(x-target.x,z-target.z));
        }
        if(value>score){best=[x,z];score=value;}
      }
      selected=id;target.value='object';ui();travel(id,...best,o.a);
    }
    function local(table,x,z){
      const c=Math.cos(table.a),l=Math.sin(table.a);
      return [table.x+c*x+l*z,table.z-l*x+c*z];
    }
    function isOut(){const chair=get(items,59);return !!chair&&Math.hypot(chair.x-shapes[59].x,chair.z-shapes[59].z)>.28;}
    function jugAway(){const j=get(items,129),t=get(items,57);return !!j&&!!t&&Math.hypot(j.x-t.x,j.z-t.z)>.22;}
    function example(action){
      remember();
      selected=action==='chair'?59:action==='jug'?129:130;
      const o=chosen(),t=get(items,57);
      show(o);target.value='object';setView(action==='chair'?'dining':'tabletop',false);
      if(action==='glass'){copyObject(o);return;}
      let goal;
      if(action==='chair'){
        pose=presets.dining.slice();
        goal=isOut()?[shapes[59].x,shapes[59].z]:[shapes[59].x-.59,shapes[59].z+.08];
      }else{
        goal=jugAway()?local(t,shapes[129].x-shapes[57].x,shapes[129].z-shapes[57].z):local(t,-.235,.176);
      }
      travel(o.id,...constrain(o,...goal,items,shapes),o.a);
    }
    function zoom(factor){pose[5]=clamp(pose[5]*factor,.12,21);refresh();}
    async function full(){
      if(document.fullscreenElement){await document.exitFullscreen();return;}
      if(root.classList.contains('ed-expanded')){root.classList.remove('ed-expanded');return;}
      try{await root.requestFullscreen();}catch{root.classList.add('ed-expanded');}
    }
    function ready(){
      if(hand||pinch)return false;
      if(lifting)commitLevel();
      if(turning)commitAngle();
      finish();toast('');bursts=[];refresh();return true;
    }
    const library=$('.ed-library'), catalog=$('.ed-catalog'), status=$('.ed-lib-status');
    const furniture=new Map(), sources=[];
    sections.push(['Furniture library',sources]);
    let revision=0;
    const addTab=$('[data-library="add"]'),swapTab=$('[data-library="replace"]'),caption=$('.ed-lib-target');
    const slots=new Set([29,30,31,32,33,57,58,59,60,61,62,63,72,73,80,81,82,83,85,114]);
    if(room)for(const s of shapes)if(s?.role&&![113,126,168].includes(s.role))slots.add(s.id);
    const fronts={29:90,30:90,31:90,32:-90,33:-90,58:180,59:90,60:90,61:-90,62:-90,63:0,73:-90,80:-130,81:180};
    const contents={29:[28,177,178,179],30:[27],31:[171,172],32:[173,174,175],72:[160],73:[102,158,161,162,163,165,166],81:[108,109],82:[110,111,115,118],83:[84,127,128],114:[112]};
    const flat=new Set(["3A-09-72", "3A-09-28", "31-09-80", "ec614d4e30-26", "17758-45", "17761-58", "17764-65", "31-09-15", "17766-36", "21-02-46", "17763-65", "17764-13", "J20_02-53", "2ab7bea148-24", "21-02-47", "2a1b555966-32", "J20_02-55", "17758-10", "17766-83"]);
    let replacing=false;
    const filters=$('.ed-categories');
    filters.addEventListener('click',event=>{
      const button=event.target.closest('[data-filter]');
      if(!button)return;
      for(const tab of filters.children)tab.setAttribute('aria-pressed',String(tab===button));
      const group=button.dataset.filter;
      for(const card of catalog.children)card.hidden=group!=='All'&&card.dataset.group!==group;
      catalog.scrollTop=0;status.textContent='';
    });
    function syncLibrary(){
      const o=chosen();
      swapTab.disabled=!available(o)||!(slots.has(o.src)||shapes[o.src].library);
      if(swapTab.disabled)replacing=false;
      addTab.setAttribute('aria-pressed',String(!replacing));swapTab.setAttribute('aria-pressed',String(replacing));
      caption.textContent=swapTab.disabled?'Select a visible piece of furniture to replace it.':(replacing?'Replacing ':'Selected · ')+o.label;
      for(const b of catalog.querySelectorAll('button')){
        const label=b.textContent.trim();
        b.setAttribute('aria-label',replacing?'Replace '+o.label+' with '+label:'Add '+label);
        b.disabled=replacing&&shapes[o.src].catalogKey===b.dataset.furniture;
      }
    }
    for(const b of [addTab,swapTab])b.addEventListener('click',()=>{
      if(catalog.hasAttribute('aria-busy'))return;
      replacing=b===swapTab;status.textContent='';syncLibrary();
    });
    function swapPiece(o,s,key,name){
      const previous=o.label,old=shapes[o.src],slot=o.slot??o.src;
      const isFlat=flat.has(key);
      // Original meshes have their room orientation baked into the vertices.
      // Keep user rotation separate from the local front of each library model.
      const base=shapes[slot],turn=isFlat&&Math.abs(base.w-base.d)>.12&&((s.w>s.d)!==(base.w>base.d));
      const yaw=isFlat?(turn?Math.PI/2:0):(fronts[slot]||0)*rad;

      remember();
      if(o.id===57){
        o.deck=isFlat;
        o.halfW=(turn?s.d:s.w)/2;o.halfD=(turn?s.w:s.d)/2;
        o.carry=isFlat;
      }
      Object.assign(o,{slot,src:s.id,mountYaw:yaw,label:uniqueLabel(items,name,o)});
      o.finish=finishFor(roomStyle,o);
      const ids=contents[o.id]||[];
      for(const item of items){
        if(!ids.includes(item.id)&&!(o.id===57&&item.parent===57))continue;
        const movableTop=isFlat&&![177,178,179,108,109,171,172,127,128].includes(item.id)&&o.id!==73;
        if(!movableTop){
          if(!item.hidden){item.stowed=true;item.hidden=true;}
          continue;
        }
        if(item.stowed){item.hidden=false;item.stowed=false;}
        item.supportY=s.box[4]-base.box[4]+(o.elevation||0);
        if(o.id===57){
          const c=Math.cos(o.a),l=Math.sin(o.a),dx=item.x-o.x,dz=item.z-o.z;
          const part=shapes[item.src],r=Math.max(part.w,part.d)/2;
          const u=Math.max(0,o.halfW-r-.01),v=Math.max(0,o.halfD-r-.01);
          [item.x,item.z]=local(o,clamp(c*dx-l*dz,-u,u),clamp(l*dx+c*dz,-v,v));
        }
      }
      if(o.id===81)reveal=false;
      target.value='object';ui();library.open=false;
      library.querySelector('summary').focus({preventScroll:true});
      stage.scrollIntoView({block:'center',behavior:'instant'});
      toast(previous+' → '+o.label);
    }
    // Match each standalone mesh to the finish used by its counterpart in the apartment.
    const groupRoles={Chairs:80,Sofas:81,Tables:57,Storage:33,Beds:31,Accessories:85};
    const pieceRoles={
      '3A-09-27':60,'17761-40':60,'01ce24e652-8':60,'J20_02-38':60,'17764-54':60,'17758-47':60,
      '3A-09-72':82,'17758-45':82,'17761-58':82,'17764-65':82,'31-09-15':82,'21-02-46':82,'17764-13':82,
      'J20_02-53':29,'17758-10':29,'21-02-47':83,'J20_02-55':83,'2a1b555966-32':32,'2a1b555966-112':174
    };
    // Only the two original loose cushions belong to this sofa. Copies stay independent.
    function sofaCushion(o){
      return contents[81].includes(o.id)&&get(items,81)?.src===81;
    }
    function styleRole(o){
      if(sofaCushion(o))return 81;
      const shape=shapes[o.src];
      if(!shape.library)return shape.role??o.src;
      const slot=o.slot;
      // Preserve position-specific accents when swapping e.g. one dining chair for another.
      if(slot!=null&&zones[shape.zone]?.includes(slot))return slot;
      return shape.role;
    }
    function finishFor(style,o){
      return style.plan.get(styleRole(o))??0;
    }
    function separatePlanter(shape){
      // In this scan the pot rim is 26 cm above the base. Keep the foliage unpainted.
      shape.batches=shape.batches.flatMap(b=>{
        const pot=[],leaves=[];
        for(let i=0;i<b.idx.length;i+=3){
          const a=b.idx[i],c=b.idx[i+1],d=b.idx[i+2];
          const y=(b.v[a*11+1]+b.v[c*11+1]+b.v[d*11+1])/3;
          (y<shape.box[1]+.26?pot:leaves).push(a,c,d);
        }
        return [pot,leaves].map((faces,i)=>({...b,idx:new Uint16Array(faces),keepOriginal:i===1})).filter(part=>part.idx.length);
      });
    }
    async function readPiece(key,group){
      if(furniture.has(key))return furniture.get(key);
      const library=window.SplagentFurniture??={};
      const file=library[key]??=await asset('furniture/'+key+'.js',()=>library[key]);
      const [s]=await unpack(file);
      const maps=await Promise.all(file.textures.map(async data=>{
        const img=new Image();img.src='data:image/jpeg;base64,'+data;
        await img.decode();return engine.addTexture(img);
      }));
      for(const b of s.batches)if(b.tex>=0)b.tex=maps[b.tex];
      s.catalogKey=key;s.library=true;s.id=shapes.length;
      s.role=pieceRoles[key]??groupRoles[group];
      s.zone=Object.keys(zones).find(zone=>zones[zone].includes(s.role));
      if(key==='2a1b555966-112')separatePlanter(s);
      shapes.push(s);sources.push(s.id);sectionsById.set(s.id,'Furniture library');
      furniture.set(key,s);
      return s;
    }
    function freeFloor(s){
      function footprint(shape,a){
        const c=Math.abs(Math.cos(a)),l=Math.abs(Math.sin(a));
        return [(shape.w*c+shape.d*l)/2,(shape.w*l+shape.d*c)/2];
      }
      const occupied=items.filter(o=>!o.hidden&&o.label&&![126,168,164].includes(styleRole(o))&&shapes[o.src].box[1]<-.88)
        .map(o=>[o.x,o.z,...footprint(shapes[o.src],yawOf(o))]);
      let best=null,score=Infinity;
      for(const [x0,z0,x1,z1,cx,cz] of room?.areas||[[-4.65,-3.05,-.65,1.93,-3.6,-1.3],[.55,.72,4.52,3.06,2.9,1.6]]){
        for(const a of [0,Math.PI/2]){
          const [w,d]=footprint(s,a);
          for(let x=x0+w;x<=x1-w;x+=.10)for(let z=z0+d;z<=z1-d;z+=.10){
            const cost=Math.hypot(x-cx,z-cz)+(a?.24:0)+(x0>0?3:0);
            if(cost>=score||occupied.some(([u,v,r,t])=>Math.abs(x-u)<w+r+.05&&Math.abs(z-v)<d+t+.05))continue;
            best={x,z,a};score=cost;
          }
        }
        if(best)break;
      }
      return best;
    }
    catalog.addEventListener('click',async e=>{
      const button=e.target.closest('[data-furniture]');
      if(!button||catalog.hasAttribute('aria-busy')||!ready())return;
      const key=button.dataset.furniture,name=button.textContent.trim(),version=revision;
      const previous=replacing?chosen():null;
      catalog.setAttribute('aria-busy','true');status.textContent='Loading '+name+'…';
      try{
        const s=await readPiece(key,button.dataset.group);
        if(version!==revision||!ready())return;
        if(previous){
          if(previous!==chosen()||swapTab.disabled||!replacing){status.textContent='Selection changed. Choose a piece again.';return;}
          swapPiece(previous,s,key,name);return;
        }
        const place=freeFloor(s);
        if(!place){status.textContent='Move, hide or delete another piece to make room.';return;}
        const id=nextItemId++;
        remember();
        const piece={id,src:s.id,parent:null,...place,lift:0,carry:false,hidden:false,label:uniqueLabel(items,name)};
        piece.finish=finishFor(roomStyle,piece);
        items.push(piece);
        selected=id;target.value='object';view='apartment';reveal=false;setMode('move');
        pose=[place.x,s.box[1]+s.h*.5,place.z,place.a/rad+20,29,Math.max(1.9,s.h*2.35,s.w*1.85,s.d*1.85)];
        ui();library.open=false;library.querySelector('summary').focus({preventScroll:true});
        stage.scrollIntoView({block:'center',behavior:'instant'});toast(name+' added · Drag to move or press Delete');
      }catch(error){console.error(error);status.textContent='Unable to load this piece. Check the furniture folder and try again.';}
      finally{
        catalog.removeAttribute('aria-busy');
        if(status.textContent.startsWith('Loading'))status.textContent='';
      }
    });
    function storageOut(id){
      const o=get(items,id),s=shapes[id];return Math.hypot(o.x-s.x,o.z-s.z)>.05;
    }
    function storageAction(id){
      remember();
      setView('bedroom',false);selected=id;target.value='object';
      const o=chosen(),s=shapes[id],back=storageOut(id);show(o);
      const x=s.x+(back?0:id===179 ? .146 : .19);
      pose=[.49,-.844,-.599,112,17,1.14];
      setMode('orbit');ui();travel(id,x,s.z,back?0:o.a);
    }
    function inspectCushion(id){
      setView('living',false);reveal=true;selected=id;target.value='object';
      pose=[-4,-.773,1.39,162,20,1.58];
      setMode('orbit');ui();
    }
    function deleteItem(o){
      if(!canDelete(o))return;
      remember();
      // Keep dependent objects in the menu so Show and Undo can recover them.
      // Independently repositioned accessories should stay where the visitor left them.
      const linked=contents[o.id]||[];
      let stowed=0;
      for(const child of items){
        const attached=child.parent===o.id;
        if(!attached&&!linked.includes(child.id))continue;
        const base=shapes[child.id];
        const moved=!attached&&(Math.hypot(child.x-base.x,child.z-base.z)>.01||Math.abs(child.elevation||0)>.01);
        const supported=attached?onTable(child,{...o,hidden:false})&&!child.elevation:!moved;
        if(attached)child.parent=null;
        if(supported&&!child.hidden){child.hidden=true;stowed++;}
      }
      items=items.filter(item=>item!==o);
      selected=null;reveal=false;replacing=false;status.textContent='';revision++;
      if(o.id===57&&view==='tabletop'){view='dining';pose=presets.dining.slice();}
      target.value='object';
      ui();canvas.focus({preventScroll:true});
      toast(o.label+' deleted'+(stowed?' · '+stowed+' hidden':'')+' · Undo to restore');
    }
    function action(act){
      if(!ready())return;
      const o=chosen();
      if(['orbit','pan','move'].includes(act))return setMode(act);
      if(act==='left'||act==='right'){
        const from=pose[3],arc=act==='left'?30:-30;
        animate(280,t=>{pose[3]=from+arc*ease(t);},()=>{});return;
      }
      if(act==='undo')return restore();
      if(act==='delete')return deleteItem(o);
      if(act==='drawer'||act==='upper'||act==='lower')return storageAction({drawer:179,upper:177,lower:178}[act]);
      if(act==='cushion1'||act==='cushion2')return inspectCushion(act==='cushion1'?108:109);
      if(act==='reveal'){
        if(!reveal)return inspectCushion(!exists(108)||selected===109&&exists(109)?109:108);
        setView('living',false);return;
      }
      if(act==='reset'){
        revision++;replacing=false;status.textContent='';roomStyle=looks[0];history=[];items=original(shapes);target.value='floor';setMode('orbit');setView('apartment');toast('Original scene restored');return;
      }
      if(act==='full')return full();
      if(act==='home'){setMode('orbit');return setView(view,false);}
      if(act==='focus')return center(o);
      if(act==='in'||act==='out')return zoom(act==='in' ? .82 : 1/.82);
      if(['chair','jug','glass'].includes(act))return example(act);
      if(!o.label||!available(o)&&act!=='hide')return;
      remember();
      if(act==='level'){changeLevel(o,0);ui();return;}
      if(act==='copy')return copyObject(o);
      if(act==='hide'&&!available(o)){show(o);ui();return travel(o.id,o.x,o.z,o.a);}
      if(act==='hide')return travel(o.id,o.x,o.z,o.a,true);
      if(act==='zero'){
        const before=snapshot();
        transformGroup(items,before,o.id,o.x,o.z,0,0);ui();
      }
    }
    root.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>{
      if(!button.dataset.view&&!button.dataset.act)return;
      if(button.dataset.view){if(ready()){setMode('orbit');target.value=button.dataset.view==='apartment'?'floor':'object';setView(button.dataset.view);}}
      else action(button.dataset.act);
    }));
    select.addEventListener('change',()=>{
      const id=Number(select.value);
      if(!ready()){select.value=selected===null?'':String(selected);return;}
      selected=id;target.value='object';
      const o=chosen();
      if([108,109].includes(o.src)&&exists(81)){inspectCushion(id);return;}
      if([177,178,179].includes(o.src)){
        setView('bedroom',false);pose=[.49,-.844,-.599,112,17,1.14];setMode('orbit');ui();return;
      }
      if(o.parent===57)setView('tabletop',false);
      else if(o.src>=57&&o.src<=63)setView('dining',false);
      else if([73,74,102,158,159,161,162,163,164,165,166,167].includes(o.src))setView('entryway',false);
      else if([80,81,82].includes(o.src))setView('living',false);
      else if(sectionsById.get(o.src)==='Bedroom')setView('bedroom',false);
      else{view='apartment';pose=presets.apartment.slice();}
      const s=shapes[o.src],p=camera(pose,W,H).project(o.x,(s.box[1]+s.box[4])/2,o.z);
      if(view==='apartment'||[27,28,173,174,175].includes(o.src)||p[2]<=0||p[0]<W*.14||p[0]>W*.86||p[1]<H*.15||p[1]>H*.85)center(o);
      ui();
    });
    function pointer(e){
      const rect=canvas.getBoundingClientRect();return [e.clientX-rect.left,e.clientY-rect.top];
    }
    function span(){
      const [[a,b],[x,y]]=points.values();return Math.max(1,Math.hypot(a-x,b-y));
    }
    function mid(){
      const [[a,b],[x,y]]=points.values();return [(a+x)/2,(b+y)/2];
    }
    function panFrom(base,dx,dy){
      const c=camera(base,W,H),unit=Math.hypot(...c.eye.map((a,i)=>a-base[i]))/c.k;
      for(let j=0;j<3;j++)pose[j]=base[j]+(dy*c.up[j]-dx*c.right[j])*unit;
      pose[1]=clamp(pose[1],-1.23,1.42);refresh();
    }
    function pickAt(point){
      if(dirty)drawScene();
      const key=engine.pick(...point),o=get(items,key);
      return available(o)&&o.label?key:null;
    }
    function follow(now){
      const m=hand,age=Math.max(0,now-m.start),o=get(m.base,m.id);
      // Do not chase the pointer until the vertical pickup has completed.
      const k=reduce.matches?1:ease((age-145)/116);
      const h=reduce.matches?0:m.h*pickup(age/145);
      const x=mix(o.x,m.target[0],k),z=mix(o.z,m.target[1],k);
      const live=get(items,m.id);
      if(live.x===x&&live.z===z&&live.lift===h)return;
      transformGroup(items,m.base,m.id,x,z,o.a,h);dirty=true;
    }
    function release(cancel=false){
      const m=hand;hand=null;
      if(m?.mode==='vertical'){
        if(cancel||level()===m.level){items=m.base;history.pop();}
        ui();return;
      }
      if(!m||m.mode!=='move')return;
      if(cancel){items=m.base;history.pop();bursts=[];ui();return;}
      const o=get(items,m.id),origin=get(m.base,m.id),x=o.x,z=o.z;
      const wait=reduce.matches?0:Math.max(0,145-(performance.now()-m.start));
      const glide=Math.hypot(m.target[0]-x,m.target[1]-z)>.001?215:0;
      const total=wait+glide+205;
      let landed=false;
      animate(total,t=>{
        const ms=t*total,k=glide?ease((ms-wait)/glide):1;
        const drop=clamp((ms-wait-glide)/205,0,1);
        const lift=ms<wait?m.h*pickup((145-wait+ms)/145):m.h*(1-ease(drop/.68)+.14*Math.sin(Math.PI*clamp((drop-.68)/.32,0,1)));
        transformGroup(items,m.base,m.id,mix(x,m.target[0],k),mix(z,m.target[1],k),origin.a,lift);
        if(drop>=.68&&!landed){particles(o,'land');landed=true;}
      },()=>{transformGroup(items,m.base,m.id,...m.target,origin.a,0);ui();});
    }
    canvas.addEventListener('contextmenu',e=>e.preventDefault());
    canvas.addEventListener('dblclick',e=>{
      if(!cam||!ready())return;
      const key=pickAt(pointer(e));
      if(key!==null){selected=key;target.value='object';center(chosen());ui();}
    });
    canvas.addEventListener('pointerdown',e=>{
      if(!cam||![0,1,2].includes(e.button))return;
      e.preventDefault();canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
      const p=pointer(e);
      points.set(e.pointerId,p);
      if(points.size>1){
        if(hand)release(true);
        pinch={span:span(),base:pose.slice(),center:mid()};return;
      }
      if(lifting)commitLevel();
      if(turning)commitAngle();
      finish();toast('');bursts=[];
      const intent=e.shiftKey&&mode==='move'&&e.button===0?'vertical':e.shiftKey||e.button!==0?'pan':mode;
      // Orbit and pan never read back the GPU or alter the active selection
      // unless the gesture ends as a click.
      hand={mode:'pending',intent,p,basePose:pose.slice(),pid:e.pointerId,click:e.button===0&&!e.shiftKey};
    });
    function updatePointer(e){
      if(!points.has(e.pointerId))return;
      const p=pointer(e);points.set(e.pointerId,p);
      if(pinch&&points.size>=2){
        const c=mid();
        pose[5]=clamp(pinch.base[5]*pinch.span/span(),.12,21);
        panFrom(pinch.base,c[0]-pinch.center[0],c[1]-pinch.center[1]);return;
      }
      const m=hand;if(!m||e.pointerId!==m.pid)return;
      const dx=p[0]-m.p[0],dy=p[1]-m.p[1];
      if(m.mode==='pending'&&Math.hypot(dx,dy)>4){
        m.mode=m.intent;
        if(m.mode==='vertical'){
          const id=pickAt(m.p);
          if(id===null){m.mode='pan';}
          else{
            selected=id;target.value='object';remember();ui();
            Object.assign(m,{base:snapshot(),level:level(),cmPerPixel:Math.max(.05,100*pose[5]/cam.k)});
          }
        }
        if(m.mode==='move'){
          const id=pickAt(m.p),o=get(items,id),planeY=o?shapes[o.src].box[1]+offset(o):0;
          const basePoint=cam.plane(...m.p,planeY);
          if(o&&basePoint){
            selected=id;target.value='object';remember();
            Object.assign(m,{id,planeY,basePoint,base:snapshot(),start:performance.now(),h:height(o),target:[o.x,o.z]});
            particles(o,'up');ui();
          }else m.mode='orbit';
        }
      }
      if(m.mode==='vertical'){
        changeLevel(chosen(),m.level-dy*m.cmPerPixel);
        toast((level()>0?'+':'')+level()+' cm');return;
      }
      if(m.mode==='pan'){panFrom(m.basePose,dx,dy);return;}
      if(m.mode==='move'){
        const v=cam.plane(...p,m.planeY),o=get(m.base,m.id);
        if(v)m.target=constrain(o,o.x+v[0]-m.basePoint[0],o.z+v[1]-m.basePoint[1],items,shapes);
        schedule();
      }else if(m.mode==='orbit'){
        pose[3]=m.basePose[3]-dx*clamp(280/W,.29,.62);
        pose[4]=clamp(m.basePose[4]+dy*clamp(136/H,.22,.46),-80,89.8);refresh();
      }
    }
    canvas.addEventListener('pointermove',updatePointer);
    function endPointer(e){
      if(!points.has(e.pointerId))return;
      const cancel=e.type!=='pointerup';
      if(!cancel)updatePointer(e);
      points.delete(e.pointerId);
      if(points.size<2)pinch=null;
      if(hand?.pid===e.pointerId){
        if(!cancel&&hand.mode==='pending'&&hand.click){
          const key=pickAt(hand.p);
          if(key!==null){selected=key;target.value='object';ui();}
        }
        release(cancel);
      }
    }
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(ev,endPointer);
    canvas.addEventListener('wheel',e=>{
      if(hand||pinch)return;
      e.preventDefault();zoom(Math.exp(clamp(e.deltaY,-150,150)*.00155));
    },{passive:false});

    root.addEventListener('keydown',e=>{
      if(e.key==='Escape'){
        if(hand)release(true);
        setMode('orbit');return;
      }
      if(e.target.tagName==='INPUT'||(e.target.tagName==='SELECT'&&e.target!==select)||e.target.isContentEditable)return;
      if((e.key==='Delete'||e.key==='Backspace')&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&canDelete(chosen())){
        e.preventDefault();
        if(!e.repeat)action('delete');
        return;
      }
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){
        e.preventDefault();action('undo');return;
      }
      if(e.target===select)return;
      const dir={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
      if(!dir||!cam||!available(chosen())||!ready())return;
      if(e.shiftKey&&dir[1]){
        e.preventDefault();remember();changeLevel(chosen(),level()-dir[1]*5);ui();return;
      }
      e.preventDefault();remember();
      const o=chosen(),d=o.parent===null ? .18 : .045,a=pose[3]*rad;
      const x=o.x+d*(dir[0]*Math.cos(a)+dir[1]*Math.sin(a));
      const z=o.z+d*(dir[1]*Math.cos(a)-dir[0]*Math.sin(a));
      travel(selected,...constrain(o,x,z,items,shapes),o.a);
    });
    // Material controls
    const target=$('#ed-target'),swatches=$('.ed-swatches'),themes=$('.ed-presets');
    const files=$('#ed-file'),fileInfo=$('.ed-fileinfo'),chips=[];
    function targets(){
      const zone=target.value;
      const list=zone==='object'
        ?items.filter(o=>o.id===selected||(selected===81&&sofaCushion(o)))
        :items.filter(o=>zones[zone]?.includes(styleRole(o)));
      return list.filter(o=>shapes[o.src].batches.some(b=>paintable(shapes[o.src],b)));
    }
    const styleButtons=[],styleNote=$('.ed-style-note');
    const matches=style=>items.every(o=>o.finish===finishFor(style,o));
    function syncMaterials(){
      const active=styleButtons.find(({style})=>matches(style));
      if(active)roomStyle=active.style;
      for(const entry of styleButtons)entry.button.setAttribute('aria-pressed',String(entry===active));
      styleNote.textContent=active?active.style.note:'Custom finishes · Undo to return to the last edit';
      const list=targets();
      for(const [id,chip] of chips.entries()){
        chip.disabled=!list.length;
        chip.setAttribute('aria-pressed',String(!!list.length&&list.every(o=>o.finish===id)));
      }
      $('.ed-protected').hidden=!!list.length||selected===null;
    }
    function applyCoat(id){
      if(!ready())return;
      const list=targets();if(!list.length||list.every(o=>o.finish===id))return;
      remember();for(const o of list)o.finish=id;
      ui();
    }
    function install(name,canvas,scale,description,type){
      const id=chips.length;
      if(id){
        const sheen=({metal:1,marble:.4,lacquer:.22,plank:.08,hide:.14})[type]||0;
        surfacesBook.push({name,scale,sheen,map:engine.addTexture(canvas)});
      }
      const chip=document.createElement('button'),label=document.createElement('span');
      chip.type='button';chip.title=description||name;label.textContent=name;
      chip.setAttribute('aria-label',name);
      chip.replaceChildren(canvas,label);
      chip.addEventListener('click',()=>applyCoat(id));chips.push(chip);swatches.appendChild(chip);
    }
    const originalChip=document.createElement('canvas');
    originalChip.width=120;originalChip.height=66;
    const paint=originalChip.getContext('2d');paint.fillStyle='#efece5';paint.fillRect(0,0,120,66);
    paint.lineWidth=3;paint.strokeStyle='#7a7166';paint.beginPath();
    paint.arc(60,33,14,0,Math.PI*2);paint.moveTo(50,43);paint.lineTo(70,23);paint.stroke();
    install('Original',originalChip,0,'Restore this surface');
    for(const [name,type,hex,scale,ref] of finishes)
      install(name,makePattern(type,hex),scale,ref+' · procedural texture',type);
    // Keep motif textures outside the numeric material slots for imports.
    function preparePrints(style){
      if(!style.motif||style.plan.has(100))return;
      for(const rug of [false,true]){
        const key=style.motif+(rug?'-rug':'-print');
        surfacesBook[key]={scale:1,print:true,map:engine.addTexture(makePrint(style,rug))};
        for(const src of rug?[126,168]:[97,98,100])style.plan.set(src,key);
      }
    }
    function addStyle(style){
      const {name,zh,palette,note}=style;
      const button=document.createElement('button');button.type='button';
      const dots=document.createElement('em'),label=document.createElement('span');
      dots.setAttribute('aria-hidden','true');
      dots.style.background='linear-gradient(90deg,'+palette.map((col,i)=>col+' '+i*20+'% '+(i+1)*20+'%').join(',')+')';
      label.textContent=name;button.replaceChildren(dots,label);
      button.title=zh+' · '+note;
      button.addEventListener('click',()=>{
        if(!ready())return;
        preparePrints(style);
        if(matches(style))return;
        remember();
        roomStyle=style;
        for(const o of items)o.finish=finishFor(style,o);
        ui();
      });
      styleButtons.push({button,style});themes.appendChild(button);
    }
    for(const style of looks)addStyle(style);
    target.addEventListener('change',()=>{
      if(!ready())return;
      const views={floor:'apartment',seating:'living',cabinets:'dining',bedding:'bedroom',tables:'dining'};
      if(views[target.value]&&(!room||room.views[views[target.value]]))setView(views[target.value],false);
      syncMaterials();
    });
    const loaded=new Map();
    function materialName(file){
      return file.name.replace(/\.[^.]+$/,'').split('_')[0].replaceAll('-',' ');
    }
    async function addFile(f){
      const key=[f.name,f.lastModified,f.size].join('/');
      if(loaded.has(key))return loaded.get(key);
      if(loaded.size>=24)throw Error('This tab already has 24 imported textures.');
      const cv=await importTexture(f);
      const id=chips.length;
      install(materialName(f),cv,1,f.name);loaded.set(key,id);
      return id;
    }
    files.addEventListener('change',async()=>{
      const imported=Array.from(files.files);files.value='';
      const notices=[];
      for(const f of imported){
        try{
          const id=await addFile(f);
          notices.push(materialName(f)+' added');
          if(imported.length===1)applyCoat(id);
        }catch(error){notices.push(f.name+' — '+error.message);}
      }
      fileInfo.textContent=notices.join(' · ');syncMaterials();
    });

    const sizing=new ResizeObserver(resize);
    sizing.observe(stage);
    const visibility=new IntersectionObserver(([entry])=>{
      onscreen=entry.isIntersecting;if(onscreen)refresh();
    });
    visibility.observe(stage);
    const change=()=>{if(reduce.matches){bursts=[];finish();}refresh();};
    reduce.addEventListener('change',change);
    // Keep an edited room intact on tab changes. Unedited rooms can be
    // recreated from the browser cache to save GPU memory.
    session.release=()=>{
      if(history.length||loaded.size||catalog.hasAttribute('aria-busy'))return false;
      visibility.disconnect();sizing.disconnect();reduce.removeEventListener('change',change);
      clearTimeout(noticeTimer);onscreen=false;cancelAnimationFrame(ticket);
      if(fast)canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    };
    setMode('orbit');
    resize();ui();loader.hidden=true;root.setAttribute('aria-busy','false');
  }
  load().catch(error=>{
    if(!root.isConnected)return;
    console.error('Scene editor:',error);
    session.failed=true;
    root.removeAttribute('aria-busy');
    root.querySelectorAll('button,select,input').forEach(el=>el.disabled=true);
    const retry=document.createElement('button');
    retry.type='button';retry.textContent='Retry';
    retry.addEventListener('click',session.retry);
    loader.textContent=error.message||'Could not open this room.';
    loader.appendChild(retry);
  });
}

(() => {
  let root=document.getElementById('ed-studio');
  if(!root)return;
  const template=root.cloneNode(true), tabs=document.querySelectorAll('#ed-scenes button');
  const sessions=new Map();
  let active;
  function show(scene){
    if(active?.scene===scene&&!active.failed)return;
    if(active&&(!active.release||active.release()))sessions.delete(active.scene);
    let next=sessions.get(scene);
    const fresh=!next;
    if(fresh){
      next={scene,root:active?template.cloneNode(true):root,retry:()=>show(scene)};
      sessions.set(scene,next);
    }
    if(root!==next.root)root.replaceWith(next.root);
    active=next;root=next.root;root.dataset.room=scene;
    tabs.forEach(tab=>tab.setAttribute('aria-pressed',String(tab.dataset.room===scene)));
    if(fresh)createSplagentEditor(root,scene,next);
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape')root.classList.remove('ed-expanded');
  });
  const first=tabs[0].dataset.room;
  const lazy=new IntersectionObserver(([entry])=>{
    if(entry.isIntersecting){lazy.disconnect();if(!active)show(first);}
  },{rootMargin:'500px 0px'});
  lazy.observe(root);
  tabs.forEach(tab=>tab.addEventListener('click',()=>{lazy.disconnect();show(tab.dataset.room);}));
})();

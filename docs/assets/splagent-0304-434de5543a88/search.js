(() => {
  'use strict';
  const W=640, H=480, boardHeight=868, end=47.9;
  const titles=['TV area','Dresser','Bedroom','Dining area'];
  const pad=n=>String(n).padStart(2,'0');
  const data=window.splagentKeyframes;
  const frames=data.map(({objects},f)=>objects.map(({name,box_2d,source,id},i)=>{
    const [top,left,bottom,right]=box_2d;
    return {f,name,id:pad(i+1),source,observation:id,
      x:left*W/1000,y:top*H/1000,w:(right-left)*W/1000,h:(bottom-top)*H/1000};
  }));
  const all = frames.flat();
  const clamp = (x, a=0, b=1) => Math.min(b, Math.max(a, x));
  const mix = (a,b,k) => a+(b-a)*k;
  function fade(t, start, duration) {
    const s = clamp((t-start)/duration);
    return s*s*(3-2*s);
  }
  function rect(f, single) {
    const x = single ? 28 : 32 + (f%2)*530;
    const y = single ? 30 : 22 + Math.floor(f/2)*428;
    const w = single ? 1024 : 486;
    return { x, y, w, h: w*H/W, s:w/W };
  }
  function hit(view,x,y,shown) {
    for (let f=0;f<4;f++) {
      if (view!==-1 && view!==f) continue;
      const r=rect(f,view!==-1);
      const u=(x-r.x)/r.s, v=(y-r.y)/r.s;
      if (u<0 || u>W || v<0 || v>H) continue;
      const objects=shown.filter(o=>o.f===f && u>=o.x && u<=o.x+o.w && v>=o.y && v<=o.y+o.h);
      objects.sort((a,b)=>a.w*a.h-b.w*b.h);
      return {f, object:objects[0]};
    }
  }

  const ink='#303d40', periwinkle='#aab4ff', paper='#fffcf6';
  function panel(c,x,y,w,h,r,color) {
    c.beginPath(); c.roundRect(x,y,w,h,r); c.fillStyle=color; c.fill();
  }
  function circle(c,x,y,r,color) {
    c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fillStyle=color; c.fill();
  }
  function text(c,value,x,y,size,color,align='left') {
    c.font='600 '+size+'px Arial, sans-serif'; c.fillStyle=color;
    c.textAlign=align; c.textBaseline='middle'; c.fillText(value,x,y);
  }
  function photo(c,img,x,y,w,angle,alpha=1,footer=0) {
    const h=w*H/W;
    c.save(); c.globalAlpha=alpha; c.translate(x+w/2,y+h/2); c.rotate(angle);
    c.shadowColor='#44341d32'; c.shadowBlur=15; c.shadowOffsetY=6;
    panel(c,-w/2-10,-h/2-10,w+20,h+20+footer,9,paper);
    c.shadowColor='transparent';
    c.drawImage(img,-w/2,-h/2,w,h); c.restore();
  }

  function outline(c,o,r,selected,alpha) {
    const x=r.x+o.x*r.s,y=r.y+o.y*r.s,w=o.w*r.s,h=o.h*r.s;
    c.save(); c.globalAlpha=alpha;
    c.lineWidth=selected?6:3.35; c.strokeStyle='#171d539e'; c.strokeRect(x,y,w,h);
    c.lineWidth=selected?4:1.75; c.strokeStyle=selected?'#36d9ff':periwinkle;
    c.strokeRect(x,y,w,h);
    if (selected) {
      c.fillStyle='#36d9ff38'; c.fillRect(x,y,w,h);
      c.font='600 23px Arial, sans-serif';
      const labelW=c.measureText(o.name).width+26, xx=clamp(x,r.x,r.x+r.w-labelW);
      const yy=y-39<r.y ? Math.min(y+h+5,r.y+r.h-36) : y-39;
      panel(c,xx,yy,labelW,34,7,ink); text(c,o.name,xx+13,yy+18,23,paper);
    }
    c.restore();
  }

  // Put as many names as will fit beside the boxes, without stacking tags.
  // All labels remain accessible through the linked object list.
  function names(c,objects,r) {
    c.save(); c.font='600 18px Arial, sans-serif';
    const used=[];
    const areas=objects.map(o=>({x:r.x+o.x*r.s,y:r.y+o.y*r.s,w:o.w*r.s,h:o.h*r.s}));
    objects.forEach((o,i)=>{
      const {x,y,w,h}=areas[i];
      const width=c.measureText(o.name).width+16;
      const options=[[x,y-26],[x+2,y+2],[x+w-width,y-26],[x,y+h+2],[x+w-width-2,y+h-26],
        [x+w+3,y],[x-width-3,y],[x+w-width/2,y-26],[x+w-width,y+h+2]];
      for (const [a,b] of options) {
        if (a<r.x || b<r.y || a+width>r.x+r.w || b+24>r.y+r.h) continue;
        const overlaps=t=>a<t.x+t.w+2 && a+width+2>t.x && b<t.y+t.h+2 && b+26>t.y;
        if (used.some(overlaps) || areas.some((t,j)=>i!==j && t.w*t.h<6800 && overlaps(t))) continue;
        used.push({x:a,y:b,w:width,h:24});
        panel(c,a,b,width,24,4,'#143a32ed'); text(c,o.name,a+8,b+13,18,'#e3fff1');
        break;
      }
    });
    c.restore();
  }
  // Coordinates on the 1448 × 1086 transparent character artwork.
  // The paths pass through transparent gaps, keeping both hands independent.
  const bodyPath = [[305,10],[1265,10],[1265,719],[1005,719],[1005,1070],
    [548,1070],[548,745],[435,700],[413,655],[392,620],[373,585],[342,540],[305,516]];
  const lensPath = [[90,510],[307,510],[342,540],[373,585],[392,620],
    [413,655],[435,700],[514,775],[514,1007],[90,1007]];
  const unit = .337;
  function sprite(c,art,path) {
    c.save(); c.beginPath(); c.moveTo(...path[0]);
    for(let i=1;i<path.length;i++) c.lineTo(...path[i]);
    c.closePath(); c.clip(); c.drawImage(art,0,0); c.restore();
  }

  // Eyelids are drawn in the tilted screen's local coordinate system.
  function expression(c,t,cheer) {
    const blink=1-fade(Math.abs((t+.1)%3.29-1.42),.016,.098);
    if(blink<=0 && cheer<=0) return;
    for(const [x,y] of [[591,469],[834,397]]) {
      c.save(); c.translate(x,y); c.rotate(-.295);
      c.fillStyle='#2c3529'; c.beginPath(); c.ellipse(0,0,40,67,0,0,Math.PI*2); c.fill();
      c.lineJoin=c.lineCap='round'; c.strokeStyle='#ffefd3';
      c.shadowColor='#ffbf76'; c.shadowBlur=5;
      c.beginPath();
      if(cheer>.08) {
        c.lineWidth=19;
        c.moveTo(-26,12); c.quadraticCurveTo(0,-24-26*cheer,26,12);
      } else {
        const half=32*(1-blink);
        c.lineWidth=46-33*blink;
        c.moveTo(-23*blink,-half); c.lineTo(23*blink,half);
      }
      c.stroke(); c.restore();
    }
  }

  // Both the initial search and the hand-held lens use the very same rim.
  function glass(c,art,x,y,scale,angle,sample) {
    c.save(); c.translate(x,y); c.rotate(angle); c.scale(scale,scale);
    c.translate(-252,-699); sprite(c,art,lensPath);
    if(sample && sample.alpha>0) {
      const {img,u,v,alpha,zoom}=sample;
      c.save(); c.globalAlpha*=alpha;
      c.beginPath(); c.ellipse(252,699,94,116,-.61,0,2*Math.PI); c.clip();
      c.translate(252,699); c.rotate(-angle);
      const margin=116/zoom;
      c.drawImage(img,-clamp(u,margin,W-margin)*zoom,-clamp(v,margin,H-margin)*zoom,W*zoom,H*zoom);
      c.rotate(angle); c.strokeStyle='#ffffffe0'; c.lineCap='round'; c.lineWidth=12;
      c.beginPath(); c.moveTo(-76,-32); c.quadraticCurveTo(-75,-65,-46,-78); c.stroke();
      c.restore();
    }
    c.restore();
  }

  function robot(c,art,t,pose) {
    const {x,y,lx,ly,scale,lean,cheer,reach,sample}=pose;
    c.save(); c.translate(x,y); c.scale(scale,scale);
    // Hover and lean toward the photograph. The hand with the lens stays on target.
    c.save(); c.translate(263,224); c.rotate(lean);
    c.scale(unit,unit); c.translate(-795,-574);
    sprite(c,art,bodyPath); expression(c,t,cheer);
    c.restore();
    const wave=cheer*(.7+.3*Math.cos(t*13));
    c.save(); c.translate(369+42*wave+4*Math.sin(2.4*t),307-78*wave+7*Math.cos(3*t));
    c.rotate(.1*Math.cos(2*t)-.38*wave);
    c.scale(unit,unit);
    c.drawImage(art,1006,720,179,192,-83,-97,179,192); c.restore();
    glass(c,art,lx,ly,unit*(1+reach*.16),.035*Math.sin(t*2.7),sample);
    c.restore();
  }

  function dockedPose(t,cheer=0) {
    const float=7*Math.sin(t*2.3);
    return {x:0,y:float-9*cheer,scale:1,cheer,reach:0,
      lean:.043*Math.sin(t*2.3-.6)+cheer*.05*Math.sin(11*t),
      lx:81+5*Math.sin(t*1.95)-7*cheer,ly:266+12*Math.sin(t*2.25+.4)-19*cheer};
  }

  // The lens tracks the archived detections rather than fixed screen positions.
  function focusPoint(f,name) {
    const o=frames[f].find(o=>o.name===name), r=rect(f,false);
    const u=o.x+o.w/2,v=o.y+o.h/2;
    return {u,v,x:r.x+u*r.s,y:r.y+v*r.s};
  }
  const vase=focusPoint(1,'vase'), tumbler=focusPoint(3,'drinking glass');
  function searchPose(t,images) {
    const reach=fade(t,5.25,.84)*(1-fade(t,8.35,.67));
    const lower=fade(t,6.69,.99);
    const cheer=fade(t,8.82,.33)*(1-fade(t,9.96,.4));
    const idle=dockedPose(t,cheer), scale=.965;
    // The robot flies with the hand as it travels from the vase to the glass.
    const x=mix(643,500,reach);
    const y=mix(115,mix(35,294,lower),reach)+idle.y;
    const tx=mix(vase.x,tumbler.x,lower)+4*Math.sin(5.2*t);
    const ty=mix(vase.y,tumbler.y,lower)+4*Math.cos(4.4*t);
    const lx=mix(idle.lx,(18+.64*tx-x)/scale,reach);
    const ly=mix(idle.ly,(121+.64*ty-y)/scale,reach);
    const lean=idle.lean+reach*mix(.074,-.068,lower);
    const f=lower<.5?1:3, r=rect(f,false);
    const u=((x+lx*scale-18)/.64-r.x)/r.s, v=((y+ly*scale-121)/.64-r.y)/r.s;
    const alpha=fade(t,5.89,.2)*(1-fade(t,6.7,.25)) + fade(t,7.48,.21)*(1-fade(t,8.34,.16));
    return {x,y,scale,lx,ly,lean,reach,cheer,sample:{img:images[f],u,v,alpha,zoom:3.3}};
  }
  const scatter=[
    [102,97,-.21],[444,45,.13],[22,335,.16],[516,313,-.12],
    [-90,56,.12],[220,-59,-.15],[656,47,.26],[-39,424,-.16],
    [295,427,.08],[713,381,-.2],[160,203,.21],[449,174,-.27]
  ];
  function draw(c,images,state,art) {
    const {t,view,labels,shown,hover,selected}=state;
    const single=view!==-1, active=hover?.object || selected;
    c.save(); c.fillStyle='#f3f1e9'; c.fillRect(0,0,1080,boardHeight);
    if (t<2.1) {
      for (let i=4;i<images.length;i++) {
        const [x,y,a]=scatter[i], s=fade(t,.73+(i%3)*.08,1.12);
        photo(c,images[i],x+(x-380)*s,y+(y-210)*s,416,a,1-s);
      }
    }
    const pull=fade(t,4.4,.8)*(1-fade(t,9.98,1.08));
    c.save(); c.translate(18*pull,121*pull); c.scale(1-.36*pull,1-.36*pull);
    for(let f=0;f<4;f++) {
      if (single && view!==f) continue;
      const r=rect(f,single);
      const [x,y,a]=scatter[f], k=fade(t,.62+f*.19,1.15);
      photo(c,images[f],mix(x,r.x,k),mix(y,r.y,k),mix(475,r.w,k),a*(1-k),1,41*k);
      if (k<1) continue;
      const objects=shown.filter(o=>o.f===f);
      const baseline=r.y+r.h+26;
      text(c,pad(f+1),r.x+6,baseline,22,'#277159');
      text(c,titles[f]+' · #'+data[f].frame,r.x+50,baseline,22,ink);
      const reveal=fade(t,8.48+f*.32,1.62);
      const visible=objects.slice(0,Math.ceil(reveal*objects.length));
      if (visible.length || t>=end) {
        const count=visible.length;
        text(c,count+(count===1?' label':' labels'),r.x+r.w-5,baseline,20,'#476458','right');
      }
      if (labels && t<13.45) {
        for(const o of visible) if(o!==active) outline(c,o,r,false,active?.f===f ? .47 : .95);
        if(single && !active && t>=end) names(c,objects,r);
        if(active?.f===f) outline(c,active,r,true,1);
      }
    }
    c.restore();
    const pose=pull>0 ? searchPose(t,images) : null;
    if (t>2.25 && t<5.24) {
      // Inspect a vase, then the glass. The free lens docks at the robot's hand.
      const move=fade(t,3.08,.7), lift=fade(t,4.4,.8);
      const u=mix(vase.u,tumbler.u,move)+Math.cos(t*8)*4;
      const v=mix(vase.v,tumbler.v,move)+Math.sin(t*8)*4;
      const upper=rect(1,false), lower=rect(3,false);
      const x=upper.x+u*upper.s, y=mix(upper.y,lower.y,move)+v*upper.s;
      c.save(); c.translate(18*pull,121*pull); c.scale(1-.36*pull,1-.36*pull);
      c.strokeStyle='#ffae63'; c.lineCap='round'; c.lineWidth=5;
      for(const [cx,cy,when] of [[vase.x,vase.y,2.8],[tumbler.x,tumbler.y,3.78]]) {
        const progress=fade(t,when,.68);
        if (!progress) continue;
        c.globalAlpha=1-fade(t,4.84,.4);
        c.beginPath(); c.ellipse(cx,cy,71,55,-.16,-.6,Math.PI*2.12*progress-.6); c.stroke();
      }
      c.restore();
      const handX=pose ? pose.x+pose.lx*pose.scale : x;
      const handY=pose ? pose.y+pose.ly*pose.scale : y;
      const size=fade(t,2.25,.33)*mix(.73,unit*.965,lift);
      if(size>.001) {
        c.save(); c.globalAlpha=1-fade(t,4.79,.42);
        glass(c,art,mix(x,handX,lift),mix(y,handY,lift),size,lift*.035*Math.sin(t*2.7),
          {img:images[move<.5?1:3],u,v,zoom:3.5,alpha:1-fade(t,4.43,.49)});
        c.restore();
      }
    }
    if (pose) {
      c.save(); c.globalAlpha=fade(t,4.79,.42)*(1-fade(t,10.06,.64));
      robot(c,art,t,pose); c.restore();
    }
    c.restore();
  }

  // Controls
  const get=id=>document.getElementById('kf-'+id);
  const board=get('board'), c=board.getContext('2d',{willReadFrequently:true});
  const images=Array.from(get('images').querySelectorAll('img')), scout=get('scout');
  const avatar=scout.getContext('2d'), art=get('mascot');
  const field=get('search'), list=get('list'), hint=get('hint'), count=get('count');
  const tabs=Array.from(get('frames').querySelectorAll('button'));
  const labels=get('labels'), replay=get('replay');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const state={t:reduced.matches?13.35:0, view:-1, labels:true, shown:all, hover:null, selected:null};
  let ready=false, inView=false, ticking=false, frameId, last=0;
  let idleId=0, idleLast=-1, idleTime=0, foundAt=-5;
  let previousHint='', rows=new Map(), currentRow;
  const aliases={'椅子':'chair','餐桌':'dining table','杯子':'glass','玻璃杯':'glass','花瓶':'vase','灯':'lamp',
    '枕头':'pillow','床头柜':'nightstand','电视':'television','tv':'television','sideboard':'dresser','水壶':'carafe','剪刀':'scissors','盆栽':'plant'};
  const archive=window.splagentProjection;
  const palette = ['#52efb8','#ffac8c','#9dafff','#66ddff','#ec9bff','#ff899d','#a9e77d',
    '#69baff','#fa9ece','#c1a0ff','#7cf2e7','#f99765','#90caff','#b6efaf','#e3b2fb','#aebffa'];
  const unpack = s => Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const words = s => new Uint32Array(unpack(s).buffer);

  const caches = [];
  function cloudFor(room) {
    if (caches[room]) return caches[room];
    // Centimetre coordinates and DC colour sampled from the filtered 3DGS centers.
    const [position,color] = archive.clouds[room], loc=words(position), rgb=unpack(color);
    const points = new Float32Array(loc.length*3);
    for(let i=0;i<loc.length;i++) {
      const n=loc[i];
      points[i*3]=(n&1023)/100-5;
      points[i*3+1]=((n>>10)&1023)/100-1;
      points[i*3+2]=(n>>20)/100-1.5;
    }
    return caches[room]={points,rgb};
  }
  function prepare(o) {
    if (!o?.points || o.xyz) return;
    // The association code stores 5 cm support cells. Show their centers in the original GS frame.
    o.xyz=Float32Array.from(new Int8Array(unpack(o.points).buffer),n=>(n+.5)*.05);
    o.center=[0,0,0];
    for(let i=0;i<o.xyz.length;i++) o.center[i%3]+=o.xyz[i]*3/o.xyz.length;
    o.runs=words(o.mask);
  }
  const record=o=>archive.obs[o.observation];
  const colors=new Map(), members=new Map(), unlinked='#c2cacc';
  const swatch=i=>i<palette.length?palette[i]:'#'+[0,1,2].map(n=>Math.round(174+77*Math.sin(2.4*i+n*2.094)).toString(16)).join('');
  for(const o of all){
    const d=record(o);
    prepare(d);
    if(!d.group) continue;
    if(!members.has(d.group))members.set(d.group,new Set());
    members.get(d.group).add(o.f);
  }
  const links=o=>[...(members.get(record(o).group)||[])].filter(f=>f!==o.f);
  for(const o of [...all].sort((a,b)=>links(b).length-links(a).length)){
    const d=record(o), key=d.group||o.observation;
    if(!colors.has(key))colors.set(key,swatch(colors.size));
    d.color=d.mask?colors.get(key):unlinked;
  }
  const story=document.getElementById('story'), play=document.getElementById('story-play');
  const parts=[...story.querySelectorAll('.part')],cuts=[0,8.48,13.45,17.1,22.2,26,47.9];
  const stage=()=>cuts.slice(1,6).filter(v=>state.t>=v).length;
  let paused=reduced.matches,azimuth=0,pitch=0,nowDrag=false,drag=null,thumbs=[],hits=[],lastState='';
  function controls(){
    if(state.t<13.45 && (walk||get('demo').classList.contains('audited'))) audit();
    const t=state.t,phase=stage();
    parts.forEach((s,i)=>{
      s.style.setProperty('--progress',clamp((t-cuts[i])/(cuts[i+1]-cuts[i]))*100+'%');
      s.setAttribute('aria-pressed',String(phase===i));
    });
    const kind=t>=end?'Replay':paused?'Play':'Pause';
    if(lastState!==phase+kind){
      get('demo').dataset.masks=phase>=2;
      get('demo').dataset.linked=phase>=4;
      play.setAttribute('aria-label',kind);
      play.title=kind;
      play.querySelector('path').setAttribute('d',kind==='Pause'?'M5 4h5v16H5zM14 4h5v16h-5z':kind==='Play'?'M6 3l15 9-15 9z':'M12 5a7 7 0 1 1-6.5 9.5H2.4A10 10 0 1 0 5 5L2 2v8h8L7.2 7A7 7 0 0 1 12 5');
      lastState=phase+kind;
    }
  }
  play.onclick=()=>{if(state.t>=end)return restart();paused=!paused;paint();sync()};
  parts.forEach((btn,i)=>btn.onclick=()=>{
    if(!i)return restart();
    if(i===5) {
      field.value='';state.view=-1;state.labels=true;state.hover=state.selected=null;state.t=26;paused=false;last=0;
      update();sync();return;
    }
    state.t=[0,13.25,17,22.1,25.9][i]; paused=true; state.hover=null; state.labels=true;
    update();sync();
  });
  const point=e=>{const b=board.getBoundingClientRect();return [(e.clientX-b.left)*1080/b.width,(e.clientY-b.top)*868/b.height]};
  board.addEventListener('pointerdown',e=>{
    nowDrag=false;
    const [x,y]=point(e);
    if(state.t<18.4 || x<278)return;
    finish();drag={x,y,azimuth,pitch}; board.setPointerCapture(e.pointerId);
  });
  board.addEventListener('pointermove',e=>{
    if(!drag)return;
    const [x,y]=point(e);
    if(Math.hypot(x-drag.x,y-drag.y)<4)return;
    nowDrag=true;azimuth=drag.azimuth+(x-drag.x)*.006; pitch=clamp(drag.pitch+(y-drag.y)*.002,-.5,.5);
    state.hover=null;paint();
  });
  board.onlostpointercapture=()=>{drag=null};
  function laterHit(x,y){
    if(drag && nowDrag)return null;
    for(const {f,r} of thumbs){
      const u=(x-r.x)/r.s,v=(y-r.y)/r.s;
      if(u<0||u>640||v<0||v>480)continue;
      const object=frames[f].filter(o=>u>=o.x&&u<=o.x+o.w&&v>=o.y&&v<=o.y+o.h).sort((a,b)=>a.w*a.h-b.w*b.h)[0];
      return {f,object};
    }
    const distance=h=>Math.hypot(h.x-x,h.y-y);
    const target=hits.filter(h=>distance(h)<20).sort((a,b)=>distance(a)-distance(b))[0];
    return target?{f:target.o.f,object:target.o}:null;
  }
  function storyHint(active){
    if(reviewing) {
      const current=stops.find(s=>state.t>=s.start && state.t<s.end);
      if(current && links(reviewing).length) return current.name+'  ·  Two observations, one object. Keep both views and count the object once.';
      const o=reviewing, label=pad(o.f+1)+' · '+o.name;
      return label+'  —  '+(links(o).length?'The same group appears in frame '+links(o).map(n=>pad(n+1)).join(', ')+'.':record(o).mask?'The mask has 3D support in this view.':'No object mask in this view.');
    }
    if(active) {
      const d=record(active), match=links(active);
      return 'Frame '+pad(active.f+1)+' · '+d.label+'  —  '+(!d.mask?(d.reason==='room_shell'?'The room shell is handled separately.':'No object mask was saved.'):match.length?'Also observed in frame '+match.map(n=>pad(n+1)).join(', ')+'. Select again to clear.':'No other observation in these four frames.');
    }
    if(stage()===2)return 'SAM 3 segments objects inside the Gemini boxes. The four keyframes contain 85 masks from 104 labels.';
    if(stage()===3)return 'Each camera sees a different part of the apartment. Splagent projects Gaussian centers into the masks to find the visible 3D points.';
    return 'Frames 01 and 04 share 10 groups, including two glasses. Frames 02 and 03 share the bed. Drag to orbit or select a label.';
  }
  // Rasterize the archived mask runs once, at the same scale as the keyframe.
  function mask(o){
    const d=record(o);
    if(!d.surface){
      const im=document.createElement('canvas'), {x,y,w,h}=o;
      im.width=Math.ceil(w+4);im.height=Math.ceil(h+4);
      const g=im.getContext('2d');g.fillStyle=d.color;
      for(const row of d.runs){
        const l=(row>>10)&1023;g.fillRect(l-Math.floor(x)+2,(row>>20)-Math.floor(y)+2,(row&1023)-l,1);
      }
      d.surface=im;
    }
    return d.surface;
  }

  const clouds=[cloudFor(0),cloudFor(1)];
  let cachedPose="";
  const off=document.createElement('canvas');off.width=1040;off.height=1110;
  const gc=off.getContext('2d',{willReadFrequently:true}), pixels=gc.createImageData(off.width,off.height);
  function world(active,match){
    const t=state.t, focus=state.view, angle=azimuth+.64+.20*fade(t,17.1,8.9),el=.79+pitch;
    const cs=Math.cos(angle),ss=Math.sin(angle),ce=Math.cos(el),se=Math.sin(el);
    const focusX=[-2.9,2.4,1.1,-1.9],focusY=[1.6,1.35,1.67,1.45];
    const x0=focus<0?-.41:focusX[focus],y0=focus<0?1.45:focusY[focus];
    const p=[0,0], scale=focus<0?85:130;
    function project(x,y,z){
      x-=x0;y-=y0;z+=.18;
      const d=y*cs-x*ss, k=scale/(1+(d*ce-z*se)*.035);
      p[0]=400+k*(x*cs+y*ss);p[1]=437-k*(d*se+z*ce);
    }
    const signature=[x0,y0,angle.toFixed(3),el.toFixed(3)].join();
    if(signature!==cachedPose) {
    cachedPose=signature;
    const buf=pixels.data; buf.fill(0);
    for(const {points,rgb} of clouds) for(let i=0;i<points.length;i+=3){
      project(points[i],points[i+1],points[i+2]);
      const u=Math.round(p[0]*1.3),v=Math.round(p[1]*1.28);
      if(u<1||v<1||u>=1039||v>=1109)continue;
      for(let j=-1;j<2;j++)for(let m=-1;m<2;m++){
        const k=((v+j)*1040+u+m)*4;
        buf[k]=rgb[i];buf[k+1]=rgb[i+1];buf[k+2]=rgb[i+2];buf[k+3]=Math.min(225,buf[k+3]+(j||m?60:190));
      }
    }
    gc.putImageData(pixels,0,0);
    }
    c.save(); c.translate(280,0);
    c.drawImage(off,0,0,800,868);c.fillStyle='#0612194d';c.fillRect(0,0,800,868);
    const cams=data.map(({frame})=>{project(...archive.views[frame].pos);return [...p]});
    const frameColors=['#7de4cd','#ffb18e','#b8a5ff','#83c9ff'];
    const target=active?record(active).group:null;
    const tags=new Map();
    for(const o of all){
      const d=record(o);
      if(!d.xyz)continue;
      const paired=links(o).length>0;
      const focused=active?o===active||target&&target===d.group:focus<0||o.f===focus||links(o).includes(focus);
      const amount=fade(t,18.05+o.f*.57,.80);
      if(!amount)continue;
      project(...d.center);
      const [x,y]=p,[u,v]=cams[o.f];
      if(active && !focused)continue;
      if(focused)hits.push({x:x+280,y,o});
      const a=amount*(focused?1:.08)*(active||paired?1:1-.77*match);
      if(state.labels) {
        c.fillStyle=d.color;
        c.globalAlpha=a*.91;
        const r=active&&focused?3.5:2.1;
        for(let i=0;i<d.xyz.length;i+=3){
          project(d.xyz[i],d.xyz[i+1],d.xyz[i+2]);
          c.fillRect(p[0]-r,p[1]-r,2*r,2*r);
        }
      }
      if(!focused)continue;
      c.globalAlpha=a*(active ? .94:.47-.25*match);
      c.strokeStyle=match>.5?d.color:frameColors[o.f];c.lineWidth=active?2.7:1.55;
      c.beginPath();c.moveTo(u,v);c.lineTo(x,y);c.stroke();
      const f=fade(t,18.05+o.f*.57,1.83);
      if(f<1)circle(c,mix(x,u,f),mix(y,v,f),3.7,frameColors[o.f]);
      if(paired||active){
        if(!tags.has(d.group))tags.set(d.group,{d,o,x,y});
      }
    }
    c.globalAlpha=1;
    const occupied=[];
    cams.forEach(([x,y],i)=>{
      if(x<0||x>800||y<0||y>868)return;
      const xx=x+[-16,22,-18,18][i],yy=y+[22,18,-20,-24][i];
      c.strokeStyle=frameColors[i];c.lineWidth=2;
      c.beginPath(); c.moveTo(x,y);c.lineTo(xx,yy);c.stroke();
      circle(c,x,y,4,'#fff');circle(c,xx,yy,19,'#112326');circle(c,xx,yy,16.5,frameColors[i]);
      text(c,pad(i+1),xx,yy+1,17,'#16232b','center'); occupied.push([xx-20,yy-20,xx+20,yy+20]);
    });
    c.globalAlpha=active?1:match;
    for(const {d,o,x,y} of [...tags.values()].sort((a,b)=>['television','bed','drinking glass'].indexOf(b.d.label)-['television','bed','drinking glass'].indexOf(a.d.label))){
      if(!state.labels||x<0||x>800||y<75||y>790)continue;
      const title=(d.name==='bed'?'bed':d.label)+'  ·  '+[o.f,...links(o)].sort().map(n=>pad(n+1)).join(' + ');
      c.font='600 17px Arial';const w=c.measureText(title).width+26;
      const lx=clamp(x-w/2,8,792-w);
      for(const ty of [y-55,y+24,y-99,y+70]){
        if(ty<65||ty>782||occupied.some(([l,t,r,b])=>lx<r+5&&lx+w>l-5&&ty<b+5&&ty+34>t-5))continue;
        c.beginPath();c.moveTo(x,y);c.lineTo(lx+w/2,ty+17);c.strokeStyle=d.color;c.lineWidth=1.6;c.stroke();
        circle(c,x,y,4,d.color);
        panel(c,lx,ty,w,34,8,'#0c191ef5');text(c,title,lx+13,ty+18,17,d.color);
        occupied.push([lx,ty,lx+w,ty+34]);break;
      }
      if(occupied.length>=7)break;
    }
    c.globalAlpha=1;
    text(c,'3DGS   /   '+(focus<0?'Apartment':titles[focus]),24,36,23,'#f8fffc');
    text(c,active?active.name:match>.5?'11 shared groups':'4 cameras',776,36,20,'#a1edd3','right');
    text(c,'Drag to orbit',776,837,18,'#ccdada','right');
    c.restore();
  }

  function drawLater(){
    audit();
    const t=state.t,shift=fade(t,17.1,1.05),match=fade(t,22.2,1.25);
    const active=reviewing||state.hover?.object||state.selected;
    hits=[];thumbs=[];
    c.save();
    c.fillStyle='#f3f1e9';c.fillRect(0,0,1080,868);
    if(shift>0){
      c.save();c.globalAlpha=shift;c.fillStyle='#101d22';c.fillRect(0,0,1080,868);
      world(active,match);c.restore();
    }
    for(let f=0;f<4;f++){
      const single=state.view>=0;
      if(single && f!==state.view && !shift)continue;
      const initial=rect(f,single&&f===state.view);
      const x=mix(initial.x,12,shift),y=mix(initial.y,6+f*216,shift);
      const w=mix(initial.w,256,shift),h=.75*w, s=w/640;
      thumbs.push({f,r:{x,y,s}});
      c.save();
      if(single && f!==state.view)c.globalAlpha=shift*(active && links(active).includes(f)?1:.5);
      c.drawImage(images[f],x,y,w,h);
      if(state.labels){
        for(const [j,o] of frames[f].entries()){
          const d=record(o);
          const isTarget=active?(active===o||d.group&&record(active).group===d.group):true;
          const amount=fade(t,13.45+.13*f+.88*j/frames[f].length,1.1);
          const r=x+s*o.x,b=y+s*o.y;
          c.save();
          c.globalAlpha*=isTarget?(active||links(o).length?1:1-.79*match):.12;
          if(d.mask){
            c.save();c.globalAlpha*=amount*.62;c.drawImage(mask(o),r-2*s,b-2*s,mask(o).width*s,mask(o).height*s);c.restore();
          }
          c.strokeStyle=d.color;c.lineWidth=active&&isTarget?3:1.4;
          c.globalAlpha*=active&&isTarget?1:1-.88*amount;
          c.strokeRect(r,b,o.w*s,o.h*s);c.restore();
        }
      }
      if(shift<.76){
        const baseline=y+h+25;
        text(c,pad(f+1)+'   '+titles[f],x+5,baseline,22,'#277159');
        text(c,frames[f].filter(o=>record(o).mask).length+' masks',x+w-6,baseline,20,'#476458','right');
      }else{
        const color=['#7de4cd','#ffb18e','#b8a5ff','#83c9ff'][f];
        panel(c,x+6,y+6,38,28,5,color);text(c,pad(f+1),x+25,y+21,17,'#132127','center');
        if(active && (active.f===f||links(active).includes(f))){c.strokeStyle=record(active).color;c.lineWidth=4;c.strokeRect(x,y,w,h)}
      }
      c.restore();
    }
    c.restore();
  }

  const guide=document.createElement('canvas'), screen=guide.getContext('2d');
  guide.width=1200;guide.height=1160;guide.id='auditor';guide.setAttribute('aria-hidden','true');
  get('demo').append(guide);
  const title=get('demo').querySelector('.kf-heading h3');
  const meter=document.createElement('div');meter.id='review-meter';
  get('count').after(meter);
  // Page numbers reference the four keyframes. This is a visual explanation of
  // counting one object from two sightings, not an edit log from the detector.
  const stops=[
    {start:26.8, end:29.35, idx:3, name:'TV'},
    {start:30.3, end:33.5, idx:12, name:'Glass A'},
    {start:34.85, end:36.4, idx:33, name:'Vase'},
    {start:37.5, end:40.25, idx:53, name:'Bed'},
    {start:41.35, end:44.2, idx:69, name:'Glass B'}
  ];
  const keyStops=[[26,0],...stops.flatMap(s=>[[s.start,s.idx],[s.end,s.idx]]),[46,103],[47,103]];
  function inkLine(g,points,width,ink,progress=1) {
    if(progress<=0)return points[0];
    const n=points.length-1, d=clamp(progress)*n, i=Math.min(n-1,Math.floor(d)),k=d-i;
    const pos=points[i].map((v,j)=>mix(v,points[i+1][j],k));
    g.strokeStyle=ink; g.lineWidth=width;g.lineJoin=g.lineCap='round';
    g.beginPath();g.moveTo(...points[0]);for(let j=1;j<=i;j++)g.lineTo(...points[j]);
    g.lineTo(...pos);g.stroke();return pos;
  }
  function finishColor(g,x,y,w,h,colors){
    const fill=g.createLinearGradient(x,y,x+w,y+h);
    colors.forEach((v,i)=>fill.addColorStop(i/(colors.length-1),v));return fill;
  }
  function hand(g,x,y,s,angle=0,mirror=false) {
    g.save();g.translate(x,y);g.rotate(angle);g.scale(mirror?-s:s,s);
    g.shadowColor='#432b1d49';g.shadowBlur=6;g.shadowOffsetY=6;
    g.drawImage(art,1006,720,179,192,-90,-97,179,192);
    g.restore();
  }
  function pen(g,x,y,angle,lift){
    g.save(); g.translate(x,y);g.rotate(angle);
    const poly=(color,...pairs)=>{g.beginPath();for(const p of pairs)g.lineTo(...p);g.closePath();g.fillStyle=color;g.fill()};
    g.save();
    g.shadowColor='#34190945';g.shadowOffsetX=4+lift*6;g.shadowOffsetY=5+lift*8;g.shadowBlur=4+lift*4;
    panel(g,-16,-200,32,158,5,'#af6128');
    g.restore();
    // Lacquered orange pencil with a metal ferrule and sharpened tip.
    poly('#df9b55',[0,0],[-16,-47],[16,-47]);
    poly('#ffe5b8',[0,0],[-16,-47],[5,-47]);
    poly('#253235',[0,0],[-5,-14],[5,-14]);
    panel(g,-16,-190,32,147,4,finishColor(g,-16,0,32,0,['#ce5925','#ff9136','#ffd28b','#ffa03d','#c45326']));
    panel(g,-15,-223,30,31,9,finishColor(g,-15,0,30,0,['#db685a','#ffb3a5','#ed786f']));
    const metal=finishColor(g,-17,0,34,0,['#778385','#d3ded7','#fff','#acbfc3','#75837a']);
    panel(g,-17,-204,34,29,4,metal);
    for(const dy of [-199,-195,-183,-179])inkLine(g,[[-15,dy],[15,dy]],1.5,'#51676d94');
    inkLine(g,[[-6,-168],[-6,-113]],3,'#fff6dcb8');
    hand(g,12,-85,.51,.35,true);
    g.restore();
  }
  function notebook(g,t,o){
    const active=stops.find(s=>t>=s.start&&t<s.end);
    const name=active?.name;
    const merge=active && links(o).length>0;
    const phase=active?clamp((t-active.start)/(active.end-active.start)):0;
    const done=fade(phase,.76,.10)*(1-fade(phase,.95,.05)), finale=fade(t,45.9,.45);
    const nod=Math.sin(t*3.1)*.025+.09*fade(phase,.05,.22)-done*.11;
    const bob=Math.sin(t*2.7)*6;
    const enter=fade(t,26,.7);
    g.save();g.translate(9,3+bob);g.scale(.962,.962);
    // Head, neck and torso use the original character artwork and blink cycle.
    g.save();g.translate(266,213);g.rotate(nod);g.scale(-.375,.375);g.translate(-795,-524);
    sprite(g,art,bodyPath);expression(g,t,Math.max(done,finale));g.restore();

    const open=fade(enter,.07,.87);
    g.translate(266,414+(1-open)*115);
    g.rotate(-.09+.018*Math.sin(3*t)+.014*Math.sin(17*t)*(active?1:0));g.translate(-151,-121);
    g.globalAlpha=open;
    g.save();
    g.shadowColor='#141c1a55';g.shadowBlur=12;g.shadowOffsetY=11;
    panel(g,-12,-12,327,269,22,'#41917d');g.restore();
    panel(g,-10,-6,322,259,20,finishColor(g,0,0,75,246,['#83bfa3','#40896c','#155849']));
    for(let i=3;i>=0;i--)panel(g,i,3*i,300,232,13,['#fffef7','#dfdac9','#fff6db','#baaf95'][i]);
    panel(g,0,0,300,232,13,finishColor(g,0,0,110,220,['#fffbef','#fffef9','#faefd8']));
    panel(g,16,19,269,52,9,'#def0e7');
    g.textBaseline='middle';g.fillStyle='#175744';g.textAlign='left';g.font='bold 34px Arial';
    g.fillText(name||(t>=46?'Checked':'Review'),34,47);
    for(let i=0;i<8;i++){
      const x=28+i*35;
      circle(g,x,10,7,'#8e8d75');
      panel(g,x-4,-23,10,36,5,finishColor(g,x-4,0,10,0,['#59685e','#ffefcc','#997d53']));
    }
    for(const dy of [116,159,202]) inkLine(g,[[25,dy],[277,dy]],2,'#ced8d6');
    // Keep the frame references intact and revise only the *count*.
    const red='#d95345',green='#147b57',graphite='#39423f';
    let tx=220,ty=166,lift=1;
    const path=(p,q,ax,ay,bx,by)=>{const a=fade(phase,p,q-p);tx=mix(ax,bx,a);ty=mix(ay,by,a)-24*Math.sin(a*Math.PI);lift=Math.sin(a*Math.PI)};
    if(active) {
      const refs=[o.f,...links(o)].sort().map(f=>pad(f+1)).join(' + ');
      g.fillStyle='#526561';g.font='bold 26px Arial';g.fillText('View'+(merge?'s ':' ')+refs,32,96);
      if(merge){
        g.fillStyle=graphite;g.font='italic bold 73px Georgia';g.fillText('2',51,174);
        const strike=[[37,194],[65,176],[105,143]];
        const one=[[135,157],[157,139],[156,166],[154,194]];
        const underline=[[135,195],[155,194],[175,194]];
        const tick=[[203,168],[213,178],[224,189],[243,166],[269,136]];
        const a=inkLine(g,strike,10,red,fade(phase,.15,.15));
        const b=inkLine(g,one,10,green,fade(phase,.38,.16));
        const h=inkLine(g,underline,9,green,fade(phase,.55,.055));
        const e=inkLine(g,tick,11,green,fade(phase,.66,.14));
        if(phase<.15)path(0,.15,224,153,37,194);
        else if(phase<.30){[tx,ty]=a;lift=0}
        else if(phase<.38)path(.30,.38,105,143,135,157);
        else if(phase<.55){[tx,ty]=b;lift=0}
        else if(phase<.605){[tx,ty]=h;lift=0}
        else if(phase<.66)path(.605,.66,175,194,203,168);
        else if(phase<.8){[tx,ty]=e;lift=0}
        else path(.8,1,269,136,250,104);
      }else{
        const tick=[[99,157],[129,189],[206,123]];
        [tx,ty]=inkLine(g,tick,14,green,fade(phase,.15,.49));
        lift=fade(phase,.65,.25);tx+=32*lift;ty-=24*lift;
      }
    }else{
      const k=t>=46?1:(t*1.95)%1;
      for(let j=0;j<3;j++){
        const y=96+43*j;
        panel(g,37,y-6,124-j*17,10,5,'#96aaa2');
        inkLine(g,[[190,y-5],[200,y+5],[220,y-15]],8,green,clamp(k*3-j));
      }
      tx=199+15*Math.sin(t*30);ty=t>=46?132:94+96*k;lift=.7;
    }
    hand(g,0,158,.53,-.42);
    pen(g,tx,ty,.64+.14*Math.sin(t*4.8)-.0007*(tx-150)+.12*lift,lift);
    g.restore();
    const happy=Math.max(done,finale);
    if(happy>.03)for(const [x,y,size] of [[85,84,21],[59,136,11],[482,110,18]]){
      g.save();g.translate(x,y+bob);g.rotate(.15*t);g.scale(happy,happy);
      g.fillStyle='#ffe3a2';g.beginPath();
      for(let i=0;i<8;i++){const a=i*Math.PI/4,r=i%2?size*.32:size;g.lineTo(r*Math.cos(a),r*Math.sin(a))}
      g.closePath();g.fill();g.restore();
    }
  }

  let reviewing=null,walk=false;
  function audit(){
    const t=state.t, checking=t>=26 && t<47.4 && state.view===-1 && !field.value&&!state.selected;
    const complete=t>=47.4 && state.view===-1 && !field.value && !state.selected;
    if(!checking && !walk && !complete && !get('demo').classList.contains('audited'))return;
    const wrap=get('demo'), small=window.innerWidth<=780;
    if(!checking){
      guide.hidden=true; reviewing=null; walk=false;
      wrap.classList.remove('reviewing');wrap.classList.toggle('audited',complete);
      title.textContent=complete?'Review complete':'Object labels';
      if(complete)count.textContent='104 labels reviewed';
      else count.textContent=state.shown.length+' labels'+(state.view===-1?' · 4 frames':' · frame '+data[state.view].frame);
      meter.style.setProperty('--review',complete?'100%':'0%');
      if(complete && !paused && t<47.7)list.scrollTop*=.7;
      for(const row of rows.values())row.classList.remove('checking');
      return;
    }
    walk=true;wrap.classList.add('reviewing');wrap.classList.remove('audited');
    const next=keyStops.findIndex(([when])=>when>t);
    let at=103;
    if(next>0){
      const [u,a]=keyStops[next-1],[v,b]=keyStops[next];
      at=mix(a,b,fade(t,u,v-u));
    }
    const idx=Math.round(at),o=all[idx],row=rows.get(o);
    if(!row)return;
    const prev=rows.get(reviewing);
    if(prev!==row)prev?.classList.remove('checking');
    row.classList.add('checking'); reviewing=o;
    title.textContent='Reviewing labels';
    count.textContent=(idx+1)+' / 104 observations';
    meter.style.setProperty('--review',(idx+1)/104*100+'%');
    const a=rows.get(all[Math.floor(at)]),b=rows.get(all[Math.ceil(at)]);
    const v=mix(a.offsetTop,b.offsetTop,at%1)+a.offsetHeight/2;
    list.scrollTop=v-list.clientHeight*.5;
    for(const [object,el] of rows){
      el.classList.toggle('checked',all.indexOf(object)<idx);
    }
    const full=wrap.getBoundingClientRect(), br=row.getBoundingClientRect(), lr=list.getBoundingClientRect();
    const cx=lr.left-full.left+28, cy=br.top-full.top+br.height*.5;
    guide.hidden=false;
    const width=small?Math.min(153,full.width*.423):Math.min(267,full.width*.272);
    guide.style.width=width+'px';
    const targetX=small?full.width-width-4:lr.left-full.left-width+4;
    const targetY=small?lr.top-full.top-width*.955:clamp(cy-width*.60,90,full.height-width-112);
    const home=get('character').getBoundingClientRect();
    const enter=fade(t,26,.64)*(1-fade(t,46.76,.64));
    guide.style.left=mix(home.left-full.left-width*.28,targetX,enter)+'px';
    guide.style.top=mix(home.top-full.top-width*.25,targetY,enter)+'px';
    guide.style.opacity=Math.min(1,enter*2);
    guide.style.transform='scale('+(0.42+.58*enter)+')';
    screen.setTransform(2,0,0,2,0,0);screen.clearRect(0,0,600,580);
    notebook(screen,t,o);
  }
  guide.hidden=true;

  const stageHint=()=> state.t<.75 ? 'Start with the input frames.' :
    state.t<2.35 ? 'Select views that reveal new surfaces or bring objects closer.' :
    state.t<4.6 ? 'Inspect full-resolution details, including the small glass on the table.' :
    state.t<6.85 ? 'The vase, dried flowers and candle each have a separate box.' :
    state.t<8.55 ? 'A second look reveals the glass beside the carafe.' :
    'Gemini predicts a label and a 2D box for each detection.';
  function paint() {
    if (!ready) return;
    c.setTransform(2,0,0,2,0,0);
    if(state.t<13.45) draw(c,images,state,art);
    else drawLater();
    controls();
    const active=state.hover?.object || state.selected;
    const message = state.t<11.6 ? stageHint() :
      !state.labels ? 'Labels are hidden. Turn them on or choose an object from the list.' :
      active ? 'Frame '+data[active.f].frame+' · '+active.name+(active.source.startsWith('small:')?' · small-object pass':'')+'  —  Select another object or press Esc to clear.' :
      state.view<0 ? 'Choose a frame to enlarge it, or search for an object across all four frames.' :
      'Select a box or an object name to highlight it. Select the same box again to clear it.';
    const finalHint=state.t<13.45 ? message : storyHint(active);
    if(finalHint!==previousHint) { hint.textContent=finalHint; previousHint=finalHint; }
    const row=rows.get(active);
    if(row!==currentRow) {
      currentRow?.setAttribute('aria-pressed','false');
      row?.setAttribute('aria-pressed','true');
      currentRow=row;
      if(row && state.hover?.object) {
        const a=list.getBoundingClientRect(), b=row.getBoundingClientRect();
        if (b.top<a.top || b.bottom>a.bottom) list.scrollTop+=b.top-a.top-(a.height-b.height)/2;
      }
    }
    get('character').style.visibility=state.t>4.65 && state.t<10.5 ? 'hidden' : 'visible';
    scout.style.opacity=String(1-fade(state.t,4.3,.35)+fade(state.t,10.5,.57));
  }
  function tick(now) {
    if(last) state.t=Math.min(end,state.t+Math.min(.6,(now-last)/1000));
    last=now; paint();
    if(state.t<end && !paused) frameId=requestAnimationFrame(tick);
    else sync();
  }
  // Only redraw the small canvas while the reader inspects the final result.
  function drawAvatar() {
    const age=idleTime-foundAt;
    const cheer=reduced.matches?0:fade(age,0,.2)*(1-fade(age,.62,.34));
    const t=reduced.matches?0:idleTime;
    avatar.setTransform(.488,0,0,.488,0,0);
    avatar.clearRect(0,0,440,450);
    robot(avatar,art,t,dockedPose(t,cheer));
  }
  function idle(now) {
    if(idleLast<0 || now-idleLast>=1000/25) {
      if(idleLast>=0) idleTime+=Math.min(.1,(now-idleLast)/1000);
      idleLast=now;
      if(state.t<=4.65 || state.t>=10.5) drawAvatar();
    }
    idleId=requestAnimationFrame(idle);
  }
  function sync() {
    const animate=ready && inView && !document.hidden && !reduced.matches;
    if(animate && !idleId) idleId=requestAnimationFrame(idle);
    if(!animate && idleId) { cancelAnimationFrame(idleId); idleId=0; idleLast=-1; drawAvatar(); }
    const run=ready && !paused && state.t<end && inView && !document.hidden;
    if(run===ticking) return;
    ticking=run; last=0;
    cancelAnimationFrame(frameId);
    if(run) frameId=requestAnimationFrame(tick);
    document.dispatchEvent(new CustomEvent('splagent:search-motion',{detail:run}));
  }
  function finish() {
    if(state.t<11.6)state.t=12.9; if(state.t>=26&&state.t<47.4)state.t=25.95; paused=true; sync(); paint();
  }
  function update() {
    const term=field.value.trim().toLowerCase();
    const filter=aliases[term] || term;
    state.shown=all.filter(o=>(state.view===-1 || state.view===o.f) && o.name.toLowerCase().includes(filter));
    const n=state.shown.length;
    const nViews=new Set(state.shown.map(o=>o.f)).size;
    const scope=state.view===-1 ? (nViews ? ' · '+nViews+(nViews===1?' frame':' frames') : '') : ' · frame '+data[state.view].frame;
    count.textContent=n+(n===1?' label':' labels')+scope;
    tabs.forEach((tab,i)=>tab.setAttribute('aria-pressed',String(state.view===i-1)));
    labels.setAttribute('aria-pressed',String(state.labels));
    list.replaceChildren(); rows.clear(); currentRow=null;
    for(const o of state.shown) {
      const row=document.createElement('button'), number=document.createElement('span');
      row.type='button';
      row.setAttribute('aria-pressed','false');
      row.setAttribute('aria-label','Keyframe '+pad(o.f+1)+', '+o.name);
      number.textContent=state.view<0?pad(o.f+1):o.id;
      row.title='Frame '+data[o.f].frame+' · '+o.source+' · '+o.observation;
      row.dataset.obs=o.observation;
      const dot=document.createElement('i'); dot.style.background=record(o).color;
      const badge=document.createElement('small');badge.textContent=links(o).map(n=>pad(n+1)).join(' ');
      row.append(number,dot,o.name,badge);
      row.addEventListener('click',()=>choose(o.f,o,true));
      list.append(row); rows.set(o,row);
    }
    if(!n) {
      const msg=document.createElement('p');
      msg.textContent=state.view===-1 ? 'No matching labels. Try “chair” or “lamp”.' : 'No match in this frame. Choose All frames to search every view.';
      list.append(msg);
    }
    list.scrollTop=0; paint();
  }
  function choose(f,object=null,focus=false) {
    finish();
    state.view=f; state.hover=null; state.selected=object;
    if(object) {
      state.labels=true; foundAt=idleTime;
    }
    update();
    const row=rows.get(object);
    if(row) {
      if(focus) row.focus({preventScroll:true});
      const a=list.getBoundingClientRect(), b=row.getBoundingClientRect();
      list.scrollTop+=b.top-a.top-(a.height-b.height)/2;
    }
  }
  tabs.forEach((tab,i)=>tab.addEventListener('click',()=>choose(i-1)));
  field.addEventListener('focus',finish);
  field.addEventListener('input',()=>{
    finish(); state.hover=state.selected=null; state.labels=true; update();
  });
  field.addEventListener('keydown',e=>{
    if(e.key==='Enter' && state.shown.length) choose(state.shown[0].f,state.shown[0],true);
  });
  labels.addEventListener('click',()=>{
    finish(); state.labels=!state.labels; state.selected=state.hover=null;
    labels.setAttribute('aria-pressed',String(state.labels)); paint();
  });
  function restart() {
    paused=false; azimuth=0; pitch=0; field.value=''; state.view=-1; state.t=0; state.selected=state.hover=null;
    state.labels=true; last=0; foundAt=-5; update(); sync();
  }
  replay.addEventListener('click',restart);
  get('character').addEventListener('click',restart);
  get('demo').addEventListener('keydown',e=>{
    if(e.key!=='Escape') return;
    if(field.value) { field.value=''; choose(state.view); }
    else if(state.selected) choose(state.view);
    else choose(-1);
  });
  function locate(e) {
    const b=board.getBoundingClientRect();
    const x=(e.clientX-b.left)*1080/b.width,y=(e.clientY-b.top)*boardHeight/b.height;
    if(state.t>=13.45) return laterHit(x,y);
    return hit(state.view,x,y,state.shown);
  }
  board.addEventListener('pointermove',e=>{
    if(state.t<11.6 || e.pointerType==='touch') return;
    state.hover=state.labels ? locate(e) : null;
    board.style.cursor=state.view<0 || state.hover?.object ? 'pointer' : 'default';
    paint();
  });
  board.addEventListener('pointerleave',()=>{ state.hover=null; paint(); });
  board.addEventListener('click',e=>{
    if(state.t<11.6) {finish(); return;}
    if(nowDrag) {nowDrag=false; return;}
    const pos=locate(e);
    if(pos) {
      const pick=state.labels && pos.object!==state.selected && (state.view>=0 || state.t>=13.45);
      choose(pos.f,pick ? pos.object : null);
    }
    else if(state.view!==-1) choose(-1);
  });
  document.addEventListener('splagent:stop-search',finish);
  document.addEventListener('visibilitychange',sync);
  reduced.addEventListener('change',()=>{ if(reduced.matches) finish(); sync(); });
  if('IntersectionObserver' in window) {
    const watcher=new IntersectionObserver(([entry])=>{
      inView=entry.intersectionRatio>=.28; sync();
    },{threshold:[0,.28]});
    watcher.observe(board);
  } else inView=true;
  const loaded=img=>img.complete ? (img.naturalWidth?Promise.resolve():Promise.reject()) :
    new Promise((resolve,reject)=>{
      img.addEventListener('load',resolve,{once:true});
      img.addEventListener('error',reject,{once:true});
    });
  Promise.all([...images,art].map(loaded)).then(()=>{
    ready=true; drawAvatar(); update(); sync();
  },()=>{ hint.textContent='The keyframe images could not load. Reload the page to try again.'; });
})();

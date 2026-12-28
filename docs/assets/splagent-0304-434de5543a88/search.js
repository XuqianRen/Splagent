(() => {
  'use strict';
  // Illustrative 2D annotations in the original 1188 x 588 images.
  // Entries denote observations, never inferred cross-view instance IDs.
  const W = 1188, H = 588, end = 11.6;
  const titles = ['TV area', 'Sideboard', 'Bedroom', 'Dining area'];
  const pad = n => String(n).padStart(2, '0');
  const frames = [
    [
      ['Floor lamp',20,89,317,588], ['TV',317,236,815,569],
      ['TV stand',293,480,822,588], ['Wall map',803,0,1188,276],
      ['Orange box',483,568,593,588]
    ],
    [
      ['Sideboard',0,378,1188,588], ['Framed print',216,0,545,181],
      ['Dried leaves',548,114,699,335], ['Vase',587,322,658,422],
      ['Container',512,346,578,425]
    ],
    [
      ['Bed',100,407,1000,588], ['Headboard',82,214,957,460],
      ['Pillow 1',222,292,489,491], ['Pillow 2',562,260,785,455],
      ['Bedside table 1',0,334,188,588], ['Bedside table 2',883,366,1059,556],
      ['Table lamp 1',0,193,65,390], ['Table lamp 2',919,214,1077,411],
      ['Framed print 1',109,0,441,66], ['Framed print 2',565,0,855,56],
      ['Basket 1',0,464,111,533], ['Basket 2',9,540,125,588]
    ],
    [
      ['Dining table',444,203,831,540], ['Placemat',562,243,657,273],
      ['Carafe',585,190,615,261], ['Drinking glass',609,229,636,264],
      ['Chair 1',468,203,544,231], ['Chair 2',639,211,702,247],
      ['Chair 3',710,232,793,276], ['Chair 4',659,312,873,552],
      ['Chair 5',491,271,620,503], ['Chair 6',438,246,526,435],
      ['TV',0,124,334,319], ['TV stand',29,261,367,414],
      ['Orange box',179,309,252,334], ['Shelf item',186,339,263,363],
      ['Wall map',282,0,435,136], ['Floor lamp',0,295,60,453],
      ['Rug',0,412,412,588], ['Window',492,0,667,170],
      ['Wall cabinet 1',670,0,760,80], ['Wall cabinet 2',865,0,1095,78],
      ['Wall cabinet 3',1074,0,1188,78], ['Open shelf',755,0,872,46],
      ['Cup 1',772,24,788,40], ['Cup 2',789,23,808,40],
      ['Mug',819,19,841,37], ['Potted plant 1',850,0,872,36],
      ['Countertop',641,150,1188,259], ['Base cabinet 1',656,163,723,233],
      ['Drawer unit 1',715,174,825,276], ['Drawer unit 2',806,190,885,324],
      ['Base cabinet 2',970,227,1188,433], ['Open shelves',1115,254,1188,459],
      ['Oven',863,201,1018,345], ['Cooktop',891,181,1069,216],
      ['Sink',751,157,899,188], ['Faucet',809,112,834,178],
      ['Potted plant 2',692,125,729,167], ['Kettle',730,126,759,165],
      ['Dish brush',840,122,852,158], ['Sink caddy',833,151,867,176],
      ['Knife block',1078,161,1110,213], ['Knife 1',1085,145,1101,182],
      ['Knife 2',1099,138,1112,183], ['Utensil holder',1126,178,1174,225],
      ['Spoon',1129,153,1149,187], ['Spatula',1160,127,1188,183],
      ['Cutting board',1164,146,1188,222]
    ]
  ].map((row, f) => row.map(([name,x,y,right,bottom], i) => ({
    name, f, id: pad(i + 1), x, y, w: right-x, h: bottom-y
  })));
  const all = frames.flat();
  const clamp = (x, a=0, b=1) => Math.min(b, Math.max(a, x));
  const mix = (a,b,k) => a+(b-a)*k;
  function fade(t, start, duration) {
    const s = clamp((t-start)/duration);
    return s*s*(3-2*s);
  }
  function rect(f, single) {
    const x = single ? 28 : 32 + (f%2)*530;
    const y = single ? 54 : 26 + Math.floor(f/2)*327;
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

  const ink='#303d40', mint='#8fffd4', paper='#fffcf6';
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
    c.lineWidth=selected?7:3.4; c.strokeStyle='#152a30a8'; c.strokeRect(x,y,w,h);
    c.lineWidth=selected?4:1.9; c.strokeStyle=selected?'#ffdead':mint;
    c.strokeRect(x,y,w,h);
    if (selected) {
      c.fillStyle='#ffbb6925'; c.fillRect(x,y,w,h);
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
    // A few very close or clipped objects need a leader into clear image space.
    const leaders={
      'Table lamp 1':[32,172], 'Carafe':[383,122], 'Drinking glass':[516,390], 'Chair 2':[603,152]
    };
    for(const o of objects) {
      if(!leaders[o.name]) continue;
      const [a,b]=leaders[o.name], width=c.measureText(o.name).width+16;
      const x=r.x+(o.x+o.w/2)*r.s, y=r.y+(o.y+o.h/2)*r.s;
      c.beginPath(); c.moveTo(x,y); c.lineTo(a+width/2,b+12);
      c.lineWidth=3.5; c.strokeStyle='#173731ad'; c.stroke();
      c.lineWidth=1.6; c.strokeStyle=mint; c.stroke();
      circle(c,x,y,3.8,ink); circle(c,x,y,2.4,mint);
      panel(c,a,b,width,24,4,'#143a32f5'); text(c,o.name,a+8,b+13,18,'#e3fff1');
      used.push({x:a,y:b,w:width,h:24});
    }
    objects.forEach((o,i)=>{
      if(leaders[o.name]) return;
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

  function searchPose(t,images) {
    const reach=fade(t,5.25,.84)*(1-fade(t,8.35,.67));
    const lower=fade(t,6.69,.99);
    const cheer=fade(t,8.82,.33)*(1-fade(t,9.96,.4));
    const idle=dockedPose(t,cheer), scale=.965;
    // The robot flies with the hand as it travels from the vase to the glass.
    const x=mix(643,500,reach);
    const y=mix(115,mix(35,196,lower),reach)+idle.y;
    const tx=mix(817,816,lower)+4*Math.sin(5.2*t);
    const ty=mix(177,453,lower)+4*Math.cos(4.4*t);
    const lx=mix(idle.lx,(18+.64*tx-x)/scale,reach);
    const ly=mix(idle.ly,(121+.64*ty-y)/scale,reach);
    const lean=idle.lean+reach*mix(.074,-.068,lower);
    const f=lower<.5?1:3, r=rect(f,false);
    const u=((x+lx*scale-18)/.64-r.x)/r.s, v=((y+ly*scale-121)/.64-r.y)/r.s;
    const alpha=fade(t,5.89,.2)*(1-fade(t,6.7,.25)) + fade(t,7.48,.21)*(1-fade(t,8.34,.16));
    return {x,y,scale,lx,ly,lean,reach,cheer,sample:{img:images[f],u,v,alpha,zoom:2.08}};
  }
  const scatter=[
    [102,97,-.21],[444,45,.13],[22,335,.16],[516,313,-.12],
    [-90,56,.12],[220,-59,-.15],[656,47,.26],[-39,424,-.16],
    [295,427,.08],[713,381,-.2],[160,203,.21],[449,174,-.27]
  ];
  function draw(c,images,state,art) {
    const {t,view,labels,shown,hover,selected}=state;
    const single=view!==-1, active=hover?.object || selected;
    c.save(); c.fillStyle='#f3f1e9'; c.fillRect(0,0,1080,672);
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
      text(c,titles[f],r.x+50,baseline,22,ink);
      const reveal=fade(t,8.48+f*.32,1.62);
      const visible=objects.slice(0,Math.ceil(reveal*objects.length));
      if (visible.length || t>=end) {
        const count=visible.length;
        text(c,count+(count===1?' label':' labels'),r.x+r.w-5,baseline,20,'#476458','right');
      }
      if (labels) {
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
      const u=mix(623,617,move)+Math.cos(t*8)*mix(19,8,move);
      const v=mix(369,238,move)+Math.sin(t*8)*mix(22,8,move);
      const x=562+u*486/W, y=26+327*move+v*486/W;
      c.save(); c.translate(18*pull,121*pull); c.scale(1-.36*pull,1-.36*pull);
      c.strokeStyle='#ffae63'; c.lineCap='round'; c.lineWidth=5;
      for(const [cx,cy,when] of [[807,170,2.8],[812,452,3.78]]) {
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
          {img:images[move<.5?1:3],u,v,zoom:2.38,alpha:1-fade(t,4.43,.49)});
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
  const board=get('board'), c=board.getContext('2d');
  const images=Array.from(get('images').querySelectorAll('img')), scout=get('scout');
  const avatar=scout.getContext('2d'), art=get('mascot');
  const field=get('search'), list=get('list'), hint=get('hint'), count=get('count');
  const tabs=Array.from(get('frames').querySelectorAll('button'));
  const labels=get('labels'), replay=get('replay');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const state={t:reduced.matches?end:0, view:-1, labels:true, shown:all, hover:null, selected:null};
  let ready=false, inView=false, ticking=false, frameId, last=0;
  let idleId=0, idleLast=-1, idleTime=0, foundAt=-5;
  let previousHint='', rows=new Map(), currentRow;
  const aliases={'椅子':'chair','餐桌':'dining table','杯子':'glass','玻璃杯':'glass','花瓶':'vase','灯':'lamp',
    '枕头':'pillow','床头柜':'bedside table','电视':'tv','水壶':'carafe','剪刀':'scissors','盆栽':'plant'};
  const stageHint=()=> state.t<.75 ? 'Start with the input frames.' :
    state.t<2.35 ? 'Select views that reveal new surfaces or bring objects closer.' :
    state.t<4.6 ? 'Inspect full-resolution details, including the small glass on the table.' :
    state.t<6.85 ? 'A closer view separates the vase from the leaves and the container beside it.' :
    state.t<8.55 ? 'A second look reveals the glass beside the carafe.' :
    'The VLM lists individual objects and predicts a 2D box for each one.';
  function paint() {
    if (!ready) return;
    c.setTransform(2,0,0,2,0,0);
    draw(c,images,state,art);
    const active=state.hover?.object || state.selected;
    const message = state.t<end ? stageHint() :
      !state.labels ? 'Labels are hidden. Turn them on or choose an object from the list.' :
      active ? 'Keyframe '+pad(active.f+1)+' · '+active.name+'  —  Select another object or press Esc to clear.' :
      state.view<0 ? 'Choose a frame to enlarge it, or search for an object across all four frames.' :
      'Select a box or an object name to highlight it. Select the same box again to clear it.';
    if(message!==previousHint) { hint.textContent=message; previousHint=message; }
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
    if(last) state.t=Math.min(end,state.t+Math.min(.1,(now-last)/1000));
    last=now; paint();
    if(state.t<end) frameId=requestAnimationFrame(tick);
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
    const run=ready && state.t<end && inView && !document.hidden;
    if(run===ticking) return;
    ticking=run; last=0;
    cancelAnimationFrame(frameId);
    if(run) frameId=requestAnimationFrame(tick);
    document.dispatchEvent(new CustomEvent('splagent:search-motion',{detail:run}));
  }
  function finish() {
    if(state.t<end) { state.t=end; sync(); paint(); }
  }
  function update() {
    const term=field.value.trim().toLowerCase();
    const filter=aliases[term] || term;
    state.shown=all.filter(o=>(state.view===-1 || state.view===o.f) && o.name.toLowerCase().includes(filter));
    const n=state.shown.length;
    const nViews=new Set(state.shown.map(o=>o.f)).size;
    const scope=state.view===-1 ? (nViews ? ' · '+nViews+(nViews===1?' frame':' frames') : '') : ' · frame '+pad(state.view+1);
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
      row.append(number,o.name);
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
    if(object) { state.labels=true; foundAt=idleTime; }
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
    field.value=''; state.view=-1; state.t=0; state.selected=state.hover=null;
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
    return hit(state.view,(e.clientX-b.left)*1080/b.width,(e.clientY-b.top)*672/b.height,state.shown);
  }
  board.addEventListener('pointermove',e=>{
    if(state.t<end || e.pointerType==='touch') return;
    state.hover=state.labels ? locate(e) : null;
    board.style.cursor=state.view<0 || state.hover?.object ? 'pointer' : 'default';
    paint();
  });
  board.addEventListener('pointerleave',()=>{ state.hover=null; paint(); });
  board.addEventListener('click',e=>{
    if(state.t<end) {finish(); return;}
    const pos=locate(e);
    if(pos) {
      const pick=state.view>=0 && state.labels && pos.object!==state.selected;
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

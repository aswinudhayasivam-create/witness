// Whiteboard player, cut down from https://github.com/molly554/whiteboard-ai-tutor (MIT, see LICENSE),
// player/index.html at commit e38eb8b. Kept: the drawing protocol's checks for `write`, `line`,
// `ellipse` and `path`, the board-object builder, and the pen animation. Everything else was removed.
// Changed: the bundled font, a board that takes the size of the photo, and a photo behind the ink.
//
// Protocol: every op is {op, id, color?, ...}
//   write   {x, y, text, size?}
//   line    {x1, y1, x2, y2, width?, arrow?}
//   ellipse {cx, cy, rx, ry, width?}
//   path    {d, width?}

const NS='http://www.w3.org/2000/svg';
const COLORS={ink:'#1d1d1f',blue:'#1f4fd8',red:'#74203A',green:'#1b8a4a',gray:'#9a9a9a'};
const FONT='Kalam';
const $=s=>document.querySelector(s);
const layer=$('#layer'), defs=$('#defs');
function mk(tag,attrs,parent){const e=document.createElementNS(NS,tag);for(const k in attrs)e.setAttribute(k,attrs[k]);if(parent)parent.appendChild(e);return e;}

/* ───────── validation ───────── */
const isNum=v=>typeof v==='number'&&isFinite(v);
function validateOp(op){
  if(!op||typeof op!=='object')return 'not an object';
  const k=op.op;
  if(!['write','line','ellipse','path'].includes(k))return `unknown op ${k}`;
  if(typeof op.id!=='string'||!op.id)return 'missing id';
  const need={write:['x','y'],line:['x1','y1','x2','y2'],ellipse:['cx','cy','rx','ry'],path:[]}[k];
  for(const f of need) if(!isNum(op[f]))return `field ${f} must be a number`;
  if(k==='write'&&(typeof op.text!=='string'||!op.text))return 'missing text';
  if(k==='path'&&(typeof op.d!=='string'||!op.d))return 'missing d';
  if(op.color!==undefined&&!COLORS[op.color])return `color ${op.color} is not one of ink/blue/red/green/gray`;
  if(op.size!==undefined&&!(isNum(op.size)&&op.size>0))return 'size must be positive';
  if(op.width!==undefined&&!(isNum(op.width)&&op.width>0))return 'width must be positive';
  return null;
}

/* ───────── building board objects ───────── */
let clipN=0;
function mkHead(g,p,len,col,w,hide){
  const a=p.getPointAtLength(len),b=p.getPointAtLength(Math.max(0,len-5));
  const ang=Math.atan2(a.y-b.y,a.x-b.x),L=16+w*2.2,sp=0.45;
  const p1={x:a.x-L*Math.cos(ang-sp),y:a.y-L*Math.sin(ang-sp)},p2={x:a.x-L*Math.cos(ang+sp),y:a.y-L*Math.sin(ang+sp)};
  return mk('path',{d:`M ${p1.x} ${p1.y} L ${a.x} ${a.y} L ${p2.x} ${p2.y}`,fill:'none',stroke:col,'stroke-width':w,'stroke-linecap':'round','stroke-linejoin':'round',opacity:hide?0:1},g);
}
function addStroke(o,d,col,w,opts,hide){
  const p=mk('path',{d,fill:'none',stroke:col,'stroke-width':w,'stroke-linecap':'round','stroke-linejoin':'round'},o.g);
  const len=p.getTotalLength(),s={el:p,len,heads:[],col};
  if(hide){p.setAttribute('stroke-dasharray',len+2);p.setAttribute('stroke-dashoffset',len+2);}
  if(opts.arrow&&len>0)s.heads.push(mkHead(o.g,p,len,col,w,hide));
  o.strokes.push(s);
}
function build(op,hide){
  const g=mk('g',{'data-id':op.id},layer);
  const o={spec:op,g,texts:[],strokes:[]};
  const col=COLORS[op.color||'ink'];
  if(op.op==='write'){
    const size=op.size||40;
    const t=mk('text',{x:op.x,y:op.y+size*0.82,'font-size':size,fill:col,'font-family':FONT,style:'white-space:pre'},g);
    t.textContent=op.text;o.texts.push(t);
    t._bb=t.getBBox();
    if(hide){
      const id='c'+(++clipN),cp=mk('clipPath',{id},defs);
      t._clipEl=cp;t._clipRect=mk('rect',{x:t._bb.x-3,y:t._bb.y-4,width:0,height:t._bb.height+8},cp);
      t.setAttribute('clip-path',`url(#${id})`);
    }
  }else{
    const w=op.width||5;let d;
    if(op.op==='line')d=`M ${op.x1} ${op.y1} L ${op.x2} ${op.y2}`;
    else if(op.op==='path')d=op.d;
    else{
      const sx=op.cx-op.rx,ex=op.cx+op.rx;
      d=`M ${sx} ${op.cy} A ${op.rx} ${op.ry} 0 0 1 ${ex} ${op.cy} A ${op.rx} ${op.ry} 0 0 1 ${sx} ${op.cy}`;
    }
    addStroke(o,d,col,w,{arrow:op.arrow},hide);
  }
  return o;
}

/* ───────── animation engine ───────── */
let TOKEN=0;
const CANCEL={cancel:true};
const frame=()=>new Promise(r=>requestAnimationFrame(r));
async function anim(ms,fn,tok){
  let el=0,last=performance.now();
  fn(0);
  while(el<ms){
    await frame();if(tok!==TOKEN)throw CANCEL;
    const n=performance.now();el+=Math.min(100,n-last);last=n;
    fn(Math.min(1,el/ms));
  }
}
function pen(x,y,col){const p=$('#pen');p.style.display='';p.setAttribute('transform',`translate(${x},${y})`);p.querySelectorAll('rect,circle').forEach(e=>e.setAttribute('fill',col));}
const hidePen=()=>{$('#pen').style.display='none';};
async function reveal(o,tok){
  const col=COLORS[o.spec.color||'ink'];
  for(const t of o.texts){
    const b=t._bb;
    await anim(Math.max(280,t.textContent.length*62),k=>{t._clipRect.setAttribute('width',(b.width+8)*k);pen(b.x+b.width*k,b.y+b.height*0.72,col);},tok);
    t.removeAttribute('clip-path');t._clipEl.remove();
  }
  for(const s of o.strokes){
    if(s.len<=0)continue;
    await anim(Math.min(2200,Math.max(260,s.len*1.7)),k=>{
      s.el.setAttribute('stroke-dashoffset',(s.len+2)*(1-k));
      const q=s.el.getPointAtLength(s.len*k);pen(q.x,q.y,s.col);
    },tok);
    s.el.removeAttribute('stroke-dasharray');s.el.removeAttribute('stroke-dashoffset');
    s.heads.forEach(h=>h.setAttribute('opacity',1));
  }
  hidePen();
}

/* ───────── what the page uses ───────── */
/** Clear the board and put a photo on it. photo = {href, x, y, w, h} in board units. */
export function setBoard(width,height,photo){
  TOKEN++;layer.replaceChildren();defs.replaceChildren();hidePen();
  $('#board').setAttribute('viewBox',`0 0 ${width} ${height}`);
  mk('image',{href:photo.href,x:photo.x,y:photo.y,width:photo.w,height:photo.h},layer);
}
/** Draw ops one after another, as if by hand. */
export async function play(ops){
  const tok=TOKEN,instant=matchMedia('(prefers-reduced-motion: reduce)').matches;
  try{
    for(const op of ops){
      const err=validateOp(op);
      if(err){console.warn('skipping invalid op:',err,op);continue;}
      const o=build(op,!instant);
      if(!instant){await reveal(o,tok);await anim(160,()=>{},tok);}
    }
  }catch(e){if(e!==CANCEL)throw e;}
}

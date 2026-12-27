/* 쥐돌이 카페의 도트 그림 — 손님 · 가게 세 단계 · 컵 · 물건. 놀이 규칙은 cafe.js 에 있다.

   칸(grid)에 모양을 칠하고 외곽선 · 그늘을 자동으로 넣은 뒤 색마다 path 하나로 뽑는다(시안의 그림 코드를 그대로 옮겼다).
   쥐돌이 · 까룩이 도트는 새로 두지 않고 앱의 것(core.js · closet.js · mascot.js)을 쓴다. 하얀 테 눈은 이 둘만의 것이고, 손님은 까만 눈이다.
   컵은 바 연습(bar.js)의 컵 상태(barKit.cup)를 읽어 그린다.
   이름이 부딪히지 않게 전부 이 함수 안에 두고, 밖에는 cafeArt 하나만 내놓는다 */
(function(){
"use strict";
function Gr(w,h){ return {w:w,h:h,a:new Array(w*h).fill(null)}; }
function P(g,x,y,c){ x=Math.round(x); y=Math.round(y); if(x>=0&&y>=0&&x<g.w&&y<g.h) g.a[y*g.w+x]=c; }
function Q(g,x,y){ return x>=0&&y>=0&&x<g.w&&y<g.h?g.a[y*g.w+x]:null; }
function R(g,x,y,w,h,c){ for(let j=0;j<h;j++) for(let i=0;i<w;i++) P(g,x+i,y+j,c); }
function E(g,cx,cy,rx,ry,c){ for(let y=Math.floor(cy-ry);y<=cy+ry;y++) for(let x=Math.floor(cx-rx);x<=cx+rx;x++){ const a=(x-cx)/rx,b=(y-cy)/ry; if(a*a+b*b<=1) P(g,x,y,c); } }
function TRI(g,x0,y0,x1,y1,x2,y2,c){ const s=(ax,ay,bx,by,px,py)=>(bx-ax)*(py-ay)-(by-ay)*(px-ax);
  for(let y=Math.min(y0,y1,y2);y<=Math.max(y0,y1,y2);y++) for(let x=Math.min(x0,x1,x2);x<=Math.max(x0,x1,x2);x++){ const a=s(x0,y0,x1,y1,x,y),b=s(x1,y1,x2,y2,x,y),d=s(x2,y2,x0,y0,x,y); if((a>=0&&b>=0&&d>=0)||(a<=0&&b<=0&&d<=0)) P(g,x,y,c); } }
function S2(g,x,y,rows,pal){ rows.forEach((r,j)=>{ for(let i=0;i<r.length;i++) if(r[i]!=="."&&pal[r[i]]) P(g,x+i,y+j,pal[r[i]]); }); }
function hex(c){ return [1,3,5].map(i=>parseInt(c.substr(i,2),16)); }
function mix(a,b,t){ const p=hex(a),q=hex(b); return "#"+p.map((v,i)=>Math.round(v+(q[i]-v)*t).toString(16).padStart(2,"0")).join(""); }
function lum(c){ const p=hex(c); return p[0]*.3+p[1]*.59+p[2]*.11; }
/* 한 덩어리: fn 이 칠한 모양에 외곽선(o) · 아래쪽 그늘(sh) · 위쪽 빛(hi)을 넣어 얹는다. fur 면 옆선이 털처럼 들쭉날쭉 */
function part(g,o,fn){ const t=Gr(g.w,g.h); fn(t); const s=t.a.slice(), q=(x,y)=>x>=0&&y>=0&&x<t.w&&y<t.h?s[y*t.w+x]:null;
  if(o.fur) for(let y=1;y<t.h;y+=2){ let l=-1,r=-1; for(let x=0;x<t.w;x++) if(q(x,y)){ if(l<0) l=x; r=x; } if(r-l>8){ s[y*t.w+l]=null; s[y*t.w+r]=null; } }
  for(let y=0;y<t.h;y++) for(let x=0;x<t.w;x++){ const c=q(x,y);
    if(c){ let v=c; if(o.sh&&c===o.b){ if(!q(x,y+1)||!q(x,y+2)||!q(x+1,y)||(!q(x+2,y)&&o.deep)) v=o.sh; else if(o.hi&&(!q(x,y-1)||!q(x-1,y))) v=o.hi; } P(g,x,y,v); }
    else if(o.o&&(q(x-1,y)||q(x+1,y)||q(x,y-1)||q(x,y+1))) P(g,x,y,o.o); } }
function box(g,x,y,w,h,b,o,hi,sh){ R(g,x,y,w,h,o); R(g,x+1,y+1,w-2,h-2,b); if(hi) R(g,x+1,y+1,w-2,1,hi); if(sh) R(g,x+1,y+h-2,w-2,1,sh); }
function paths(g){ const m={}; for(let y=0;y<g.h;y++){ let x=0; while(x<g.w){ const c=g.a[y*g.w+x]; if(!c){ x++; continue; } let n=1; while(x+n<g.w&&g.a[y*g.w+x+n]===c) n++; (m[c]=m[c]||[]).push("M"+x+" "+y+"h"+n+"v1h-"+n+"z"); x+=n; } } return Object.keys(m).map(c=>'<path fill="'+c+'" d="'+m[c].join("")+'"/>').join(""); }
function svgOf(w,h,inner,cls){ return '<svg'+(cls?' class="'+cls+'"':"")+' viewBox="0 0 '+w+' '+h+'" shape-rendering="crispEdges" aria-hidden="true">'+inner+'</svg>'; }

/* ───── 손님. 40 × 46 칸. 하얀 테 눈은 쥐돌이 · 까룩이만의 것. 손님은 까만 눈 · 한 덩어리로 이어진 몸선 · 몸에 녹아든 팔 ───── */
const AW=40, AH=46, K="#2B2320", MX=19.5;
const GUESTS=[{id:"rabbit",n:"토끼 손님"},{id:"bear",n:"곰 손님"},{id:"cat",n:"고양이 손님"},{id:"dog",n:"시츄 손님"},{id:"duck",n:"오리 손님"},{id:"hog",n:"고슴도치 손님"},{id:"crow",n:"까룩이"}];
/* ey 눈 윗줄 · ex 눈 안쪽까지의 거리 · my 입 높이 · o 외곽선 · b 몸 · c 그늘 · m 몸 안쪽 선(팔 · 발) · l 밝은 배 · p 볼 */
const AN={
 rabbit:{ey:21,ex:5,my:26,o:"#C79A9A",b:"#FDF3EF",c:"#F3DEDA",m:"#DDB9B6",l:"#FFFBF9",p:"#F9C3C3",n:"#C9707A"},
 bear:{ey:16,ex:5,my:23,o:"#77502F",b:"#B8875A",c:"#A3744A",m:"#8A5F3A",l:"#E8C69C",p:"#D98F6C",n:"#43291A"},
 cat:{ey:20,ex:5,my:26,o:"#7F8791",b:"#CFD4D9",c:"#B9C0C7",m:"#99A2AC",l:"#F2F4F5",p:"#F0B9B4",n:"#CC747C"},
 dog:{ey:17,ex:5,my:25,o:"#A98A66",b:"#FFF8EC",c:"#EFE0C8",m:"#D3B996",l:"#FFFDF8",p:"#F3B49C",n:"#3A2A24"},
 duck:{ey:15,ex:5,my:21,o:"#C0943A",b:"#FCE288",c:"#F3CD63",m:"#DDB146",l:"#FFF1BB",p:"#F8B968",n:"#DE8A38"},
 hog:{ey:24,ex:4,my:30,o:"#A9835F",b:"#FAE8CD",c:"#ECD2AE",m:"#D2AE86",l:"#FFF6E6",p:"#F3B79D",n:"#4E3327"},
 mouse:{ey:15,my:24,o:"#C4AE98",b:"#FCF7F1"}, crow:{ey:17,my:27,o:"#6E6157",b:"#221D1A"}
};
const pair=f=>{ f(-1); f(1); }, sx=(s,d)=>MX+s*d;
/* 옆선: [줄, 반너비] 사이를 부드럽게 잇는다 */
function prof(t,pts,c){ for(let i=0;i<pts.length-1;i++){ const [y0,a]=pts[i],[y1,b]=pts[i+1]; for(let y=y0;y<=y1;y++){ const w=Math.round(a+(b-a)*(y-y0)/(y1-y0)); R(t,20-w,y,w*2,1,c); } } }
/* 살: 옆 한 칸 · 아래 두 칸만 그늘, 바깥은 외곽선. o.on 이면 몸 위에 얹혀서 몸과 닿는 쪽은 옅은 안쪽 선(위쪽은 선 없이 이어진다) */
function skin(g,a,fn,o){ o=o||{}; const t=Gr(g.w,g.h); fn(t); const q=(x,y)=>Q(t,x,y), old=g.a.slice(), was=(x,y)=>x>=0&&y>=0&&x<g.w&&y<g.h?old[y*g.w+x]:null;
  for(let y=0;y<g.h;y++) for(let x=0;x<g.w;x++){ const v=q(x,y);
    if(v){ P(g,x,y,v===a.b&&!o.flat&&(!q(x-1,y)||!q(x+1,y)||!q(x,y+1)||!q(x,y+2))?a.c:v); continue; }
    const up=q(x,y+1), side=q(x-1,y)||q(x+1,y), dn=q(x,y-1); if(!up&&!side&&!dn) continue;
    const b=was(x,y);
    if(!o.on||!b) P(g,x,y,a.o); else if(b!==a.o&&(dn||o.all||(side&&!(o.top&&y<o.top)))) P(g,x,y,a.m); } }
/* 왼쪽만 그리고 거울처럼 옮긴다: 반 칸 어긋나 양쪽이 짝짝이가 되지 않게 */
function both(g,a,fn,o){ skin(g,a,t=>{ fn(t,-1); for(let y=0;y<t.h;y++) for(let x=0;x<20;x++) t.a[y*t.w+39-x]=t.a[y*t.w+x]; },o); }
/* 어깨에서 손까지 이어지는 팔 */
function limb(t,x0,y0,x1,y1,r0,r1,c){ for(let i=0;i<=12;i++){ const k=i/12; E(t,x0+(x1-x0)*k,y0+(y1-y0)*k,r0+(r1-r0)*k,r0+(r1-r0)*k,c); } }
function arms(g,a,w,y,hold){ both(g,a,(t,s)=>{ if(hold){ limb(t,sx(s,w-1),y,sx(s,w-.5),y+3,2.2,2.3,a.b); limb(t,sx(s,w-.5),y+3,sx(s,6),hold,2.3,2.1,a.b); } else limb(t,sx(s,w-1.5),y,sx(s,w-2.5),y+7,2.2,2.5,a.b); },{on:1,top:y+1,flat:1}); }
function feet(g,a,w,up,f){ f=f||a; const L=Math.round(20-w); [0,1].forEach(k=>{ const y=41-up[k], X=(x,n)=>k?40-x-n:x; skin(g,f,t=>{ R(t,X(L-3,6),y,6,1,f.b); R(t,X(L-4,8),y+1,8,Math.min(3,44-y),f.b); },{on:1,all:1,flat:1}); [L-2,L+1].forEach(x=>R(g,X(x,1),y+2,1,2,f.m)); }); }
function eyes(g,id,mood){ const a=AN[id], y=a.ey; pair(s=>{ const x=s<0?20-a.ex-2:20+a.ex;      // 두 칸 × 세 칸
    if(mood==="happy"||mood==="sip"){ const l=x-1; P(g,l,y+2,K); R(g,l+1,y+1,2,1,K); P(g,l+3,y+2,K); return; }
    if(mood==="blink"){ R(g,x-1,y+2,4,1,K); return; }
    R(g,x,y,2,3,K); P(g,x,y,"#FFFFFF");
    if(mood==="sad"){ P(g,x,y,K); P(g,x,y+1,"#FFFFFF"); const i=s<0?x+1:x, o=s<0?x-1:x+2; P(g,i,y-3,a.o); P(g,s<0?i-1:i+1,y-2,a.o); P(g,o,y-2,a.o); }
  }); }
/* 목에 두른 것: 가운데가 처지는 곡선 */
function band(g,y,w,c,d){ for(let x=-w;x<w;x++){ const k=Math.abs(x+.5)/w, yy=y-(k>.85?2:k>.55?1:0); P(g,20+x,yy,c); P(g,20+x,yy+1,d); } }
function animalG(id,mood,step,hold){
  const g=Gr(AW,AH), m=mood||"idle", up=step===1?[1,0]:step===2?[0,1]:[0,0], a=AN[id];
  if(id==="mouse"||id==="crow"){
    const f=m==="happy"||m==="sip"?MOUSE_HAPPY:m==="sad"?MOUSE_FACES.sad:null, rows=id==="crow"?CROW.idle.slice():mouseRows("day").slice();
    if(id==="mouse"&&f) f.rows.forEach((r,i)=>{ rows[f.y0+i]=r; });
    S2(g,6,AH-rows.length,rows,id==="crow"?CROW_PAL:MOUSE_PAL);
    if(id==="crow"&&(m==="happy"||m==="sip")) [13,21].forEach(e=>{ R(g,e,17,5,6,"#221D1A"); R(g,e+1,19,3,1,"#FFFFFF"); P(g,e,20,"#FFFFFF"); P(g,e+4,20,"#FFFFFF"); });
    return g;
  }
  const glad=m==="happy"||m==="sip";
  const cheek=d=>pair(s=>{ const x=s<0?20-a.ex-5:20+a.ex+2; R(g,x,a.ey+4+(d||0),3,glad?2:1,a.p); });
  const mouth=(y,c)=>{ if(m==="sad"){ R(g,19,y,2,1,c); P(g,18,y+1,c); P(g,21,y+1,c); } else if(id==="rabbit"||id==="cat"||id==="dog"){ P(g,17,y-1,c); P(g,18,y,c); R(g,19,y-1,2,1,c); P(g,21,y,c); P(g,22,y-1,c); } else { P(g,18,y-1,c); P(g,21,y-1,c); R(g,19,y,2,1,c); } };
  if(id==="rabbit"){
    both(g,a,t=>{ [[2,11,3],[3,10,5],[4,10,5],[5,10,6],[6,11,5],[7,11,6]].forEach(p=>R(t,p[1],p[0],p[2],1,a.b)); R(t,11,8,6,6,a.b); R(t,12,14,5,6,a.b); });
    for(let y=5;y<16;y++){ const x=y<7?12:13; R(g,x,y,2,1,a.p); R(g,38-x,y,2,1,a.p); }
    skin(g,a,t=>E(t,31.5,38.5,3,3,a.b));
    skin(g,a,t=>prof(t,[[16,5],[17,7],[18,9],[20,10],[25,11],[27,10],[29,8],[31,9],[35,11],[40,12],[43,11],[44,9]],a.b));
    part(g,{},t=>E(t,MX,37.5,6,5.4,a.l)); feet(g,a,6.5,up); band(g,30,8,"#5FA193","#4C8579"); arms(g,a,9.5,32,hold);
    if(!hold) S2(g,15,29,["ooo....ooo","oaaooooaao","oaaabbaaao","oaaooooaao","ooo....ooo"],{o:"#3F7A6E",a:"#86BDB2",b:"#5FA193"});
    eyes(g,id,m); cheek(); R(g,19,24,2,1,a.n); mouth(26,"#D9A3A3");
  }
  if(id==="bear"){
    both(g,a,(t,s)=>E(t,sx(s,10.5),9,3.8,3.8,a.b)); both(g,{o:a.b,b:a.l,c:a.l,m:a.b},(t,s)=>E(t,sx(s,10.5),9,1.5,1.5,a.l),{on:1});
    skin(g,a,t=>prof(t,[[6,4],[7,7],[8,9],[10,11],[13,12],[18,13],[22,12],[25,12],[28,13],[33,15],[38,16],[41,16],[43,14],[44,12]],a.b));
    part(g,{},t=>E(t,MX,36,8.4,7,a.l)); feet(g,a,8.5,up); arms(g,a,14,28,hold);
    part(g,{},t=>E(t,MX,22.2,4.6,3.2,a.l)); eyes(g,id,m); cheek(); R(g,18,20,4,1,a.n); R(g,19,21,2,1,a.n); P(g,18,20,"#7A5A46"); mouth(24,"#A9784E");
  }
  if(id==="cat"){ const d="#A2ABB5";
    skin(g,a,t=>limb(t,29,42,34,37,2,2,a.b)); skin(g,a,t=>{ limb(t,34,38,34.5,31,2,1.9,a.b); limb(t,34.5,31,32.8,28,1.9,1.6,a.b); }); [[32,38],[33,34],[33,30]].forEach(p=>R(g,p[0],p[1],3,1,d));
    both(g,a,t=>{ [[7,8,1],[8,8,2],[9,8,3],[10,8,4],[11,8,5],[12,8,6],[13,8,8],[14,8,8],[15,8,8],[16,8,8]].forEach(p=>R(t,p[1],p[0],p[2],1,a.b)); }); [[11,9,1],[12,9,2],[13,9,3],[14,9,3]].forEach(p=>{ R(g,p[1],p[0],p[2],1,a.p); R(g,40-p[1]-p[2],p[0],p[2],1,a.p); });
    skin(g,a,t=>prof(t,[[13,6],[14,8],[16,10],[19,12],[23,12],[25,11],[27,9],[29,8],[32,9],[36,11],[40,12],[43,11],[44,9]],a.b));
    [[19,13,3],[16,14,2],[23,14,2]].forEach(p=>R(g,p[0],p[1],p[0]===19?2:1,p[2],d)); pair(s=>{ const x=s<0?8:30; R(g,x,22,2,1,d); R(g,x,24,2,1,d); });
    part(g,{},t=>E(t,MX,37.5,5.6,6,a.l)); feet(g,a,6,up); band(g,29,8,"#C4574A","#A34439"); arms(g,a,9.5,32,hold);
    part(g,{},t=>E(t,MX,25.2,3.6,2.1,a.l)); eyes(g,id,m); cheek(); R(g,19,24,2,1,a.n); mouth(26,"#A3A9B1"); if(!hold) part(g,{o:"#A87C1C"},t=>R(t,19,31,2,2,"#F7CE66"));
  }
  if(id==="dog"){ const e={o:"#7A5030",b:"#B9824E",c:"#A06C3E",m:"#8A5C36"}, tan="#D9A873", tl="#E8C296";   // 시츄
    /* 등 위로 말려 올라간 꼬리 */
    skin(g,a,t=>{ limb(t,30,39,34.5,34,2.4,2.8,a.b); limb(t,34.5,34,33,30,2.8,1.8,a.b); }); [[34,33],[35,34],[35,35],[34,36]].forEach(p=>P(g,p[0],p[1],tan));
    /* 묶어 올린 앞머리 */
    skin(g,a,t=>{ [[1,19,2],[2,17,5],[3,15,10],[4,15,10],[5,16,8],[6,18,4],[7,18,4]].forEach(p=>R(t,p[1],p[0],p[2],1,a.b)); }); [[15,4],[16,4],[17,5],[24,4],[23,4],[22,5],[17,3],[22,3]].forEach(p=>P(g,p[0],p[1],tan)); R(g,19,3,1,3,a.c); R(g,21,2,1,2,a.c);
    skin(g,a,t=>prof(t,[[8,4],[9,7],[11,10],[14,12],[22,12],[25,11],[27,9],[29,9],[32,10],[36,12],[41,13],[43,12],[44,10]],a.b));
    /* 눈가의 갈색 털. 이마 가운데는 하얗게 남는다 */
    both(g,{o:null,b:tan,c:tan,m:tan},(t,s)=>{ E(t,sx(s,7),15.5,4.6,5.8,tan); E(t,sx(s,5),11.5,2.6,2.4,tan); },{on:1,flat:1});
    [[10,13],[11,11],[13,10]].forEach(p=>{ P(g,p[1]+2,p[0],tl); P(g,37-p[1],p[0],tl); });
    part(g,{},t=>E(t,MX,36.5,5.6,5.6,a.l)); feet(g,a,7,up); arms(g,a,10,32,hold);
    /* 길게 늘어진 귀 털: 끝이 두 갈래 */
    both(g,e,(t,s)=>{ limb(t,sx(s,9.5),11.5,sx(s,12.5),15,1.8,2.8,e.b); limb(t,sx(s,12.5),15,sx(s,13),25,2.8,3.1,e.b); R(t,5,28,3,2,e.b); R(t,8,28,1,1,e.b); });
    [[6,15,7],[8,18,8]].forEach(p=>{ R(g,p[0],p[1],1,p[2],e.c); R(g,39-p[0],p[1],1,p[2],e.c); }); R(g,7,13,1,4,"#CD9A66"); R(g,32,13,1,4,"#CD9A66");
    /* 콧수염처럼 퍼지는 주둥이 털 */
    part(g,{},t=>{ E(t,MX,23.2,6.6,3.2,a.l); [[25,12,4],[26,12,3],[27,13,1],[25,24,4],[26,25,3],[27,26,1]].forEach(p=>R(t,p[1],p[0],p[2],1,a.l)); R(t,18,18,4,4,a.l); });
    [[24,12],[25,12],[26,13],[27,14],[27,15],[28,16],[28,17],[28,18],[28,19]].forEach(p=>{ P(g,p[1],p[0],a.m); P(g,39-p[1],p[0],a.m); });
    eyes(g,id,m); cheek(1); R(g,18,21,4,1,a.n); R(g,18,22,4,1,a.n); P(g,18,21,"#7D665B"); P(g,18,22,a.l); P(g,21,22,a.l); mouth(25,"#B8926C"); if(m==="happy") R(g,19,26,2,2,"#EC9C98");
    /* 리본 */
    S2(g,15,6,["oo......oo","oaoo..ooao","oaabbbbaao","oaoo..ooao","oo......oo"],{o:"#33698A",a:"#7DB6D4",b:"#4F8FB3"});
  }
  if(id==="duck"){ const f={o:"#B96F28",b:"#F6AB58",c:"#E99643",m:"#D58233"};
    skin(g,a,t=>{ limb(t,30,35,35,31.5,3,1,a.b); });
    skin(g,a,t=>{ R(t,19,8,2,3,a.b); R(t,20,7,2,2,a.b); P(t,22,7,a.b); prof(t,[[10,4],[11,6],[13,8],[16,9],[20,9],[23,8],[25,8],[27,9],[30,11],[34,13],[37,13],[39,12],[41,9],[42,7]],a.b); });
    part(g,{},t=>E(t,MX,35,7,5,a.l)); [0,1].forEach(k=>{ const y=42-up[k]; skin(g,f,t=>{ const X=(x,n)=>k?40-x-n:x; R(t,X(13,5),y,5,1,f.b); R(t,X(11,8),y+1,8,Math.min(2,44-y),f.b); },{flat:1}); });
    if(hold) arms(g,a,12,29,hold); else both(g,a,(t,s)=>{ limb(t,sx(s,11),30,sx(s,12.5),36,2.6,1.8,a.b); },{on:1,top:31,flat:1});
    eyes(g,id,m); cheek(); skin(g,f,t=>{ R(t,18,19,4,1,f.b); R(t,17,20,6,1,f.b); },{flat:1}); if(glad){ R(g,18,21,4,1,"#D9606A"); R(g,18,22,4,1,f.o); }
  }
  if(id==="hog"){ const sp="#8F6E58",sd="#745645",sl="#AF8E76",o="#5E4435";
    const T=Gr(AW,AH); E(T,MX,27.5,14.4,14.2,sp); for(let i=0;i<=16;i++){ const r=Math.PI*(.9+i*1.2/16), c=Math.cos(r), n=Math.sin(r); TRI(T,Math.round(MX+c*13-n*2),Math.round(27.5+n*13+c*2),Math.round(MX+c*16.6),Math.round(27.5+n*16.4),Math.round(MX+c*13+n*2),Math.round(27.5+n*13-c*2),sp); }
    part(g,{o:o,b:sp},t=>{ for(let i=0;i<t.a.length;i++) t.a[i]=T.a[i]; });
    for(let k=0;k<2;k++) for(let i=0;i<=12+k*3;i++){ const r=Math.PI*(.93+(i+(k?.5:0))*1.14/(12+k*3)), c=Math.cos(r), n=Math.sin(r), q=10.6+k*3; for(let j=0;j<2;j++){ const x=Math.round(MX+c*(q+j)), y=Math.round(27.5+n*(q+j)); if(Q(g,x,y)===sp) P(g,x,y,j?sl:sd); } }
    both(g,a,(t,s)=>E(t,sx(s,9.5),19,2.6,2.6,a.b)); R(g,9,19,2,2,a.p); R(g,29,19,2,2,a.p);
    skin(g,a,t=>{ prof(t,[[17,4],[18,7],[20,9],[23,11],[28,11],[31,10],[33,10],[37,12],[41,12],[43,10],[44,8]],a.b); R(t,17,17,6,1,null); R(t,18,18,4,1,null); R(t,19,19,2,1,null); });
    part(g,{},t=>E(t,MX,38,5.4,4.8,a.l)); feet(g,a,5.5,up); arms(g,a,10.5,33,hold);
    eyes(g,id,m); cheek(); R(g,18,27,4,1,a.n); R(g,19,28,2,1,a.n); P(g,18,27,"#876a5a"); mouth(30,"#CFA987");
  }
  return g;
}
/* 손에 든 컵: 방금 만든 음료 색 */
function miniCup(g,x,y,col){ part(g,{o:"#6B5D52"},t=>{ for(let j=0;j<9;j++){ const n=j>4?1:0; R(t,x+n,y+j,8-n*2,1,col); } }); R(g,x+1,y+1,1,6,mix(col,"#FFFFFF",.6)); R(g,x+5,y+2,1,5,mix(col,"#3A2418",.12)); R(g,x-1,y-1,10,1,"#FFFFFF"); R(g,x,y-2,8,1,"#DCE8EC"); R(g,x,y-3,8,1,"#6B5D52"); P(g,x-1,y-2,"#6B5D52"); P(g,x+8,y-2,"#6B5D52"); P(g,x-2,y-1,"#6B5D52"); P(g,x+9,y-1,"#6B5D52"); }
function holding(id,mood,col,drink){ const a=AN[id], own=id==="mouse"||id==="crow", y=drink?Math.min(33,a.my+5):Math.min(34,a.my+8), g=animalG(id,mood,0,y+4.5), p=id==="crow"?["#3E352F","#6E6157"]:[a.b,a.o];
  miniCup(g,16,y,col); const top=drink?a.my:y-6; R(g,20,top,1,y-3-top,"#C4574A");
  pair(s=>{ if(own) part(g,{o:p[1]},t=>E(t,sx(s,5.5),y+4.5,2.2,2.2,p[0])); else skin(g,{o:a.m,b:a.b,c:a.b,m:a.m},t=>{ E(t,sx(s,5),y+4.5,2,2,a.b); },{flat:1}); }); return g; }
function guestSVG(id,mood){ return svgOf(AW,AH,paths(animalG(id,mood))); }
/* 받아서 → 마시고 → 표정. 끝난 뒤에는 마지막 그림이 남는다 */
function drinkSVG(id,mood,col){ return svgOf(AW,AH,'<g class="d1">'+paths(holding(id,null,col))+'</g><g class="d2">'+paths(holding(id,"sip",col,1))+'</g><g class="d3">'+paths(holding(id,mood,col))+'</g>',"drink"); }
const CACHE={};
function apng(id,mood,step){ const k=id+mood+step; return CACHE[k]||(CACHE[k]=paths(animalG(id,mood,step))); }
/* 앞치마 입은 쥐돌이(옷장의 카페 앞치마와 같은 칸) */
const APRON=["........555555555555........","........566666666665........","........544444444445........","........544444444445........","........544444444445........","......5554444444444555......",".55555555555555555555555555.","......5444444444444445......","......5445555555555445......","......5445666556665445......","......5445666556665445......","......5445555555555445......","......5444444444444445......",".......55555555555555......."];
let APRONC="green";
const APRONS={green:{4:"#4E8076",5:"#2F544C",6:"#7FB0A4"},red:{4:"#C4574A",5:"#7E2F27",6:"#E58A78"},navy:{4:"#46618F",5:"#28395A",6:"#7F9AC4"},gold:{4:"#EBB94E",5:"#94691A",6:"#FBE09A"}};
function barista(mood){ const g=animalG("mouse",mood); S2(g,6,AH-mouseRows("day").length+22,APRON,APRONS[APRONC]); return paths(g); }
/* 꾸미기 */
function gFlags(g,x,y,w){ const c=["#C4574A","#F2C14E","#4E8076","#6FA5CB"]; let n=0; const yy=i=>y+Math.round(4*Math.sin(Math.PI*((i%60)/60))); for(let i=0;i<w;i++) P(g,x+i,yy(i),"#6B4A30"); for(let i=4;i<w-6;i+=10){ const a=c[n++%4],Y=yy(i+3); [7,7,5,3,1].forEach((k,j)=>R(g,x+i+(7-k)/2,Y+1+j,k,1,j===0?mix(a,"#FFFFFF",.3):a)); } }
function gSign(g,x,y){ R(g,x+1,y+16,2,5,WD); R(g,x+13,y+16,2,5,WD); box(g,x,y,16,18,W1,WD,W4,W2); box(g,x+2,y+2,12,13,"#2F3F39",WD); R(g,x+4,y+4,8,1,"#FFF6E6"); R(g,x+4,y+7,6,1,"#F7CE66"); R(g,x+4,y+9,8,1,"#BFDAD2"); R(g,x+4,y+11,5,1,"#F0A79A"); }
function gBalloons(g,x,y,h){ [[-5,3,"#6FA5CB"],[5,2,"#F2C14E"],[0,-4,"#D9604F"]].forEach(a=>{ for(let i=0;i<h-a[1]-5;i++) P(g,x+Math.round(a[0]*(1-i/(h-a[1]-5))),y+a[1]+5+i,"#7A6A5C"); part(g,{o:mix(a[2],"#2B2320",.45),b:a[2],sh:mix(a[2],"#2B2320",.15)},t=>{ E(t,x+a[0],y+a[1],4,5,a[2]); }); R(g,x+a[0]-2,y+a[1]-3,1,2,"#FFFFFF"); }); }
function gDeco(g,stage,has){ if(has("d-sign")) gSign(g,[0,111,100,102][stage],95); if(has("d-ball")) gBalloons(g,[0,170,68,64][stage],[0,56,44,42][stage],[0,38,32,34][stage]); }
function live(x,y,id,mood,d,cls){ const b=id==="mouse"?barista:q=>apng(id,q,0); return '<g transform="translate('+x+' '+y+')"><g class="'+(cls||"bob")+'" style="animation-delay:'+(d||0)+'ms"><g class="open" style="animation-delay:'+(d*3||0)+'ms">'+b(mood)+'</g>'+(mood?"":'<g class="shut" style="animation-delay:'+(d*3||0)+'ms">'+(id==="mouse"||id==="crow"?blinkMain(id):apng(id,"blink",0))+'</g>')+'</g></g>'; }
function blinkMain(id){ const g=animalG(id); const c=id==="mouse"?"#FCF7F1":"#221D1A", l=id==="mouse"?"#261F1C":"#8A7A70"; const rows=id==="mouse"?mouseRows("day"):CROW.idle, y0=AH-rows.length; rows.forEach((r,j)=>{ const m=/o(hhh|hkh)o/g; if(j<17&&/o(hhh|hkh)o/.test(r)){ let k; while((k=m.exec(r))) R(g,6+k.index,y0+j,5,1,c); } if(j<17&&/ooo/.test(r.slice(6,-6))){ const q=/ooo/g; let k; while((k=q.exec(r))) if(k.index>5&&k.index<20&&(/h.h|hhh/.test(rows[j+1])||/h.h|hhh/.test(rows[j-1]))) R(g,6+k.index,y0+j,3,1,c); } }); const er=rows.findIndex(r=>/ohhho/.test(r)), m0=/ohhho/g; let k; while((k=m0.exec(rows[er]))) R(g,6+k.index,y0+er+2,5,1,l); if(id==="mouse") S2(g,6,AH-mouseRows("day").length+22,APRON,{4:"#4E8076",5:"#2F544C",6:"#7FB0A4"}); return paths(g); }

/* ───── 가게 물건 ───── */
const WD="#5E3A20", W1="#B9793F", W2="#9A6030", W3="#D79B5C", W4="#E9BC82";
function gMachine(g,x,y){ box(g,x,y,30,20,"#C9D3D8","#4A4F55","#F1F6F8","#98A4AB"); box(g,x-1,y-3,32,4,"#C4574A","#6E2C24","#E07A6A"); R(g,x+2,y+4,26,1,"#98A4AB"); box(g,x+3,y+2,6,4,"#F7F1DE","#4A4F55"); P(g,x+5,y+4,"#C4574A"); [13,18,23].forEach((a,i)=>{ R(g,x+a,y+2,3,2,["#F7CE66","#7FB86B","#6FA5CB"][i]); });
  R(g,x+2,y+8,26,9,"#3B3633"); R(g,x+3,y+15,24,1,"#6E6A66"); [7,19].forEach(a=>{ R(g,x+a,y+8,5,2,"#98A4AB"); R(g,x+a+1,y+10,3,1,"#C9D3D8"); R(g,x+a+2,y+11,1,3,"#8A5A30"); }); R(g,x+7,y+13,5,3,"#FFFFFF"); R(g,x+19,y+13,5,3,"#FFFFFF"); [0,1,2].forEach(i=>{ R(g,x+4+i*8,y-6,6,3,"#FFFFFF"); R(g,x+4+i*8,y-4,6,1,"#D7DDE0"); }); }
function gBottles(g,x,y,n){ const c=["#E9C98A","#B07A45","#C9702E","#E0808C","#7DA06A","#F2D35E"]; for(let i=0;i<n;i++){ const X=x+i*7,b=c[i%6]; R(g,X+2,y,2,2,"#4A423A"); R(g,X+1,y-1,3,1,"#4A423A"); box(g,X,y+2,6,10,b,mix(b,"#3A2418",.55),mix(b,"#FFFFFF",.5)); R(g,X+1,y+6,4,3,"#FFF9EC"); } }
function gPlant(g,x,y){ const l="#5E9A55",d="#3C6E3C",h="#8AC07A"; [[7,6,3,7],[2,9,2.5,5],[12,8,2.5,6],[4,3,2.2,4],[11,2,2,4]].forEach(a=>part(g,{o:d,b:l,sh:"#4C8546",hi:h},t=>E(t,x+a[0],y+a[1],a[2],a[3],l))); part(g,{o:"#6E3524",b:"#CC7A5C",sh:"#A85A42",hi:"#E39B7E"},t=>{ R(t,x+2,y+13,11,8,"#CC7A5C"); R(t,x+1,y+12,13,2,"#CC7A5C"); }); }
function gFridge(g,x,y){ box(g,x,y,24,50,"#6E9FB8","#34566A","#A3C8DA","#54839B"); R(g,x+3,y+4,18,30,"#EAF6FA"); [0,1].forEach(j=>{ R(g,x+3,y+18+j*15,18,1,"#34566A"); [0,1,2,3].forEach(i=>{ const c=[["#F08A6A","#7FB86B","#F2D35E","#E0808C"],["#FFFFFF","#6FA5CB","#FFFFFF","#C9702E"]][j][i]; R(g,x+4+i*4,y+9+j*14,3,9,c); R(g,x+5+i*4,y+7+j*14,1,2,"#4A423A"); R(g,x+4+i*4,y+12+j*14,3,2,mix(c,"#FFFFFF",.6)); }); }); for(let i=0;i<9;i++) P(g,x+18-i,y+5+i,"#FFFFFF"); R(g,x+3,y+38,18,8,"#54839B"); for(let i=0;i<4;i++) R(g,x+5,y+39+i*2,14,1,"#34566A"); R(g,x+22,y+15,1,8,"#EAF6FA"); }
function gWhip(g,x,y){ part(g,{o:"#4A4F55",b:"#C9D3D8",sh:"#98A4AB",hi:"#FFFFFF"},t=>{ R(t,x+1,y+6,8,12,"#C9D3D8"); }); box(g,x+2,y+2,6,4,"#C4574A","#6E2C24"); R(g,x+7,y+1,4,1,"#4A4F55"); R(g,x+4,y,2,2,"#4A4F55"); }
function gLamp(g,x,h){ R(g,x+6,0,1,h,"#4A3A30"); part(g,{o:"#5E2A22",b:"#C4574A",sh:"#A3443A",hi:"#E07A6A"},t=>{ R(t,x+4,h,5,2,"#C4574A"); R(t,x+2,h+2,9,2,"#C4574A"); R(t,x,h+4,13,2,"#C4574A"); }); R(g,x+4,h+7,5,2,"#FFE9A3"); }
function gBoard(g,x,y,w,h){ box(g,x,y,w,h,"#2F3F39",WD,null); R(g,x+1,y+1,w-2,1,W1); R(g,x+1,y+h-2,w-2,1,W2); R(g,x+1,y+1,1,h-2,W1); R(g,x+w-2,y+1,1,h-2,W2); for(let i=0;i*5+7<h-3;i++){ R(g,x+4,y+5+i*5,[9,12,8,11][i%4],1,"#E9E3D2"); R(g,x+4,y+7+i*5,5,1,"#7E9188"); R(g,x+w-8,y+5+i*5,4,1,"#F7CE66"); } }
function gAwning(g,x,y,w,a,b){ R(g,x-1,y,w+2,3,mix(a,"#000000",.35)); R(g,x,y+1,w,1,mix(a,"#FFFFFF",.3)); for(let i=0;i<w;i+=9){ const c=(i/9)%2?b:a,n=Math.min(9,w-i); R(g,x+i,y+3,n,11,c); R(g,x+i,y+10,n,4,mix(c,"#4A2A20",.16)); R(g,x+i+1,y+14,n-2,2,mix(c,"#4A2A20",.16)); R(g,x+i+2,y+16,n-4,1,mix(c,"#4A2A20",.4)); } }
function gCounter(g,x,y,w,o){ o=o||{}; const b=o.b||W1,d=o.d||WD,h=113-y; box(g,x,y+4,w,h-4,b,d); box(g,x-3,y,w+6,5,o.top||W3,d,o.hi||W4,o.ts||W2); R(g,x+1,y+5,w-2,2,mix(b,d,.45)); const n=Math.floor((w-6)/18),s=Math.floor((w-n*18+4)/2); for(let i=0;i<n;i++){ const X=x+s+i*18; R(g,X,y+11,14,h-17,mix(b,d,.55)); R(g,X+1,y+12,13,h-18,mix(b,"#FFFFFF",.16)); R(g,X+1,y+12,12,h-19,mix(b,d,.18)); } R(g,x+1,111,w-2,2,mix(b,d,.7)); }
function gTable(g,x,y){ R(g,x+11,y+3,4,15,WD); R(g,x+12,y+3,1,15,W1); box(g,x+5,y+17,16,3,W2,WD,W1); box(g,x,y,26,4,W3,WD,W4); }
function gShelf(g,x,y,w){ box(g,x,y,w,3,W2,WD,W3); R(g,x+3,y+3,1,3,WD); R(g,x+w-4,y+3,1,3,WD); }
function gCups(g,x,y,n){ for(let i=0;i<n;i++){ const X=x+i*8; box(g,X,y,6,5,["#FFFFFF","#F0C9B0","#BFDAD2"][i%3],"#7A6A5C"); R(g,X+6,y+1,1,3,"#7A6A5C"); } }
function gCloud(g,x,y){ part(g,{b:"#FFFFFF",sh:"#E1F0F6"},t=>{ E(t,x,y,7,4,"#FFFFFF"); E(t,x+9,y-2,8,6,"#FFFFFF"); E(t,x+19,y,7,4,"#FFFFFF"); R(t,x-7,y+3,34,8,null); }); }
function gTree(g,x,y,s){ R(g,x-1,y,3,100-y,"#7A5230"); R(g,x-1,y,1,100-y,"#5E3E22"); [[0,-4,9],[-6,1,7],[6,1,7]].forEach(a=>part(g,{o:"#4B7C46",b:"#7DB36C",sh:"#639A55",hi:"#A5D08F"},t=>E(t,x+a[0]*s,y+a[1]*s,a[2]*s,a[2]*s*.85,"#7DB36C"))); }
function gCheese(g,x,y){ part(g,{o:"#8A6416",b:"#F7CE66",sh:"#E2AF42",hi:"#FFE9A3"},t=>{ TRI(t,x,y+7,x+13,y,x+13,y+7,"#F7CE66"); R(t,x,y+7,14,5,"#F7CE66"); }); R(g,x+4,y+8,2,2,"#C69132"); R(g,x+9,y+9,2,2,"#C69132"); R(g,x+9,y+4,2,2,"#C69132"); }
function gShade(g,x,w,y){ for(let i=0;i<w;i++) for(let j=0;j<3;j++){ const a=(i-w/2)/(w/2),b=(j-1)/1.6; if(a*a+b*b<=1){ const c=Q(g,x+i,y+j); if(c) P(g,x+i,y+j,mix(c,"#3A2418",.28)); } } }

/* ───── 가게 세 단계 ───── */
function vgrad(g,y0,y1,cs){ const n=cs.length,h=(y1-y0)/n; for(let y=y0;y<y1;y++){ const i=Math.min(n-1,Math.floor((y-y0)/h)); R(g,0,y,180,1,cs[i]); const f=(y-y0)/h-i; if(i<n-1&&f>1-2.2/h) for(let x=y%2;x<180;x+=2) P(g,x,y,cs[i+1]); } }
const SPOT=[0,[8,36],[4,30],[2,26]], ORDERX=[0,30,24,28];
function backdrop(stage,has){ const g=Gr(180,118);
  if(stage===1){
    vgrad(g,0,92,["#9CD0E6","#B3DDEC","#CBE9F1","#E3F3F2","#F6F0DD"]); E(g,30,17,7,7,"#FFF3C4"); E(g,30,17,5,5,"#FFE48A"); gCloud(g,52,20); gCloud(g,150,9);
    [[0,50,20,"#B4CFD6"],[18,38,18,"#A4C3CD"],[34,58,24,"#B4CFD6"],[56,46,18,"#A4C3CD"],[150,44,16,"#A4C3CD"],[164,54,16,"#B4CFD6"]].forEach((b,n)=>{ R(g,b[0],b[1],b[2],50,b[3]); R(g,b[0],b[1],b[2],1,"#D6E8EA"); R(g,b[0]+b[2]-2,b[1],2,50,mix(b[3],"#5F8CA3",.3)); for(let y=b[1]+5;y<84;y+=9) for(let x=b[0]+3;x<b[0]+b[2]-5;x+=6) R(g,x,y,3,4,(x*7+y+n)%5?"#D5E8EC":"#FCE9A8"); });
    gTree(g,10,72,1.1); gTree(g,176,74,1); part(g,{o:"#4B7C46",b:"#8DBF78",sh:"#6FA55E"},t=>{ for(let i=0;i<9;i++) E(t,i*8+2,91,6,4,"#8DBF78"); });
    R(g,0,92,180,26,"#DCCBB2"); R(g,0,92,180,2,"#B9A488"); for(let j=0;j<4;j++) for(let i=-1;i<13;i++){ const x=i*15+(j%2)*7,y=95+j*6; R(g,x,y,14,5,(i*3+j*5)%4?"#E3D3BC":"#D3BFA2"); R(g,x,y,14,1,"#EEE2CF"); }
    R(g,60,38,2,56,"#4A4F55"); box(g,57,29,8,10,"#FFE9A3","#4A4F55"); R(g,56,28,10,2,"#4A4F55");
    gShade(g,64,112,113); R(g,72,34,3,58,WD); R(g,73,34,1,58,W1); R(g,163,34,3,58,WD); R(g,164,34,1,58,W1); R(g,75,40,88,32,"#8A5A38"); R(g,75,40,88,4,"#6E4428"); for(let x=79;x<163;x+=11) R(g,x,44,1,28,"#7A4C2E");
    gShelf(g,78,55,24); gCups(g,80,50,2);
  }else if(stage===2){
    R(g,0,0,180,100,"#F6E3C2"); for(let x=0;x<180;x+=10) R(g,x,0,5,62,"#F1DAB3"); for(let j=0;j<6;j++) for(let i=0;i<9;i++) if((i+j)%2) P(g,i*20+12,j*10+6,"#E0BE8C");
    R(g,0,62,180,38,"#C08A55"); for(let x=0;x<180;x+=9){ R(g,x,65,1,33,"#96633A"); R(g,x+1,65,1,33,"#D3A06A"); } box(g,-1,60,182,5,W3,WD,W4); box(g,-1,95,182,5,W2,WD,W1);
    R(g,0,99,180,19,"#C99B6B"); for(let j=0;j<4;j++){ R(g,0,99+j*5,180,1,"#A9794A"); for(let i=0;i<5;i++) R(g,i*42+(j%2)*21,99+j*5,1,5,"#A9794A"); }
    /* 창밖은 골목: 벽돌집과 빨래 */
    box(g,6,8,46,46,"#C6E4EE",WD); R(g,8,10,42,42,"#C6E4EE"); R(g,8,26,17,26,"#D99A7C"); for(let y=28;y<52;y+=3) for(let x=8+(y%2)*2;x<25;x+=5) R(g,x,y,4,2,"#E3AD90"); box(g,12,32,8,9,"#FFE9A3","#7A4A2A"); R(g,33,32,17,20,"#A9BFA3"); box(g,38,37,7,8,"#EAF6FA","#5E7A5C"); R(g,24,24,18,1,"#7A6A5C"); [[27,"#FFFFFF"],[32,"#C4574A"],[37,"#6FA5CB"]].forEach(a=>R(g,a[0],25,4,5,a[1])); R(g,28,10,3,42,W2); R(g,8,29,42,2,W2); box(g,3,53,52,4,W3,WD,W4); R(g,8,50,42,1,"#A3C4CE");
    [6,46].forEach((x,k)=>{ for(let i=0;i<8;i++) R(g,x+(k?i*0:0)+i%8*1-(k?1:1),7,1,40-(k?i:7-i)*3,i%2?"#C4574A":"#D9705F"); }); box(g,2,5,54,3,W2,WD,W1);
    if(!has("lamp")){ box(g,60,10,17,17,"#FFF9EC",WD); gCheese(g,61,12); } gBoard(g,80,8,37,28);
    if(has("plant")) gPlant(g,20,32); if(!has("lamp")){ E(g,128,14,7,7,WD); E(g,128,14,5.6,5.6,"#FFFDF7"); R(g,128,10,1,5,"#3A2418"); R(g,128,14,4,1,"#3A2418"); }
    gShelf(g,122,38,54); gShelf(g,140,20,36); gCups(g,143,15,4);
    if(has("syrup")) gBottles(g,126,26,6); else gCups(g,126,33,3);
    R(g,0,104,64,10,"#A8574A"); R(g,2,105,60,8,"#C97A66"); for(let x=6;x<60;x+=8) R(g,x,108,4,2,"#F2D9B8"); gShade(g,64,104,113);
  }else{
    R(g,0,0,180,100,"#DCE9E2"); for(let y=0;y<64;y+=8) for(let x=(y/8%2)*8-8;x<180;x+=16){ R(g,x,y,15,7,"#E8F2EC"); R(g,x,y+6,15,1,"#CFE0D7"); }
    R(g,0,0,180,5,"#3F6B64"); R(g,0,5,180,1,"#F0C766"); R(g,0,62,180,38,"#4E8076"); for(let x=2;x<180;x+=17){ R(g,x,68,14,25,"#3F6B64"); R(g,x+1,69,13,24,"#6A9C91"); R(g,x+1,69,12,23,"#578A80"); } box(g,-1,60,182,5,"#F7F1E3","#2F544C","#FFFFFF","#D9CDB4"); box(g,-1,95,182,5,"#F7F1E3","#2F544C","#FFFFFF","#D9CDB4");
    for(let j=0;j<4;j++) for(let i=0;i<19;i++){ const w=(i+j)%2; R(g,i*10-(j%2)*0,99+j*5,10,5,w?"#F4ECDD":"#8FB3A6"); if(w) R(g,i*10,99+j*5,10,1,"#FFFFFF"); }
    /* 큰 아치 창 밖은 분수 광장 */
    part(g,{o:"#2F544C"},t=>{ E(t,31,32,27,24,"#F7F1E3"); R(t,4,32,55,25,"#F7F1E3"); }); part(g,{o:"#8FA79C"},t=>{ E(t,31,32,23,20,"#A9DAEA"); R(t,8,32,47,22,"#A9DAEA"); });
    const inW=(x,y)=>{ const c=Q(g,x,y); return c==="#A9DAEA"; }, W=(x,y,w,h,c)=>{ for(let j=0;j<h;j++) for(let i=0;i<w;i++) if(inW(x+i,y+j)) P(g,x+i,y+j,c); };
    W(26,43,11,2,"#EAF6FA"); W(22,47,19,3,"#C9D3D8"); W(30,34,3,10,"#C9D3D8"); [[31,29],[29,31],[33,31],[27,34],[35,34],[26,38],[36,38],[31,31]].forEach(a=>W(a[0],a[1],1,2,"#FFFFFF")); W(12,33,8,4,"#7DB36C"); W(10,36,12,8,"#7DB36C"); W(15,44,2,6,"#7A5230"); W(43,35,8,4,"#7DB36C"); W(41,38,12,7,"#7DB36C"); W(46,45,2,5,"#7A5230"); W(0,50,60,8,"#E3D3BC"); W(18,17,10,3,"#FFFFFF"); W(21,15,6,2,"#FFFFFF"); W(38,21,8,2,"#FFFFFF");
    R(g,30,12,2,43,"#F7F1E3"); R(g,8,32,47,2,"#F7F1E3"); box(g,1,55,61,4,"#F7F1E3","#2F544C","#FFFFFF","#D9CDB4");
    gBoard(g,77,11,38,25); R(g,88,8,16,3,"#F0C766"); if(has("plant")) gPlant(g,38,34);
    gShelf(g,133,24,44); gBottles(g,135,12,6); gShelf(g,133,42,44); gCups(g,136,37,has("whip")?3:5); if(has("whip")) gWhip(g,163,24);
    gShade(g,68,100,113);
  }
  if(has("d-flag")) gFlags(g,0,stage===3?6:1,180);
  return g; }
function front(stage,has){ const g=Gr(180,118);
  if(stage===1){
    gCounter(g,72,72,94); box(g,92,81,54,20,"#FFF6E6",WD); gCheese(g,96,85); [[114,0],[121,1],[128,2],[135,3]].forEach(a=>{ R(g,a[0],88,5,6,["#C4574A","#E9A93A","#7FB86B","#6FA5CB"][a[1]]); R(g,a[0]+1,89,2,2,"#FFFFFF"); });
    [82,144].forEach(x=>{ E(g,x+6,107,8,8,"#3A302A"); E(g,x+6,107,6,6,"#6E5A4A"); E(g,x+6,107,2,2,"#D9A066"); for(let i=0;i<4;i++){ P(g,x+6+[4,-4,0,0][i],107+[0,0,4,-4][i],"#D9A066"); } });
    gMachine(g,131,52); gAwning(g,66,22,107,"#C4574A","#FFF6E6");
    if(has("syrup")) gBottles(g,77,60,3); if(has("lamp")) for(let i=0;i<11;i++){ const y=40+[0,1,2,1][i%4]; P(g,70+i*10,y-1,"#4A3A30"); R(g,69+i*10,y,3,3,"#FFE07A"); P(g,69+i*10,y,"#FFFFFF"); }
    if(has("plant")) gPlant(g,166,93);
  }else if(stage===2){
    if(has("lamp")){ gLamp(g,62,14); gLamp(g,119,14); }
    if(has("soda")) gFridge(g,156,63); gCounter(g,68,73,has("soda")?86:104); gMachine(g,has("soda")?122:138,53); box(g,72,66,8,7,"#FFF6E6",WD); R(g,74,69,4,1,"#C4574A");
    if(has("whip")) gWhip(g,80,55);
  }else{
    if(has("lamp")){ gLamp(g,62,12); gLamp(g,118,12); }
    if(has("soda")) gFridge(g,157,63); gCounter(g,72,73,84,{b:"#F1E6D2",d:"#6B4A30",top:"#FFFFFF",hi:"#FFFFFF",ts:"#CFC4B2"});
    /* 케이크 진열장 */
    box(g,76,80,36,24,"#DDF0F2","#6B4A30"); R(g,77,91,34,1,"#6B4A30"); [[80,"#F2B8C0"],[91,"#F7CE66"],[102,"#8A5A3C"]].forEach(a=>{ R(g,a[0],86,7,5,a[1]); R(g,a[0],85,7,2,"#FFFDF7"); P(g,a[0]+3,84,"#D9534A"); }); [[80,"#D79B5C"],[91,"#B9793F"],[102,"#D79B5C"]].forEach(a=>{ E(g,a[0]+3,99,4,3,a[1]); R(g,a[0]+1,97,3,1,"#F0C98E"); }); for(let i=0;i<7;i++) P(g,108-i,81+i,"#FFFFFF");
    gMachine(g,125,53); 
  }
  gDeco(g,stage,has); return g; }
const BG={};
function part2(k,f){ return BG[k]||(BG[k]=paths(f())); }
/* walk: 걸어 들어오는 손님 하나 */
function sceneSVG(stage,own,mood,guests,walk){
  const has=k=>own.indexOf(k)>=0, key=stage+own.join();
  let o=part2("b"+key,()=>backdrop(stage,has));
  if(stage===3) o+=live(94,32,"crow",mood==="happy"?mood:null,500);
  o+=live(stage===1?96:stage===2?84:65,72-37,"mouse",mood,0)+part2("f"+key,()=>front(stage,has));
  const gy=[0,70,71,71][stage], list=(guests||[]).slice(0,2);
  list.forEach((id,i)=>{ const x=SPOT[stage][i]-4; o+=shadowG(x,gy)+live(x,gy-1+i*2-1,id,null,i*350+200); });
  if(walk){ const x=ORDERX[stage]; o+='<g class="walkin" style="--x:'+x+'px"><g transform="translate(0 '+gy+')">'+shadowG(0,0)+'<g class="hop"><g class="w1">'+apng(walk,null,1)+'</g><g class="w2">'+apng(walk,null,2)+'</g></g><g class="stand">'+apng(walk,null,0)+'</g></g></g>'; }
  return '<svg viewBox="0 0 180 118" shape-rendering="crispEdges" role="img" aria-label="'+["","노점","골목 카페","광장 카페"][stage]+'">'+o+'</svg>';
}
function shadowG(x,y){ return '<path fill="#3A2418" fill-opacity=".22" d="M'+(x+7)+' '+(y+44)+'h26v2h-26z"/><path fill="#3A2418" fill-opacity=".22" d="M'+(x+10)+' '+(y+46)+'h20v1h-20z"/>'; }
function upIcon(id){ const g=Gr(24,24); if(id==="plant") gPlant(g,4,1); else if(id==="lamp") gLamp(g,5,9); else if(id==="syrup") gBottles(g,2,7,3); else if(id==="whip") gWhip(g,6,2); else if(id==="soda"){ box(g,5,1,14,22,"#6E9FB8","#34566A","#A3C8DA"); R(g,7,4,10,13,"#EAF6FA"); [["#F08A6A",8],["#7FB86B",11],["#F2D35E",14]].forEach(a=>R(g,a[1],7,2,8,a[0])); } else if(id==="d-flag") gFlags(g,0,7,24); else if(id==="d-sign") gSign(g,4,1); else if(id==="d-ball") gBalloons(g,12,8,16); else if(id.indexOf("d-apr")===0){ const p=APRONS[["","red","navy","gold"][+id.slice(5)]]; R(g,8,2,8,1,p[5]); R(g,7,3,1,5,p[5]); R(g,16,3,1,5,p[5]); box(g,7,7,10,6,p[4],p[5],p[6]); box(g,4,12,16,10,p[4],p[5],p[6]); box(g,8,15,8,4,p[6],p[5]); } else { gAwning(g,1,2,22,id==="st3"?"#4E8076":"#C4574A","#FFF6E6"); box(g,3,15,18,9,id==="st3"?"#F1E6D2":W1,WD); box(g,9,17,6,7,"#FFE9A3",WD); } return svgOf(24,24,paths(g)); }

/* ───── 만드는 자리: 가게마다 벽이 다르고, 쥐돌이가 카운터 뒤에서 내다본다 ───── */
function stageBg(stage){ const g=Gr(150,96), c=[0,["#F6E7CF","#EFDcBE".toUpperCase()],["#F6E3C2","#F0D9B2"],["#E6F0EA","#D6E5DC"]][stage];
  R(g,0,0,150,80,c[0]); if(stage===1) for(let y=11;y<80;y+=12) R(g,0,y,150,1,c[1]); else if(stage===2) for(let x=0;x<150;x+=12) R(g,x,0,6,80,c[1]); else for(let y=0;y<80;y+=9) for(let x=(y/9%2)*8-8;x<150;x+=16){ R(g,x,y+8,16,1,c[1]); R(g,x,y,1,9,c[1]); }
  return g; }
function counterBg(stage){ const g=Gr(150,96), m=stage===3; R(g,0,78,150,18,m?"#F1E6D2":W1); R(g,0,78,150,1,m?"#6B4A30":WD); R(g,0,79,150,1,m?"#FFFFFF":W4); R(g,0,80,150,5,m?"#FFFFFF":W3); R(g,0,85,150,1,m?"#CFC4B2":W2); R(g,0,86,150,1,m?"#6B4A30":WD); for(let x=6;x<150;x+=24){ R(g,x,89,20,7,m?"#D9CBB2":W2); R(g,x+1,90,19,6,m?"#E7DAC4":"#A86C38"); } R(g,56,83,38,2,m?"#D9D2C4":W2); return g; }
function stageSVG(stage){ return '<svg class="cf-stbg" viewBox="0 0 150 96" preserveAspectRatio="xMidYMax slice" shape-rendering="crispEdges" aria-hidden="true">'+part2("s"+stage,()=>stageBg(stage))+'<g transform="translate(108 46)"><g id="cafe-helper">'+live(0,0,"mouse",null,0)+'</g></g>'+part2("c"+stage,()=>counterBg(stage))+'</svg>'; }

/* ───── 컵: 위가 넓은 투명 컵. 높이 비율은 채점 기준과 같다 ───── */
const CT=15, CB=61, CX=22;
function chalf(y){ return 11+Math.round((CB-y)*4/(CB-CT)); }
const CUBES=[[-9,0],[-1,1],[6,-1],[-6,0],[2,-1],[-10,1],[-2,0],[5,1],[-7,-1],[1,0],[7,1],[-3,1]];
function cupGrid(stream){ const {layers,iceG,whipN,drizN,drizCol,lidOn,CUP}=barKit.cup.state(), {cap,liquidMl,liquidTop,iceTop}=barKit.cup, T=barKit.T, CUPLINE=barKit.CUPLINE, g=Gr(44,66), inner=CB-CT, c=cap(), Lq=liquidMl(), lh=Math.min(inner,Math.round(liquidTop()/c*inner)), ih=Math.min(inner,Math.round(iceTop()/c*inner));
  const span=(y,f)=>{ const h=chalf(y); for(let x=-h;x<h;x++) f(CX+x,x,h); };
  for(let y=CT;y<CB;y++) span(y,x=>P(g,x,y,"#F3F8F9"));
  /* 액체 */
  let y=CB; const tops=[]; layers.forEach(L=>{ const h=Lq?Math.max(1,Math.round(L.ml/Lq*lh)):0, y0=Math.max(CB-lh,y-h); for(let j=y0;j<y;j++) span(j,(x,d,w)=>P(g,x,j,d>=w-2?mix(L.col,"#3A2418",.2):d<=-w+1?mix(L.col,"#FFFFFF",.35):L.col)); if(y>y0) tops.push([y0,L]); y=y0; });
  tops.forEach((t,i)=>{ const n=tops[i+1]; if(n) for(let j=0;j<2;j++) span(t[0]+j,(x)=>{ if((x+j)%2===0) P(g,x,t[0]+j,mix(n[1].col,t[1].col,.35)); }); });
  if(lh>0){ const l=tops[tops.length-1]; if(l){ span(l[0],x=>P(g,x,l[0],mix(l[1].col,"#FFFFFF",l[1].k==="shot"?.28:.45))); if(l[1].k==="shot"||l[1].k==="mix") span(l[0]+1,x=>P(g,x,l[0]+1,"#C98A4A")); } }
  tops.forEach(t=>{ if(t[1].k==="soda") for(let i=0;i<10;i++){ const by=t[0]+2+(i*7)%Math.max(1,lh-3); if(by<CB-1) P(g,CX-9+(i*11)%19,by,"#FFFFFF"); } });
  /* 얼음: 아래 색이 비치는 조각 */
  if(ih>0){ let k=0; for(let base=CB-1;base>CB-ih;base-=7){ const row=[-10,-3,4]; row.forEach((bx,i)=>{ const q=CUBES[k++%CUBES.length], X=CX+bx+(Math.floor((CB-base)/7)%2?1:-1)+(q[1]>0?1:0), Y=base-6+(q[1]<0?1:0), w=6, h=6; if(Y<CB-ih-4) return;
        for(let j=0;j<h;j++) for(let ii=0;ii<w;ii++){ if((j===0||j===h-1)&&(ii===0||ii===w-1)) continue; const u=Q(g,X+ii,Y+j); if(!u) continue; const edge=j===0||ii===0||j===h-1||ii===w-1; P(g,X+ii,Y+j,edge?mix(u,j===0||ii===0?"#FFFFFF":"#7FAEC4",j===0||ii===0?.8:.6):mix(u,"#DDF1F8",.55)); }
        if(Q(g,X+1,Y+1)) { P(g,X+1,Y+1,"#FFFFFF"); P(g,X+2,Y+1,"#FFFFFF"); P(g,X+1,Y+2,"#FFFFFF"); } }); } }
  /* 눈금 */
  (CUPLINE[CUP]||[]).forEach((f,i)=>{ const yy=Math.round(CB-f*inner), h=chalf(yy), m=(x)=>{ const u=Q(g,x,yy)||"#FFFFFF"; return lum(u)>120?"#5E4E44":"#FFF3DC"; }; for(let x=h-6;x<h;x++) P(g,CX+x,yy,m(CX+x)); for(let d=0;d<=i;d++){ const X=CX+h-3-2*d, u=Q(g,X,yy-2)||"#FFFFFF"; P(g,X,yy-2,lum(u)>120?"#5E4E44":"#FFF3DC"); } });
  /* 컵 빛 · 외곽선 */
  for(let j=CT+3;j<CB-3;j++){ const h=chalf(j); if(j<CT+26||j>CT+30){ const X=CX-h+2,u=Q(g,X,j); P(g,X,j,mix(u,"#FFFFFF",.7)); } }
  for(let j=CT;j<CB;j++){ const h=chalf(j); P(g,CX-h-1,j,"#4A423A"); P(g,CX+h,j,"#4A423A"); }
  R(g,CX-11,CB,22,1,"#B9CDD6"); R(g,CX-11,CB+1,22,1,"#4A423A"); P(g,CX-12,CB,"#4A423A"); P(g,CX+11,CB,"#4A423A");
  /* 휘핑 · 드리즐 */
  const surf=Math.min(CB-lh,CB-ih);
  let wt=surf; if(whipN>0){ const n=Math.min(4,Math.ceil(whipN)); for(let i=0;i<n;i++){ const yy=surf-1-i*3.5, rx=[12.5,9.5,6.5,3.5][i]; part(g,{o:"#CDB999",b:"#FFFDF7",sh:"#F1E6D3",hi:"#FFFFFF"},t=>E(t,CX-.5,yy,Math.min(rx,chalf(Math.max(CT,Math.min(CB,yy)))-1.5),2.9,"#FFFDF7")); wt=yy-2; } if(n>2) R(g,CX-1,wt-2,2,2,"#FFFDF7"); }
  for(let dz=0;dz<drizN&&dz<4;dz++){ const yy=wt+2+dz*3; for(let x=-9+(whipN?Math.max(0,3-dz)*2:0);x<9-(whipN?Math.max(0,3-dz)*2:0);x++) P(g,CX+x,yy+[0,1,1,0][(x+36+dz*2)%4],drizCol||"#5A3420"); }
  /* 테두리는 휘핑 앞에 */
  const rh=chalf(CT)+1; if(whipN<=0||surf>CT+5){ R(g,CX-rh-1,CT-3,rh*2+2,1,"#4A423A"); R(g,CX-rh-1,CT-2,rh*2+2,1,"#FFFFFF"); R(g,CX-rh-1,CT-1,rh*2+2,1,"#C6D8DF"); P(g,CX-rh-2,CT-2,"#4A423A"); P(g,CX-rh-2,CT-1,"#4A423A"); P(g,CX+rh+1,CT-2,"#4A423A"); P(g,CX+rh+1,CT-1,"#4A423A"); R(g,CX-rh-1,CT,1,1,"#4A423A"); R(g,CX+rh,CT,1,1,"#4A423A"); }
  else{ [CX-rh-2,CX+rh-1].forEach(x=>{ R(g,x,CT-3,4,1,"#4A423A"); R(g,x,CT-2,4,2,"#FFFFFF"); }); }
  /* 뚜껑: 납작한 돔. 빨대 구멍은 가운데 */
  if(lidOn){ R(g,CX-rh-2,CT-4,rh*2+4,4,"#4A423A"); R(g,CX-rh-1,CT-3,rh*2+2,2,"#F4F8FA"); R(g,CX-rh-1,CT-1,rh*2+2,1,"#B9CDD6"); R(g,CX-rh+2,CT-7,rh*2-4,3,"#4A423A"); R(g,CX-rh+3,CT-6,rh*2-6,2,"#FFFFFF"); R(g,CX-2,CT-8,4,2,"#4A423A"); }
  /* 따르는 줄기 */
  if(stream&&stream.c&&stream.k!=="whip"&&stream.k!=="drizzle"&&stream.k!=="ice"){ const e=Math.max(CT,CB-lh), th=T[stream.k].fill?3:2; if(T[stream.k].count) [0,5].forEach(q=>R(g,CX-1,1+q,2,3,stream.c)); else{ R(g,CX-1,0,th,e,stream.c); R(g,CX-1,0,1,e,mix(stream.c,"#FFFFFF",.5)); R(g,CX+th-1,0,1,e,mix(stream.c,"#3A2418",.25)); if(lh>0){ P(g,CX-4,e-1,mix(stream.c,"#FFFFFF",.4)); P(g,CX+5,e-2,mix(stream.c,"#FFFFFF",.4)); } } }
  if(stream&&stream.k==="ice") [[CX-6,0],[CX+2,4]].forEach(q=>box(g,q[0],q[1],6,6,"#DDF1F8","#7FAEC4","#FFFFFF"));
  if(liquidTop()>c*1.04&&layers.length){ const col=layers[layers.length-1].col; [[-rh-3,CT-1,9],[rh+2,CT-1,14]].forEach(q=>R(g,CX+q[0],q[1],2,q[2],col)); }
  return g; }
function cupSVG(stream){ return '<svg class="bx-sp" viewBox="0 3 44 61" shape-rendering="crispEdges" aria-hidden="true">'+paths(cupGrid(stream))+'</svg>'; }
/* 손님이 들 컵 색: 가장 많은 액체 */
function drinkCol(){ const layers=barKit.cup.state().layers; if(!layers.length) return "#DDF1F8"; if(layers.length===1) return layers[0].col; const s=layers.slice().sort((a,b)=>b.ml-a.ml)[0], k=layers.filter(l=>l.k==="shot"||l.k==="cold")[0]; return k&&s!==k?mix(s.col,k.col,.5):s.col; }

window.cafeArt = {GUESTS:GUESTS, scene:sceneSVG, guest:guestSVG, drink:drinkSVG, stage:stageSVG, icon:upIcon, cup:cupSVG, drinkCol:drinkCol, apron:c=>{ APRONC = APRONS[c] ? c : "green"; }};
})();

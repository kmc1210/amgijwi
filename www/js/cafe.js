/* 쥐돌이 카페 (베타) — 바 연습의 "내 음료"로 여는 카페 놀이.
   손님이 주문하면 레시피를 떠올려 만들고, 받은 팁과 별로 노점을 골목 카페 · 광장 카페로 키운다.
   학습 방식 시트(study.js)와 바 연습의 내 음료 화면(bar.js)에서 들어온다.

   규칙 (12-26 사용자 확인)
   - 메뉴는 내가 만든 음료 카드(data.bar.cards)만. 예시 한 잔은 처음 설명할 때만 나온다.
   - 별은 메뉴마다 실제 날짜로 하루에 하나, 세 개까지. 첫 별은 보고 외워도 되고, 둘째부터는 그날 레시피를 안 봐야 오른다. 받은 별은 줄지 않는다.
   - 맞힌 메뉴는 1 · 2 · 4 · 7 · 14 · 30일 뒤에 다시 확인한다. 그날 기억해 내면 팁 +3.
   - 틀리거나 레시피를 보면 "다시 외우는 중"이 되고, 같은 영업에서 한 번 더(메뉴마다 한 번, 하루 둘까지) 주문이 온다.
   - 팁은 카페에서만 쓴다. 치즈와 바꾸지 않는다.

   저장: data.cafe = {v:1, tut, tip, seq, day, own:[물건 id], deco:[붙인 꾸미기 id], m:{음료 카드 id:{on, star, lv, due, got, seen, last, weak, sig}}}
   날짜는 1970-01-01 부터 센 날수(기기 시각). 가게 단계는 own 에서 정해진다. 파일 · iCloud 백업을 따라간다(settings.js 가 cleanCafeCfg 로 거른다).

   그림은 cafeart.js, 붓기 · 컵 · 채점은 bar.js 의 barKit. 화면의 id 는 cafe- 로, 클래스는 cf- 로 시작한다 */
(function(){
"use strict";
const Q = id => document.getElementById("cafe-" + id);
const own = (o, k)=>Object.prototype.hasOwnProperty.call(o, k);
const K = barKit, T = K.T, A = cafeArt;

const SHOPS = ["", "쥐돌이 노점", "쥐돌이 골목 카페", "쥐돌이 광장 카페"], GUESTN = [0, 3, 5, 7], SLOTS = [0, 3, 6, 999];
const NEXT = [0, 1, 2, 4, 7, 14, 30];           // 이어서 맞힌 횟수 → 며칠 뒤에 다시 확인하나
const MAX_TIP = 999999, MAX_AGAIN = 2;
/* 가게 물건은 전부 효과가 있다. ks 가 있으면 그 도구를 쓰는 메뉴에만 */
const UPS = [
  {id:"syrup", n:"시럽 선반", d:"시럽 · 소스 · 청이 든 메뉴에 팁 +2", c:15, s:0, bonus:2, ks:["syrup", "sauce", "jam"]},
  {id:"plant", n:"화분", d:"모든 메뉴에 팁 +1", c:25, s:0, bonus:1},
  {id:"st2", n:"골목 카페로 이사", d:"하루 손님 5명 · 메뉴판 6칸", c:40, s:5, stage:2},
  {id:"soda", n:"음료 냉장고", d:"우유 · 탄산수가 든 메뉴에 팁 +2", c:40, s:0, need:2, bonus:2, ks:["milk", "steam", "soda"]},
  {id:"whip", n:"휘핑기", d:"휘핑 올린 메뉴에 팁 +4", c:40, s:0, need:2, bonus:4, ks:["whip"]},
  {id:"lamp", n:"조명", d:"모든 메뉴에 팁 +1", c:50, s:0, need:2, bonus:1},
  {id:"st3", n:"광장 카페로 이사", d:"하루 손님 7명 · 메뉴판 제한 없음 · 까룩이가 도우러 와요", c:150, s:12, stage:3, need:2}
];
/* 꾸미기는 효과가 없다. 붙였다 뗄 수 있고, 앞치마는 하나만 입는다 */
const DECO = [
  {id:"d-flag", n:"깃발 줄", c:30}, {id:"d-sign", n:"입간판", c:40}, {id:"d-ball", n:"풍선", c:40},
  {id:"d-apr1", n:"빨간 앞치마", c:60, apron:"red"}, {id:"d-apr2", n:"남색 앞치마", c:60, apron:"navy"}, {id:"d-apr3", n:"치즈색 앞치마", c:80, apron:"gold"}
];
/* 예시는 놀이를 설명할 때만. 저장하지 않는다 */
const EX = {id:"ex", name:"예시 아메리카노", temp:"ICE", cup:"16oz", steps:[{k:"ice", f:1, lab:"가득"}, {k:"water", f:.86, lab:"3번 선"}, {k:"shot", i:"shot.esp", t:2, u:"샷"}]};
const SAY = ["{} 한 잔 주세요.", "오늘은 {} 마실래요.", "{} 한 잔이요!"];
const SHORT = {shot:"샷", cold:"콜드", steam:"스팀", syrup:"시럽"};

/* ───── 저장 ───── */
let testDay = null;                             // 회귀 테스트가 날을 넘겨 볼 때만
function today(){ if(testDay != null) return testDay; const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5); }
const int = (v, lo, hi)=>{ v = Math.floor(Number(v)); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo; };
/* 백업에서 온 값 — v:1 이 아니면 undefined */
function cleanCafe(b){
  if(!b || typeof b !== "object" || b.v !== 1) return undefined;
  const pick = (l, ids)=>ids.filter(id=>Array.isArray(l) && l.indexOf(id) >= 0);
  const o = {v:1, tut:!!b.tut, tip:int(b.tip, 0, MAX_TIP), seq:int(b.seq, 0, 1e9), day:int(b.day, 0, 1e6), m:{}};
  o.own = pick(b.own, UPS.concat(DECO).map(u=>u.id));
  if(o.own.indexOf("st2") < 0) o.own = o.own.filter(id=>!UPS.some(u=>u.id === id && u.need));   // 골목 카페 없이 그다음 물건만 있을 수 없다
  o.deco = pick(b.deco, DECO.map(d=>d.id)).filter(id=>o.own.indexOf(id) >= 0);
  let apron = false;
  o.deco = o.deco.filter(id=>{ if(!decoOf(id).apron) return true; const keep = !apron; apron = true; return keep; });
  const m = b.m && typeof b.m === "object" ? b.m : {};
  Object.keys(m).slice(0, 400).forEach(id=>{
    const p = m[id];
    if(!p || typeof p !== "object" || id.length > 40 || id === "__proto__") return;
    o.m[id] = {on:!!p.on, star:int(p.star, 0, 3), lv:int(p.lv, 0, 6), due:int(p.due, 0, 1e6), got:int(p.got, 0, 1e6), seen:int(p.seen, 0, 1e6), last:int(p.last, 0, 1e9), weak:!!p.weak, sig:int(p.sig, 0, 4294967295)};
  });
  return o;
}
function decoOf(id){ return DECO.filter(d=>d.id === id)[0] || {}; }
let C = cleanCafe({v:1});
function save(){ data.cafe = C; persist(); }
/* 정답이 바뀌었는지 보는 지문 */
function sigOf(c){ const s = JSON.stringify([c.cup, c.steps]); let h = 0; for(let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
/* 음료 카드와 맞춘다: 지운 카드의 기록은 버리고, 새 카드는 자리가 있으면 메뉴판에 올린다.
   정답을 고친 카드는 별을 두되 다시 외우게 한다. 기기 시계를 앞으로 돌렸다가 되돌린 날짜도 바로잡는다 */
function sync(){
  const t = today(), l = K.cards(), m = {};
  let on = l.filter(c=>own(C.m, c.id) && C.m[c.id].on).length;
  l.forEach(c=>{
    const sig = sigOf(c);
    let p = own(C.m, c.id) ? C.m[c.id] : null;
    if(!p){ p = {on:on < SLOTS[stage()], star:0, lv:0, due:0, got:0, seen:0, last:0, weak:false, sig:sig}; if(p.on) on++; }
    if(p.sig !== sig){ p.sig = sig; if(p.star){ p.weak = true; p.lv = Math.min(p.lv, 1); p.due = t; } }
    if(p.got > t) p.got = 0;
    if(p.seen > t) p.seen = 0;
    if(p.due > t + 30) p.due = t + 30;
    m[c.id] = p;
  });
  C.m = m;
  let n = 0; l.forEach(c=>{ const p = m[c.id]; if(p.on && ++n > SLOTS[stage()]) p.on = false; });
}
function has(id){ return C.own.indexOf(id) >= 0; }
function stage(){ return has("st3") ? 3 : has("st2") ? 2 : 1; }
function P(c){ return own(C.m, c.id) ? C.m[c.id] : {star:0}; }
function menus(){ return K.cards().filter(c=>P(c).on); }
function stars(){ return K.cards().reduce((a, c)=>a + P(c).star, 0); }
const isDue = p=>p.star > 0 && p.due <= today();
const uses = (c, ks)=>c.steps.some(a=>ks.indexOf(a.k) >= 0);

/* ───── 화면 조각 ───── */
/* 받침이 있으면 a, 없으면 b (을/를 · 이/가) */
function jong(w, a, b){ const c = w.charCodeAt(w.length - 1) - 44032; return w + (c >= 0 && c < 11172 && c % 28 ? a : b); }
const starTxt = n=>'<span class="cf-stars" role="img" aria-label="별 ' + n + '개">' + "★".repeat(n) + "☆".repeat(3 - n) + '</span>';
const stepsHTML = c=>'<ol class="cf-steps">' + c.steps.map(a=>'<li>' + esc(K.stepText(a)) + '</li>').join("") + '</ol>';
/* 레시피를 보면 오늘 별을 잃는 메뉴 — 접어 둔다 */
function locked(p){ return p.star > 0 && p.got !== today() && p.seen !== today(); }
function status(p){
  const t = today();
  if(p.weak) return "다시 외우는 중";
  if(!p.star) return "새 메뉴";
  if(p.got === t) return p.star < 3 ? "오늘 별을 받았어요" : "오늘 확인했어요";
  if(p.seen === t) return "오늘 레시피를 봤어요";
  return p.due <= t ? "다시 만들 때가 됐어요" : (p.due - t) + "일 뒤에 다시 확인해요";
}
function cardHTML(c, btn, fold){
  const p = P(c);
  return '<div class="cf-item"><div class="cf-mini">' + K.cardCup(c) + '</div><div><p>' + esc(c.name) + ' ' + starTxt(p.star) + '</p><small>' + [c.temp, c.cup, status(p)].filter(Boolean).map(esc).join(" · ") + '</small>' +
    (fold && locked(p) ? '<button class="cf-sm" data-see="' + esc(c.id) + '">레시피 보기</button>' : stepsHTML(c)) + (btn || "") + '</div></div>';
}
function byId(id){ return K.cards().filter(c=>c.id === id)[0] || null; }
function bindSee(again){
  each("[data-see]", b=>{ b.onclick = ()=>{
    const c = byId(b.dataset.see), p = P(c);
    sheet('<p class="cf-t">' + esc(c.name) + '</p><p class="cf-s">레시피를 보면 이 메뉴는 오늘 ' + (p.star < 3 ? "별이 안 올라요" : "외운 것으로 치지 않아요") + '. 팁은 그대로 받아요.</p><div class="cf-row"><button id="cafe-no">안 볼래요</button><button class="cf-go">볼래요</button></div>',
      ()=>{ const y = Q("view").scrollTop; p.seen = today(); save(); again(); Q("view").scrollTop = y; });
    Q("no").onclick = closeSheet;
  }; });
}
function each(sel, fn){ Q("view").querySelectorAll(sel).forEach(fn); }
function on(id, fn){ const b = Q(id); if(b) b.onclick = fn; }
function top(){
  Q("name").textContent = SHOPS[stage()];
  Q("purse").innerHTML = '<span role="img" aria-label="팁 ' + C.tip + '"><i class="cf-coin"></i>' + C.tip + '</span><span role="img" aria-label="별 ' + stars() + '개"><i class="cf-star"></i>' + stars() + '</span>';
}
function scene(mood, guests, walk){
  const ap = DECO.filter(d=>d.apron && C.deco.indexOf(d.id) >= 0)[0];
  A.apron(ap ? ap.apron : "green");
  Q("scene").hidden = false;
  Q("scene").innerHTML = A.scene(stage(), C.own.filter(id=>id.indexOf("d-") !== 0).concat(C.deco), mood, guests, walk).replace("<svg", '<svg preserveAspectRatio="xMidYMax slice"');      // 높이가 모자라면 하늘 쪽을 자른다
}
function view(html){ Q("view").innerHTML = html; Q("view").scrollTop = 0; }
function closeSheet(){ Q("sheet").hidden = true; }
function sheet(html, fn){
  const el = Q("sheetIn");
  el.innerHTML = html; Q("sheet").hidden = false; el.scrollTop = 0;
  const b = el.querySelector(".cf-go");
  if(b){ b.onclick = ()=>{ closeSheet(); if(fn) fn(); }; b.focus({preventScroll:true}); }
}

/* ───── 아침 ───── */
let day = null, cur = null, recs = [], busy = false, pour = null, timer = null, stirT = null, arrT = null, armed = {}, tab = 0;
const guestCount = ()=>Math.min(GUESTN[stage()], menus().length * 2);       // 메뉴 하나에 손님 둘까지
const guestPool = ()=>A.GUESTS.filter(g=>stage() < 3 || g.id !== "crow");    // 광장 카페에서는 까룩이가 일을 돕는다
function waiting(){ const l = A.GUESTS.filter(g=>g.id !== "crow"), n = l.length; return [l[(C.day * 2) % n].id, l[(C.day * 2 + 1) % n].id]; }
function home(){
  day = null; cur = null; sync(); top(); scene(null, waiting());
  if(!C.tut){
    view('<p class="cf-t">내 레시피로 여는 카페</p><p class="cf-s">손님이 주문하면 레시피를 떠올려 만들어요. 먼저 예시 음료로 한 잔만 만들어 봐요. 예시는 여기서만 나와요.</p><div class="cf-row cf-low"><button id="cafe-skip">건너뛰기</button><button class="cf-go" id="cafe-tut">한 잔 만들어 보기</button></div>');
    on("skip", ()=>{ C.tut = true; save(); home(); }); on("tut", tutorial);
    return;
  }
  const l = menus(), n = guestCount();
  if(!l.length){
    view('<p class="cf-t">메뉴판이 비어 있어요</p><p class="cf-s">카페에는 내가 만든 음료만 올라가요. ' + (K.cards().length ? "메뉴판에서 음료를 올리면 문을 열 수 있어요." : "외우고 싶은 레시피를 바에서 한 잔 만들어 저장하면 문을 열 수 있어요.") + '</p><div class="cf-row cf-low">' +
      (K.cards().length ? '<button class="cf-go" id="cafe-toMenu">메뉴판</button>' : '<button class="cf-go" id="cafe-mk">내 음료 만들기</button>') + '</div>');
    on("toMenu", menuBoard); on("mk", K.openMake);
    return;
  }
  const next = UPS.filter(u=>can(u) === true).length, re = l.filter(c=>P(c).weak || isDue(P(c))).length;
  view('<p class="cf-t">오늘 손님은 ' + n + '명</p><p class="cf-s">' + (re ? "다시 확인할 메뉴 " + re + "개를 손님이 먼저 주문해요. " : "") + (l.some(c=>P(c).star) ? "둘째 별부터는 그날 레시피를 안 보고 만들어야 올라요." : "새 메뉴는 보고 외워도 첫 별을 받아요. 문을 열면 안 보여요.") + '</p>' +
    (n < GUESTN[stage()] ? '<p class="cf-s">메뉴가 ' + l.length + '개라 손님이 적어요. 메뉴를 더 올리면 ' + GUESTN[stage()] + '명까지 와요.</p>' : "") + l.map(c=>cardHTML(c, "", true)).join("") +
    '<div class="cf-row cf-low"><button id="cafe-toMenu">메뉴판</button><button id="cafe-toShop">키우기' + (next ? " (" + next + ")" : "") + '</button><button class="cf-go" id="cafe-open">문 열기</button></div>');
  bindSee(home); on("toMenu", menuBoard); on("toShop", shop); on("open", startDay);
}

/* 메뉴판: 내 음료를 올리고 내린다. 별은 음료마다 남는다 */
function menuBoard(){
  top(); scene(null, []);
  const n = menus().length, s = SLOTS[stage()], full = n >= s;
  view('<p class="cf-t">메뉴판 ' + n + (s < 999 ? "/" + s + "칸" : "개") + '</p><p class="cf-s">손님은 메뉴판에 올린 음료만 주문해요.' + (full ? " 칸이 다 차서, 하나를 내리거나 가게를 키우면 더 올릴 수 있어요." : "") + '</p>' +
    K.cards().map(c=>cardHTML(c, '<button class="cf-sm" data-on="' + esc(c.id) + '"' + (!P(c).on && full ? " disabled" : "") + '>' + (P(c).on ? "내리기" : "올리기") + '</button>', true)).join("") +
    '<div class="cf-row cf-low"><button id="cafe-mk">내 음료 만들기</button><button class="cf-go" id="cafe-back">돌아가기</button></div>');
  each("[data-on]", b=>{ b.onclick = ()=>{ const p = P(byId(b.dataset.on)), y = Q("view").scrollTop; p.on = !p.on; haptic("selection"); save(); menuBoard(); Q("view").scrollTop = y; }; });
  bindSee(menuBoard); on("back", home); on("mk", K.openMake);
}

/* ───── 키우기 · 꾸미기 ───── */
function can(u){
  if(has(u.id)) return "done";
  if(u.need && stage() < u.need) return "골목 카페부터";
  if(stars() < u.s) return "별 " + (u.s - stars()) + "개 더";
  if(C.tip < u.c) return "팁 " + (u.c - C.tip) + " 더";
  return true;
}
function shop(){
  top(); scene(null, []);
  const tabs = '<div class="cf-seg"><button data-tab="0"' + (tab ? "" : ' class="on"') + '>가게</button><button data-tab="1"' + (tab ? ' class="on"' : "") + '>꾸미기</button></div>';
  const row = (u, small, i, label, off, done)=>'<div class="cf-item cf-up' + (done ? " done" : "") + '"><div>' + A.icon(u.id) + '</div><div><p>' + u.n + '</p>' + (small ? '<small>' + small + '</small>' : "") + '</div><button data-i="' + i + '"' + (off ? " disabled" : "") + '>' + label + '</button></div>';
  const list = tab ? '<p class="cf-s">효과는 없고 보기에 좋아요. 언제든 떼었다 다시 붙일 수 있어요.</p>' + DECO.map((d, i)=>{
      const mine = has(d.id), put = C.deco.indexOf(d.id) >= 0, no = !mine && C.tip < d.c;
      return row(d, mine ? "" : "팁 " + d.c, i, put ? (d.apron ? "벗기" : "떼기") : mine ? (d.apron ? "입기" : "달기") : no ? "팁 " + (d.c - C.tip) + " 더" : "들이기", no, put);
    }).join("") : UPS.map((u, i)=>{
      const c = can(u), n = u.ks ? K.cards().filter(m=>uses(m, u.ks)).length : 0;
      return row(u, u.d + (u.ks ? "<br>내 음료 중 " + (n ? n + "개" : "아직 없음") : "") + (c === "done" ? "" : "<br>팁 " + u.c + (u.s ? " · 별 " + u.s : "")), i, c === "done" ? "있어요" : c === true ? "들이기" : c, c !== true, c === "done");
    }).join("");
  view(tabs + list + '<div class="cf-row cf-low"><button id="cafe-back">돌아가기</button></div>');
  on("back", home);
  each("[data-tab]", b=>{ b.onclick = ()=>{ tab = +b.dataset.tab; haptic("selection"); shop(); }; });
  each("[data-i]", b=>{ b.onclick = ()=>tab ? deco(DECO[+b.dataset.i]) : buy(UPS[+b.dataset.i]); });
}
function buy(u){
  if(can(u) !== true) return;
  C.tip -= u.c; C.own.push(u.id); save(); haptic("success"); sfx("done"); shop(); scene("happy", []);
  sheet('<div class="cf-who">' + A.guest("mouse", "happy") + '<div><p class="cf-t">' + (u.stage ? SHOPS[u.stage] + "가 됐츄!" : jong(u.n, "을", "를") + " 들였츄!") + '</p><p class="cf-s">' + u.d + '</p></div></div><button class="cf-go">좋아요</button>', shop);
}
function deco(d){
  const y = Q("view").scrollTop, put = C.deco.indexOf(d.id) >= 0;
  if(!has(d.id)){ if(C.tip < d.c) return; C.tip -= d.c; C.own.push(d.id); haptic("success"); } else haptic("selection");
  C.deco = C.deco.filter(x=>x !== d.id && !(d.apron && decoOf(x).apron));
  if(!put) C.deco.push(d.id);
  save(); shop(); scene("happy", []); Q("view").scrollTop = y;
}

/* ───── 하루 ───── */
/* 주문 순서: 다시 외울 메뉴 → 확인할 날이 된 메뉴(오래된 것부터) → 새 메뉴 → 가장 오래 안 나온 메뉴. 같은 메뉴가 바로 이어지지 않게 */
function orders(n){
  const rank = p=>p.weak ? 0 : isDue(p) ? 1 : !p.star ? 2 : 3, q = [];
  const l = menus().map(c=>{ const p = P(c), r = rank(p); return {c:c, r:r, k:r === 1 ? p.due : p.last, z:Math.random()}; }).sort((a, b)=>a.r - b.r || a.k - b.k || a.z - b.z).map(x=>x.c);
  while(l.length && q.length < n){
    const pick = l.slice(0, n - q.length), first = c=>!q.length && P(c).weak, b = shuffled(pick.filter(first)).concat(shuffled(pick.filter(c=>!first(c))));   // 다시 외울 메뉴는 맨 앞에
    if(b[0] === q[q.length - 1]){ if(b.length > 1) b.push(b.shift()); else if(q[0] !== b[0]){ q.unshift(b[0]); continue; } }
    b.forEach(c=>q.push(c));
  }
  return q;
}
function shuffled(l){ const a = l.slice(); for(let i = a.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function startDay(){
  const n = guestCount(), g = shuffled(guestPool());
  if(!n) return home();
  day = {i:0, tip:0, out:[], again:[], q:orders(n).map((c, i)=>({g:g[i % g.length], c:c, say:P(c).star && today() - P(c).due >= 3 ? "오랜만에 {} 마시고 싶어요." : SAY[i % 3]}))};
  nextGuest();
}
function nextGuest(){
  if(day.i >= day.q.length) return closeDay();
  const x = day.q[day.i];
  cur = {g:x.g, c:x.c, peek:false, say:x.say.replace("{}", ()=>x.c.name)}; clearCup(); arrive();
}
function tutorial(){ cur = {tut:true, g:A.GUESTS.filter(g=>g.id === "crow")[0], c:EX, peek:false, say:"아메리카노 한 잔 주세요."}; clearCup(); arrive(); }
function clearCup(){ K.cup.reset(cur ? cur.c.cup : "16oz"); recs = []; armed = {}; }
function who(){ return esc(cur.g.n) + (cur.tut ? " · 연습" : " · " + (day.i + 1) + "/" + day.q.length); }
/* 손님이 걸어 들어와 주문한다. 누르면 바로 넘어간다 */
function arrive(){
  clearTimeout(arrT); top(); scene(null, [], cur.g.id);
  view('<div class="cf-bub cf-say"><span class="cf-s">' + who() + '</span><br>' + esc(cur.say) + '</div><div class="cf-row cf-low"><button class="cf-go" id="cafe-start">만들기</button></div>');
  const c = cur, go2 = ()=>{ clearTimeout(arrT); if(cur === c && Q("start")) make(); };
  on("start", go2); arrT = setTimeout(go2, 2600);
}

/* ───── 만들기 (붓기 · 컵은 barKit) ───── */
function make(){
  Q("scene").hidden = true; top();
  view('<div class="cf-mk"><div class="cf-mkl"><div class="cf-order">' + A.guest(cur.g.id) + '<div class="cf-bub"><span class="cf-s">' + who() + '</span><br>' + esc(cur.say) + '</div></div>' + (cur.tut ? '<div class="cf-bub">' + stepsHTML(EX) + '</div>' : "") +
    '<div class="cf-stage" id="cafe-stage">' + A.stage(stage()) + '<div class="cf-log" id="cafe-log"></div><div class="cf-cup" id="cafe-cup"></div><div class="cf-meter" id="cafe-meter"></div></div></div>' +
    '<div class="cf-mkr"><div class="cf-tools">' + K.ORDER.map(k=>'<button class="cf-tool" data-k="' + k + '">' + K.draw(K.ICON[k], K.IP) + esc(SHORT[k] || K.nm(k)) + '</button>').join("") + '</div>' +
    (cur.tut ? '<p class="cf-s">꾹 누르는 동안 들어가요. 컵 오른쪽 점은 1~3번 선이에요.</p>' : "") + '</div></div>' +
    '<div class="cf-foot">' + (cur.tut ? '<button id="cafe-stop">그만두기</button>' : '<button id="cafe-peek">레시피</button>') + '<button id="cafe-undo">되돌리기</button><button id="cafe-again">새 컵</button><button class="cf-go" id="cafe-serve">드리기</button></div>');
  each(".cf-tool", b=>{
    const k = b.dataset.k;
    b.onpointerdown = e=>{ e.preventDefault(); try{ b.setPointerCapture(e.pointerId); }catch(x){} down(b, k); };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = ()=>up(b);          // 다른 손가락이 떨어져도 붓던 것은 이어진다
    b.oncontextmenu = e=>e.preventDefault();
    b.onkeydown = e=>{ if((e.key === " " || e.key === "Enter") && !e.repeat){ e.preventDefault(); down(b, k); } };
    b.onkeyup = b.onblur = ()=>up(b);
  });
  on("peek", ()=>{
    if(busy || pour) return;
    cur.peek = true; const p = P(cur.c); if(p.star) p.seen = today(); save();
    sheet('<p class="cf-t">' + esc(cur.c.name) + '</p>' + stepsHTML(cur.c) + '<p class="cf-s">이 잔은 팁이 절반이고 별은 못 받아요.</p><button class="cf-go">외웠어요</button>');
  });
  on("stop", ()=>{ stopAll(); home(); });
  on("undo", ()=>{ if(busy || pour || !recs.length) return; recs.pop(); K.cup.replay(recs); Q("meter").innerHTML = ""; cup(); });
  on("again", ()=>{ if(busy || pour) return; clearCup(); Q("meter").innerHTML = ""; cup(); });
  on("serve", serve);
  cup();
}
function shortRec(r){ return r.k === "stir" || r.k === "lid" || r.k === "hand" ? K.nm(r.k) : r.k === "shot" ? "샷 " + r.t : K.ingName(r).replace(/ (시럽|소스|파우더|드리즐)$/, ""); }
function cup(stream){
  const hp = Q("helper"); if(hp) hp.setAttribute("class", stream ? "busy" : "");
  Q("cup").innerHTML = A.cup(stream);
  Q("serve").disabled = Q("undo").disabled = !recs.length || busy;
  Q("log").innerHTML = recs.slice(-8).map(r=>"<div>" + esc(shortRec(r)) + "</div>").join("");
}
function over(html){ closeOver(); const o = document.createElement("div"); o.className = "cf-over"; o.id = "cafe-over"; o.innerHTML = html; Q("stage").appendChild(o); return o; }
function closeOver(){ const o = Q("over"); if(o) o.remove(); }
/* 재료가 여럿인 도구는 무엇을 넣을지 먼저 고른다(바 연습과 같다) */
function choose(k){
  const o = over('<span>' + esc(k === "shot" ? "원두" : SHORT[k] || K.nm(k)) + ', 무엇을 넣을까요?</span><div class="cf-ings">' + K.pickList(k).map(x=>'<button data-id="' + esc(x.id) + '"><i style="background:' + x.c + '"></i>' + esc(x.n) + '</button>').join("") + '</div>');
  o.querySelectorAll("button").forEach(b=>{ b.onclick = ()=>{ armed[k] = b.dataset.id; closeOver(); if(k === "shot") shot(armed[k]); else tell(k); }; });
}
function changeBtn(k){ const b = document.createElement("button"); b.className = "cf-sm"; b.textContent = "바꾸기"; b.onclick = ()=>{ if(!busy && !pour) choose(k); }; Q("meter").appendChild(document.createElement("br")); Q("meter").appendChild(b); }
function tell(k){ Q("meter").innerHTML = esc(K.ingName({k:k, i:armed[k]})); changeBtn(k); }
function room(k, i){
  const l = recs[recs.length - 1], cont = !!l && l.k === k && !K.NOAMT[k] && k !== "shot" && K.sameIng(l, {k:k, i:i});
  if(cont || recs.length < K.MAX_STEPS) return true;
  toast("단계는 " + K.MAX_STEPS + "개까지예요"); return false;
}
/* 양으로 적은 단계(g · 스쿱 · ml)가 있는 도구인가 — 그러면 붓는 동안 숫자를 보여 준다. 선 · 부로 적은 도구는 컵을 보고 맞춘다 */
function byAmt(k){ return !T[k].fill || cur.c.steps.some(a=>a.k === k && a.t); }
/* 얼음은 컵 위로 쌓이지 않는다. 양으로 적은 얼음은 컵보다 많을 수도 있어 막지 않는다 */
function iceFull(k){ return k === "ice" && !byAmt(k) && K.cup.iceTop() >= K.cup.cap(); }
/* 같은 재료를 이어서 두 번 넣는 레시피면, 손을 뗐다 다시 누를 때 다음 단계로 적는다 */
function sameRun(l, x){ let n = 0, best = 0; l.forEach(a=>{ n = a.k === x.k && K.sameIng(a, x) ? n + 1 : 0; best = Math.max(best, n); }); return best; }
function tailRun(x){ let n = 0; for(let j = recs.length - 1; j >= 0 && recs[j].k === x.k && K.sameIng(recs[j], x); j--) n++; return n; }
function down(b, k){
  if(busy || pour) return;
  const d = T[k], l = K.NOAMT[k] ? [] : K.pickList(k);
  if(K.NOAMT[k]){
    if(!room(k)) return;
    closeOver(); haptic("selection");
    const put = ()=>{ recs.push({k:k}); K.cup.replay(recs); if(Q("cup")) cup(); };
    if(k !== "stir"){ put(); return; }
    busy = true; b.classList.add("press"); cup();
    stirT = setTimeout(()=>{ stirT = null; busy = false; b.classList.remove("press"); put(); }, 600);
    return;
  }
  if(l.length > 1 && (k === "shot" || !armed[k])){ choose(k); return; }
  const i = l.length > 1 ? armed[k] : l[0].id;
  if(!room(k, i) || iceFull(k)) return;
  closeOver(); haptic("selection");
  if(k === "shot"){ shot(i); return; }
  const last = recs[recs.length - 1], x = {k:k, i:i}, cont = !!last && last.k === k && K.sameIng(last, x) && tailRun(x) >= sameRun(cur.c.steps, x), rec = cont ? last : {k:k, i:i, base:0, frac:null};
  if(!cont) recs.push(rec);
  pour = {b:b, k:k}; b.classList.add("press");
  const step = ()=>{
    if(iceFull(k)) return;
    rec.base += K.cup.pour({k:k, i:i});
    if(d.fill) rec.frac = Math.min(k === "ice" ? 1 : 9, K.cup.frac(k));
    Q("meter").innerHTML = esc(K.ingName(rec)) + (!byAmt(k) ? "" : "<b>" + Math.round(rec.base) + "</b>" + esc(d.base));
    cup({k:k, c:K.ingCol(rec)});
  };
  step(); timer = setInterval(step, d.count ? d.tick : 60);
}
function up(b){
  if(!pour || (b && pour.b !== b)) return;
  clearInterval(timer); timer = null;
  const p = pour; pour = null; p.b.classList.remove("press");
  if(!Q("cup")) return;
  cup(); if(K.pickList(p.k).length > 1) changeBtn(p.k);
}
/* 에스프레소: 샷 수 → 25~30초에 멈추기. 바 연습처럼 시간은 4배 빠르다 */
function shot(i){
  if(!room("shot", i)) return;
  busy = true; cup();
  const o = over('몇 샷 뽑을까요?<div class="cf-row">' + [1, 2, 3, 4].map(n=>'<button data-n="' + n + '">' + n + '샷</button>').join("") + '</div>');
  o.querySelectorAll("button").forEach(b=>{ b.onclick = ()=>{
    const n = +b.dataset.n, t0 = Date.now();
    let sec = 0;
    o.innerHTML = '<span id="cafe-sec">0초</span><div class="cf-ebar"><b></b><i></i></div><button class="cf-go">멈추기</button><span class="cf-s">초록 칸(25~30초)에서 멈춰요</span>';
    const end = ()=>{
      clearInterval(timer); timer = null; if(!busy) return;
      busy = false; o.remove(); const s = Math.floor(sec);
      recs.push({k:"shot", i:i, t:n, u:"샷", sec:s}); K.cup.replay(recs);
      Q("meter").innerHTML = "추출<b>" + s + "</b>초"; cup();
    };
    o.querySelector("button").onclick = end;
    timer = setInterval(()=>{ sec = Math.max(0, Math.min(40, (Date.now() - t0) / 1000 * 4)); Q("sec").textContent = Math.floor(sec) + "초"; o.querySelector("i").style.width = sec / 40 * 100 + "%"; if(sec >= 40) end(); }, 50);
  }; });
}

/* ───── 드리기: 채점 → 팁 · 별 · 다음에 확인할 날 ───── */
function why(r){
  const a = r.a, x = r.x;
  if(!x) return "안 넣었어요";
  if(r.ing) return jong(K.ingName(x), "을", "를") + " 넣었어요";
  if(r.amt) return a.k === "shot" ? (x.t !== a.t ? x.t + "샷을 넣었어요" : "추출 " + x.sec + "초") : K.recVal(a, x) > (a.f != null ? a.f : a.t * T[a.k].u[a.u]) ? "많았어요" : "적었어요";
  return r.ord ? "순서가 달라요" : "";
}
/* 0 완벽 · 1 아쉬움만 · 2 틀린 것 한둘 · 3 그보다 많이. 빠진 단계는 한 번으로 센다 */
function level(g){
  const v = [];
  g.rows.forEach(r=>{ if(r.x) v.push(r.ing, r.amt, r.ord); else v.push(2); });
  const x2 = v.filter(x=>x === 2).length + g.extra.length;
  return x2 ? (x2 > 2 ? 3 : 2) : v.some(x=>x === 1) ? 1 : 0;
}
/* 한 잔의 결과를 적는다. 돌려주는 것: {tip, star, note} */
function settle(c, lv, peek){
  const p = P(c), t = today(), good = lv < 2 && !peek, seen = p.star > 0 && p.seen === t;
  let tip = [10, 7, 3, 0][lv], star = false, note = "";
  if(tip) UPS.forEach(u=>{ if(u.bonus && has(u.id) && (!u.ks || uses(c, u.ks))) tip += u.bonus; });
  if(peek) tip = Math.floor(tip / 2);
  if(good){
    p.weak = false;
    if(!seen && p.got !== t && (p.star < 3 || p.due <= t)){           // 하루에 한 번만 오른다
      if(p.star && p.due <= t){ tip += 3; note = "기억하고 있어서 팁 +3. "; }
      if(p.star < 3){ p.star++; star = true; }
      p.lv = Math.min(6, p.lv + 1); p.due = t + NEXT[p.lv]; p.got = t;
      note += (NEXT[p.lv] === 1 ? "내일" : NEXT[p.lv] + "일 뒤에") + " 다시 확인해요.";
    }else if(seen){ if(p.due <= t) p.due = t + 1; note = "오늘 레시피를 본 메뉴라 " + (p.star < 3 ? "별은 내일부터 다시 올라요." : "내일 한 번 더 확인해요."); }
    else if(p.got === t && p.star < 3) note = "이 메뉴의 오늘 별은 받았어요. 다음 별은 내일부터예요.";
  }else{
    p.weak = true; p.lv = Math.min(p.lv, 1); p.due = t; if(p.star) p.seen = t;
    const later = ()=>day.q.slice(day.i + 1).some(x=>x.c === c);
    if(day.i + 1 < day.q.length && !later() && day.again.indexOf(c) < 0 && day.again.length < MAX_AGAIN){
      const prev = day.q[day.q.length - 1].g;
      day.again.push(c); day.q.push({g:shuffled(guestPool().filter(g=>g !== prev))[0], c:c, say:"저도 {} 한 잔 주세요!"});
    }
    note = (peek ? "레시피를 봐서 팁이 절반이에요. " : "") + (later() ? "이따 다른 손님이 한 번 더 주문해요." : "다음 영업에서 가장 먼저 주문해요.");
  }
  p.last = ++C.seq; C.tip = Math.min(MAX_TIP, C.tip + tip);
  day.tip += tip; day.out.push({c:c, bad:!good, star:star}); save();
  return {tip:tip, star:star, note:note};
}
const MARK = ["○", "△", "×"], MARKN = ["맞음", "아쉬움", "틀림"];
function serve(){
  if(busy || !recs.length || !cur || cur.done) return;
  up(); cur.done = true;
  const c = cur.c, g = K.grade(c.steps, recs), lv = level(g), off = g.rows.filter(r=>r.ing || r.amt || r.ord)[0];
  const r = cur.tut ? null : settle(c, lv, cur.peek);
  top(); sfx(lv < 2 ? "ok" : "again"); haptic(r && r.star ? "success" : "soft");
  let line = ["바로 이 맛이에요! 또 올게요.", "맛있어요. 조금만 더 맞으면 완벽하겠어요.", "음, 제가 알던 맛이랑 조금 달라요.", "제가 시킨 음료가 맞나요? 다음엔 꼭 부탁드려요."][lv];
  if(lv === 1 && off.a.k !== "shot") line = "맛있어요. " + jong(K.ingName(off.a), "이", "가") + " 조금 " + (why(off) === "많았어요" ? "많네요." : "적네요.");
  const more = !cur.tut && day.i + 1 < day.q.length, td = v=>'<td class="g' + v + '" aria-label="' + MARKN[v] + '">' + MARK[v] + '</td>';
  sheet('<div class="cf-who">' + A.drink(cur.g.id, lv < 2 ? "happy" : lv === 3 ? "sad" : null, A.drinkCol()) + '<div class="cf-bub">' + esc(line) + '</div></div>' +
    (r ? '<p class="cf-tip cf-pop"><i class="cf-coin"></i>' + (r.tip ? "팁 +" + r.tip : "팁 없음") + (r.star ? '<span class="cf-stars">★ +1</span>' : "") + '</p>' + (r.note ? '<p class="cf-s">' + r.note + '</p>' : "")
       : '<p class="cf-s">연습이라 팁은 없어요. 진짜 주문에서는 레시피가 안 보이고, 잘 만들면 팁과 별을 받아요.</p>') +
    '<table><thead><tr><th>' + esc(c.name) + '</th><th>재료</th><th>양</th><th>순서</th></tr></thead><tbody>' +
    g.rows.map(x=>{ const w = why(x); return '<tr><td>' + esc(K.stepText(x.a)) + (w ? '<small>' + esc(w) + '</small>' : "") + '</td>' + td(x.ing) + td(x.amt) + td(x.ord) + '</tr>'; }).join("") +
    g.extra.map(x=>'<tr><td>' + esc(K.recLine(x)) + '<small>레시피에 없어요</small></td>' + td(2) + '<td></td><td></td></tr>').join("") + '</tbody></table>' +
    '<div class="cf-row">' + (more ? '<button id="cafe-early">오늘은 여기까지</button>' : "") + '<button class="cf-go">' + (!r ? "내 카페 열기" : more ? "다음 손님" : "영업 마감") + '</button></div>',
    ()=>{ if(!r){ C.tut = true; save(); home(); } else{ day.i++; nextGuest(); } });
  on("early", ()=>{ closeSheet(); closeDay(); });
}
function closeDay(){
  const d = day, miss = [];
  let fixed = false;
  d.out.forEach(o=>{ if(!o.bad) return; if(!P(o.c).weak) fixed = true; else if(miss.indexOf(o.c) < 0) miss.push(o.c); });
  C.day++; save(); cur = null; day = null; top(); scene(miss.length ? null : "happy", []);
  const nx = UPS.filter(u=>u.stage && can(u) !== "done")[0], t = today();
  const hint = !nx ? "" : can(nx) === true ? "지금 이사할 수 있어요. 키우기를 눌러 보세요" : nx.s > K.cards().length * 3 ? "메뉴 하나에 별은 세 개까지예요. 내 음료를 더 만들어 주세요"
    : stars() >= nx.s ? "" : menus().every(c=>P(c).star > 2) ? "메뉴판의 메뉴는 별이 다 찼어요. 다른 메뉴를 올려 주세요" : menus().every(c=>P(c).got === t || P(c).star > 2) ? "오늘 받을 별은 다 받았어요. 내일 또 올라요" : "";
  view('<p class="cf-t">오늘 영업 끝!</p><p class="cf-tip"><i class="cf-coin"></i>팁 ' + d.tip + '</p><p class="cf-s">손님 ' + d.out.length + '명 · 새로 받은 별 ' + d.out.filter(o=>o.star).length + '개</p>' +
    (miss.length ? '<p class="cf-s">다시 볼 레시피예요. 다음 영업에서 가장 먼저 주문해요.</p>' + miss.map(c=>cardHTML(c)).join("") : '<p class="cf-s">' + (fixed ? "틀렸던 메뉴도 다시 만들어 냈어요." : "안 보고 전부 제대로 만들었어요.") + '</p>') +
    (nx ? '<p class="cf-s">다음 목표: ' + nx.n + '<br>팁 ' + C.tip + '/' + nx.c + ' · 별 ' + stars() + '/' + nx.s + (hint ? '<br>' + hint : "") + '</p>' : "") +
    '<div class="cf-row cf-low"><button id="cafe-toShop">키우기</button><button class="cf-go" id="cafe-next">가게로</button></div>');
  on("toShop", shop); on("next", home);
}

/* ───── 들어오고 나가기 ───── */
/* 붓던 것 · 추출 시계 · 걸어오는 손님을 멈춘다 */
function stopAll(){ clearInterval(timer); clearTimeout(arrT); clearTimeout(stirT); timer = arrT = stirT = null; pour = null; busy = false; closeSheet(); }
function openCafe(){
  stopAll(); C = cleanCafe(data.cafe) || cleanCafe({v:1}); tab = 0;
  Q("quit").onclick = ()=>go("home");
  go("cafe"); home();
}
/* 다른 화면으로 나가면 하던 영업은 접는다. 드린 잔의 팁과 별은 그때그때 저장돼 있다 */
function cafeLeave(){ stopAll(); day = null; cur = null; const v = Q("view"); if(v) v.innerHTML = ""; }

window.openCafe = openCafe;
window.cafeLeave = cafeLeave;
window.cleanCafeCfg = cleanCafe;
window.cafeTest = {get:()=>C, day:()=>day, cur:()=>cur, recs:()=>recs, orders:orders, level:level, today:today, setDay:d=>{ testDay = d; }, home:home, stars:stars,
  /* 정답대로 만든 셈 친다 */
  right:()=>{ K.cup.reset(cur.c.cup); recs = cur.c.steps.map(a=>K.NOAMT[a.k] ? {k:a.k} : a.k === "shot" ? {k:"shot", i:a.i, t:a.t, u:"샷", sec:27} : {k:a.k, i:a.i, base:a.t ? a.t * T[a.k].u[a.u] : 100, frac:a.f != null ? a.f : null}); K.cup.replay(recs); cup(); }};
})();

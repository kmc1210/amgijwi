/* 암기쥐 — 크리스마스 앱 아이콘 (1.5 · 앱 전용)
   홈 화면 아이콘을 "눈 오는 밤 쥐돌이"(산타 모자 · 털실 목도리)로 바꿀 수 있다. 아이콘은 앱 안에 미리 들어 있다(ios/Assets.xcassets/AppIcon-Xmas).
   · 11월 25일 ~ 12월 25일에 홈을 처음 볼 때 한 번 묻는다(해마다 한 번). 1.5.5 가 나가는 무렵부터 쓰게 12월 1일에서 앞당겼다. 누르면 iOS 가 "아이콘을 변경했습니다" 알림을 띄운다
   · 26일이 지나 앱을 열면 원래 아이콘으로 돌아온다. iOS 는 앱이 앞에 있을 때만 아이콘을 바꿀 수 있어서, 날짜가 되는 순간이 아니라 그 뒤 처음 열 때다
   · 기간 안에는 설정 → 화면과 소리 → 앱 아이콘 에서 언제든 고른다
   아이콘은 기기마다라 물어본 해는 이 기기에만 둔다(백업 파일에 싣지 않는다). 지금 아이콘은 앱이 window.__amgijwiIcon 으로 알리고
   ("default" · "xmas", 바꿀 수 없는 기기면 없음), 웹이 다시 불려도 낡지 않게 켤 때마다 "now" 로 한 번 더 묻는다 (ios/Sources/IconBridge.swift) */
const ICON_ASKED_KEY = "amgijwi-icon-asked";
/* 앱의 기본 아이콘(AppIcon) 그림. 1.5.5 ~ 1.5.7 은 크리스마스 그림을 기본 아이콘으로 냈고(앱스토어 아이콘도), 1.5.8 은 설날 그림("seol": 양털 앞머리 · 말린 뿔 · 색동 설빔)이다.
   "xmas" 인 동안에는 이미 크리스마스 아이콘이라 묻기 · 설정 칸 · 26일 되돌리기를 모두 쉰다.
   바꿀 때는 이 값을 고치고 node ios/make-icon.js 로 AppIcon 을 다시 뽑아 업데이트를 낸다 */
let ICON_BASE = "seol";
let iconAskT = 0, iconAsked = false;   // iconAsked: 사용자가 고른 바꾸기를 기다리는 중(못 바꿨을 때만 알린다)
function iconBridge(){
  const w = window.webkit;
  if(ICON_BASE === "xmas" || !isDot() || !isNativeApp() || !w || !w.messageHandlers || !w.messageHandlers.amgijwiIcon) return null;
  return w.messageHandlers.amgijwiIcon;
}
/* 지금 아이콘. 바꿀 수 없으면 "" */
function iconNow(){ const v = window.__amgijwiIcon; return iconBridge() && (v === "default" || v === "xmas") ? v : ""; }
/* 크리스마스 아이콘을 쓰는 기간: 11월 25일 ~ 12월 25일 */
function iconSeason(d){ d = d || new Date(); const m = d.getMonth(), day = d.getDate(); return (m === 10 && day >= 25) || (m === 11 && day <= 25); }
/* mine: 사용자가 고른 것(못 바꾸면 알린다). 저절로 되돌릴 때는 조용히 */
function iconSet(kind, mine){
  const b = iconBridge();
  if(!b || !iconNow() || kind === iconNow()) return;
  iconAsked = !!mine;
  b.postMessage(kind === "xmas" ? "xmas" : "default");
}
/* 앱이 알린 지금 아이콘("xmas" · "default"), 또는 못 바꿈("fail") */
function iconFromApp(kind){
  const mine = iconAsked; iconAsked = false;
  if(kind === "xmas" || kind === "default") window.__amgijwiIcon = kind;
  else if(mine) toast("아이콘을 바꾸지 못했어요");
  iconCardSync();
  if(kind !== "fail") iconRevert();
}
/* 기간이 지났는데 아직 크리스마스 아이콘이면 되돌린다(켤 때 · 다시 앞으로 꺼낼 때) */
function iconRevert(){ if(iconNow() === "xmas" && !iconSeason()) iconSet("default"); }
/* 조금 뒤에 묻는다. 홈의 말풍선(치즈 · 연속 접속) · 썰매 장면 · 날짜가 바뀐 처리가 먼저 끝나게. 겹쳐 부르면 마지막 하나만 */
function iconAskSoon(ms){ clearTimeout(iconAskT); iconAskT = setTimeout(iconAsk, ms === undefined ? 2000 : ms); }
/* 기간 안이고 올해 아직 안 물었으면 홈에서 한 번 묻는다. 다른 창 · 썰매 장면이 떠 있으면 다음 기회로 미룬다 */
function iconAsk(){
  if(iconNow() !== "default" || !iconSeason()) return;
  const y = String(new Date().getFullYear());
  let asked = "";
  try{ asked = localStorage.getItem(ICON_ASKED_KEY) || ""; }catch(e){}
  if(asked === y || !canInterrupt(true) || justClosedDlg() || xmasFxBusy()) return;
  try{ localStorage.setItem(ICON_ASKED_KEY, y); }catch(e){}
  confirmBox("크리스마스 아이콘", "쥐돌이가 크리스마스 아이콘을 준비했츄. 홈 화면 아이콘을 바꿔 줄까츄? 12월 26일이 지나 앱을 열면 원래 아이콘으로 돌아와요.",
    "바꾸기", ()=>iconSet("xmas", true), {no: "괜찮아", haptic: "light", go: true, pic: appIconSVG("xmas")});
}

/* 아이콘 그림(ios/make-icon.js 도 이걸로 1024px 아이콘 두 벌을 만든다). 28칸 쥐돌이를 칸 32 · 위 여백 171 로 놓고 아래는 자른다.
   그라데이션 id 는 그릴 때마다 새로 — 숨은 설정 칸의 같은 id 를 가리키면 WebKit 이 배경을 빼먹는다 */
const APP_ICON_BG = {default: ["#382A21", "#7D5839"], xmas: ["#16223F", "#34507F"], seol: ["#1F3A5F", "#4C7FA6"]};
let appIconN = 0;
/* 설날 아이콘(2027 양의 해): 귀 사이로 곱슬 양털 앞머리, 귀 바깥에 도톰하게 말린 뿔. 아이콘에만 쓰는 색이라 옷장 색과 따로 둔다.
   옷장의 양 뿔 머리띠는 작은 아이콘에서 잘 안 보여 뿔을 크게 다시 그렸다 */
const SEOL_ICON_PAL = {A: "#FFFDF8", B: "#D9C8B4", C: "#EFE5D8", H: "#C98A4B", I: "#8A5430", J: "#EBB877", s: "#B9D0E4"};
const SEOL_ICON_WOOL = ["...BBB..BBB...", ".BBAAABBAAABB.", "BAAACAAAACAAAB", "BACAAACCAAACAB", "BAACAAAAAACAAB", "CBCAAABBAAACBC", "..CCC....CCC.."];
const SEOL_ICON_HORN = [".IIIII..", "IJJJJHI.", "IJHIIJHI", "IHIIIIJI", "IHIJIIHI", "IHHIIHHI", ".IHHHHI.", "..IIII.."];
const SEOL_ICON_CLOUD = ["..sss..", "sssssss"];
/* 칸 28 · 위 여백 150: 저고리와 고름이 보이게 크리스마스(칸 32)보다 조금 작게 */
function seolIconArt(size){
  const CELL = 28, TOP = 150, x0 = (size - 28 * CELL) / 2;
  let out = "";
  const draw = (rows, pal, ox, oy)=>rows.forEach((r, y)=>{
    const py = TOP + (oy + y) * CELL;
    if(py >= size) return;
    for(let x = 0; x < r.length;){
      const ch = r[x];
      if(ch === "."){ x++; continue; }
      let n = 1;
      while(x + n < r.length && r[x + n] === ch) n++;
      out += `<rect x="${x0 + (ox + x) * CELL}" y="${py}" width="${n * CELL}" height="${Math.min(CELL, size - py)}" fill="${pal[ch]}"/>`;
      x += n;
    }
  });
  [[-3, -1], [24, 14], [-4, 17]].forEach(c=>draw(SEOL_ICON_CLOUD, SEOL_ICON_PAL, c[0], c[1]));
  draw(dressRows(MOUSE.day, "stand", {body: "seolbim"}), MOUSE_PAL, 0, 0);
  draw(SEOL_ICON_WOOL, SEOL_ICON_PAL, 7, 2);
  draw(SEOL_ICON_HORN, SEOL_ICON_PAL, -1, 4);
  draw(SEOL_ICON_HORN.map(r=>r.split("").reverse().join("")), SEOL_ICON_PAL, 21, 4);
  return out;
}
function appIconSVG(kind){
  const xmas = kind === "xmas", SIZE = 1024, CELL = 32, TOP = 171, gid = "aig" + (++appIconN);
  const seol = kind === "seol", rows = xmas ? dressRows(MOUSE.day, "stand", {head: "santahat", body: "scarf"}) : MOUSE.day;
  const w = rows[0].length, x0 = (SIZE - w * CELL) / 2, bg = APP_ICON_BG[xmas || seol ? kind : "default"];
  let out = seol ? seolIconArt(SIZE) : "";
  if(xmas){
    /* 눈송이: 정해 둔 자리(매번 같은 그림). 큰 것은 가운데 + 옅은 네 칸 */
    let s = 7;
    const rnd = ()=>(s = (s * 9301 + 49297) % 233280) / 233280;
    for(let i = 0; i < 26; i++){
      const x = Math.floor(rnd() * 32) * 32, y = Math.floor(rnd() * 9) * 32 + 16;
      if(x > 190 && x < 800 && y > 140) continue;
      const big = rnd() < 0.3, cell = (cx, cy, o)=>`<rect x="${cx}" y="${cy}" width="32" height="32" fill="#F4F8FB"${o ? ` opacity="${o}"` : ""}/>`;
      out += big ? cell(x, y) + cell(x - 32, y, .45) + cell(x + 32, y, .45) + cell(x, y - 32, .45) + cell(x, y + 32, .45) : cell(x, y, .8);
    }
  }
  for(let y = 0; !seol && y < rows.length && TOP + y * CELL < SIZE; y++){
    for(let x = 0; x < w;){
      const ch = rows[y][x];
      if(ch === "."){ x++; continue; }
      let n = 1;
      while(x + n < w && rows[y][x + n] === ch) n++;
      out += `<rect x="${x0 + x * CELL}" y="${TOP + y * CELL}" width="${n * CELL}" height="${Math.min(CELL, SIZE - (TOP + y * CELL))}" fill="${MOUSE_PAL[ch]}"/>`;
      x += n;
    }
  }
  return `<svg class="appicon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" shape-rendering="crispEdges" aria-hidden="true">`
    + `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></linearGradient></defs>`
    + `<rect width="${SIZE}" height="${SIZE}" fill="url(#${gid})"/>${out}</svg>`;
}

/* 설정 → 화면과 소리 → 앱 아이콘. 바꿀 수 있는 기기에서, 기간 안이거나 아직 크리스마스 아이콘일 때만 보인다 */
function iconCardSync(){
  const card = $("#iconCard"); if(!card) return;
  const now = iconNow(), show = !!now && (iconSeason() || now === "xmas");
  const was = card.style.display !== "none";
  card.style.display = show ? "" : "none";
  if(was !== show && $("#s-set").classList.contains("active")) renderSetGroups();   // 묶음 줄의 "앱 아이콘" 글자도 맞춘다
  if(!show) return;
  const btns = $("#iconBtns");
  if(!btns.firstChild) btns.innerHTML = [["default", "기본"], ["xmas", "크리스마스"]]
    .map(([k, l])=>`<button type="button" class="icon-b" data-icon="${k}">${appIconSVG(k === "default" ? ICON_BASE : k)}<span>${l}</span></button>`).join("");
  btns.querySelectorAll(".icon-b").forEach(b=>b.classList.toggle("on", b.dataset.icon === now));
}
$("#iconBtns").addEventListener("click", e=>{
  const b = e.target.closest(".icon-b"); if(!b) return;
  haptic("selection"); iconSet(b.dataset.icon, true);
});
iconCardSync();
iconRevert();
(function(){ const b = iconBridge(); if(b) b.postMessage("now"); })();   // 다시 불린 웹이면 켤 때 받은 값이 낡았을 수 있다
document.addEventListener("visibilitychange", ()=>{ if(!document.hidden){ iconRevert(); iconCardSync(); iconAskSoon(); } });

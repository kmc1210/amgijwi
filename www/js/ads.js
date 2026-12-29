/* 암기쥐 — 광고 보고 치즈 받기 (1.1 · 앱 전용)
   옷장이나 학습 결과 화면(1.2.1)에서 버튼을 누르면 보상형 광고를 하나 보고, 끝까지 보면 치즈 +5 를 받는다. 하루 3번까지.
   광고는 앱(AdBridge.swift)이 띄운다. 웹은 "보여 달라"고 부탁하고 결과만 받는다 — 웹뷰는 여전히
   바깥과 통신하지 않는다(CSP connect-src 'none' 그대로).
   광고가 꺼진 빌드(window.__amgijwiAds 가 true 가 아님)나 웹에서는 버튼이 아예 나오지 않는다.
   저절로 뜨는 광고는 학습 결과 화면 맨 아래 배너 한 줄뿐이다(1.5.8 · 이 파일 끝). 다른 화면에는 없고,
   광고 버튼을 누르거나 배너 자리가 나오기 전에는 광고 SDK 가 깨어나지 않는다 */

const AD_CHEESE = 5, AD_DAY_MAX = 3;
/* 광고를 불러오는 데 이만큼 기다려도 뜨지 않으면 그만둔다(통신이 느릴 때 버튼이 묶이지 않게).
   광고가 뜬 뒤에는 재지 않는다 — 광고는 30초가 넘기도 하고, 광고를 눌러 App Store 에 다녀오기도 한다 */
const AD_WAIT_MS = 25000;
/* 이 날까지는 광고를 부르지 않고 하루 몫(+5 × 3번)을 한 번에 선물로 준다. 광고 계정이 약 12/4 까지 쉬는 동안의 일이다.
   다음 날(기기 날짜)부터는 저절로 광고 버튼으로 돌아간다. 기기 날짜를 앞당겨도 치즈는 기기 안의 값이라 막지 않는다 */
let adFreeUntil = "2026-12-04";
const AD_GIFT_CHEESE = AD_CHEESE * AD_DAY_MAX;
function adFree(){ return ymd(new Date()) <= adFreeUntil; }

/* 앱이 심어 두는 통로. 이름은 AdBridge.swift 의 name 과 같아야 한다 */
function adBridge(){
  const w = window.webkit;
  if(!isNativeApp() || window.__amgijwiAds !== true || !w || !w.messageHandlers || !w.messageHandlers.amgijwiAd) return null;
  return w.messageHandlers.amgijwiAd;
}
function adsOn(){ return isDot() && !!adBridge(); }
/* 오늘 더 볼 수 있는 횟수 */
function adLeft(){
  const c = data.closet;
  return Math.max(0, (adFree() ? 1 : AD_DAY_MAX) - (c.adDay === ymd(new Date()) ? c.adCount : 0));
}

let adBusy = false, adWaitT = null;
/* 광고 버튼은 두 곳에 있다: 옷장(#cAd)과 학습 결과 화면(#resAd). 하루 몫은 같이 쓴다.
   옷장은 다 봤으면 "내일 또 받아요"로 남기고, 결과 화면은 버튼을 숨긴다(끝난 뒤마다 못 받는다고 말하지 않는다).
   renderCloset · closetResult 가 그릴 때마다, 광고가 끝날 때마다 부른다 */
function adButton(){
  const left = adLeft(), free = adFree();
  const note = free ? `<p class="adfree">12월 4일까지 광고 없이 드려요츄!</p>` : "";
  const btn = id => `<button type="button" class="adbtn" id="${id}"${left < 1 || adBusy ? " disabled" : ""}>
      <span class="ci">${cheeseSVG()}</span><span>${free ? (left < 1 ? "내일 또 드려요츄!" : "치즈 선물 받기 +" + AD_GIFT_CHEESE) : adBusy ? "광고를 불러오는 중…" : "광고 보고 치즈 +" + AD_CHEESE}</span>
      <span class="left">${free ? "" : left < 1 ? "내일 또 받아요" : "오늘 " + left + "번"}</span></button>`;
  const box = $("#cAd");
  if(box){
    box.innerHTML = adsOn() ? btn("adBtn") + note : "";
    if($("#adBtn")) $("#adBtn").addEventListener("click", watchAd);
  }
  const res = $("#resAd");
  if(res){
    res.innerHTML = adsOn() && left > 0 ? btn("resAdBtn") + note : "";
    if($("#resAdBtn")) $("#resAdBtn").addEventListener("click", watchAd);
  }
  bannerSync();                 // 버튼 · 알림 줄이 바뀌면 배너 자리가 남는지 다시 본다
}
/* 광고를 부탁한 화면("result" · "closet")과, 광고가 화면에 떴는가.
   결과를 알리는 줄은 부탁한 화면의 것이다 */
let adFrom = "", adShown = false;
function adMsg(){ return adFrom === "result" ? $("#resAdMsg") : $("#cMsg"); }
/* 광고를 불러오는 동안 다른 화면으로 가면 부탁을 거둔다(shell.js 의 go 가 부른다).
   거두지 않으면 뒤늦게 불러온 광고가 학습 카드 위에 느닷없이 뜬다. 이미 떴으면 광고가 화면을 덮고 있어 여기 올 수 없다 */
function adLeave(){
  if(!adBusy || adShown) return;
  const b = adBridge(); if(b) b.postMessage({op:"cancel"});
  adBusy = false; adFrom = "";
  clearTimeout(adWaitT);
  bgmHold = false; armBgm();
  adButton();
}
function watchAd(){
  const b = adBridge();
  if(!b || adBusy || adLeft() < 1 || closetLocked()) return;      // 사기 직후 밀려 올라온 버튼이 잘못 눌리지 않게
  adFrom = $("#s-result").classList.contains("active") ? "result" : "closet";
  /* 선물 기간: 앱에 광고를 부탁하지 않으니 광고 SDK 도 깨어나지 않는다 */
  if(adFree()){
    $("#cMsg").textContent = ""; $("#resAdMsg").textContent = "";
    adGrant();
    return;
  }
  adBusy = true; adShown = false;
  /* 광고 소리와 겹치지 않게 배경음을 잠깐 끈다. 끝나면 다시 켠다 */
  bgmHold = true; bgmStop();
  haptic("light");
  $("#cMsg").textContent = ""; $("#resAdMsg").textContent = "";
  adButton();
  clearTimeout(adWaitT);
  /* 기다리다 그만두면 앱에도 알린다. 알리지 않으면 뒤늦게 불러온 광고가 느닷없이 뜬다 */
  adWaitT = setTimeout(()=>{ b.postMessage({op:"cancel"}); adResultFromApp("failed"); }, AD_WAIT_MS);
  b.postMessage({op:"show"});
}
/* 앱이 알려줄 때 부른다. 이 이름은 AdBridge.swift 에도 적혀 있다.
   showing 광고가 떴다(아직 끝난 게 아니다) · rewarded 끝까지 봤다 · closed 중간에 닫았다 · failed 광고가 없거나 불러오지 못했다 */
/* 치즈 +5 를 주고 하루 몫을 센다. 끝까지 본 광고와 선물이 같이 쓴다 */
function adGrant(){
  const c = data.closet, today = ymd(new Date());
  if(c.adDay !== today){ c.adDay = today; c.adCount = 0; }
  c.adCount += 1; c.cheese += adFree() ? AD_GIFT_CHEESE : AD_CHEESE;
  persist();
  if($("#s-closet").classList.contains("active")) renderCloset(); else adButton();
  if(adFrom === "result") closetResultAgain();      // 결과 화면의 치즈 줄("지금 N개")을 다시 그린다 (closet.js)
  adFrom = "";
  closetHome();
  showThanks();
}
function adResultFromApp(result){
  if(!adBusy) return;               // 부탁한 적이 없거나 이미 끝난 일이다(두 번 받지 않는다)
  if(result === "showing"){ clearTimeout(adWaitT); adShown = true; bannerDrop(); return; }      // 전면 광고 밑에서 배너가 돌지 않게. 끝나면 adButton 이 다시 부른다
  adBusy = false;
  clearTimeout(adWaitT);
  bgmHold = false; armBgm();
  const msg = adMsg();
  /* 끝까지 봤으면 준다. 하루 몫은 누를 때 이미 확인했다 */
  if(result === "rewarded"){ adGrant(); return; }
  if(msg) msg.textContent = result === "closed" ? "광고를 끝까지 봐야 치즈를 받아요."
                                                : "지금은 볼 수 있는 광고가 없어요. 잠시 뒤에 다시 해 보세요.";
  if(result !== "closed") haptic("error");
  adFrom = "";
  adButton();
}

/* ---------- 고맙다 창 ----------
   광고를 끝까지 보면(선물 기간에는 선물을 받으면) 쥐돌이와 까룩이가 기쁜 얼굴로 엇갈려 폴짝 뛰며 고맙다고 한다.
   6초 뒤 저절로 닫히고, 눌러도 닫힌다 */

/* 까룩이의 기쁜 얼굴: 웃으며 감은 눈(∩ ∩)과 발그레한 볼. 11~16행을 바꾼다. 쥐돌이 쪽은 closet.js 의 MOUSE_HAPPY */
const CROW_HAPPY = {y0:11, rows:[
  "...obssbbbbbbbbbbbbbbssbo...",
  "...osssbhhhbbbbbhhhbbssso...",
  "...obsshbbbhsbbhbbbhbssbo...",
  "...ossbbbbbbbbbbbbbbbbsso...",
  "...obssbbbbbbbbbbbbbsssbo...",
  "...ossrrbbbbbbbbbbbrrbsso..."]};
CROW_PAL.r = "#C9605A";           // 까룩이 볼
function happyCrowSVG(pose){
  const rows = CROW[pose].slice();
  CROW_HAPPY.rows.forEach((r, i)=>{ rows[CROW_HAPPY.y0 + i] = r; });
  return crowSVG(rows);
}

let thxT = null, thxCrowT = null, thxOutT = null;
function closeThanks(){
  const t = $("#thx");
  if(!t || t.hidden) return;
  clearTimeout(thxT); clearInterval(thxCrowT); clearTimeout(thxOutT);
  t.classList.add("out");
  thxOutT = setTimeout(()=>{ t.hidden = true; t.classList.remove("out"); }, 360);
}
function showThanks(){
  const t = $("#thx"); if(!t) return;
  clearTimeout(thxT); clearInterval(thxCrowT); clearTimeout(thxOutT);
  $("#thxMouse").innerHTML = happyMouseSVG();
  /* 치즈 조각 8개: 자리 · 출발 · 높이를 조금씩 다르게 */
  let bits = "";
  for(let i = 0; i < 8; i++){
    bits += `<i style="left:${8 + (i * 53) % 84}%;--d:${700 + (i % 4) * 120 + Math.floor(i / 4) * 260}ms;--rise:${70 + (i % 4) * 16}px">${cheeseSVG()}</i>`;
  }
  $("#thxBits").innerHTML = bits;
  const free = adFree();
  $("#thxBubM").textContent = free ? "선물츄!" : "고맙츄!";      // 말풍선 둘이 나란해서 글자 수를 원래 말과 맞춘다
  $("#thxBubC").textContent = free ? "받아라 까악!" : "고맙다 까악!";
  $("#thxLine").textContent = free ? "오늘의 선물이츄!" : "봐 주셔서 고맙츄!";
  $("#thxGain").textContent = "치즈 +" + (free ? AD_GIFT_CHEESE : AD_CHEESE);
  const crowEl = $("#thxCrow");
  let caw = false;
  crowEl.innerHTML = happyCrowSVG("idle");
  if(!reduceMotion()) thxCrowT = setInterval(()=>{ caw = !caw; crowEl.innerHTML = happyCrowSVG(caw ? "caw" : "idle"); }, 300);
  closetSay(free ? "선물이츄!" : "고맙츄!");
  sfx("chu"); haptic("success");
  t.classList.remove("out");
  t.hidden = false;
  thxT = setTimeout(closeThanks, 6000);       // 다섯 번 뛰고 조금 뒤. 3.6초는 놓치기 쉬웠다
}
$("#thx").addEventListener("click", closeThanks);

/* ---------- 결과 화면 배너 (1.5.8) ----------
   한 바퀴를 마친 결과 화면 맨 아래에만 320×50 배너 한 줄. 웹은 자리(#resBanner)를 비워 두고, 그 위에 앱이 광고를 얹는다.
   · 잘못 누르지 않게 마지막 버튼("홈으로")과 80px 넘게 떨어질 때만 띄운다. 화면이 작아 그만큼 안 남으면 배너는 없다.
   · 자리는 광고가 오기 전에 미리 비운다. 광고가 늦게 와도 버튼이 움직이지 않는다(누르려던 손가락 밑에 광고가 오지 않게).
     광고가 못 와도 자리는 빈 채로 두고 "광고" 글자만 숨긴다.
   · 배너 자리는 학습 카드의 "외웠어요" 버튼이 있던 높이다. 마지막 카드를 연달아 누르던 손가락에 걸리지 않게 2초 뒤에 부탁한다.
   · 배너는 웹뷰 위에 얹히니, 창(고맙다 창 · 시트 · 잠금)이 덮으면 앱에 숨겨 달라고 한다 */
const BANNER_GAP = 80, BANNER_TOP = 4;     // dot.css 의 #s-result.hasad .result 여백과 같은 값
let bannerWaitMs = 2000;          // 결과 화면이 뜨고 배너를 부탁하기까지(테스트가 줄인다)
let bannerOn = false, bannerCovered = false, bannerPlaceT = null, bannerWatchT = null;
function bannerWanted(){
  return $("#s-result").classList.contains("active") && window.__amgijwiBanner === true && adsOn() && !adFree();
}
/* hasad 를 붙인 채로 잰다. 내용 높이 + 위아래 여백이 자리를 뺀 높이 안에 들어가는가.
   펼친 Duo 처럼 두 칸이면 어느 칸이 더 길지 모르니, 보이는 것들의 맨 위와 맨 아래를 찾는다 */
function bannerFits(){
  const box = $("#s-result .result");
  const seen = Array.from(box.querySelectorAll(".castrow, .resT > *, #resAd, #resAdMsg, .score, #homeBtn")).filter(e => e.offsetHeight > 0);
  const top = Math.min(...seen.map(e => e.offsetTop)), bottom = Math.max(...seen.map(e => e.offsetTop + e.offsetHeight));
  const need = bottom - top + BANNER_TOP + BANNER_GAP;
  return need <= box.clientHeight && box.clientWidth >= 320;
}
function bannerSync(){
  if(!bannerWanted()){ bannerOff(); return; }
  const s = $("#s-result");
  s.classList.add("hasad");
  if(!bannerFits()){ bannerOff(); return; }
  clearTimeout(bannerPlaceT);
  if(adBusy) return;            // 보상형 광고를 부르는 중. 아무도 못 볼 배너를 그 밑에서 부르지 않는다(자리는 그대로)
  /* 이미 떠 있으면 자리만 다시 잰다. 처음이면 화면이 올라오고 손이 멈춘 뒤에 */
  bannerPlaceT = setTimeout(bannerPlace, bannerOn ? 300 : bannerWaitMs);
}
function bannerIsCovered(){
  const r = $("#resBannerBox").getBoundingClientRect();
  const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !el || !$("#s-result").contains(el);
}
function bannerPlace(){
  const b = adBridge();
  if(!b || !bannerWanted()) return;
  const r = $("#resBannerBox").getBoundingClientRect();
  bannerOn = true; bannerCovered = bannerIsCovered();
  b.postMessage({op:"banner", x:r.left, y:r.top, w:r.width, h:r.height, covered:bannerCovered});
  clearInterval(bannerWatchT);
  bannerWatchT = setInterval(bannerWatch, 200);
}
function bannerWatch(){
  const c = bannerIsCovered(), b = adBridge();
  if(!b || c === bannerCovered) return;
  bannerCovered = c;
  b.postMessage({op:"bannerCover", on:c});
}
/* 결과 화면을 떠나거나 자리가 모자라면 바로 없앤다 (shell.js 의 go 도 부른다) */
function bannerOff(){
  $("#s-result").classList.remove("hasad");
  bannerDrop();
}
/* 배너만 거두고 자리는 둔다(버튼이 움직이지 않게) */
function bannerDrop(){
  clearTimeout(bannerPlaceT); clearInterval(bannerWatchT);
  $("#resBanner").classList.remove("on");
  if(!bannerOn) return;
  bannerOn = false;
  const b = adBridge(); if(b) b.postMessage({op:"bannerOff"});
}
/* 앱이 알려준다. 이 이름은 AdBridge.swift 에도 적혀 있다.
   failed 로는 아무것도 하지 않는다 — 저절로 새로고침하다 실패해도 앞의 광고는 그대로 떠 있어서, "광고" 글자를 지우면 안 된다 */
function adBannerFromApp(result){
  if(bannerOn && result === "shown") $("#resBanner").classList.add("on");
}
/* 돌리거나 접고 펴면 자리가 바뀐다. 새 자리를 잴 때까지 숨긴다 */
window.addEventListener("resize", ()=>{
  if(bannerOn && !bannerCovered){
    const b = adBridge(); if(b) b.postMessage({op:"bannerCover", on:true});
    bannerCovered = true;
  }
  clearInterval(bannerWatchT);      // 새 자리로 옮기기 전에 옛 자리에서 다시 보이지 않게. bannerPlace 가 다시 켠다
  bannerSync();
});

/* 암기쥐 — 보관함 · 학습(카드 뒤집기) · 빈칸 채우기
   보관함이 여기 있는 건 학습 덱에서 빼두는 기능이라서다 */

/* ---------- 보관함 ----------
   외울 필요가 없어진 레시피를 지우지 않고 빼두는 곳. 내용은 그대로 남고
   학습 덱·레시피 목록·진도율에서만 빠진다. 언제든 되돌릴 수 있다. */
/* subIds: 같이 보관할 부재료(레시피를 보관할 때만). 돌려주는 값은 레시피를 꺼내면서 같이 꺼낸 부재료 개수 */
function setArch(ids, on, subIds){
  const list = Array.isArray(ids) ? ids : [ids];
  list.forEach(id=>{
    const d = data.drinks.find(x=>x.id===id);
    if(d) d.arch = !!on;
  });
  if(on) (subIds||[]).forEach(id=>{ const s = subById(id); if(s) s.arch = true; });
  const back = subArchFix();
  persist();
  return back;
}
/* 부재료 하나만 보관 · 해제 (부재료 상세의 버튼) */
function setSubArch(id, on){
  const s = subById(id); if(!s) return;
  s.arch = !!on;
  persist();
}
/* 보관하기 확인 뒤: 이 레시피들만 쓰는 부재료가 있으면 같이 보관할지 한 번 더 묻는다. done(같이 보관한 부재료 수) */
function archWithSubs(ids, done){
  const solo = soloSubs(ids);
  if(!solo.length){ setArch(ids, true); done(0); return; }
  const names = solo.slice(0, 3).map(s=>s.name).join(" · ") + (solo.length > 3 ? " 외" : "");
  const what = solo.length === 1 ? `“${solo[0].name}”는` : `부재료 ${solo.length}개(${names})는`;
  const only = ids.length === 1 ? "이 메뉴에서만" : "고른 메뉴에서만";
  confirmBox("부재료도 보관할까요?",
    `${what} ${only} 써요. 같이 보관하면 부재료 탭에서 빠지고 보관함으로 가요.`,
    "같이 보관", ()=>{ setArch(ids, true, solo.map(s=>s.id)); done(solo.length); },
    {no:"레시피만", onNo:()=>{ setArch(ids, true); done(0); }, haptic:"light"});
}
function renderArchBtn(){
  const n = archDrinks().length + archSubs().length;
  $("#archBtn").style.display = (n && (state.listTab === "recipe" || state.listTab === "sub") && !state.selMode) ? "flex" : "none";
  $("#archCnt").textContent = n;
}
function renderArch(){
  const q = ($("#archQ").value||"").trim().toLowerCase();
  const all = archDrinks(), subs = archSubs();
  const hit = all.filter(d=>textHit(d.name+" "+(d.en||"")+" "+ingNames(d), q));
  const subHit = subs.filter(s=>subMatch(s, q));         // list.js
  const n = all.length + subs.length;
  $("#archSub").textContent = n
    ? n + "개 · 학습과 레시피 목록에서 빠져 있어요"
    : "비어 있어요";
  const recipes = hit.map(d=>rowHTML(d, "보관")).join("");
  const subRows = subHit.map(subRowHTML).join("");       // list.js
  $("#archBody").innerHTML = n
    ? ((hit.length || subHit.length)
        ? (subs.length
            ? (hit.length ? `<div class="grp">레시피 ${hit.length}</div>` + recipes : "")
              + (subHit.length ? `<div class="grp">부재료 ${subHit.length}</div>` + subRows : "")
            : recipes)
        : noResultHTML(q, "보관한 것이"))
    : `<div class="empty" style="padding:26px 18px 22px">
        ${emptyMouse(2)}
        <b style="display:block;font-size:15px;color:var(--ink);margin-bottom:8px">보관함이 비어 있어요</b>
        더 이상 외울 필요 없는 메뉴는 삭제하지 말고<br>레시피 상세에서 <b>보관하기</b>를 눌러 여기로 옮겨두세요.<br>
        내용은 그대로 남고 학습에만 안 나옵니다.
      </div>`;
  bindRows("#archBody");
  const clr = $("#archBody").querySelector("[data-clearq]");
  if(clr) clr.addEventListener("click", ()=>{ $("#archQ").value = ""; renderArch(); });
}
function openArch(){ $("#archQ").value = ""; go("arch"); $("#s-arch .scroll").scrollTop = 0; }
$("#archBtn").addEventListener("click", openArch);
$("#archClose").addEventListener("click", ()=>go("list"));
$("#archQ").addEventListener("input", renderArch);

function bindRows(sel, selectable){
  document.querySelectorAll(sel+" .row").forEach(r=>r.addEventListener("click",()=>{
    if(r.dataset.sub){ openSubSheet(r.dataset.sub); return; }      // 보관함의 부재료 줄 (list.js)
    if(selectable && state.selMode){ toggleSel(r.dataset.id); return; }
    openSheet(r.dataset.id);
  }));
}
/* 마스코트를 누르면 응원 한마디 */
/* 마지막으로 따로 말한 때(인사말 말고). 선물 말(closet.js homeSay)은 이 말이 3.5초는 보이게 기다렸다 말한다 */
let bubbleSaidAt = 0;
function sayBubble(msg){
  bubbleSaidAt = Date.now();
  $("#mbubble").textContent = sentenceLines(msg);
  popBubble();
}
/* 말은 그대로 두고 말풍선만 다시 톡 튀긴다(비상 달리기에서 돌아왔을 때 — 아이콘도 그대로 남는다) */
function popBubble(){
  const el = $("#mbubble");
  el.classList.remove("pop");
  void el.offsetWidth;          // 애니메이션 재시작
  el.classList.add("pop");
}
const SLEEPY = ["쿨… 자는 중이츄", "내일 보자츄…", "Zzz… 츄…", "조금만 더 잘게츄", "지금은 꿈에서 레시피 외우는 중이츄"];
/* 옷을 갈아입었으면 그 얘기도 한다. 절반만 섞어 매번 날씨 얘기만 하지 않게 한다 */
const WX_SAY = {
  rain: ["비가 온다 츄", "비 온다 츄. 우산 챙겼츄?", "장화 신었츄"],
  snow: ["눈이 온다 츄. 춥다 츄", "눈 온다 츄. 미끄럽다 츄", "목도리 둘렀츄"]
};
function cheerPool(){
  if(currentMood() === "night") return SLEEPY;
  const wx = wxNow();
  return (wx && Math.random() < 0.5) ? WX_SAY[wx] : CHEERS;
}
$("#mascot").addEventListener("click", ()=>{
  const pool = cheerPool();
  sayBubble(pool[Math.floor(Math.random() * pool.length)]);
  sfx(currentMood() === "night" ? "chuSleep" : "chu");   // 자는 중엔 느리고 낮게
  haptic("soft");
  if(currentMood() === "morning"){ playSip(); return; }
  if(currentMood() !== "night"){          // 말할 때 한 번 깜빡
    runBlink(mascot, drawMascot);
  }
});
/* 학습 방식을 고르는 시트.
   범위를 넘기면(한 메뉴만, 복습만) 그 범위를 유지한 채 방식만 고르게 한다.
   범위가 좁다고 방식을 못 고를 이유는 없다. */
function openModeSheet(customPool, scopeLabel){
  const custom = Array.isArray(customPool) ? customPool.slice() : null;   // 이벤트 객체가 넘어와도 무시
  const pool = custom || drinksOf(state.filter);
  if(!pool.length){ toast("학습할 레시피가 없어요"); go("list"); return; }
  const scope = scopeLabel || (state.filter === "all" ? "전체" : (catLabel(state.filter) || "전체"));
  const opt = (m, emo, title, desc) => `
    <button class="row" data-mode="${m}">
      <span class="emo">${emo}</span>
      <span class="meta"><b>${title}</b><span>${desc}</span></span>
      ${data.mode === m ? `<span class="pill done">지난번</span>` : ""}
    </button>`;
  $("#sheetBody").innerHTML = `
    <h2 style="margin:0 0 4px;font-size:21px;font-weight:800;letter-spacing:-.4px">학습 방식</h2>
    <div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:20px">
      <span style="font-size:12.5px;color:var(--muted)">${esc(scope)} · ${pool.length}개 메뉴</span>
      ${pool.length > 1 ? `<button class="linkbtn" id="pickBtn" style="padding:0;min-height:0">고르기</button>` : ""}
    </div>
    ${opt("flip",icon("flip"),"카드 뒤집기","이름 보고 재료를 통째로 떠올리기")}
    ${opt("blank",icon("pencil"),"빈칸 채우기","용량만 가리고 하나씩 확인하기")}
    ${opt("bar",icon("cup"),"바 연습 <i class=\"betatag\">베타</i>","바에서 직접 만들어 정답을 적고 연습하기")}
    ${isDot() ? opt("cafe",icon("coffee"),"쥐돌이 카페 <i class=\"betatag\">베타</i>","내 음료로 주문받고 가게 키우기") : ""}`;   /* 카페는 도트 화면(앱)에만 */
  $("#mask").classList.add("on"); $("#sheet").classList.add("on");
  const pick = $("#pickBtn");
  if(pick) pick.addEventListener("click", ()=>openPickSheet(pool, scope));
  $("#sheetBody").querySelectorAll(".row").forEach(b=>{
    b.addEventListener("click", ()=>{
      /* 바 연습(베타 · bar.js)은 카드 학습이 아니라 "지난번" 방식으로 적지 않는다 */
      if(b.dataset.mode === "bar"){ closeSheet(); setTimeout(()=>openBar(pool), 180); return; }
      if(b.dataset.mode === "cafe"){ closeSheet(); setTimeout(openCafe, 180); return; }     // 카페 놀이(cafe.js)도 마찬가지
      data.mode = b.dataset.mode; persist();
      closeSheet();
      setTimeout(()=>startSession(custom), 180);
    });
  });
}

/* 범위 안에서 학습할 레시피만 고르는 시트.
   카테고리를 골라도 그 안의 전부가 덱에 들어가서, 오늘 외울 몇 개만 돌릴 수가 없었다.
   고른 결과는 방식 시트로 넘기고, 방식 시트가 그대로 그 범위로 학습을 시작한다. */
function openPickSheet(pool, scope){
  const chosen = new Set(pool.map(d=>d.id));
  const draw = ()=>{
    const n = chosen.size;
    $("#sheetBody").innerHTML = `
      <h2 style="margin:0 0 4px;font-size:21px;font-weight:800;letter-spacing:-.4px">학습할 레시피 고르기</h2>
      <div style="font-size:12.5px;color:var(--muted);margin-bottom:14px">${esc(scope)} · ${n}개 선택 / ${pool.length}개</div>
      <div style="display:flex;gap:14px;margin-bottom:12px">
        <button class="linkbtn" id="pickAll" style="padding:0;min-height:0">모두 선택</button>
        <button class="linkbtn" id="pickNew" style="padding:0;min-height:0">안 외운 것만</button>
        <button class="linkbtn mute" id="pickNone" style="padding:0;min-height:0">모두 해제</button>
      </div>
      ${pool.map(d=>`<button class="row${chosen.has(d.id)?" on":""}" data-id="${esc(d.id)}" style="margin-bottom:8px">
        <span class="checkc">✓</span>
        <span class="meta"><b>${esc(d.name)}</b><span>${
          [esc(d.temp||""), ingSets(d)[0][1].slice(0,3).map(i=>esc(i[0])).join(" · ")].filter(Boolean).join(" · ")
        }</span></span>
        ${has(data.mastered,d.id)?`<span class="pill done">완료</span>`:""}
      </button>`).join("")}
      <button class="cta" id="pickGo"${n?"":" disabled"} style="margin-top:6px">${
        n ? n + "개 학습하기" : "레시피를 골라주세요"}</button>`;
    $("#sheetBody").querySelectorAll(".row").forEach(b=>{
      b.addEventListener("click", ()=>{
        const id = b.dataset.id;
        if(chosen.has(id)) chosen.delete(id); else chosen.add(id);
        draw();
      });
    });
    $("#pickAll").addEventListener("click", ()=>{ pool.forEach(d=>chosen.add(d.id)); draw(); });
    $("#pickNone").addEventListener("click", ()=>{ chosen.clear(); draw(); });
    $("#pickNew").addEventListener("click", ()=>{
      chosen.clear();
      pool.forEach(d=>{ if(!has(data.mastered, d.id)) chosen.add(d.id); });
      if(!chosen.size) toast("이 범위는 전부 외운 상태예요");
      draw();
    });
    $("#pickGo").addEventListener("click", ()=>{
      const picked = pool.filter(d=>chosen.has(d.id));
      if(!picked.length) return;
      /* 전부 고른 것과 범위 전체는 같은 말이라 라벨을 굳이 바꾸지 않는다 */
      openModeSheet(picked, picked.length === pool.length ? scope : scope + " 중 " + picked.length + "개");
    });
  };
  draw();
  $("#sheetBody").scrollTop = 0;
}
$("#startBtn").addEventListener("click", ()=>openModeSheet());
$("#revStudy").addEventListener("click", ()=>{        // 다시 볼래요 목록만 돌린다
  const rev = liveDrinks().filter(d=>has(data.needReview, d.id));
  if(rev.length) openModeSheet(rev, "다시 볼래요");
});

/* ---------- 학습 ---------- */
function startSession(customPool){
  const custom = Array.isArray(customPool) ? customPool.slice() : null;   // 이벤트 객체가 넘어와도 무시
  state.deckIds = custom ? custom.map(d=>d.id) : null;
  const pool = custom || drinksOf(state.filter).slice();
  if(!pool.length){ toast("학습할 레시피가 없어요"); go("list"); return; }
  for(let i=pool.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); const t=pool[i]; pool[i]=pool[j]; pool[j]=t; }
  state.deck = pool; state.idx = 0; state.flipped = false;
  state.revealed.clear(); state.discOpen = false;
  state.stat = {ok:0, again:0, total:pool.length};
  go("study");
  /* 빈칸 방식만 한 번 알려준다. 뒤집기는 카드 앞면이 이미
     "재료와 용량을 떠올린 뒤 카드를 탭하세요" 라고 말하고 있어 덧붙이면 겹친다 */
  if(data.mode === "blank") showHint("blank", "빈칸을 누르면 용량이 보여요");
  else clearHintQuietly();
  renderCard();
}
function bindActions(){
  document.querySelectorAll("#actions .act").forEach(b=>b.addEventListener("click",()=>action(b.dataset.a)));
}
/* 긴 메뉴 이름은 한 줄에 들어가도록 글자를 줄인다. 가장 작게 min px 까지(도트 글꼴은 16px 아래로 내리지 않는다).
   그래도 넘치면 낱말 단위로 줄을 바꾼다(줄 바꿈 규칙은 style.css). 부를 때마다 원래 크기에서 다시 잰다(돌리거나 넓어지면 다시 커진다) */
function fitTitle(el, min){
  if(!el) return;
  el.style.fontSize = ""; el.style.whiteSpace = "nowrap";
  if(!el.clientWidth){ el.style.whiteSpace = ""; return; }
  const full = parseFloat(getComputedStyle(el).fontSize);
  let size = full;
  if(el.scrollWidth > el.clientWidth + 1){
    size = Math.max(min, Math.floor(full * el.clientWidth / el.scrollWidth));     // 한 번에 어림하고
    el.style.fontSize = size + "px";
    while(el.scrollWidth > el.clientWidth + 1 && size > min){ size -= 1; el.style.fontSize = size + "px"; }   // 남는 만큼만 한 칸씩
  }
  if(el.scrollWidth > el.clientWidth + 1) el.style.whiteSpace = "";            // 가장 작게 해도 넘치면 줄을 바꾼다
}
const CARD_TITLE_MIN = 18, SHEET_TITLE_MIN = 18;
function fitCardTitle(){ fitTitle(document.querySelector("#card h2"), CARD_TITLE_MIN); }
function fitSheetTitle(){ if($("#sheet").classList.contains("on")) fitTitle($("#sheetBody > h2"), SHEET_TITLE_MIN); }
function fitTitles(){ if($("#s-study").classList.contains("active")) fitCardTitle(); fitSheetTitle(); }
window.addEventListener("resize", fitTitles);
/* 도트 글꼴이 늦게 들어오면 처음에는 다른 글꼴로 잰 크기다 — 들어오면 다시 맞춘다 */
if(document.fonts && document.fonts.ready) document.fonts.ready.then(fitTitles);
function renderCard(){
  const d = state.deck[state.idx];
  if(!d){ finish(); return; }
  $("#progBar").style.width = (state.idx/state.deck.length*100) + "%";
  $("#progTxt").textContent = (state.idx+1)+"/"+state.deck.length;

  if(data.mode === "blank"){
    $("#card").classList.remove("full");
    $("#card").innerHTML = blankHTML(d);
    fitCardTitle();
    bindBlanks(d);
    renderBlankActions(d);
    return;
  }
  $("#card").classList.toggle("full", !state.flipped);
  $("#card").innerHTML = state.flipped ? backHTML(d) : frontHTML(d);
  fitCardTitle();
  $("#actions").innerHTML = state.flipped
    ? `<button class="act again" data-a="again">다시 볼래요</button><button class="act ok" data-a="ok">외웠어요</button>`
    : `<button class="act flip" data-a="flip">레시피 확인하기</button>`;
  bindActions();
}

/* ---------- 빈칸 채우기 ---------- */
function discHTML(d){
  return `${d.steps.length?`<div class="lb">제조 순서</div>
      <ol class="steps">${d.steps.map(s=>`<li>${esc(s)}</li>`).join("")}</ol>`:""}
    ${d.tip?`<div class="lb" style="margin-top:16px">기억 포인트</div>
      <div class="tipbox">${esc(d.tip)}</div>`:""}
    ${subsHTML(d)}`;
}
function blankHTML(d){
  const sub = [enText(d.en), d.temp, cupText(d), catLabel(d.cat)].filter(Boolean).map(esc).join(" · ");
  return `<div class="face"><div class="back">
    <h2>${esc(d.name)}</h2>
    <div class="sub">${sub}</div>
    <div class="blk"><div class="lb">${d._shelf?"품질 유지기한":"재료 / 용량"}</div>
      ${d.ing.length ? ingSets(d).map((s,si)=>`${s[0]?`<div class="ingset">${esc(s[0])}</div>`:""}
        ${s[1].map((it,ri)=>`<div class="ing q"><b>${esc(it[0])}</b>${
          state.revealed.has(si+"-"+ri)
            ? `<span class="amt-on">${esc(it[1]) || "—"}</span>`
            : `<button class="blank" data-b="${si}-${ri}">? ? ?</button>`
        }</div>`).join("")}`).join("")
      : `<div style="font-size:13.5px;color:var(--muted)">등록된 재료가 없어요.</div>`}
    </div>
    ${(d.steps.length || d.tip) ? `<div class="blk" id="discWrap" style="margin-bottom:0">
        ${state.discOpen ? discHTML(d) : `<button class="disc" id="discBtn">제조 순서 · 기억 포인트 보기</button>`}
      </div>` : ""}
  </div></div>`;
}
function bindBlanks(d){
  document.querySelectorAll("#card .blank").forEach(btn=>{
    btn.addEventListener("click", (e)=>{
      e.stopPropagation();
      const i = btn.dataset.b;
      clearHint();
      state.revealed.add(i);
      sfx("reveal"); haptic("light");
      const span = document.createElement("span");
      span.className = "amt-on";
      span.textContent = ingAt(d, i)[1] || "—";
      btn.replaceWith(span);
      renderBlankActions(d);
    });
  });
  const disc = $("#discBtn");
  if(disc) disc.addEventListener("click", (e)=>{
    e.stopPropagation();
    state.discOpen = true;
    $("#discWrap").innerHTML = discHTML(d);
  });
}
function renderBlankActions(d){
  const allOpen = ingKeys(d).every(k=>state.revealed.has(k));
  $("#actions").innerHTML = allOpen
    ? `<button class="act again" data-a="again">다시 볼래요</button><button class="act ok" data-a="ok">외웠어요</button>`
    : `<button class="act flip" data-a="revealAll">정답 모두 보기</button>`;
  bindActions();
}
function frontHTML(d){
  return `<div class="face"><div class="front">
    <div class="cat">${catMark(catEmo(d.cat))} ${esc(catLabel(d.cat) || "기타")}</div>
    <h2>${esc(d.name)}</h2>
    ${d.en?`<div class="en">${esc(enText(d.en))}</div>`:""}
    <div class="tags">${d.sample?`<span class="tag ex">예시</span>`:""}${d.temp?`<span class="tag">${esc(d.temp)}</span>`:""}${cupList(d).map(c=>`<span class="tag">${esc(c)}</span>`).join("")}</div>
    <div class="hint">재료와 용량을 떠올린 뒤 카드를 탭하세요</div></div></div>`;
}
function detailHTML(d){
  return `${d.ing.length?`<div class="blk"><div class="lb">${d._shelf?"품질 유지기한":"재료 / 용량"}</div>
      ${ingSets(d).length > 1
        ? `<div class="ingcols">${ingSets(d).map(s=>`<div><div class="ingset">${esc(s[0])}</div>
            ${s[1].map(i=>`<div class="ing"><b>${esc(i[0])}</b><span>${esc(i[1])}</span></div>`).join("")}</div>`).join("")}</div>`
        : d.ing.map(i=>`<div class="ing"><b>${esc(i[0])}</b><span>${esc(i[1])}</span></div>`).join("")}</div>`:""}
    ${d.steps.length?`<div class="blk"><div class="lb">제조 순서</div>
      <ol class="steps">${d.steps.map(s=>`<li>${esc(s)}</li>`).join("")}</ol></div>`:""}
    ${d.tip?`<div class="blk"><div class="lb">기억 포인트</div>
      <div class="tipbox">${esc(d.tip)}</div></div>`:""}
    ${subsHTML(d)}`;
}
function backHTML(d){
  return `<div class="face"><div class="back">
    <h2>${esc(d.name)}</h2>
    <div class="sub">${[enText(d.en),d.temp,cupText(d),catLabel(d.cat)].filter(Boolean).map(esc).join(" · ")}</div>
    ${detailHTML(d)}</div></div>`;
}
function flipCard(){
  clearHint();
  sfx("flip"); haptic("light");
  const card = $("#card"); card.classList.add("flipping");
  setTimeout(()=>{ state.flipped = !state.flipped; renderCard(); card.classList.remove("flipping"); }, 180);
}
function action(a){
  const d = state.deck[state.idx];
  if(a==="flip"){ flipCard(); return; }
  if(a==="revealAll"){
    clearHint();
    sfx("reveal");
    ingKeys(d).forEach(k=>state.revealed.add(k));
    state.discOpen = true;
    renderCard();
    return;
  }
  if(a==="ok"){ state.stat.ok++; add(data.mastered,d.id); rm(data.needReview,d.id); sfx("ok"); haptic("light"); }
  else { state.stat.again++; add(data.needReview,d.id); rm(data.mastered,d.id); sfx("again"); haptic("soft"); }   // 외웠어요와 손으로 구분
  persist();
  state.idx++; state.flipped = false;
  state.revealed.clear(); state.discOpen = false;
  if(state.idx >= state.deck.length){ finish(); return; }
  renderCard();
}
$("#cardWrap").addEventListener("click",(e)=>{
  if(data.mode === "blank") return;
  if(e.target.closest(".act")) return;
  if(!state.flipped) flipCard();
});
$("#quitBtn").addEventListener("click", ()=>go("home"));
function finish(){
  const s = state.stat;
  $("#resOk").textContent = s.ok; $("#resAgain").textContent = s.again; $("#resTotal").textContent = s.total;
  /* 못 외운 게 있으면 까마귀가 나와서 한마디 한다. 쥐돌이가 "~츄" 로 말하듯
     까마귀는 "~까악" 으로 말한다. 다 맞혔으면 나오지 않는다 */
  const crow = $("#resCrow");
  crow.hidden = s.again === 0;
  $("#resHead").classList.toggle("withcrow", s.again > 0);      // 접은 Duo 에서 둘이 서면 조금 작게 (dot.css)
  /* 그림도 여기서 바로 그린다. 까악은 조금 뒤에 오지만 까마귀 자체는
     쥐돌이와 같은 순간에 보여야 한다 */
  if(s.again > 0) crow.innerHTML = crowSVG("idle");
  $("#resMsg").textContent = s.again===0
    ? "전부 한 번에 맞혔어요. 완벽합니다!"
    : `${cupN(s.again)} 까먹었다 까악~ 복습 목록에 담아뒀다 까악~`;
  /* 도트 화면(앱)은 카페 말투. 웹은 index.html 에 적힌 그대로 */
  $("#resTitle").textContent = cafeSay("세션 완료!", "한 바퀴 끝!");
  $("#resOkL").textContent = cafeSay("한 번에 맞춤", "한 번에 맞춘 잔");
  $("#resAgainL").textContent = cafeSay("다시 본 카드", "다시 본 잔");
  $("#resTotalL").textContent = cafeSay("전체 카드", "전체 잔");
  $("#againBtn").textContent = cafeSay("한 번 더 학습", "한 바퀴 더");
  const rate = s.total ? s.ok / s.total : 1;
  $("#resCheer").textContent = rate === 1 ? "이 기세로 내일도 한 번 더!"
    : (rate >= 0.7 ? "잘하고 있어요. 조금만 더 하면 돼요!" : "오늘 본 것만으로도 남아요. 내일 또 봐요!");
  go("result");
  $("#s-result .result").scrollTop = 0;     // 작은 화면에서 지난번에 내려 둔 자리가 남지 않게
  closetResult(earnRoundCheese(s), s);   // 5장 이상인 한 바퀴 +1 치즈(앱만, closet.js)
  startEat(s.total > 0 && s.again === 0);
  reviewAfterRound(s);                // 전부 외운 바퀴 뒤에 가끔 별점을 청한다(앱만)
  if(s.total > 0) awayRoundDone();    // 기다리던 쥐돌이가 풀린다 (waiting.js)
  if(s.total > 0){ data.studied = ymd(new Date()); persist(); }   // 오늘 한 바퀴 돌았다 — 위젯이 기쁜 얼굴로 그린다 (widget.js)
  sfx("done"); haptic("success");
  if(s.again > 0) setTimeout(startCaw, 900);   // 마무리 소리가 지나간 뒤에 끼어든다
}
/* ---------- 별점 요청 ----------
   기분 좋은 순간에만, 드물게 청한다: 전부 한 번에 외운 바퀴이고, 지금까지 다섯 바퀴 넘게 돌았고,
   마지막으로 청한 지 넉 달이 지났을 때. 쥐돌이가 치즈를 다 먹고 웃은 뒤에 청한다.
   창을 실제로 보여줄지는 iOS 가 정한다(한 해에 세 번까지 · 이미 평가했으면 안 뜬다). 그래서 뜨지 않아도 청한 날로 적는다.
   data.review 는 백업 파일에 실려 나가지만 되살릴 때는 이 기기의 기록을 그대로 둔다(전체 삭제도 마찬가지) —
   청한 날을 잊으면 넉 달 간격이 깨진다 */
const REVIEW_MIN_ROUNDS = 5, REVIEW_GAP_DAYS = 120;
const EAT_MS = 380;               // 치즈 먹기 한 장의 길이
function reviewBridge(){
  const w = window.webkit;
  if(!isDot() || !isNativeApp() || !w || !w.messageHandlers || !w.messageHandlers.amgijwiReview) return null;
  return w.messageHandlers.amgijwiReview;
}
/* 모양이 틀어진 기록은 제자리에서 바로잡는다(돌려준 것을 고치면 data.review 가 고쳐진다) */
function reviewState(){
  if(!data.review || typeof data.review !== "object") data.review = {};
  const r = data.review;
  r.rounds = Math.max(0, Math.floor(Number(r.rounds) || 0));
  r.askedAt = /^\d{4}-\d{2}-\d{2}$/.test(r.askedAt) ? r.askedAt : "";
  return r;
}
function reviewDue(stat, now){
  const r = reviewState();
  if(!reviewBridge() || !roundCounts(stat) || stat.again > 0 || r.rounds < REVIEW_MIN_ROUNDS) return false;
  if(!r.askedAt) return true;
  const p = r.askedAt.split("-").map(Number), last = new Date(p[0], p[1] - 1, p[2]);
  const days = ((now || new Date()) - last) / 86400000;
  return days >= REVIEW_GAP_DAYS || days < 0;       // 기기 시계가 앞서 있던 날짜가 적혔으면 막지 않는다
}
/* 지금 끼어들어도 되는 때인가: 결과 화면을 그대로 보고 있고, 그 위에 뜬 창이 없다.
   결과 화면에서 광고를 부탁했거나 보는 중 · 고맙다 창이 떠 있어도 끼어들지 않는다 (ads.js) */
function reviewQuiet(){
  return !document.hidden && $("#s-result").classList.contains("active")
      && !document.querySelector("#sheet.on, #dlg.on, #lock.on") && !adBusy && $("#thx").hidden;
}
let reviewT = null;
/* delay: 치즈를 다 먹고 웃은 뒤 한 박자(테스트는 짧게 준다) */
function reviewAfterRound(stat, delay){
  clearTimeout(reviewT);
  /* 치즈와 같은 기준으로 센다(5장 이상인 바퀴만). 한 장짜리 다섯 번으로 "다섯 바퀴"가 채워지지 않게 */
  if(!reviewBridge() || !roundCounts(stat)) return;
  reviewState().rounds += 1; persist();
  if(!reviewDue(stat)) return;
  const wait = delay === undefined ? eatFrames(true).length * EAT_MS + 1000 : delay;
  reviewT = setTimeout(()=>{
    const b = reviewBridge();
    if(!b || !reviewQuiet() || !reviewDue(stat)) return;
    b.postMessage("ask");
    reviewState().askedAt = ymd(new Date()); persist();
  }, wait);
}

/* 학습을 마치면 쥐돌이가 치즈를 먹는다.
   치즈는 앞으로만 줄어든다: 큰 치즈를 들고 → 좌 · 우 볼로 씹고 → 작은 치즈도 좌 · 우로 → 부스러기에서 눈 감고 쉬고 → 빈손 한 박자 → 새 치즈.
   되감으면(5→1) 먹은 치즈가 다시 자라 보인다. 입은 명암으로만 두고 씹기는 볼로 보여준다 */
const EAT_SEQ = ["eat1","eat1","eat2","eat3","eat2","eat3","eat4","eat4b","eat4","eat4b","eat5","eat5","eat5","eat5","day"];
let eatT = null;
/* perfect: 전부 한 번에 외운 바퀴. 치즈를 한 번 다 먹고 기쁜 얼굴로 끝난다(되풀이하지 않는다).
   다시 볼 게 있던 바퀴는 지금처럼 먹기를 되풀이한다 */
function eatFrames(perfect){ return perfect ? EAT_SEQ.slice(0, -1).concat(["happy"]) : EAT_SEQ; }
function startEat(perfect){
  const el = $("#resMascot"); if(!el) return;
  stopEat();
  const seq = eatFrames(perfect);
  const draw = k=>{ el.innerHTML = k === "happy" ? happyMouseSVG() : mouseSVGWorn(k); };
  const still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(still){ draw("eat1"); return; }
  let i = 0;
  draw(seq[0]);
  eatT = setInterval(()=>{
    i++;
    if(perfect && i >= seq.length - 1){ draw("happy"); stopEat(); return; }
    draw(seq[i % seq.length]);
  }, EAT_MS);
}
function stopEat(){ if(eatT){ clearInterval(eatT); eatT = null; } }

$("#againBtn").addEventListener("click", ()=>{      // 직전과 같은 범위로 다시
  if(state.deckIds){
    const pool = liveDrinks().filter(d=>state.deckIds.indexOf(d.id) >= 0);
    if(pool.length){ startSession(pool); return; }
  }
  startSession();
});
$("#homeBtn").addEventListener("click", ()=>go("home"));


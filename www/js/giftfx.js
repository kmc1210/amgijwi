/* 암기쥐 — 선물 상자 장면 (1.5.7 · 앱 전용 · 도트 화면)
   다운로드 100번 고마워 선물 · 세뱃돈(o.box "pouch" — 복주머니)처럼 "치즈를 선물할 때" 홈 위에 잠깐 띄운다:
   선물 상자가 위에서 통 떨어져 들썩이고 → 누르면(가만히 두면 잠시 뒤 저절로) 뚜껑이 날아가며 반짝이 →
   치즈가 솟아올라 위쪽 치즈 칸으로 하나씩 날아 들어가 숫자가 오르고 → 생일 폭죽 · 색종이(birthday.js) → 누르면 닫는다.
   치즈는 장면 전에 이미 data 에 들어가 있다(장면을 보다 앱을 꺼도 잃지 않게). 장면은 보여 주기만 한다.
   동작 줄이기를 켠 기기에서는 떨어지기 · 날아가기 없이 열린 상자와 숫자만 보여 준다 */
let giftFxOn = false;
function giftFxBusy(){ return giftFxOn; }

/* 16 × 14 도트 상자. 뚜껑(0~4행)과 몸통(5~13행)을 따로 그려 뚜껑만 날린다 */
function giftBoxSVG(){
  const O = "#4A423A", R = "#C9605A", RD = "#9E4440", G = "#F7CE66", GD = "#D9A43A";
  let lid = "", body = "";
  const px = (x, y, w, h, c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
  /* 리본 고리 둘과 매듭 */
  lid += px(3, 0, 4, 3, O) + px(9, 0, 4, 3, O) + px(4, 1, 2, 1, G) + px(10, 1, 2, 1, G) + px(7, 1, 2, 2, O) + px(7, 1, 2, 1, GD);
  /* 뚜껑 */
  lid += px(0, 2, 16, 4, O) + px(1, 3, 14, 2, R) + px(1, 3, 14, 1, "#D9776F") + px(7, 3, 2, 2, G);
  /* 몸통 */
  body += px(1, 5, 14, 9, O) + px(2, 6, 12, 7, R) + px(2, 12, 12, 1, RD) + px(7, 6, 2, 7, G) + px(7, 12, 2, 1, GD);
  return `<svg class="gfx-svg" viewBox="0 0 16 14" shape-rendering="crispEdges" aria-hidden="true"><g class="gfx-lid">${lid}</g><g>${body}</g></svg>`;
}

/* 16 × 14 도트 복주머니(세뱃돈 — closet.js 의 sebaeFxGo). 매듭 · 끈(0~4행)이 "뚜껑"이라 열면 날아간다 */
const GIFT_POUCH = [".....OOOOOO.....", "....OGGgGGGO....", ".....OOggOO.....", "......OPPO......", ".....OQPPQO.....",
  "....OOPPPPOO....", "...OPPPPPPPPO...", "..OPPPPGGPPPPO..", ".OPPPPGggGPPPPO.", ".OPPPGgYYgGPPPO.", ".OPPPPGggGPPPPO.", ".OPPPPPGGPPPPPO.", "..OQQPPPPPPQQO..", "...OOOOOOOOOO..."];
const GIFT_POUCH_PAL = {O:"#4A423A", P:"#F08AA0", Q:"#B8455F", G:"#F7CE66", g:"#D9A43A", Y:"#FFF3C4"};
function giftPouchSVG(){
  const part = (a, b)=>{
    let out = "";
    for(let y = a; y < b; y++){ const r = GIFT_POUCH[y]; for(let x = 0; x < r.length;){
      const ch = r[x]; let n = 1; while(x + n < r.length && r[x + n] === ch) n++;
      if(ch !== ".") out += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${GIFT_POUCH_PAL[ch]}"/>`;
      x += n; } }
    return out;
  };
  return `<svg class="gfx-svg" viewBox="0 0 16 14" shape-rendering="crispEdges" aria-hidden="true"><g class="gfx-lid">${part(0, 5)}</g><g>${part(5, 14)}</g></svg>`;
}

/* from → to : 치즈 칸 숫자를 어디서부터 올릴지. title · done: 상자 아래 글 두 줄(닫기 전 · 연 뒤) */
function playGiftFx(o){
  if(giftFxOn || !isDot()) return false;
  giftFxOn = true;
  const calm = reduceMotion();
  const root = document.createElement("div");
  root.id = "giftFx"; root.className = calm ? "calm" : "";
  root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", o.title.replace(/\n/g, " "));
  root.innerHTML = '<div class="gfx-stage"><div class="gfx-box">' + (o.box === "pouch" ? giftPouchSVG() : giftBoxSVG()) + '<i class="gfx-tag">' + esc(o.tag || "") + '</i></div></div>' +
    '<p class="gfx-cap"><b>' + esc(o.title).replace(/\n/g, "<br>") + '</b><span>눌러서 열어 보자츄</span></p>';
  document.body.appendChild(root);
  const box = root.querySelector(".gfx-box"), cap = root.querySelector(".gfx-cap");
  const real = $("#cheeseChip");
  let chip = null, num = null;
  if(real && real.offsetWidth){
    const r = real.getBoundingClientRect();
    chip = real.cloneNode(true); chip.removeAttribute("id"); chip.classList.add("gfx-chip"); chip.setAttribute("aria-hidden", "true");
    const cs = getComputedStyle(real);      /* 모양은 #cheeseChip 규칙에서 오므로 계산된 값을 옮긴다 */
    ["display", "alignItems", "justifyContent", "gap", "padding", "background", "border", "borderRadius", "boxShadow", "color", "font", "boxSizing"].forEach(k=>{ chip.style[k] = cs[k]; });
    chip.style.left = r.left + "px"; chip.style.top = r.top + "px"; chip.style.width = r.width + "px"; chip.style.height = r.height + "px";
    num = chip.querySelector("#cheeseN"); if(num) num.removeAttribute("id");
    root.appendChild(chip);
  }
  if(num) num.textContent = o.from;
  root.classList.add("in");
  let opened = false, done = false, autoT = setTimeout(open, calm ? 400 : 4200);
  sfx("flip");

  function open(){
    if(opened) return; opened = true; clearTimeout(autoT);
    root.classList.add("open");
    cap.innerHTML = "<b>" + esc(o.done).replace(/\n/g, "<br>") + "</b><span>눌러서 닫기</span>";
    haptic("success");
    if(calm){ if(num) num.textContent = o.to; finish(); return; }
    sfx("chu");
    /* 반짝이: 상자 위에서 도트 한 칸짜리가 사방으로 */
    const br = box.getBoundingClientRect(), cx = br.left + br.width / 2, top = br.top + br.height * .3;
    for(let i = 0; i < 10; i++){
      const s = document.createElement("i"); s.className = "gfx-spark"; s.style.left = cx + "px"; s.style.top = top + "px";
      root.appendChild(s);
      const a = -Math.PI / 2 + (i / 9 - .5) * 2.4, d = 50 + (i % 3) * 22;
      s.animate([{transform:"translate(0,0)", opacity:1}, {transform:"translate(" + Math.cos(a) * d + "px," + Math.sin(a) * d + "px)", opacity:0}],
                {duration:620, easing:"steps(6)", fill:"forwards"});
    }
    /* 치즈: 솟아올랐다가 치즈 칸으로. 칸이 안 보이면(가려 있으면) 화면 오른쪽 위로 */
    const tr = chip && chip.offsetWidth ? chip.getBoundingClientRect() : {left: window.innerWidth - 60, top: 20, width: 40, height: 30};
    const tx = tr.left + tr.width * .3, ty = tr.top + tr.height / 2 - 10;
    const N = 12, step = (o.to - o.from) / N;
    let got = 0;
    for(let i = 0; i < N; i++){
      const c = document.createElement("i"); c.className = "gfx-cheese"; c.innerHTML = cheeseSVG();
      c.style.left = (cx - 10) + "px"; c.style.top = top + "px";
      root.appendChild(c);
      const side = i % 2 ? 1 : -1, ux = side * (20 + Math.random() * 70), uy = -(70 + Math.random() * 90);
      const a = c.animate([
        {transform:"translate(0,0) scale(.6)", offset:0},
        {transform:"translate(" + ux + "px," + uy + "px) scale(1.1)", offset:.45, easing:"ease-in"},
        {transform:"translate(" + (tx - cx + 10) + "px," + (ty - top) + "px) scale(.7)", offset:1}
      ], {duration:1100, delay:200 + i * 70, easing:"cubic-bezier(.2,.7,.4,1)", fill:"forwards"});
      a.onfinish = ()=>{
        if(done) return;
        c.remove(); got++;
        if(num) num.textContent = got >= N ? o.to : Math.round(o.from + step * got);
        if(chip){ chip.classList.remove("pop"); void chip.offsetWidth; chip.classList.add("pop"); }
        if(got % 3 === 0) haptic("light");
        if(got >= N) finish();
      };
    }
  }
  function finish(){
    if(done) return;
    if(typeof playBdayParty === "function") playBdayParty();      // 폭죽 · 색종이 · 기쁜 얼굴 (birthday.js — 동작 줄이기면 안 터진다)
    autoT = setTimeout(close, calm ? 4000 : 3600);
  }
  function close(){
    if(done) return; done = true; clearTimeout(autoT);
    const n = $("#cheeseN"); if(n) n.textContent = data.closet.cheese;
    root.classList.add("out");
    setTimeout(()=>{
      root.remove(); giftFxOn = false;
      if(back && document.body.contains(back)) back.focus({preventScroll:true});
      if(o.after) o.after();
      /* 장면 때문에 미뤄 둔 새 버전 알림 · iCloud 질문을 이제 (go() 와 같은 차례) */
      if(typeof updateGo === "function") setTimeout(updateGo, 0);
      if(typeof cloudAsk === "function") setTimeout(cloudAsk, 0);
    }, calm ? 0 : 240);
  }
  root.addEventListener("click", ()=>{ if(!opened) open(); else if(root.querySelectorAll(".gfx-cheese").length === 0) close(); });
  root.addEventListener("keydown", e=>{ if(e.key === "Escape" || e.key === "Enter" || e.key === " "){ e.preventDefault(); if(!opened) open(); else if(root.querySelectorAll(".gfx-cheese").length === 0) close(); } });
  const back = document.activeElement;       // 닫으면 포커스를 돌려준다(키보드 · VoiceOver)
  root.tabIndex = -1; root.focus({preventScroll:true});
  return true;
}

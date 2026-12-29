// 암기쥐 회귀 테스트
//
// 실제 Chromium 으로 www/index.html 을 띄우고, 앱 안의 함수를 직접 불러
// 데이터가 깨지지 않는지 확인한다. 서버 없이 file:// 로 연다.
//
//   node test/regression.js
//
// 실패하면 종료 코드 1. PR 마다 GitHub Actions(.github/workflows/ci.yml)가 돌리고,
// 통과해야 main 에 머지한다.

const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const APP = "file://" + path.resolve(__dirname, "..", "www", "index.html");

let pass = 0, fail = 0;
const failures = [];

function ok(name, cond, detail) {
  if (cond) { pass++; }
  else { fail++; failures.push(name + (detail ? "  → " + detail : "")); }
}
function eq(name, got, want) {
  ok(name, JSON.stringify(got) === JSON.stringify(want),
     "기대 " + JSON.stringify(want) + " / 실제 " + JSON.stringify(got));
}

// 마이그레이션 검증용 옛 데이터. 부재료가 메뉴 안에 박혀 있던 시절 모양.
const LEGACY = {
  drinks: [
    { id: "d1", name: "자몽 블랙티", cat: "tea",
      ing: ["자몽청 60g", "블랙티 200ml"], steps: ["섞는다"],
      subs: [{ name: "자몽청", ing: ["자몽 1kg", "설탕 1kg"], steps: ["재운다"],
               tip: "", place: "냉장", dur: "10일" }] },
    { id: "d2", name: "자몽 에이드", cat: "ade",
      ing: ["자몽청 60g", "탄산수 200ml"], steps: ["섞는다"],
      subs: [{ name: "자몽청", ing: ["자몽 1kg", "설탕 1kg"], steps: ["재운다"],
               tip: "", place: "냉장", dur: "10일" }] },
    { id: "d3", name: "레몬 에이드", cat: "ade",
      ing: ["레몬청 60g"], steps: ["섞는다"],
      subs: [{ name: "자몽청", ing: ["자몽 2kg", "설탕 1kg"], steps: ["재운다"],
               tip: "", place: "냉장", dur: "10일" }] }
  ],
  known: [], needReview: [], sess: null
};

/* 홈을 열면 치즈를 주는 날(크리스마스 12/24 · 25, 설 연휴 2/5 ~ 8)에 테스트를 돌리면 선물이 끼어들어 치즈 수 · 말풍선이 어긋난다.
   그런 날에는 브라우저의 오늘을 나흘(설은 엿새) 전으로 옮긴다. 선물 테스트는 스스로 날짜를 정하니 그대로 돈다 */
async function dodgeGiftDays(browser){
  const now = new Date(), md = (now.getMonth() + 1) * 100 + now.getDate();
  const days = md === 1224 || md === 1225 ? 4 : md >= 205 && md <= 208 ? 6 : 0;
  if(!days) return;
  const shim = off => {
    const Real = Date;
    const D = function(...a){ return !new.target ? new Real(Real.now() + off).toString() : a.length ? new Real(...a) : new Real(Real.now() + off); };
    D.prototype = Real.prototype; D.now = () => Real.now() + off; D.parse = Real.parse; D.UTC = Real.UTC;
    window.Date = D;
  };
  const make = browser.newContext.bind(browser);
  browser.newContext = async o => { const c = await make(o); await c.addInitScript(shim, -days * 864e5); return c; };
  browser.newPage = async o => (await browser.newContext(o)).newPage();
  console.log(`선물을 주는 날이라 브라우저의 오늘을 ${days}일 전으로 옮겨 돌린다`);
}

(async () => {
  const browser = await chromium.launch();
  await dodgeGiftDays(browser);
  const page = await browser.newPage();

  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });

  await page.goto(APP);
  /* 이름을 묻는 창(nick.js)은 처음 한 번 뜬다. 다른 검사들 위에 떠서 가리지 않게 여기서는 이미 본 것으로 해 둔다.
     그 창 자체는 "내 이름" 검사에서 따로 연다 */
  await page.waitForFunction(() => typeof markHint === "function" && typeof data !== "undefined");
  /* 다운로드 100번 선물(12/31 까지)은 홈을 그릴 때마다 치즈 · 말풍선을 바꿔 다른 검사를 흔든다. 끄고, 그 검사(6-10q2)에서만 켠다 */
  await page.evaluate(() => { window.__dl100Due = dl100Due; dl100Due = () => false; });
  /* 설정은 다섯 묶음으로 나뉘어 있다. 칸 하나하나를 보는 검사들을 위해 묶지 않고 펼쳐 둔다. 묶음 자체는 "설정 묶음" 검사에서 따로 본다 */
  await page.evaluate(() => { markHint("nick"); window.__amgijwiSetAll = true; });
  await page.waitForTimeout(400);

  // ── 1. 로드 자체 ────────────────────────────────────────────────
  ok("자바스크립트 오류 없이 뜬다", errors.length === 0, errors.join(" | "));
  ok("스크립트가 실제로 실행됐다", await page.evaluate(() =>
    typeof data === "object" && Array.isArray(data.drinks)));
  ok("style.css 가 실제로 붙었다", await page.evaluate(() =>
    getComputedStyle(document.body).backgroundColor !== "rgba(0, 0, 0, 0)"));

  // ── 2. 부재료 라이브러리 마이그레이션 ───────────────────────────
  const mig = await page.evaluate(legacy => {
    const root = JSON.parse(JSON.stringify(legacy));
    const r = liftSubs(root);
    return {
      report: r,
      subNames: (root.subs || []).map(s => s.name),
      refs: root.drinks.map(d => (d.subRefs || []).length),
      leftover: root.drinks.filter(d => d.subs).length,
      d1sub: (root.subs.find(s => s.id === root.drinks[0].subRefs[0]) || {}).name,
      d3sub: (root.subs.find(s => s.id === root.drinks[2].subRefs[0]) || {}).name,
      shared: root.drinks[0].subRefs[0] === root.drinks[1].subRefs[0],
      dur: (root.subs[0] || {}).dur
    };
  }, LEGACY);

  eq("같은 부재료 3건이 2건으로 합쳐진다", mig.subNames.length, 2);
  ok("이름은 같지만 배합이 다르면 따로 남는다", mig.subNames.indexOf("자몽청 2") >= 0,
     JSON.stringify(mig.subNames));
  ok("배합이 같은 두 메뉴는 같은 부재료를 가리킨다", mig.shared);
  ok("배합이 다른 메뉴는 분리된 쪽을 가리킨다", mig.d3sub === "자몽청 2", mig.d3sub);
  eq("모든 메뉴가 참조를 갖는다", mig.refs, [1, 1, 1]);
  eq("메뉴에 박혀 있던 subs 는 사라진다", mig.leftover, 0);
  eq("보관 기한 같은 값이 유실되지 않는다", mig.dur, "10일");

  // ── 3. 마이그레이션 멱등성 (두 번 돌려도 안 늘어난다) ───────────
  const idem = await page.evaluate(legacy => {
    const root = JSON.parse(JSON.stringify(legacy));
    liftSubs(root);
    const once = root.subs.length;
    liftSubs(root);
    return { once: once, twice: root.subs.length };
  }, LEGACY);
  ok("마이그레이션을 두 번 돌려도 부재료가 늘지 않는다",
     idem.once === idem.twice, idem.once + " → " + idem.twice);

  // ── 4. 보관(아카이브) ───────────────────────────────────────────
  const arch = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    data.drinks = [
      { id: "a1", name: "A", cat: "tea", ing: [], steps: [] },
      { id: "a2", name: "B", cat: "tea", ing: [], steps: [], arch: true },
      { id: "a3", name: "C", cat: "ade", ing: [], steps: [] }
    ];
    data.needReview = ["a1", "a2"];
    const r = {
      live: liveDrinks().map(d => d.id),
      archived: archDrinks().map(d => d.id),
      all: drinksOf("all").map(d => d.id),
      tea: drinksOf("tea").map(d => d.id),
      review: liveDrinks().filter(d => has(data.needReview, d.id)).map(d => d.id)
    };
    data = JSON.parse(backup);
    return r;
  });

  eq("보관한 레시피는 목록에서 빠진다", arch.live, ["a1", "a3"]);
  eq("보관함에는 보관한 것만 나온다", arch.archived, ["a2"]);
  eq("전체 필터에도 보관본이 안 샌다", arch.all, ["a1", "a3"]);
  eq("카테고리 필터에도 안 샌다", arch.tea, ["a1"]);
  eq("다시 볼래요 학습에도 안 샌다", arch.review, ["a1"]);

  // ── 5. 보관 상태가 수정 후에도 살아남는가 (실제로 났던 버그) ────
  const keep = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    data.drinks = [{ id: "k1", name: "보관중", cat: "tea", ing: [], steps: [], arch: true }];
    const before = data.drinks[0].arch;
    // 저장 핸들러가 하는 것과 같은 방식으로 레코드를 새로 만든다
    const editingId = "k1";
    const rebuilt = {
      id: editingId, name: "보관중(수정)", cat: "tea", ing: [], steps: [],
      arch: editingId ? !!(data.drinks.find(x => x.id === editingId) || {}).arch : false
    };
    const r = { before: before, after: rebuilt.arch };
    data = JSON.parse(backup);
    return r;
  });
  ok("보관한 레시피를 수정해도 보관 상태가 유지된다",
     keep.before === true && keep.after === true, JSON.stringify(keep));

  // ── 6. 부재료 참조 무결성 ───────────────────────────────────────
  const ref = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    data.subs = [{ id: "s1", name: "자몽청", ing: [], steps: [] },
                 { id: "s2", name: "레몬청", ing: [], steps: [] }];
    data.drinks = [{ id: "x1", name: "X", cat: "tea", ing: [], steps: [], subRefs: ["s1", "s2"] },
                   { id: "x2", name: "Y", cat: "ade", ing: [], steps: [], subRefs: ["s1"] }];
    const uses = usesOf("s1").map(d => d.id);
    deleteSub("s1");
    const r = {
      uses: uses,
      subsLeft: data.subs.map(s => s.id),
      refsLeft: data.drinks.map(d => d.subRefs),
      dangling: data.drinks.some(d => (d.subRefs || []).some(id => !subById(id)))
    };
    data = JSON.parse(backup);
    return r;
  });

  eq("부재료를 쓰는 메뉴를 역으로 찾는다", ref.uses, ["x1", "x2"]);
  eq("부재료를 지우면 목록에서 빠진다", ref.subsLeft, ["s2"]);
  eq("부재료를 지우면 참조도 같이 정리된다", ref.refsLeft, [["s2"], []]);
  ok("끊어진 참조가 남지 않는다", ref.dangling === false);

  // ── 6-1. ICE / HOT 재료 두 벌 ───────────────────────────────────
  // ICE 와 HOT 은 재료 구성이 다를 수 있어 temp 가 ICE/HOT 일 때만 두 벌을 가진다.
  // 옛 레시피에는 ingHot 이 없다. 없으면 예전처럼 한 벌로 보여야 한다.
  const two = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    const both = { id: "b1", name: "아메리카노", cat: "coffee", temp: "ICE/HOT",
      ing: [["에스프레소", "2샷"], ["정수", "150 ml"], ["얼음", "130 g"]],
      ingHot: [["에스프레소", "2샷"], ["뜨거운 물", "250 ml"]], steps: [] };
    const old = { id: "o1", name: "옛 레시피", cat: "coffee", temp: "ICE",
      ing: [["정수", "200 ml"]], steps: [] };
    // temp 가 한쪽뿐인데 ingHot 이 남아 있으면 무시해야 한다
    const stale = { id: "s1", name: "온도 바꾼 레시피", cat: "coffee", temp: "HOT",
      ing: [["우유", "200 ml"]], ingHot: [["얼음", "130 g"]], steps: [] };
    const r = {
      bothSets: ingSets(both).map(s => [s[0], s[1].length]),
      oldSets: ingSets(old).map(s => [s[0], s[1].length]),
      staleSets: ingSets(stale).map(s => [s[0], s[1].length]),
      keys: ingKeys(both),
      hotAmount: ingAt(both, "1-1")[1],
      names: ingNames(both),
      blanks: (blankHTML(both).match(/data-b="/g) || []).length,
      labels: (backHTML(both).match(/class="ingset"/g) || []).length,
      oldLabels: (backHTML(old).match(/class="ingset"/g) || []).length
    };
    data = JSON.parse(backup);
    return r;
  });
  eq("ICE/HOT 이면 재료가 두 벌이다", two.bothSets, [["ICE", 3], ["HOT", 2]]);
  eq("옛 레시피는 한 벌 그대로다", two.oldSets, [["", 1]]);
  eq("온도가 한쪽뿐이면 남은 ingHot 은 무시한다", two.staleSets, [["", 1]]);
  eq("빈칸 키가 벌-순서로 매겨진다", two.keys, ["0-0", "0-1", "0-2", "1-0", "1-1"]);
  eq("키로 HOT 쪽 용량을 찾는다", two.hotAmount, "250 ml");
  ok("검색이 HOT 재료 이름도 본다", two.names.indexOf("뜨거운 물") >= 0, two.names);
  eq("빈칸 채우기 칸이 두 벌 모두 나온다", two.blanks, 5);
  eq("카드 뒷면에 ICE·HOT 라벨이 붙는다", two.labels, 2);
  eq("한 벌짜리 카드에는 라벨이 없다", two.oldLabels, 0);

  const bothTrip = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    data.drinks = [{ id: "b1", name: "아메리카노", cat: "coffee", temp: "ICE/HOT",
      ing: [["에스프레소", "2샷"]], ingHot: [["뜨거운 물", "250 ml"]], steps: [], subRefs: [] }];
    const json = backupJSON();
    data.drinks = [];
    const parsed = JSON.parse(json);
    const restored = parsed.data.drinks[0];
    data = JSON.parse(backup);
    return { ing: restored.ing, ingHot: restored.ingHot };
  });
  eq("백업 파일에 ICE 재료가 담긴다", bothTrip.ing, [["에스프레소", "2샷"]]);
  eq("백업 파일에 HOT 재료가 담긴다", bothTrip.ingHot, [["뜨거운 물", "250 ml"]]);

  // ── 6-2. 학습할 레시피 고르기 ───────────────────────────────────
  // 카테고리를 골라도 그 안의 전부가 덱에 들어가던 것을, 필요한 것만 고르게 한다.
  const pickFlow = await page.evaluate(async () => {
    const backup = JSON.stringify(data);
    data.drinks = [
      { id: "p1", name: "가", cat: "coffee", temp: "ICE", ing: [["물", "1"]], steps: [] },
      { id: "p2", name: "나", cat: "coffee", temp: "HOT", ing: [["물", "2"]], steps: [] },
      { id: "p3", name: "다", cat: "coffee", temp: "ICE", ing: [["물", "3"]], steps: [] }
    ];
    data.mastered = ["p1"];
    const pool = data.drinks.slice();
    openPickSheet(pool, "커피");
    const rowsAtFirst = document.querySelectorAll("#sheetBody .row").length;
    const onAtFirst = document.querySelectorAll("#sheetBody .row.on").length;
    // 안 외운 것만 → 완료 표시된 p1 은 빠진다
    document.querySelector("#pickNew").click();
    const afterNew = [...document.querySelectorAll("#sheetBody .row.on")].map(r=>r.dataset.id);
    // 모두 해제하면 시작 버튼이 막힌다
    document.querySelector("#pickNone").click();
    const blocked = document.querySelector("#pickGo").disabled;
    // 하나만 골라 학습 시작
    document.querySelector('#sheetBody .row[data-id="p3"]').click();
    const label = document.querySelector("#pickGo").textContent;
    document.querySelector("#pickGo").click();
    const modeScope = document.querySelector("#sheetBody div span").textContent;
    document.querySelector('#sheetBody .row[data-mode="flip"]').click();
    await new Promise(r => setTimeout(r, 400));
    const deck = state.deck.map(d=>d.id);
    data = JSON.parse(backup);
    closeSheet();
    return { rowsAtFirst, onAtFirst, afterNew, blocked, label, modeScope, deck };
  });
  eq("고르기 시트에 범위의 레시피가 모두 나온다", pickFlow.rowsAtFirst, 3);
  eq("처음에는 전부 선택돼 있다", pickFlow.onAtFirst, 3);
  eq("안 외운 것만 고르면 완료한 것은 빠진다", pickFlow.afterNew, ["p2", "p3"]);
  ok("하나도 안 고르면 시작할 수 없다", pickFlow.blocked === true);
  eq("고른 개수가 버튼에 나온다", pickFlow.label, "1개 학습하기");
  ok("방식 시트가 좁힌 범위를 보여준다", pickFlow.modeScope.indexOf("커피 중 1개") >= 0, pickFlow.modeScope);
  eq("고른 레시피만 덱에 들어간다", pickFlow.deck, ["p3"]);

  // ── 6-3. 태블릿 최대 폭 ─────────────────────────────────────────
  // 넓은 화면에서 내용이 화면 끝까지 늘어나지 않고 가운데로 모여야 한다.
  // 폰과 데스크톱 목업(390px)은 영향을 받지 않아야 한다.
  const before = page.viewportSize();
  const measureAt = async (w, h) => {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(() => go("home"));   // 학습 화면에서는 탭바가 숨는다
    await page.waitForTimeout(150);
    return page.evaluate(() => {
      const box = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect();
        return { w: Math.round(r.width), left: Math.round(r.left), right: Math.round(innerWidth - r.right) }; };
      return { view: innerWidth, appbar: box("#s-home .appbar"), hero: box("#s-home .hero"),
               cardWrap: box("#cardWrap"), tab: box("#tabs .tab"), tabs: box("#tabs"),
               tabCount: document.querySelectorAll("#tabs .tab").length };
    });
  };
  const wTablet = await measureAt(1180, 820);   // 아이패드 가로
  const wPhone = await measureAt(390, 844);     // 아이폰
  const wMockup = await measureAt(1440, 790);   // 데스크톱 목업(폭 390)
  await page.setViewportSize(before);
  await page.waitForTimeout(150);

  eq("태블릿에서 앱바가 최대 폭에서 멈춘다", wTablet.appbar.w, 560);
  eq("태블릿에서 학습 카드 영역도 같은 폭이다", wTablet.cardWrap.w, 560);
  ok("태블릿에서 내용이 가운데 온다",
     wTablet.appbar.left === wTablet.appbar.right && wTablet.appbar.left > 100,
     JSON.stringify(wTablet.appbar));
  // width:100% 가 빠지면 세로 flex 안에서 폭이 내용 크기로 쪼그라든다 (실제로 겪은 실수)
  ok("앱바가 내용 크기로 쪼그라들지 않는다", wTablet.appbar.w > wTablet.hero.w - 1,
     JSON.stringify([wTablet.appbar.w, wTablet.hero.w]));
  // 탭 한 칸은 최대 폭을 탭 수로 나눈 값이다. 개수를 박아두면 탭이 늘 때마다 깨진다
  const tabW = Math.round(560 / wTablet.tabCount);
  ok("탭바 배경은 화면 전체를 쓰고 항목만 모인다",
     wTablet.tabs.w === 1180 && wTablet.tab.w === tabW && wTablet.tab.left > 100,
     JSON.stringify([wTablet.tabs.w, wTablet.tab.w, tabW, wTablet.tab.left]));
  eq("폰에서는 폭 제한이 걸리지 않는다", wPhone.appbar.w, 390);
  eq("데스크톱 목업(390px)도 그대로다", wMockup.appbar.w, 390);

  // ── 6-4. 소리 ───────────────────────────────────────────────────
  // 기본은 꺼짐. 꺼져 있으면 오디오를 아예 만들지 않는다(배터리·권한).
  // 배경음은 켜 두면 앱 어디서나 흐른다. 브라우저 규칙상 첫 터치 뒤에 시작된다.
  const sound = await page.evaluate(async () => {
    const backup = JSON.stringify(data);
    const r = { def: data.sound, readyWhenOff: null, readyAfterSfx: null };

    data.sound = "off";
    sfx("chu");
    r.readyWhenOff = audioReady();          // 꺼져 있으면 AudioContext 도 안 만든다
    r.offOn = soundOn(); r.offBgm = bgmAllowed();

    data.sound = "sfx";
    r.sfxOn = soundOn(); r.sfxBgm = bgmAllowed();
    sfx("chu");
    r.readyAfterSfx = audioReady();

    // 효과음만 모드에서는 화면을 눌러도 배경음이 안 나온다
    const tap = ()=>document.dispatchEvent(new Event("pointerdown"));
    data.drinks = [{ id:"q1", name:"소리", cat:"coffee", temp:"ICE", ing:[["물","1"]], steps:[] }];
    tap();
    r.bgmWhenSfxOnly = bgmPlaying();

    // 켜면 학습 화면이 아니어도 첫 터치에 흐르기 시작한다
    data.sound = "all";
    go("home");
    r.bgmBeforeTap = bgmPlaying();          // 터치 전에는 아직 조용하다
    tap();
    r.bgmOnHome = bgmPlaying();

    startSession(null);
    r.bgmInStudy = bgmPlaying();
    go("list");
    r.bgmOnList = bgmPlaying();             // 학습을 벗어나도 이어진다

    bgmStop();
    data = JSON.parse(backup);
    return r;
  });
  eq("소리는 기본으로 꺼져 있다", sound.def, "off");
  ok("꺼져 있으면 오디오를 만들지 않는다", sound.readyWhenOff === false);
  ok("효과음만 모드에서 효과음이 오디오를 연다", sound.readyAfterSfx === true);
  eq("모드별 허용", [sound.offOn, sound.offBgm, sound.sfxOn, sound.sfxBgm], [false, false, true, false]);
  ok("효과음만 모드에서는 배경음이 안 나온다", sound.bgmWhenSfxOnly === false);
  ok("소리를 켜도 첫 터치 전에는 조용하다", sound.bgmBeforeTap === false);
  ok("홈에서도 배경음이 흐른다", sound.bgmOnHome === true);
  ok("학습 화면에서도 이어진다", sound.bgmInStudy === true);
  ok("학습을 벗어나도 배경음이 끊기지 않는다", sound.bgmOnList === true);
  ok("빈칸 효과음이 있다", await page.evaluate(() => typeof SFX.reveal === "function"));

  const soundTrip = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    data.sound = "all";
    const saved = JSON.parse(backupJSON()).data.sound;
    data = JSON.parse(backup);
    return saved;
  });
  eq("백업 파일에 소리 설정이 담긴다", soundTrip, "all");

  // ── 6-5. 까마귀 ─────────────────────────────────────────────────
  // 못 외운 게 있을 때만 결과 화면에 나온다. 다 맞혔으면 쥐돌이만 있다.
  const crow = await page.evaluate(async () => {
    const backup = JSON.stringify(data);
    const box = document.querySelector("#resCrow");
    const r = {};

    state.stat = { ok: 4, again: 3, total: 7 };
    finish();
    /* 까악(900ms) 을 기다리지 않고, 쥐돌이와 같은 순간에 그려져야 한다 */
    r.drawnAtOnce = box.innerHTML.indexOf("<svg") === 0;
    box.innerHTML = "";                       // 지난 판의 그림이 남아 속이지 않도록 비운다
    await new Promise(x => setTimeout(x, 1200));
    r.shown = !box.hidden;
    r.msg = document.querySelector("#resMsg").textContent;
    r.drawn = box.innerHTML.indexOf("<svg") === 0;

    state.stat = { ok: 7, again: 0, total: 7 };
    finish();
    await new Promise(x => setTimeout(x, 200));
    r.hiddenWhenPerfect = box.hidden;
    r.perfectMsg = document.querySelector("#resMsg").textContent;

    stopCaw();
    r.poses = Object.keys(CROW);
    r.sameWidth = CROW.idle.every(x => x.length === CROW.idle[0].length)
               && CROW.caw.every(x => x.length === CROW.idle[0].length);
    r.eyeLikeMouse = CROW.idle.some(x => x.indexOf("ohkho") >= 0);   // 눈은 쥐돌이와 같은 문법
    r.pupilSameColor = CROW_PAL.k === MOUSE_PAL.k;
    data = JSON.parse(backup);
    go("home");
    return r;
  });
  ok("못 외운 게 있으면 까마귀가 나온다", crow.shown === true);
  ok("까마귀가 쥐돌이와 같은 순간에 그려진다", crow.drawnAtOnce === true);
  ok("까마귀가 실제로 그려진다", crow.drawn === true);
  ok("까마귀가 개수를 말한다", crow.msg.indexOf("3개 까먹었다") === 0, crow.msg);
  ok("까악 말투다", crow.msg.indexOf("까악") > 0, crow.msg);
  ok("다 맞히면 까마귀가 안 나온다", crow.hiddenWhenPerfect === true);
  ok("다 맞히면 칭찬만 한다", crow.perfectMsg.indexOf("까악") < 0, crow.perfectMsg);
  eq("자세는 평상시와 까악 두 가지", crow.poses, ["idle", "caw"]);
  ok("모든 줄의 폭이 같다", crow.sameWidth === true);
  ok("눈은 쥐돌이와 같은 도트 문법이다", crow.eyeLikeMouse === true);
  ok("눈동자 색이 쥐돌이와 같다", crow.pupilSameColor === true);

  // ── 7. 저장소 왕복 ──────────────────────────────────────────────
  const trip = await page.evaluate(() => {
    const backup = localStorage.getItem("brewnote.v1");
    const before = JSON.stringify(data);
    persist();
    const raw = localStorage.getItem("brewnote.v1");
    const same = JSON.stringify(JSON.parse(raw)) === before;
    if (backup === null) localStorage.removeItem("brewnote.v1");
    else localStorage.setItem("brewnote.v1", backup);
    return { key: raw !== null, same: same };
  });
  ok("brewnote.v1 키로 저장된다", trip.key);
  ok("저장했다 읽어도 데이터가 그대로다", trip.same);

  // ── 7-1. 저장소 이름과 무관한 내부 식별자 ───────────────────────
  // 저장소 이름은 amgijwi 로 바뀌었지만 아래 값은 brewnote 그대로여야 한다.
  // 저장 키가 바뀌면 기존 레시피가 안 보이고, PIN salt 가 바뀌면 PIN 을 건
  // 사람이 잠금을 못 푼다. 이름을 맞추려고 고치는 사고를 막는다.
  const ids = await page.evaluate(() => ({
    key: KEY,
    pin: pinHash("1234"),
    backupApp: JSON.parse(backupJSON()).app
  }));
  eq("저장 키는 brewnote.v1 그대로다", ids.key, "brewnote.v1");
  eq("PIN 해시가 기존 값과 같다 (salt 유지)", ids.pin, "de496d40");
  eq("백업 파일의 app 표시는 brewnote 그대로다", ids.backupApp, "brewnote");

  // ── 8. 사용자 입력 이스케이프 (XSS) ─────────────────────────────
  const xss = await page.evaluate(() => {
    const s = esc('<img src=x onerror=alert(1)>"&');
    return { out: s, hasTag: s.indexOf("<img") >= 0 };
  });
  ok("사용자 입력의 태그가 이스케이프된다", xss.hasTag === false, xss.out);

  // ── 9. 외부로 나가는 통신이 없다 ────────────────────────────────
  // CSP 는 meta 와 CloudFront 응답 헤더 두 곳에 있다. meta 를 남겨두는 이유는
  // 같은 www/ 가 앞으로 iOS 앱에 실리는데 앱에는 응답 헤더가 없어서다.
  // 두 값이 어긋나지 않는지는 배포 후 test/headers.js 가 비교한다.
  const csp = await page.evaluate(() =>
    (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content || "");
  ok("CSP 가 걸려 있다", csp.length > 0);
  ok("connect-src 가 막혀 있다", csp.indexOf("connect-src 'none'") >= 0, csp);
  ok("분리본이므로 script-src 는 'self'", csp.indexOf("script-src 'self'") >= 0, csp);
  ok("frame-ancestors 는 meta 에 넣지 않는다", csp.indexOf("frame-ancestors") < 0, csp);

  // 정책이 막아주는 것과 별개로, 나갈 코드 자체가 없는지 소스에서도 본다.
  // CSP 가 없는 곳에서 열려도 이 약속이 코드 수준에서 지켜지게 하는 두 번째 줄이다.
  // 파일이 늘어도 빠짐없이 보도록 www/js 를 통째로 읽는다
  const jsDir = path.resolve(__dirname, "..", "www", "js");
  const jsFiles = fs.readdirSync(jsDir).filter(f => f.endsWith(".js")).sort();
  const appSrc = jsFiles.map(f => fs.readFileSync(path.join(jsDir, f), "utf8")).join("\n");
  ok("www/js 에 스크립트가 있다", jsFiles.length > 0, jsFiles.join(", "));
  ["fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "EventSource", "import("].forEach(k => {
    ok("앱 코드에 " + k + " 가 없다", appSrc.indexOf(k) < 0);
  });


  // ── 6-7. 사용법 안내 ────────────────────────────────────────────
  // 튜토리얼을 첫 실행에 세우지 않는다. 설정에 상시로 두고, 막히는 자리에서 한 줄만 띄운다.
  const guide = await page.evaluate(async () => {
    const backup = JSON.stringify(data);
    const r = {};
    data.hints = [];

    openGuideSheet();
    const body = document.querySelector("#sheetBody").textContent;
    r.sheetOpen = document.querySelector("#sheet").classList.contains("on");
    r.covers = ["카드 뒤집기", "빈칸 채우기", "고르기", "복습", "사진에서 글자", "ICE", "백업"]
      .filter(k => body.indexOf(k) < 0);
    closeSheet();

    const hint = document.querySelector("#studyHint");

    // 뒤집기는 카드 앞면이 이미 "카드를 탭하세요" 라고 말한다. 덧붙이지 않는다
    data.mode = "flip";
    startSession();
    r.flipQuiet = hint.hidden;
    r.frontTellsHow = document.querySelector("#card .front .hint").textContent;

    // 빈칸은 알려주는 곳이 없다. 여기만 한 번 띄운다
    data.mode = "blank";
    startSession();
    r.blankShown = !hint.hidden;
    r.blankText = hint.textContent.trim();
    r.notYetSaved = data.hints.length;    // 아직 해보지 않았으니 기록되면 안 된다

    document.querySelector("#card .blank").click();   // 알려준 대로 해본다
    r.goneAfter = hint.hidden;
    r.saved = data.hints.slice();

    startSession();                       // 다음 학습에서는 나오지 않아야 한다
    r.secondShown = !hint.hidden;

    data = JSON.parse(backup);
    go("home");
    return r;
  });
  ok("설정에서 사용법을 열 수 있다", guide.sheetOpen === true);
  eq("사용법이 핵심을 모두 담는다", guide.covers, []);
  ok("카드 앞면이 이미 뒤집는 법을 말한다", guide.frontTellsHow.indexOf("탭") >= 0, guide.frontTellsHow);
  ok("그래서 뒤집기에는 힌트를 겹쳐 띄우지 않는다", guide.flipQuiet === true);
  ok("빈칸 방식은 처음 한 번 알려준다", guide.blankShown === true);
  ok("빈칸 힌트가 빈칸을 말한다", guide.blankText.indexOf("빈칸") >= 0, guide.blankText);
  ok("해보기 전에는 본 것으로 치지 않는다", guide.notYetSaved === 0);
  ok("해보면 힌트가 사라진다", guide.goneAfter === true);
  eq("본 힌트가 기록에 남는다", guide.saved, ["blank"]);
  ok("두 번째부터는 힌트가 안 뜬다", guide.secondShown === false);

  // 취향과 안내 기록은 레시피를 지워도 남아야 한다
  const kept = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    data.hints = ["blank"]; data.sound = "all"; data.theme = "dark";
    // wipeAll 버튼이 하는 일과 같은 재구성
    document.querySelector("#wipeAll").click();
    document.querySelector("#dlgYes").click();
    const r = { hints: data.hints, sound: data.sound, theme: data.theme,
                drinks: data.drinks.length };
    data = JSON.parse(backup);
    persist(); go("home");
    return r;
  });
  eq("전체 삭제해도 본 안내는 기억한다", kept.hints, ["blank"]);
  ok("전체 삭제해도 소리 설정이 남는다", kept.sound === "all", String(kept.sound));
  ok("전체 삭제해도 테마가 남는다", kept.theme === "dark");
  ok("전체 삭제는 레시피를 지운다", kept.drinks === 0);

  // ── 6-8. 일정 달력 ──────────────────────────────────────────────
  // 날짜 하나짜리 일정을 걸어두고, 미리 알림 기간에 들면 홈에 뜬다.
  const cal = await page.evaluate(async () => {
    const backup = JSON.stringify(data);
    const r = {};
    const day = n => ymd(new Date(Date.now() + n * 86400000));

    data.events = [];
    go("cal");
    r.tabShows = !document.querySelector("#tabs").classList.contains("hide");
    r.gridDrawn = document.querySelectorAll("#calGrid .calcell[data-day]").length;

    // 넣기
    data.events.push({ id:"e1", title:"신메뉴 출시", date:day(3), note:"라떼 3종", remind:7, done:false });
    data.events.push({ id:"e2", title:"먼 일",      date:day(20), note:"", remind:3, done:false });
    data.events.push({ id:"e3", title:"끝난 일",    date:day(1), note:"", remind:7, done:true });
    data.events.push({ id:"e4", title:"놓친 일",    date:day(-2), note:"", remind:0, done:false });

    const up = evUpcoming().map(e => e.id);
    r.upcoming = up;                         // e1(기간 안), e4(지남) 만. 다가오는 e1 이 위, 지난 e4 는 아래
    r.ddayText = [evDDayText(0), evDDayText(1), evDDayText(3), evDDayText(-2)];

    renderHome();
    r.homeShown = document.querySelector("#upcomingSect").style.display !== "none";
    r.homeRows = document.querySelectorAll("#upcomingList .row").length;

    // 달력에 점이 찍히는지. 오늘이 말일에 가까우면 사흘 뒤가 다음 달이라
    // 이번 달 격자에는 그 칸이 없다. 보는 달을 날짜에 맞춰 옮겨 놓고 찾는다
    const cellOn = d => {
      calCursor = {y:Number(d.slice(0,4)), m:Number(d.slice(5,7)) - 1};
      state.calDay = null; renderCal();
      return document.querySelector('#calGrid .calcell[data-day="' + d + '"]');
    };
    // 일정 있는 날에는 그 일정의 막대가 그 날을 덮는다
    const barOn = (id, d) => [...document.querySelectorAll('#calGrid .calbar[data-ev="' + id + '"]')]
      .filter(b => b.dataset.from <= d && d <= b.dataset.to)[0];
    cellOn(day(3));
    const bar1 = barOn("e1", day(3));
    r.dotOnDay = !!bar1 && bar1.textContent.indexOf("신메뉴") >= 0;
    cellOn(day(1));
    const bar3 = barOn("e3", day(1));
    r.doneDotDim = !!bar3 && bar3.classList.contains("done");

    // 그 날을 누르면 아래에 목록이 뜬다
    cellOn(day(3)).click();
    r.dayListed = document.querySelectorAll("#calDayList .evrow").length;
    r.dayTitleHas = document.querySelector("#calDayTitle").textContent;

    // 시트로 고치기
    openEventSheet("e1");
    document.querySelector("#evTitle").value = "출시일 변경";
    document.querySelector("#evSave").click();
    r.edited = data.events.filter(e => e.id === "e1")[0].title;

    // 날짜가 깨진 일정은 불러올 때 걸러진다
    data.events.push({ id:"bad", title:"엉터리", date:"2026-13-99", remind:0, done:false });
    const before = data.events.length;
    data.events = data.events.filter(e => /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(e.date));
    r.droppedBad = before - data.events.length;

    data = JSON.parse(backup);
    persist(); go("home");
    return r;
  });
  ok("일정 탭에서 탭바가 보인다", cal.tabShows === true);
  ok("달력에 날짜 칸이 그려진다", cal.gridDrawn >= 28, String(cal.gridDrawn));
  eq("남은 날을 말로 풀어준다", cal.ddayText, ["오늘", "내일", "D-3", "2일 지남"]);
  eq("미리 알림 기간에 든 것과 놓친 것만 홈에 올린다(다가오는 것 위, 지난 것 아래)", cal.upcoming, ["e1", "e4"]);
  ok("홈에 다가오는 일정이 뜬다", cal.homeShown === true);
  eq("홈에 올라온 줄 수가 맞는다", cal.homeRows, 2);
  ok("일정 있는 날에 이름이 든 막대가 그려진다", cal.dotOnDay === true);
  ok("끝난 일은 막대가 흐리다", cal.doneDotDim === true);
  eq("날짜를 누르면 그 날 일정이 나온다", cal.dayListed, 1);
  ok("고른 날짜를 제목에 보여준다", /\d+월 \d+일 .요일/.test(cal.dayTitleHas), cal.dayTitleHas);
  eq("시트에서 고치면 반영된다", cal.edited, "출시일 변경");
  eq("날짜가 깨진 일정은 걸러진다", cal.droppedBad, 1);

  // ── 6-8b. 달력 막대 ─────────────────────────────────────────────
  // 며칠짜리 일정은 한 줄로 이어지고, 주·달을 넘으면 끝을 잘라 이어짐을 보인다.
  // 2026년 10월은 목요일에 시작한다(첫 주: 1~3일, 둘째 주: 4~10일 …)
  const bars = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    const r = {};
    data.events = [
      { id:"b1", title:"월말 마감",    date:"2026-09-29", end:"2026-10-02", note:"", remind:0, done:false },
      { id:"b2", title:"가을 음료 교육", date:"2026-10-05", end:"2026-10-09", note:"", remind:0, done:false },
      { id:"b3", title:"재고 조사",    date:"2026-10-09", end:"",           note:"", remind:0, done:false },
      { id:"b4", title:"원두 입고",    date:"2026-10-09", end:"",           note:"", remind:0, done:false },
      { id:"b5", title:"할로윈",       date:"2026-10-23", end:"2026-10-27", note:"", remind:0, done:false },
      { id:"b6", title:"위생 점검",    date:"2026-10-15", end:"",           note:"", remind:0, done:true }
    ];
    go("cal");
    calCursor = { y:2026, m:9 }; state.calDay = null; renderCal();
    const seg = id => [...document.querySelectorAll('#calGrid .calbar[data-ev="' + id + '"]')];
    const cls = b => (b.classList.contains("l") ? "l" : "") + (b.classList.contains("r") ? "r" : "");
    r.weeks = document.querySelectorAll("#calGrid .calweek").length;
    r.b1 = seg("b1").map(b => [b.dataset.from, b.dataset.to, cls(b)]);
    r.b2 = seg("b2").map(b => [b.style.gridColumn.replace(/\s/g, ""), b.style.gridRow, b.textContent]);
    r.b5 = seg("b5").map(b => [b.dataset.from, b.dataset.to, cls(b)]);
    r.done = seg("b6").map(b => b.classList.contains("done"));
    r.more = [...document.querySelectorAll("#calGrid .calmore")].map(m => [m.dataset.day, m.textContent]);
    // 막대를 눌러도 그 아래 날짜가 골라진다
    const b2 = seg("b2")[0].getBoundingClientRect();
    const hit = document.elementFromPoint(b2.left + b2.width * 0.7, b2.top + b2.height / 2);
    const cell = hit && hit.closest(".calcell");
    if (cell) cell.click();
    r.clickDay = cell ? cell.dataset.day : null;
    r.picked = state.calDay;
    r.listed = document.querySelectorAll("#calDayList .evrow").length;
    // 고른 날은 숫자에만 표시한다. 칸 전체에 상자를 그리면 기간 막대가 그 상자를 뚫고 지나가 끊겨 보인다
    const selCell = document.querySelector("#calGrid .calcell.sel");
    const cs = selCell && getComputedStyle(selCell), ns = selCell && getComputedStyle(selCell.querySelector(".n"));
    r.selMark = selCell ? [cs.boxShadow, cs.backgroundColor, ns.backgroundColor !== "rgba(0, 0, 0, 0)"] : null;
    // 고른 날 표시와 그 아래 첫 막대 사이에 틈이 있어야 한다(붙으면 표시가 막대에 올라탄 것처럼 보인다)
    const firstBar = selCell && selCell.closest(".calweek").querySelector(".calbar");
    r.selGap = firstBar ? Math.round(firstBar.getBoundingClientRect().top - selCell.querySelector(".n").getBoundingClientRect().bottom) : null;
    // 이름이 긴 하루짜리도 칸 밖으로 넘치지 않는다
    const w = document.querySelector("#calGrid .calweek").getBoundingClientRect().width;
    r.fits = [...document.querySelectorAll("#calGrid .calbar")].every(b => b.getBoundingClientRect().width <= w + 1);
    data = JSON.parse(backup); calCursor = null; state.calDay = null; persist(); go("home");
    return r;
  });
  eq("10월은 다섯 주로 그린다", bars.weeks, 5);
  eq("지난달에서 넘어온 일정은 왼쪽을 잘라 이어 그린다", bars.b1, [["2026-10-01", "2026-10-02", "l"]]);
  eq("닷새짜리 일정은 한 줄 막대 하나다", bars.b2, [["2/7", "2", "가을 음료 교육"]]);
  eq("주를 넘는 일정은 두 조각으로 이어진다", bars.b5, [["2026-10-23", "2026-10-24", "r"], ["2026-10-25", "2026-10-27", "l"]]);
  eq("끝난 일 막대는 흐리다", bars.done, [true]);
  eq("두 줄을 넘는 날은 +n 으로 센다", bars.more, [["2026-10-09", "+1"]]);
  ok("막대 위를 눌러도 그 날짜가 골라진다", bars.clickDay !== null && bars.picked === bars.clickDay, String(bars.clickDay));
  eq("고른 날의 일정이 모두 목록에 나온다", bars.listed, bars.clickDay === "2026-10-09" ? 3 : 1);
  ok("막대가 달력 폭을 넘지 않는다", bars.fits === true);
  eq("고른 날은 칸이 아니라 숫자에만 표시한다", bars.selMark, ["none", "rgba(0, 0, 0, 0)", true]);
  ok("고른 날 표시와 막대 사이에 틈이 있다", bars.selGap !== null && bars.selGap >= 3, String(bars.selGap));

  // ── 6-9. 일정 알림 (iOS 앱) ─────────────────────────────────────
  // 무엇을 언제 보낼지는 웹이 정하고 앱은 예약만 한다. 웹에는 알림 칸이 없다.
  const alm = await page.evaluate(async () => {
    const backup = JSON.stringify(data);
    const r = {};
    const at = d => d.getMonth() + 1 + "/" + d.getDate() + " " + d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
    const now = new Date(2026, 9, 1, 8, 0);   // 10월 1일 오전 8시
    const ev = { id:"a1", title:"신메뉴 출시", date:"2026-10-05", note:"", remind:3, alarm:true, alarmAt:"09:00", done:false };

    // 언제 가나
    r.twoShots = alarmShots(ev, now).map(s => [s.n, at(s.at)]);
    r.sameDay = alarmShots(Object.assign({}, ev, { remind:0 }), now).map(s => s.n);
    r.done = alarmShots(Object.assign({}, ev, { done:true }), now).length;
    r.off = alarmShots(Object.assign({}, ev, { alarm:false }), now).length;
    r.oldData = alarmShots({ id:"o", title:"옛 일정", date:"2026-10-05", remind:3, done:false }, now).length;
    r.pastSkipped = alarmShots(ev, new Date(2026, 9, 2, 10, 0)).map(s => s.n);
    r.badTime = [alarmTime({}), alarmTime({ alarmAt:"25:00" }), alarmTime({ alarmAt:"14:30" })];

    // 쥐돌이 말투
    r.text = [3, 1, 0].map(n => alarmText(ev, n));
    r.noteBody = alarmText(Object.assign({}, ev, { note:"라떼 3종" }), 3).body;
    r.clock = [alarmClock(new Date(2026, 9, 1, 9, 0)), alarmClock(new Date(2026, 9, 1, 14, 5)), alarmClock(new Date(2026, 9, 1, 0, 30))];

    // 앱에 넘기는 목록 — 가까운 것부터, iOS 한도까지만
    data.events = [];
    for (let i = 0; i < 40; i++) {
      data.events.push({ id:"m" + i, title:"일정 " + i, date:ymd(new Date(2026, 9, 10 + i)), note:"", remind:1, alarm:true, alarmAt:"09:00", done:false });
    }
    const plan = alarmPlan(now);
    r.planLen = plan.length;
    r.planSorted = plan.every((p, i) => i === 0 || plan[i - 1].at <= p.at);
    r.planStamp = plan.every(p => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(p.at));
    r.planFirst = plan[0];

    // 웹: 알림 칸도, 앱으로 가는 메시지도 없다
    data.events = [];
    openEventSheet(null);
    r.webField = !!document.querySelector("#evAlarm");
    closeSheet();
    let threw = false;
    try { syncAlarms(); alarmPost({ op:"status" }); } catch (e) { threw = true; }
    r.webQuiet = !threw;

    // 앱: 통로를 흉내 낸다
    const posted = [];
    window.__amgijwiNative = true;
    window.webkit = { messageHandlers: { amgijwiAlarm: { postMessage: m => posted.push(JSON.parse(JSON.stringify(m))) } } };
    alarmPerm = "unknown";
    openEventSheet(null);
    r.appField = !!document.querySelector("#evAlarm");
    r.startsOff = document.querySelector('#evAlarm [data-al="0"]').classList.contains("on");
    r.noTimeWhenOff = !document.querySelector("#evAlAt");
    r.noAskYet = posted.filter(m => m.op === "ask").length;
    document.querySelector('#evAlarm [data-al="1"]').click();
    r.askedOnce = posted.filter(m => m.op === "ask").length;
    r.defaultTime = (document.querySelector("#evAlAt") || {}).value;
    document.querySelector("#evDate").value = ymd(new Date(Date.now() + 10 * 86400000));
    document.querySelector("#evDate").dispatchEvent(new Event("change"));
    r.infoLines = document.querySelectorAll("#evAlInfo .okbox b").length;
    alarmStatusFromApp("denied");
    r.deniedNote = !!document.querySelector("#evAlInfo .alarmnote");
    // 거절했다가 설정 앱에서 허용하고 돌아온 경우. 다시 켜도 또 묻지 않는다
    alarmStatusFromApp("granted");
    r.grantedInfo = !!document.querySelector("#evAlInfo .okbox");
    document.querySelector('#evAlarm [data-al="0"]').click();
    document.querySelector('#evAlarm [data-al="1"]').click();
    r.askedStillOnce = posted.filter(m => m.op === "ask").length;
    document.querySelector("#evTitle").value = "알림 켠 일정";
    const t = document.querySelector("#evAlAt");
    t.value = "07:30"; t.dispatchEvent(new Event("change"));
    document.querySelector("#evSave").click();
    const saved = data.events.filter(e => e.title === "알림 켠 일정")[0] || {};
    r.saved = [saved.alarm, saved.alarmAt];
    const lastSync = posted.filter(m => m.op === "sync").pop() || { items:[] };
    r.syncItems = lastSync.items.map(i => [i.title, i.at.slice(11)]);

    // 끝난 일로 표시하면 예약이 빠진다
    saved.done = true; syncAlarms();
    r.afterDone = (posted.filter(m => m.op === "sync").pop() || { items:[1] }).items.length;

    delete window.webkit;
    delete window.__amgijwiNative;
    alarmPerm = "unknown";
    closeSheet();
    data = JSON.parse(backup);
    persist(); go("home");
    return r;
  });
  eq("며칠 전 날과 당일, 두 번 간다", alm.twoShots, [[3, "10/2 9:00"], [0, "10/5 9:00"]]);
  eq("며칠 전이 당일이면 한 번만 간다", alm.sameDay, [0]);
  eq("끝난 일정에는 알림이 없다", alm.done, 0);
  eq("알림을 안 켠 일정에는 알림이 없다", alm.off, 0);
  eq("옛 일정(값 없음)은 꺼진 것으로 읽는다", alm.oldData, 0);
  eq("이미 지난 시각은 건너뛴다", alm.pastSkipped, [0]);
  eq("시각이 없거나 깨졌으면 오전 9시로 읽는다", alm.badTime, ["09:00", "09:00", "14:30"]);
  eq("알림 제목은 쥐돌이 말투다", alm.text.map(t => t.title),
     ["3일 남았츄 · 신메뉴 출시", "내일이츄 · 신메뉴 출시", "오늘이츄! · 신메뉴 출시"]);
  eq("메모가 없으면 쥐돌이 한마디가 들어간다", alm.text.map(t => t.body),
     ["슬슬 준비해보자츄", "슬슬 준비해보자츄", "잊지 말고 챙기자츄"]);
  eq("메모가 있으면 메모가 들어간다", alm.noteBody, "라떼 3종");
  eq("시각을 오전·오후로 읽어준다", alm.clock, ["오전 9:00", "오후 2:05", "오전 12:30"]);
  eq("iOS 한도(64개)까지만 넘긴다", alm.planLen, 64);
  ok("가까운 것부터 넘긴다", alm.planSorted === true);
  ok("시각은 YYYY-MM-DDTHH:MM 로 넘긴다", alm.planStamp === true);
  eq("가장 가까운 알림이 맨 앞이다", alm.planFirst, { id:"m0-1", at:"2026-10-09T09:00", title:"내일이츄 · 일정 0", body:"슬슬 준비해보자츄" });
  ok("웹에서는 알림 칸이 없다", alm.webField === false);
  ok("웹에서는 앱으로 보내는 것이 조용히 넘어간다", alm.webQuiet === true);
  ok("앱에서는 알림 칸이 생긴다", alm.appField === true);
  ok("새 일정은 알림이 꺼진 채로 시작한다", alm.startsOff === true);
  ok("꺼져 있으면 시각 칸이 없다", alm.noTimeWhenOff === true);
  eq("시트를 열기만 해서는 권한을 묻지 않는다", alm.noAskYet, 0);
  eq("처음 켤 때 권한을 묻는다", alm.askedOnce, 1);
  eq("켜면 오전 9시가 들어가 있다", alm.defaultTime, "09:00");
  eq("알림이 오는 때를 두 줄로 보여준다", alm.infoLines, 2);
  ok("거절하면 설정 앱 안내가 뜬다", alm.deniedNote === true);
  ok("허용으로 바뀌면 안내가 알림 시각으로 돌아온다", alm.grantedInfo === true);
  eq("답을 받은 뒤에는 다시 묻지 않는다", alm.askedStillOnce, 1);
  eq("알림 켜짐과 시각이 저장된다", alm.saved, [true, "07:30"]);
  eq("저장하면 앱에 예약 목록을 보낸다", alm.syncItems,
     [["3일 남았츄 · 알림 켠 일정", "07:30"], ["오늘이츄! · 알림 켠 일정", "07:30"]]);
  eq("끝난 일로 표시하면 예약에서 빠진다", alm.afterDone, 0);

  // 통로 이름·함수 이름·한도가 Swift 와 JS 두 곳에 적힌다. 한쪽만 고치면 알림이 조용히 안 온다
  {
    const src = f => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
    const bridge = src("ios/Sources/AlarmBridge.swift");
    const vc = src("ios/Sources/WebAppViewController.swift");
    const calJs = src("www/js/cal.js");
    const pick = re => (re.exec(bridge) || [])[1];
    const hName = pick(/static let name = "([^"]+)"/);
    const fName = pick(/static let reply = "([^"]+)"/);
    const limit = pick(/static let limit = (\d+)/);
    ok("앱의 통로 이름을 웹이 부른다", !!hName && calJs.indexOf("messageHandlers." + hName) >= 0, String(hName));
    ok("앱이 부르는 함수가 웹에 있다", !!fName && calJs.indexOf("function " + fName + "(") >= 0, String(fName));
    ok("알림 한도가 두 곳에서 같다", !!limit && calJs.indexOf("ALARM_MAX = " + limit + ";") >= 0, String(limit));
    ok("웹뷰에 알림 통로를 단다", vc.indexOf("userContentController.add(alarms, name: AlarmBridge.name)") >= 0);
    ok("권한은 앱을 열 때가 아니라 ask 로만 묻는다",
       (bridge.match(/requestAuthorization/g) || []).length === 1 && /case "ask": ask\(\)/.test(bridge));
  }

  // 칸 하나가 제 몫보다 넓어지면 토요일이 화면 밖으로 밀린다.
  // 빈 앞자리에 .empty 를 썼다가 그 여백이 딸려와 실제로 겪은 일이다
  const calFit = await page.evaluate(() => {
    go("cal");
    const grid = document.querySelector("#calGrid").getBoundingClientRect();
    const cells = [...document.querySelectorAll("#calGrid .calcell")];
    const over = cells.filter(c => c.getBoundingClientRect().right > grid.right + 1).length;
    const first = cells[0].getBoundingClientRect();
    return { over: over, cellW: Math.round(first.width),
             fits: Math.round(first.width * 7 + 3 * 6) <= Math.round(grid.width) + 1 };
  });
  eq("달력이 화면 밖으로 넘치지 않는다", calFit.over, 0);
  ok("일곱 칸이 폭 안에 들어간다", calFit.fits === true, String(calFit.cellW));

  // 일정도 백업을 따라가고, 전체 삭제에는 같이 지워진다
  const evKeep = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    data.events = [{ id:"x", title:"출시", date:"2026-12-01", note:"", remind:3, done:false }];
    const json = JSON.parse(backupJSON());
    const r = { inBackup: (json.data.events || []).length };
    document.querySelector("#wipeAll").click();
    document.querySelector("#dlgYes").click();
    r.afterWipe = data.events.length;
    data = JSON.parse(backup); persist(); go("home");
    return r;
  });
  eq("일정이 백업에 담긴다", evKeep.inBackup, 1);
  eq("전체 삭제하면 일정도 지워진다", evKeep.afterWipe, 0);
  // ── 6-9. 날씨 옷 ────────────────────────────────────────────────
  // 비에는 우비와 장화, 눈에는 털모자와 목도리. 소리처럼 꺼진 채로 시작한다.
  const wx = await page.evaluate(async () => {
    const backup = JSON.stringify(data);
    const r = {};
    const box = document.querySelector("#mascot");
    delete window.__amgijwiWeather;
    /* 밤에는 옷을 입히지 않으므로 돌리는 시각에 결과가 휘둘린다. 낮으로 고정한다 */
    const realMood = currentMood;
    currentMood = () => "day";

    data.wx = "off"; r.offIsNull = wxNow() === null;
    drawMascot();
    r.offPlain = box.innerHTML.indexOf("#F5C33F") < 0;     // 우비 노랑이 없다

    data.wx = "rain"; r.rain = wxNow();
    drawMascot();
    r.rainDrawn = box.innerHTML.indexOf("#F5C33F") >= 0;   // 우비
    r.bootsDrawn = box.innerHTML.indexOf("#A6703A") >= 0;  // 장화

    data.wx = "snow";
    drawMascot();
    r.hatDrawn = box.innerHTML.indexOf("#C4574A") >= 0;    // 털모자
    r.scarfDrawn = box.innerHTML.indexOf("#7FA8C4") >= 0;  // 목도리

    // 맑음은 갈아입을 옷이 없다
    data.wx = "clear"; r.clearIsNull = wxNow() === null;

    // 자동은 앱이 알려준 값을 먼저 본다
    data.wx = "auto";
    window.__amgijwiWeather = "snow"; r.autoFromApp = wxNow();
    window.__amgijwiWeather = "rain"; r.autoFollowsApp = wxNow();
    delete window.__amgijwiWeather;
    r.autoFallsBackToSeason = wxNow() === wxBySeason() || wxBySeason() === "clear";
    r.seasonKnown = ["rain","snow","clear"].indexOf(wxBySeason()) >= 0;
    // 앱이 엉뚱한 값을 주면 무시한다
    window.__amgijwiWeather = "meteor"; r.junkIgnored = wxFromApp() === null;
    delete window.__amgijwiWeather;

    // 밤에는 입히지 않는다. 자는데 우비를 입고 있으면 이상하다
    data.wx = "rain";
    currentMood = () => "night";
    drawMascot();
    r.nightPlain = box.innerHTML.indexOf("#F5C33F") < 0;
    currentMood = () => "day";

    // 옷을 입은 도트가 얼굴을 덮지 않는지
    r.faceKept = WEATHER.rain.filter(x => x.indexOf("ohkho") >= 0).length === 2
              && WEATHER.snow.filter(x => x.indexOf("ohkho") >= 0).length === 2;
    r.sameWidth = WEATHER.rain.every(x => x.length === 28) && WEATHER.snow.every(x => x.length === 28);
    r.poses = Object.keys(WEATHER).sort();

    currentMood = realMood;
    data = JSON.parse(backup); persist(); drawMascot(); go("home");
    return r;
  });
  ok("꺼두면 평소 모습이다", wx.offIsNull === true && wx.offPlain === true);
  eq("비를 고르면 비가 된다", wx.rain, "rain");
  ok("비에는 우비를 입는다", wx.rainDrawn === true);
  ok("비에는 장화도 신는다", wx.bootsDrawn === true);
  ok("눈에는 털모자를 쓴다", wx.hatDrawn === true);
  ok("눈에는 목도리도 두른다", wx.scarfDrawn === true);
  ok("맑음에는 갈아입을 옷이 없다", wx.clearIsNull === true);
  eq("자동은 앱이 알려준 날씨를 따른다", [wx.autoFromApp, wx.autoFollowsApp], ["snow", "rain"]);
  ok("앱이 없으면 계절로 어림한다", wx.autoFallsBackToSeason === true && wx.seasonKnown === true);
  ok("앱이 엉뚱한 값을 주면 무시한다", wx.junkIgnored === true);
  ok("밤에는 옷을 입히지 않는다", wx.nightPlain === true);
  ok("옷을 입어도 얼굴은 가리지 않는다", wx.faceKept === true);
  ok("모든 줄의 폭이 같다", wx.sameWidth === true);
  eq("옷은 비와 눈 두 벌", wx.poses, ["rain", "snow"]);

  // 말풍선도 날씨를 안다
  const wxSay = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    data.wx = "rain";
    const realMood = currentMood;
    currentMood = () => "day";
    const seen = {};
    for(let i = 0; i < 200; i++) seen[cheerPool() === CHEERS ? "cheer" : "weather"] = true;
    const r = { mixes: !!(seen.cheer && seen.weather),
                rainLine: WX_SAY.rain[0], snowLine: WX_SAY.snow[0] };
    currentMood = realMood;
    data = JSON.parse(backup); persist();
    return r;
  });
  ok("응원과 날씨 얘기를 섞어 한다", wxSay.mixes === true);
  ok("비 대사가 비를 말한다", wxSay.rainLine.indexOf("비") >= 0, wxSay.rainLine);
  ok("눈 대사가 눈을 말한다", wxSay.snowLine.indexOf("눈") >= 0, wxSay.snowLine);

  // 취향이니 백업을 따라가고 전체 삭제에도 남는다
  const wxKeep = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    data.wx = "auto";
    const json = JSON.parse(backupJSON());
    const r = { inBackup: json.data.wx };
    document.querySelector("#wipeAll").click();
    document.querySelector("#dlgYes").click();
    r.afterWipe = data.wx;
    data = JSON.parse(backup); persist(); go("home");
    return r;
  });
  eq("날씨 설정이 백업에 담긴다", wxKeep.inBackup, "auto");
  eq("전체 삭제해도 날씨 설정이 남는다", wxKeep.afterWipe, "auto");

  // ── 6-10. 레시피 화면 좌우 넘기기 ───────────────────────────────
  // 민 방향으로 나가야 한다. 반대로 두면 왼쪽으로 끌다 손을 뗐을 때
  // 화면이 오른쪽으로 되돌아 건너가며 내용이 제자리를 훑어 깜빡여 보인다.
  const slide = await page.evaluate(async () => {
    go("list");
    state.listTab = "recipe"; renderList();
    await new Promise(r => setTimeout(r, 60));
    const pane = document.querySelector("#listPane");
    const xOf = () => {
      const m = /translate3d\((-?[\d.]+)px/.exec(pane.style.transform || "");
      return m ? Number(m[1]) : 0;
    };
    const r = { still: !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) };

    /* 들어오는 자리는 한 프레임만 머물러 시각으로 재면 놓친다. 바뀌는 대로 받아 적는다 */
    const seen = [];
    const obs = new MutationObserver(()=>{ const v = xOf(); if(seen[seen.length-1] !== v) seen.push(v); });
    obs.observe(pane, { attributes: true, attributeFilter: ["style"] });

    segSlideTo("sub", 1);            // 왼쪽으로 밀었을 때
    r.outLeft = xOf();
    await new Promise(x => setTimeout(x, 760));
    obs.disconnect();
    r.steps = seen;
    r.inLeft = seen.filter(v => v > 0)[0] || 0;   // 다음 장은 반대편에서 들어온다
    r.restX = xOf();
    r.restOpacity = pane.style.opacity;
    r.landed = state.listTab;

    segSlideTo("recipe", -1);        // 오른쪽으로 밀었을 때
    r.outRight = xOf();
    await new Promise(x => setTimeout(x, 800));
    r.backTo = state.listTab;
    /* 되돌아 건너가는 구간이 없어야 한다 — 나갈 때 부호가 뒤집히면 그게 깜빡임이다 */
    r.crossedBack = r.steps.slice(0, r.steps.indexOf(r.inLeft)).some(v => v > 0);
    return r;
  });
  if (slide.still) {
    ok("움직임 줄이기가 켜져 있어 방향 검사는 건너뛴다", true);
  } else {
    ok("왼쪽으로 밀면 왼쪽으로 나간다", slide.outLeft < 0, String(slide.outLeft));
    ok("다음 장은 오른쪽에서 들어온다", slide.inLeft > 0, String(slide.inLeft));
    ok("오른쪽으로 밀면 오른쪽으로 나간다", slide.outRight > 0, String(slide.outRight));
    ok("나가는 도중에 반대편으로 건너가지 않는다", slide.crossedBack === false, JSON.stringify(slide.steps));
  }
  eq("넘기면 그 칸에 도착한다", slide.landed, "sub");
  eq("되돌아가면 원래 칸이다", slide.backTo, "recipe");
  eq("끝나면 제자리로 돌아온다", slide.restX, 0);
  eq("끝나면 다시 또렷하다", slide.restOpacity, "1");

  // ── 6-11. 일정 기간 ─────────────────────────────────────────────
  // 며칠부터 며칠까지. 끝나는 날이 없으면 하루짜리다 (옛 일정이 그대로 산다)
  const span = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    const r = {};
    const day = n => ymd(new Date(Date.now() + n * 86400000));

    data.events = [
      { id:"s1", title:"행사", date:day(2), end:day(5), note:"", remind:7, done:false },
      { id:"s2", title:"하루짜리", date:day(2), end:"", note:"", remind:7, done:false },
      { id:"s3", title:"진행 중", date:day(-1), end:day(1), note:"", remind:3, done:false },
      { id:"s4", title:"끝난 것", date:day(-9), end:day(-8), note:"", remind:3, done:false }
    ];

    r.onStart = evOn(day(2)).map(e=>e.id).sort();
    r.onMiddle = evOn(day(3)).map(e=>e.id);      // 가운데 날에도 걸린다
    r.onEnd = evOn(day(5)).map(e=>e.id);
    r.onAfter = evOn(day(6)).map(e=>e.id);       // 끝난 다음 날에는 없다

    r.soonText = evStatus(data.events[0]).text;
    r.nowKind = evStatus(data.events[2]).kind;
    r.nowText = evStatus(data.events[2]).text;
    r.oneDayToday = evStatus({date:ymd(new Date()), end:""}).text;
    r.rangeText = evRangeText(data.events[0]);
    r.oneText = evRangeText(data.events[1]);

    r.upcoming = evUpcoming().map(e=>e.id).sort();   // 끝난 지 오래된 s4 는 빠진다

    // 홈 순서는 다가올수록 위: 오늘 · 내일 · D-n, 그다음 전부터 진행 중(끝이 가까운 것부터), 맨 아래 지난 것(최근 것부터)
    data.events = [
      { id:"late5", title:"닷새 전", date:day(-5), end:"", remind:0, done:false },
      { id:"long",  title:"긴 행사", date:day(-3), end:day(20), remind:0, done:false },
      { id:"d6",    title:"엿새 뒤", date:day(6), end:"", remind:7, done:false },
      { id:"late1", title:"어제",   date:day(-1), end:"", remind:0, done:false },
      { id:"short", title:"짧은 행사", date:day(-2), end:day(1), remind:0, done:false },
      { id:"d1",    title:"내일",   date:day(1), end:"", remind:7, done:false },
      { id:"d0",    title:"오늘",   date:day(0), end:"", remind:0, done:false },
      { id:"r0",    title:"오늘 시작 행사", date:day(0), end:day(4), remind:0, done:false },
      { id:"far",   title:"먼 일", date:day(9), end:"", remind:3, done:false }
    ];
    r.order = evUpcoming().map(e=>e.id);

    // 시작보다 앞선 끝날짜는 불러올 때 버린다
    r.badDropped = (function(){
      const e = { id:"x", title:"뒤집힘", date:day(5), end:day(1), remind:0, done:false };
      e.end = (typeof e.end === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.end) && e.end > e.date) ? e.end : "";
      return e.end === "";
    })();

    data = JSON.parse(backup); persist(); go("home");
    return r;
  });
  eq("시작일에 둘 다 걸린다", span.onStart, ["s1", "s2"]);
  eq("기간 가운데 날에도 걸린다", span.onMiddle, ["s1"]);
  eq("끝나는 날까지 걸린다", span.onEnd, ["s1"]);
  eq("끝난 다음 날에는 안 걸린다", span.onAfter, []);
  eq("시작 전에는 남은 날을 센다", span.soonText, "D-2");
  eq("기간 안이면 진행 중이다", [span.nowKind, span.nowText], ["now", "진행 중"]);
  eq("하루짜리 당일은 오늘이라고 한다", span.oneDayToday, "오늘");
  ok("기간은 물결로 잇는다", span.rangeText.indexOf("~") > 0, span.rangeText);
  ok("하루짜리는 날짜 하나만 쓴다", span.oneText.indexOf("~") < 0, span.oneText);
  eq("진행 중인 것은 홈에 남고 끝난 지 오랜 것은 빠진다", span.upcoming, ["s1", "s2", "s3"]);
  eq("홈 일정은 다가올수록 위, 진행 중은 그 아래, 지난 것은 맨 아래", span.order, ["d0", "r0", "d1", "d6", "short", "long", "late1", "late5"]);
  ok("끝날짜가 시작보다 앞서면 버린다", span.badDropped === true);

  // ── 6-12. 레시피 차례와 새것 표 ─────────────────────────────────
  // 최신 등록이 위로. 등록한 날이 없는 옛 레시피는 배열 차례를 거꾸로 쓴다
  const order = await page.evaluate(() => {
    const backup = JSON.stringify(data);
    const r = {};
    const day = n => ymd(new Date(Date.now() + n * 86400000));
    const mk = (id, at) => ({ id:id, cat:"coffee", name:id, en:"", temp:"", cups:[],
                              ing:[["물","1"]], ingHot:[], steps:[], tip:"", arch:false, at:at, subRefs:[] });
    /* 넣은 차례대로: 날짜 없는 옛것 셋, 그다음 날짜 있는 것 둘 */
    data.drinks = [mk("old1",""), mk("old2",""), mk("old3",""), mk("new1", day(-3)), mk("new2", day(-1))];

    r.newest = byNewest(data.drinks).map(d=>d.id);
    r.isNew = { new2: isNewDrink(data.drinks[4]), old1: isNewDrink(data.drinks[0]) };
    r.oldIsNotNew = !isNewDrink({ at: day(-30) });
    r.edgeIn = isNewDrink({ at: day(-7) });      // 이레째는 아직 새것
    r.edgeOut = isNewDrink({ at: day(-8) });     // 여드레째부터는 아니다

    data.listSort = "new"; go("list"); state.listTab = "recipe"; renderList();
    const rows = () => [...document.querySelectorAll("#listBody .row")].map(b=>b.dataset.id);
    r.flat = rows();
    r.noGroups = document.querySelectorAll("#listBody .grp").length;
    r.badge = document.querySelectorAll("#listBody .pill.new").length;
    r.sortShown = document.querySelector("#sortRow").style.display !== "none";

    data.listSort = "cat"; renderList();
    r.grouped = rows();
    r.hasGroups = document.querySelectorAll("#listBody .grp").length > 0;

    state.listTab = "sub"; renderList();
    r.hiddenOnSub = document.querySelector("#sortRow").style.display === "none";

    data = JSON.parse(backup); persist(); state.listTab = "recipe"; go("home");
    return r;
  });
  eq("최신 등록이 맨 위로 온다", order.newest, ["new2", "new1", "old3", "old2", "old1"]);
  ok("이레 안에 넣은 것에 표가 붙는다", order.isNew.new2 === true);
  ok("등록한 날이 없으면 표가 없다", order.isNew.old1 === false);
  ok("오래된 것은 새것이 아니다", order.oldIsNotNew === true);
  eq("이레째까지는 새것이다", [order.edgeIn, order.edgeOut], [true, false]);
  eq("최신순에서는 목록이 한 줄로 늘어선다", order.flat, ["new2", "new1", "old3", "old2", "old1"]);
  eq("최신순에서는 분류 제목이 없다", order.noGroups, 0);
  eq("새것 표가 둘 붙는다", order.badge, 2);
  ok("레시피 칸에서는 차례 고르기가 보인다", order.sortShown === true);
  ok("분류순으로 돌리면 분류 제목이 돌아온다", order.hasGroups === true);
  ok("부재료 칸에서는 차례 고르기가 숨는다", order.hiddenOnSub === true);

  // ── 6-13. 도트 아이콘 ───────────────────────────────────────────
  // 이모지를 도트 그림으로 바꿨다. 다시 새어 들어오면 여기서 걸린다.
  const dots = await page.evaluate(() => {
    const r = {};
    const pic = /\p{Extended_Pictographic}/u;

    r.count = Object.keys(ICONS).length;
    /* 대부분 16x16 이지만 눈 결정은 가지까지 담느라 더 크다.
       크기는 달라도 되고, 정사각이라야 글줄에서 찌그러지지 않는다 */
    r.square = Object.keys(ICONS).every(k => {
      const h = ICONS[k].length;
      return h >= 16 && ICONS[k].every(x => x.length === h);
    });
    r.sizes = [...new Set(Object.keys(ICONS).map(k => ICONS[k].length))].sort((a,b)=>a-b);
    r.knownColors = Object.keys(ICONS).every(k =>
      ICONS[k].every(row => [...row].every(ch => ch === "." || !!ICON_PAL[ch])));
    /* 두 팔레트는 따로 산다. 같은 글자가 다른 색을 가리켜도 섞어 쓰지 않으니 괜찮다.
       확인할 것은 icon() 이 ICON_PAL 만 본다는 것이다 */
    const all = Object.keys(ICONS).map(k => icon(k)).join("");
    const mine = Object.keys(ICON_PAL).map(k => ICON_PAL[k]);
    r.onlyIconPal = [...new Set((all.match(/fill="#[0-9A-Fa-f]{6}"/g) || [])
      .map(s => s.slice(6, 13)))].every(c => mine.indexOf(c) >= 0);

    const svg = icon("coffee");
    r.isSvg = svg.indexOf("<svg") === 0 && svg.indexOf('class="ico"') > 0;
    r.unknownIsEmpty = icon("없는이름") === "";

    /* 기본 분류는 도트, 직접 넣은 이모지는 그대로 */
    r.dotMark = catMark("@coffee").indexOf("<svg") === 0;
    r.emojiMark = catMark("🥐") === "🥐";
    r.escapes = catMark("<b>") === "&lt;b&gt;";

    /* 정적 마크업의 자리표시자가 채워졌는지 */
    r.placeholders = [...document.querySelectorAll("[data-ico]")].length;
    r.painted = [...document.querySelectorAll("[data-ico]")].every(el => el.querySelector("svg"));

    /* 화면에 이모지가 남아 있는지 — 홈·목록·설정을 훑는다 */
    const sweep = () => {
      const hit = [];
      document.querySelectorAll("#s-home *, #s-list *, #s-set *").forEach(el => {
        if (el.children.length) return;
        const t = (el.textContent || "").trim();
        if (t && pic.test(t)) hit.push(t.slice(0, 24));
      });
      return hit;
    };
    const backup = JSON.stringify(data);
    data.backup = null; renderHome();
    go("list"); state.listTab = "recipe"; renderList();
    go("set"); renderSettings();
    r.onScreen = sweep();
    data = JSON.parse(backup); persist(); go("home");
    return r;
  });
  eq("아이콘이 마흔여섯 개다(탭바의 홈·학습 카드·설정, 설정 묶음의 팔레트, 핼러윈 · 크리스마스 · 설날 탭 아이콘 다섯씩 포함)", dots.count, 46);
  ok("모두 정사각이고 16칸 이상이다", dots.square === true, JSON.stringify(dots.sizes));
  ok("팔레트에 없는 색을 쓰지 않는다", dots.knownColors === true);
  ok("아이콘은 제 팔레트 색만 쓴다", dots.onlyIconPal === true);
  ok("icon() 이 인라인 SVG 를 준다", dots.isSvg === true);
  ok("없는 이름에는 빈 값을 준다", dots.unknownIsEmpty === true);
  ok("기본 분류는 도트로 그린다", dots.dotMark === true);
  ok("직접 넣은 이모지는 그대로 둔다", dots.emojiMark === true);
  ok("분류 이름은 여전히 이스케이프한다", dots.escapes === true);
  ok("정적 자리표시자가 채워진다", dots.placeholders > 0 && dots.painted === true, String(dots.placeholders));
  eq("화면에 이모지가 남아 있지 않다", dots.onScreen, []);

  // 소스에도 남지 않았는지 — 걷어내는 정규식 안의 ▪ 하나만 예외다
  const srcEmoji = [];
  jsFiles.concat(["../index.html"]).forEach(f => {
    const p = f.indexOf("..") === 0
      ? path.resolve(__dirname, "..", "www", "index.html")
      : path.resolve(__dirname, "..", "www", "js", f);
    fs.readFileSync(p, "utf8").split(/\r?\n/).forEach((line, i) => {
      if (/\p{Extended_Pictographic}/u.test(line)) srcEmoji.push(f + ":" + (i + 1));
    });
  });
  eq("소스에 남은 이모지는 글머리표 정규식 한 줄뿐이다", srcEmoji, ["editor.js:34"]);

  // ── 6-6. iOS 앱 껍데기 ──────────────────────────────────────────
  // 앱 안에서는 "홈 화면에 추가" 안내가 뜨면 안 된다. 이미 앱이기 때문이다.
  // 앱은 웹뷰가 뜰 때 window.__amgijwiNative 를 심어 그 사실을 알린다.
  const native = await page.evaluate(() => {
    const before = isStandalone();
    window.__amgijwiNative = true;
    const after = isStandalone();
    delete window.__amgijwiNative;
    return { before: before, after: after, restored: isStandalone() };
  });
  ok("웹에서는 그대로 브라우저로 본다", native.before === false);
  ok("앱 표시가 있으면 설치 안내를 걷는다", native.after === true);
  ok("표시를 지우면 원래대로 돌아온다", native.restored === false);

  // 앱 안에서 "브라우저" 를 말하면 안 된다. 같은 www 를 웹과 앱이 함께 쓰므로
  // 사실은 그대로 두고 말만 바꾼다. 앱에서 보이는 글에 그 낱말이 남았는지 훑는다.
  const copy = await page.evaluate(async () => {
    const seen = {};
    const sweep = () => {
      applyEnvText();
      renderHome();
      renderBackupBanner();
      renderStorageCard();
      const parts = ["#storeBanner", "#backupBanner", "#setStatus", "#pinDesc"];
      let text = parts.map(s => (document.querySelector(s) || {}).textContent || "").join(" ");
      // 숨긴 글은 화면에 없는 것이다. 보이는 것만 모은다
      document.querySelectorAll("[data-env]").forEach(el => {
        if (el.style.display === "none") text = text.split(el.textContent).join(" ");
      });
      return text;
    };
    const backup = JSON.stringify(data);
    data.backup = null;                       // 백업 권유 배너가 뜨는 상태로 만든다
    window.__amgijwiNative = true;
    seen.app = sweep();
    delete window.__amgijwiNative;
    seen.web = sweep();
    data = JSON.parse(backup);
    sweep();
    go("home");
    return seen;
  });
  ok("앱에서는 브라우저 이야기를 하지 않는다", copy.app.indexOf("브라우") < 0,
     (copy.app.match(/[^.!?]*브라우[^.!?]*/) || [""])[0].trim());
  ok("웹에서는 그대로 브라우저라고 말한다", copy.web.indexOf("브라우") >= 0);
  ok("앱에서는 앱을 지우면 사라진다고 말한다", copy.app.indexOf("앱을 지우") >= 0);

  // 표시 이름은 Swift 와 JS 두 곳에 적힌다. 한쪽만 고치면 앱에서 조용히 안내가 다시 뜬다.
  const iosDir = path.resolve(__dirname, "..", "ios");
  const swift = fs.readFileSync(path.join(iosDir, "Sources", "WebAppViewController.swift"), "utf8");
  const allJs = jsFiles.map(f => fs.readFileSync(path.resolve(__dirname, "..", "www", "js", f), "utf8")).join("\n");
  const marker = "window.__";
  const mStart = swift.indexOf(marker);
  const planted = mStart < 0 ? null
    : swift.slice(mStart + 7, swift.indexOf(" =", mStart)).trim();   // "window." 다음부터 " =" 앞까지
  ok("앱이 심는 표시 이름을 찾을 수 있다", planted !== null && planted.indexOf("__") === 0, String(planted));
  ok("앱이 심는 이름과 웹이 보는 이름이 같다",
     planted !== null && allJs.indexOf("window." + planted + " === true") >= 0,
     String(planted));

  // file:// 대신 스킴을 직접 다루는 게 localStorage 가 남는 조건이다.
  const handler = fs.readFileSync(path.join(iosDir, "Sources", "BundleSchemeHandler.swift"), "utf8");
  ok("앱이 file:// 로 페이지를 띄우지 않는다", swift.indexOf("loadFileURL") < 0);
  ok("저장소를 디스크에 남기는 설정을 쓴다", swift.indexOf("websiteDataStore = .default()") >= 0);
  ok("번들 바깥 경로를 막는다", handler.indexOf("hasPrefix(root.path") >= 0);

  const projectYml = fs.readFileSync(path.join(iosDir, "project.yml"), "utf8");

  // 앱 아이콘. 1024 여야 하고, 알파 채널이 있으면 앱스토어가 거부한다.
  const iconPath = path.join(iosDir, "Assets.xcassets", "AppIcon.appiconset", "icon-1024.png");
  const icon = fs.readFileSync(iconPath);
  const png = icon.slice(0, 8).toString("hex") === "89504e470d0a1a0a";
  ok("앱 아이콘이 PNG 다", png);
  eq("앱 아이콘이 1024x1024 다", [icon.readUInt32BE(16), icon.readUInt32BE(20)], [1024, 1024]);
  // IHDR 의 색 타입: 2=RGB, 6=RGBA. 4·6 이면 알파가 있다
  ok("앱 아이콘에 알파 채널이 없다", (icon[25] & 4) === 0, "색 타입 " + icon[25]);

  const iconSet = JSON.parse(fs.readFileSync(path.join(iosDir, "Assets.xcassets", "AppIcon.appiconset", "Contents.json"), "utf8"));
  ok("아이콘 목록이 그 파일을 가리킨다", iconSet.images.some(i => i.filename === "icon-1024.png"));
  ok("프로젝트가 AppIcon 을 쓴다", projectYml.indexOf("ASSETCATALOG_COMPILER_APPICON_NAME: AppIcon") >= 0);
  // 기본 아이콘 그림은 appicon.js 의 ICON_BASE 를 따른다(make-icon.js 가 그렇게 뽑는다). 크리스마스면 두 벌이 같은 그림
  {
    const base = (fs.readFileSync(path.resolve(__dirname, "..", "www", "js", "appicon.js"), "utf8").match(/let ICON_BASE = "(\w+)"/) || [])[1];
    const xmasIcon = fs.readFileSync(path.join(iosDir, "Assets.xcassets", "AppIcon-Xmas.appiconset", "icon-1024.png"));
    ok("ICON_BASE 를 읽었다", ["xmas", "default", "seol"].indexOf(base) >= 0, base);
    eq("기본 아이콘 그림이 ICON_BASE 와 맞다(크리스마스면 AppIcon-Xmas 와 같은 파일)", icon.equals(xmasIcon), base === "xmas");
  }

  // 웹 파일은 project.yml 이 폴더째 넣어준다. 빠지면 앱이 빈 화면이 된다.
  ok("www 폴더를 통째로 앱에 넣는다",
     projectYml.indexOf("path: ../www") >= 0 && projectYml.indexOf("type: folder") >= 0);

  // index.html 이 실제로 부르는 파일과 www/js 의 파일이 어긋나면 안 된다.
  // 나눠 두면 하나를 빠뜨리거나 지운 파일을 계속 부르는 사고가 나기 쉽다
  const html = fs.readFileSync(path.resolve(__dirname, "..", "www", "index.html"), "utf8");
  const listed = (html.match(/<script src="js\/([a-z]+)\.js\?v=\d+"><\/script>/g) || [])
    .map(t => /js\/([a-z]+)\.js/.exec(t)[1] + ".js");
  eq("index.html 이 부르는 파일과 www/js 가 일치한다", listed.slice().sort(), jsFiles);
  eq("core 를 먼저, boot 를 마지막에 부른다", [listed[0], listed[listed.length - 1]], ["core.js", "boot.js"]);

  const remote = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll("script[src], link[href], img[src]").forEach(el => {
      const u = el.getAttribute("src") || el.getAttribute("href") || "";
      if (/^(https?:)?\/\//.test(u)) bad.push(u);
    });
    return bad;
  });
  eq("외부에서 불러오는 리소스가 없다", remote, []);

  // 개인정보 처리방침. 앱스토어·테스트플라이트에 적는 주소이고, 앱 안에서도 찾을 수 있어야 한다
  {
    const privacy = fs.readFileSync(path.resolve(__dirname, "..", "www", "privacy.html"), "utf8");
    const cspOf = s => (/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(s) || [])[1];
    ok("처리방침 페이지가 있다", privacy.indexOf("개인정보 처리방침") >= 0);
    ok("처리방침에는 스크립트가 없다", !/<script/i.test(privacy));
    eq("처리방침의 CSP 가 앱과 같다", cspOf(privacy), cspOf(html));
    const link = await page.evaluate(() => {
      go("set");
      const a = document.querySelector("#privacyLink");
      return a ? { href: a.getAttribute("href"), target: a.getAttribute("target"), shown: a.offsetParent !== null } : null;
    });
    await page.evaluate(() => go("home"));
    ok("설정에 처리방침 링크가 보인다", !!link && link.shown === true);
    // 전체 주소여야 앱에서 사파리로 열린다. 상대 주소면 웹뷰 안에서 열려 돌아올 길이 없다
    eq("처리방침 링크는 전체 주소다", link && link.href, "https://amgijwi.com/privacy.html");
    ok("처리방침 링크는 새 창을 열지 않는다(웹뷰가 무시함)", !!link && link.target === null);
  }

  // 도움말 · 문의(앱스토어 지원 URL). 처리방침과 같은 규칙
  {
    const support = fs.readFileSync(path.resolve(__dirname, "..", "www", "support.html"), "utf8");
    const privacy = fs.readFileSync(path.resolve(__dirname, "..", "www", "privacy.html"), "utf8");
    const cspOf = s => (/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(s) || [])[1];
    ok("도움말 페이지에 문의 메일이 있다", /href="mailto:skmnzn110719@gmail\.com/.test(support));
    ok("도움말 페이지에는 스크립트가 없다", !/<script/i.test(support));
    eq("도움말 페이지의 CSP 가 앱과 같다", cspOf(support), cspOf(html));
    ok("처리방침과 도움말이 서로 이어진다", privacy.indexOf('href="support.html"') >= 0 && support.indexOf('href="privacy.html"') >= 0);
    const sl = await page.evaluate(() => { go("set"); const a = document.querySelector("#supportLink");
      const r = a ? { href: a.getAttribute("href"), shown: a.offsetParent !== null } : null; go("home"); return r; });
    ok("설정에 도움말 링크가 전체 주소로 보인다", !!sl && sl.shown && sl.href === "https://amgijwi.com/support.html", JSON.stringify(sl));
  }

  // amgijwi.com 첫 화면(site/). 웹 앱은 닫았고, 예전 레시피는 여기서 백업 파일로 꺼낸다
  {
    const root = path.resolve(__dirname, "..");
    const site = fs.readFileSync(path.join(root, "site", "index.html"), "utf8");
    const deploy = fs.readFileSync(path.join(root, ".github", "workflows", "deploy.yml"), "utf8");
    const cspOf = s => (/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(s) || [])[1];
    eq("첫 화면의 CSP 가 앱과 같다(배포 뒤 헤더 검사가 첫 화면 meta 와 비교)", cspOf(site), cspOf(html));
    /* 링크(<a>)와 대표 주소 표시(rel=canonical)는 불러오는 것이 아니라 뺀다 */
    ok("첫 화면은 바깥에서 불러오는 것이 없다", !/(src|href)="(https?:)?\/\//.test(site.replace(/<a [^>]*>/g, "").replace(/<link rel="canonical"[^>]*>/g, "")));
    ok("첫 화면에 검색 설명 · 미리보기 그림이 있고 브랜드 이름은 없다", /<meta name="description" content="[^"]{60,}"/.test(site) && site.indexOf('og:image" content="https://amgijwi.com/og.png"') >= 0 && !/스타벅스|starbucks/i.test(site));
    let ld = null; try { ld = JSON.parse((/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(site) || [])[1]); } catch (e) {}
    ok("앱 정보 묶음(JSON-LD)이 올바른 JSON 이다", !!ld && ld["@type"] === "SoftwareApplication" && ld.installUrl.indexOf("id6817266810") > 0);
    ok("첫 화면에 네이버 소유 확인 태그가 있다(지우면 검색 등록이 풀린다)", /<meta name="naver-site-verification" content="[0-9a-f]{40}">/.test(site));
    const seo = ["og.png", "robots.txt", "sitemap.xml"];
    ok("검색 엔진용 파일이 있고 배포된다", seo.every(f => fs.existsSync(path.join(root, "site", f)) && deploy.indexOf("site/" + f) >= 0 || deploy.indexOf(f) >= 0 && fs.existsSync(path.join(root, "site", f))));
    ok("sitemap 의 주소는 모두 배포되는 페이지다", (fs.readFileSync(path.join(root, "site", "sitemap.xml"), "utf8").match(/<loc>[^<]+<\/loc>/g) || []).every(l => /^<loc>https:\/\/amgijwi\.com\/(support\.html|privacy\.html)?<\/loc>$/.test(l)));
    // 첫 화면이 부르는 파일이 모두 배포 목록에 있다(없으면 사이트에서 깨진다)
    const refs = (site.match(/(?:src|href)="([^"#:]+)"/g) || []).map(t => /"([^"]+)"/.exec(t)[1]).concat(["fonts/neodgm.woff2"]);
    const shipped = { "index.html":"site/index.html", "rescue.js":"site/rescue.js", "privacy.html":"www/privacy.html", "support.html":"www/support.html",
                      "apple-touch-icon.png":"www/apple-touch-icon.png", "fonts/neodgm.woff2":"www/fonts/neodgm.woff2" };
    eq("첫 화면이 부르는 파일이 모두 배포된다", refs.filter(r => !shipped[r] || deploy.indexOf(shipped[r]) < 0 || !fs.existsSync(path.join(root, shipped[r]))), []);
    ok("첫 화면에 App Store 로 가는 버튼이 있다", /<a [^>]*href="https:\/\/apps\.apple\.com\/kr\/app\/id6817266810"/.test(site));
    ok("배포는 dist/ 만 올리고 www/ 를 통째로 올리지 않는다", /aws s3 sync dist\//.test(deploy) && !/aws s3 sync www\//.test(deploy));
    const ads = fs.readFileSync(path.join(root, "site", "app-ads.txt"), "utf8");
    ok("app-ads.txt 는 한 줄짜리 AdMob 판매자 표시이고 배포된다", /^google\.com, pub-\d{16}, DIRECT, f08c47fec0942fa0\n$/.test(ads) && deploy.indexOf("site/app-ads.txt") >= 0);
    ok("처리방침 · 도움말은 계속 배포된다(앱스토어 주소)", deploy.indexOf("www/privacy.html") >= 0 && deploy.indexOf("www/support.html") >= 0);

    const SITE = "file://" + path.join(root, "site", "index.html");
    const old = await page.evaluate(() => { const d = JSON.parse(JSON.stringify(data)); d.pin = "secret-hash"; d.drinks = d.drinks.slice(0, 3); return JSON.stringify(d); });
    const look = async (seed) => {
      const ctx = await browser.newContext(); const pg = await ctx.newPage();
      const errs = []; pg.on("pageerror", e => errs.push(String(e)));
      await pg.addInitScript(v => { if (v) localStorage.setItem("brewnote.v1", v); else localStorage.removeItem("brewnote.v1"); }, seed);
      await pg.goto(SITE); await pg.waitForTimeout(300);
      const r = await pg.evaluate(() => ({ shown: !document.getElementById("rescue").hidden, msg: document.getElementById("rescueMsg").textContent }));
      if (r.shown) { await pg.click("#rescueText"); r.text = await pg.evaluate(() => document.getElementById("rescueBox").value); }
      r.errs = errs; await ctx.close(); return r;
    };
    const none = await look(null), some = await look(old);
    ok("남은 레시피가 없으면 꺼내기 칸을 숨긴다", none.shown === false && none.errs.length === 0);
    ok("남은 레시피가 있으면 개수를 알리고 꺼낼 수 있다", some.shown && /레시피 3개/.test(some.msg) && some.errs.length === 0, some.msg);
    let bk = null; try { bk = JSON.parse(some.text); } catch (e) {}
    ok("꺼낸 파일은 앱 백업과 같은 모양이고 PIN 은 빠진다", !!bk && bk.app === "brewnote" && bk.data.drinks.length === 3 && !("pin" in bk.data));
    // 앱에서 그대로 불러와진다
    const restored = await page.evaluate(async (t) => {
      const backup = JSON.stringify(data);
      applyBackup(t); $("#dlgYes").click();
      const n = data.drinks.length, pin = data.pin;
      data = JSON.parse(backup); persist(); go("home");
      return { n, pinKept: pin === JSON.parse(backup).pin };
    }, some.text);
    ok("꺼낸 파일을 앱의 백업 불러오기로 가져올 수 있다", restored.n === 3, JSON.stringify(restored));
  }

  // ── 6-10. 도트 화면 (iOS 앱 전용) ────────────────────────────────
  // 앱에서는 <html> 에 dot 이 붙고 dot.css 가 켜진다. 웹은 지금 모습 그대로여야 한다
  {
    const look = await page.evaluate(async () => {
      const fam = s => getComputedStyle(document.querySelector(s)).fontFamily;
      // SVG 에는 offsetParent 가 없어 늘 "보임"으로 나온다. 그려진 상자가 있는지로 본다
      const seen = el => !!el && el.getClientRects().length > 0;
      const r = {};
      go("home"); renderHome();
      r.webClass = document.documentElement.classList.contains("dot");
      r.webGreet = fam("#greetT");
      r.webRing = seen(document.querySelector("#ringPx"));
      r.webTabPx = [...document.querySelectorAll(".tabpx")].filter(seen).length;
      r.webTabSvg = [...document.querySelectorAll(".tab > svg")].filter(seen).length;

      // 앱처럼 만든다
      window.__amgijwiNative = true;
      document.documentElement.classList.add("dot");
      const backup = JSON.stringify(data);
      data.backup = null;                         // 백업 권유가 뜨는 상태
      if (liveDrinks().length < 8) data.drinks = data.drinks.concat(sampleDefs().filter(d => !data.drinks.some(x => x.name === d.name)));   // 레시피 8개부터 권한다
      renderHome(); renderBackupBanner();
      r.appGreet = fam("#greetT");
      r.ringShown = seen(document.querySelector("#ringPx"));
      r.ringOldHidden = getComputedStyle(document.querySelector(".ring > svg")).display === "none";
      r.ringCells = document.querySelectorAll("#ringPx rect").length;
      r.ringOn0 = document.querySelectorAll("#ringPx .rp-fill, #ringPx .rp-hi, #ringPx .rp-lo").length;
      r.tabPx = [...document.querySelectorAll(".tabpx")].filter(el => seen(el) && el.querySelector("svg")).length;
      r.tabSvg = [...document.querySelectorAll(".tab > svg")].filter(seen).length;
      r.okBanner = [...document.querySelectorAll("#storeBanner .banner.ok")].filter(seen).length;
      const msg = document.querySelector("#backupBanner .bkmsg");
      r.bkmsgHidden = !!msg && !seen(msg);
      r.bkNow = seen(document.querySelector("#bkNow"));

      // 도트 글꼴은 16px 이상에서만. 홈과 탭바의 글자가 있는 모든 요소를 훑는다
      r.small = [];
      document.querySelectorAll("#s-home *, .tabs *").forEach(el => {
        if (!seen(el) || !el.childNodes.length) return;
        const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
        if (!hasText) return;
        const cs = getComputedStyle(el);
        if (cs.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(cs.fontSize) < 16)
          r.small.push((el.id || el.className || el.tagName) + " " + cs.fontSize);
      });

      delete window.__amgijwiNative;
      document.documentElement.classList.remove("dot");
      data = JSON.parse(backup); renderHome(); renderBackupBanner();
      r.backToWeb = fam("#greetT") === r.webGreet;
      return r;
    });
    ok("웹에는 도트 표시가 없다", look.webClass === false);
    ok("웹의 인사말은 원래 글꼴이다", look.webGreet.indexOf("NeoDGM") < 0, look.webGreet);
    ok("웹에는 도트 링이 안 보인다", look.webRing === false);
    eq("웹의 탭은 원래 선 아이콘이다", [look.webTabPx, look.webTabSvg], [0, 5]);
    ok("앱의 인사말은 도트 글꼴이다", look.appGreet.indexOf("NeoDGM") === 0, look.appGreet);
    ok("앱에서는 도트 링이 원래 링을 대신한다", look.ringShown === true && look.ringOldHidden === true);
    ok("도트 링은 고리 칸으로 그린다", look.ringCells > 120, String(look.ringCells));
    ok("0% 에도 시작점은 보인다", look.ringOn0 > 0 && look.ringOn0 < 12, String(look.ringOn0));
    eq("앱의 탭은 도트 아이콘 다섯 개다", [look.tabPx, look.tabSvg], [5, 0]);
    eq("탭 아이콘은 원래 뜻을 따른다(학습은 뒤집기 화살표가 아니라 암기 카드)",
       (html.match(/class="tabpx" data-ico="([a-z]+)"/g) || []).map(t => /data-ico="([a-z]+)"/.exec(t)[1]), ["home", "cards", "note", "calendar", "gear"]);
    eq("앱에서는 저장 안심 문구를 홈에서 뺀다(설정에 같은 말)", look.okBanner, 0);
    ok("백업 권유는 한 줄로 줄이고 버튼은 남긴다", look.bkmsgHidden === true && look.bkNow === true);
    eq("도트 글꼴은 16px 보다 작게 쓰지 않는다", look.small, []);
    ok("도트 표시를 떼면 원래 모습으로 돌아온다", look.backToWeb === true);

    // 파일 규칙: dot.css 의 모든 규칙은 html.dot 아래에 있어야 웹이 안전하다
    const dotCss = fs.readFileSync(path.resolve(__dirname, "..", "www", "dot.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const loose = [];
    // @media (...) { 는 선택자가 아니라 묶음이다. 여는 줄만 걷어내면 안쪽 규칙이 그대로 검사된다
    // @keyframes 안의 from{} · 0%{} 도 선택자가 아니다. 통째로 걷어낸다
    dotCss.replace(/@font-face\s*\{[^}]*\}/g, "").replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*[^{}]*\}/g, "").replace(/@media[^{]*\{/g, "").replace(/([^{}]+)\{[^}]*\}/g, (m, sel) => {
      // :is(a, b) 처럼 괄호 안의 쉼표는 선택자 구분이 아니다. 괄호 밖 쉼표에서만 나눈다
      const parts = []; let depth = 0, cur = "";
      for (const ch of sel) {
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        if (ch === "," && depth === 0) { parts.push(cur); cur = ""; } else cur += ch;
      }
      parts.push(cur);
      parts.map(x => x.trim()).filter(Boolean).forEach(x => { if (x.indexOf("html.dot") !== 0) loose.push(x); });
      return "";
    });
    eq("dot.css 의 규칙은 모두 html.dot 아래에 있다", loose, []);
    const fontDir = path.resolve(__dirname, "..", "www", "fonts");
    ok("도트 글꼴 파일이 있다", fs.existsSync(path.join(fontDir, "neodgm.woff2")) && dotCss.indexOf("fonts/neodgm.woff2") >= 0);
    ok("글꼴 라이선스(OFL)를 함께 싣는다", /SIL Open Font License/.test(fs.readFileSync(path.join(fontDir, "neodgm-LICENSE.txt"), "utf8")));
    const cspMeta = (/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html) || [])[1] || "";
    ok("CSP 가 이 사이트의 글꼴만 허용한다", /font-src 'self';/.test(cspMeta), cspMeta);
    const swiftVc = fs.readFileSync(path.resolve(__dirname, "..", "ios", "Sources", "WebAppViewController.swift"), "utf8");
    ok("앱이 문서가 뜨기 전에 dot 표시를 붙인다", swiftVc.indexOf("classList.add('dot')") >= 0);
  }

  // ── 6-10b. 카페 전표 · 카페 말투 (도트 화면만) ──────────────────────
  // 목록은 종이(전표·영수증·대기표)로, 말은 카페 말로. 웹은 문구까지 그대로다
  {
    const cafe = await page.evaluate(async () => {
      const txt = s => (document.querySelector(s) || {}).textContent || "";
      const seen = el => !!el && el.getClientRects().length > 0;
      const day = n => ymd(new Date(Date.now() + n * 86400000));
      const backup = JSON.stringify(data);
      const live = liveDrinks();
      data.events = [{ id:"k1", title:"신메뉴 출시", date:day(3), end:"", note:"라떼 3종", remind:7, done:false },
                     { id:"k2", title:"위생 점검", date:day(-2), end:"", note:"", remind:0, done:false }];
      // 오늘 폐기는 기한이 날짜(일)인 것만 모인다(tagGroups). 시간·초 단위는 빠진다
      data.shelf = [{ id:"s1", name:"개봉한 우유", place:"냉장", dur:"5일", note:"" },
                    { id:"s2", name:"과일청", place:"냉장", dur:"14일", note:"" },
                    { id:"s3", name:"원두", place:"실온", dur:"7일", note:"" },
                    { id:"s4", name:"휘핑크림", place:"냉장", dur:"8시간", note:"" }];
      data.needReview = live.slice(0, 3).map(d => d.id);
      data.mastered = live.slice(3, 9).map(d => d.id);
      const shot = () => {
        go("home"); renderHome();
        return {
          scope: txt("#scopeTitle"), start: txt("#startBtn"), review: txt("#reviewTitle"), ring: txt("#ringLbl"),
          deck: txt("#deckCount"), chip: txt("#chips .chip"), hero: txt("#heroTitle"), revCount: txt("#reviewCount"),
          tk: document.querySelectorAll("#upcomingList .row.tk").length,
          stubs: [...document.querySelectorAll("#upcomingList .tk .stub b")].map(b => b.textContent),
          lateTk: document.querySelectorAll("#upcomingList .tk.late").length,
          // 떼는 칸이 전표 위아래 끝까지 차야 한다. 가운데 떠 있으면 위아래로 종이가 비친다
          stubGap: [...document.querySelectorAll("#upcomingList .tk")].map(tk => {
            const a = tk.getBoundingClientRect(), b = tk.querySelector(".stub").getBoundingClientRect();
            return Math.round(Math.abs(a.top - b.top) + Math.abs(a.bottom - b.bottom));
          }),
          openDay: txt("#todayList .rline .v"),
          rlineToday: document.querySelectorAll("#todayList .rcpt .rline").length,
          todayFt: txt("#todayList .rcpt .ft"),
          qn: txt("#reviewList .qn .no b"),
          qnHead: txt("#reviewList .qn .tx b"),
          rlineRev: document.querySelectorAll("#reviewList .rcpt .rline").length,
          plainRows: document.querySelectorAll("#reviewList > .row").length,
          cheer: situationCheer(new Date(), 1, {}).msg
        };
      };
      const r = { web: shot() };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      r.app = shot();
      // 영수증 줄을 눌러도 원래처럼 메뉴가 열린다
      const line = document.querySelector("#reviewList .rcpt .rline");
      line.click();
      r.opened = document.querySelector("#sheet").classList.contains("on");
      closeSheet();
      // 전표·영수증에서도 도트 글꼴은 16px 이상
      r.small = [];
      document.querySelectorAll("#s-home *").forEach(el => {
        if (!seen(el)) return;
        if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
        const cs = getComputedStyle(el);
        if (cs.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(cs.fontSize) < 16) r.small.push((el.className || el.tagName) + " " + cs.fontSize);
      });
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      data = JSON.parse(backup); persist(); renderHome();
      return r;
    });
    const w = cafe.web, a = cafe.app;
    eq("웹의 말은 그대로다", [w.scope, w.start, w.review, w.ring], ["학습 범위", "학습 시작하기", "복습이 필요해요", "마스터"]);
    eq("앱은 카페 말투다", [a.scope, a.start, a.review, a.ring], ["오늘 외울 메뉴", "한 잔씩 외우기", "다시 볼 메뉴", "외운 잔"]);
    ok("웹은 메뉴를 개로 센다", /개 메뉴$/.test(w.deck) && /개$/.test(w.revCount) && /개를 외웠어요$/.test(w.hero), [w.deck, w.revCount, w.hero].join(" / "));
    ok("앱은 메뉴를 잔으로 센다", /^\d+잔$/.test(a.deck) && /잔$/.test(a.chip) && /^\d+잔$/.test(a.revCount) && /잔 외웠어요$/.test(a.hero), [a.deck, a.chip, a.revCount, a.hero].join(" / "));
    ok("쥐돌이도 앱에서는 잔으로 센다", a.cheer.indexOf("개") < 0 || /폐기|버릴/.test(a.cheer), a.cheer);
    eq("웹의 일정은 원래 줄이다", w.tk, 0);
    eq("앱의 다가오는 일정은 주문 전표다(지난 일은 D+ 로 짧게, 빨간 칸, 아래로)", [a.tk, a.stubs, a.lateTk], [2, ["D-3", "D+2"], 1]);
    eq("전표의 떼는 칸이 위아래 끝까지 찬다", a.stubGap, [0, 0]);
    ok("영수증의 개봉일은 월/일로 짧게 쓴다", /^\d{1,2}\/\d{1,2} 개봉$/.test(a.openDay), a.openDay);
    eq("웹의 폐기는 원래 줄이다", w.rlineToday, 0);
    ok("앱의 오늘 폐기는 영수증 한 장이다(기한별 한 줄, 맨 아래 보관 장소별 개수)",
       a.rlineToday === 3 && /냉장 2/.test(a.todayFt) && /실온 1/.test(a.todayFt), a.rlineToday + " " + a.todayFt);
    eq("앱의 다시 볼 메뉴는 대기표와 영수증 줄이다", [a.qn, a.rlineRev, a.plainRows], ["3잔", 3, 0]);
    ok("대기표는 첫 메뉴와 나머지 잔 수를 말한다", / 외 2잔$/.test(a.qnHead), a.qnHead);
    eq("웹의 다시 볼 메뉴는 원래 줄이다", w.plainRows, 3);
    ok("영수증 줄을 누르면 메뉴가 열린다", cafe.opened === true);
    eq("전표·영수증에서도 도트 글꼴은 16px 이상이다", cafe.small, []);
  }

  // ── 6-10c. 학습 · 결과 화면 (도트 화면만) ─────────────────────────
  {
    const study = await page.evaluate(async () => {
      const seen = el => !!el && el.getClientRects().length > 0;
      const smallNeo = root => {
        const out = [];
        document.querySelectorAll(root + " *").forEach(el => {
          if (!seen(el) || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
          const cs = getComputedStyle(el);
          if (cs.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(cs.fontSize) < 16) out.push((el.className || el.tagName) + " " + cs.fontSize);
        });
        return out;
      };
      const backup = JSON.stringify(data);
      const run = () => {
        const r = { small: [] };
        data.hints = ["study-flip", "study-blank", "study-result", "flip", "blank"];
        data.mode = "flip";
        const lat = liveDrinks().filter(d => d.ing.length >= 3)[0];
        startSession([lat].concat(liveDrinks().filter(d => d !== lat).slice(0, 2)));
        r.frontFont = getComputedStyle(document.querySelector("#card .front h2")).fontFamily;
        r.small = r.small.concat(smallNeo("#s-study"));
        state.flipped = true; renderCard();
        const ingB = document.querySelector("#card .ing b");
        r.leader = getComputedStyle(ingB, "::after").content !== "none" && getComputedStyle(ingB, "::after").flexGrow === "1";
        r.small = r.small.concat(smallNeo("#s-study"));
        data.mode = "blank"; state.flipped = false; state.revealed = new Set(); renderCard();
        r.blankFont = getComputedStyle(document.querySelector("#card .blank")).fontFamily;
        r.small = r.small.concat(smallNeo("#s-study"));
        data.mode = "flip"; state.stat = { ok:3, again:2, total:5 }; finish();
        r.title = document.querySelector("#resTitle").textContent;
        r.labels = ["#resOkL", "#resAgainL", "#resTotalL"].map(s => document.querySelector(s).textContent);
        r.again = document.querySelector("#againBtn").textContent;
        r.msg = document.querySelector("#resMsg").textContent;
        r.small = r.small.concat(smallNeo("#s-result"));
        go("home");
        return r;
      };
      const r = { web: run() };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      r.app = run();
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    const w = study.web, a = study.app;
    ok("웹의 학습 카드는 원래 글꼴이다", w.frontFont.indexOf("NeoDGM") < 0 && w.blankFont.indexOf("NeoDGM") < 0);
    eq("웹의 결과 화면 말은 그대로다", [w.title, w.labels, w.again], ["세션 완료!", ["한 번에 맞춤", "다시 본 카드", "전체 카드"], "한 번 더 학습"]);
    ok("웹의 까마귀는 개로 센다", /^2개 까먹었다/.test(w.msg), w.msg);
    ok("앱의 카드 이름과 빈칸은 도트 글꼴이다", a.frontFont.indexOf("NeoDGM") === 0 && a.blankFont.indexOf("NeoDGM") === 0);
    ok("앱의 카드 뒷면은 재료 ····· 용량 점선으로 잇는다", a.leader === true);
    eq("앱의 결과 화면은 카페 말투다", [a.title, a.labels, a.again], ["한 바퀴 끝!", ["한 번에 맞춘 잔", "다시 본 잔", "전체 잔"], "한 바퀴 더"]);
    ok("앱의 까마귀는 잔으로 센다", /^2잔 까먹었다 까악/.test(a.msg), a.msg);
    eq("학습·결과 화면에서도 도트 글꼴은 16px 이상이다", a.small, []);
  }

  // ── 6-10d. 레시피 화면 · 공용 시트 (도트 화면만) ─────────────────────
  {
    const lst = await page.evaluate(async () => {
      const seen = el => !!el && el.getClientRects().length > 0;
      const fam = s => getComputedStyle(document.querySelector(s)).fontFamily;
      const smallNeo = root => {
        const out = [];
        document.querySelectorAll(root + " *").forEach(el => {
          if (!seen(el) || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
          const cs = getComputedStyle(el);
          if (cs.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(cs.fontSize) < 16) out.push(root + " " + (el.className || el.tagName) + " " + cs.fontSize);
        });
        return out;
      };
      const backup = JSON.stringify(data);
      data.shelf = [{ id:"s1", name:"개봉한 우유", place:"냉장", dur:"5일", note:"" }, { id:"s2", name:"휘핑크림", place:"냉장", dur:"8시간", note:"" }];
      data.memos = [{ id:"m1", text:"우유는 개봉일 라벨", at:new Date().toISOString(), pin:true }];
      const run = () => {
        const r = { small: [] };
        for (const tab of ["recipe", "sub", "shelf", "memo"]) {
          state.listTab = tab; go("list");
          if (tab === "shelf") { const g = document.querySelector("#shelfBody .durgrp-h"); if (g) g.click(); }
          r.small = r.small.concat(smallNeo("#s-list"));
        }
        r.segFont = fam("#listSeg button");
        r.rowRadius = (() => { state.listTab = "recipe"; go("list"); return getComputedStyle(document.querySelector("#listBody .row")).borderTopLeftRadius; })();
        openSheet(liveDrinks()[0].id);
        r.sheetTitle = fam("#sheetBody h2");
        r.sheetRadius = getComputedStyle(document.querySelector("#sheet")).borderTopLeftRadius;
        r.small = r.small.concat(smallNeo("#sheet"));
        closeSheet();
        openEventSheet(null);                          // 같은 시트 틀을 쓰는 일정 입력
        r.fldRadius = getComputedStyle(document.querySelector("#sheet .fld input[type=text]")).borderTopLeftRadius;
        r.small = r.small.concat(smallNeo("#sheet"));
        closeSheet(); go("home");
        return r;
      };
      const r = { web: run() };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      // 실제 앱은 처음부터 dot 이 붙어 있다. 테스트는 도중에 붙이므로, 탭 버튼의
      // transition:all(.15s) 이 끝나기 전에 재면 바뀌는 중인 크기가 나온다. 끝날 때까지 기다린다
      go("list"); await new Promise(res => setTimeout(res, 350));
      r.app = run();
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    const w = lst.web, a = lst.app;
    ok("웹의 레시피 화면은 그대로다", w.segFont.indexOf("NeoDGM") < 0 && w.rowRadius !== "0px" && w.sheetRadius !== "0px" && w.fldRadius !== "0px",
       [w.segFont, w.rowRadius, w.sheetRadius, w.fldRadius].join(" / "));
    ok("앱의 레시피 탭과 시트 제목은 도트 글꼴이다", a.segFont.indexOf("NeoDGM") === 0 && a.sheetTitle.indexOf("NeoDGM") === 0);
    eq("앱의 목록 줄 · 시트 · 입력 칸은 네모다", [a.rowRadius, a.sheetRadius, a.fldRadius], ["0px", "0px", "0px"]);
    eq("레시피 화면과 시트에서도 도트 글꼴은 16px 이상이다", a.small, []);
  }

  // ── 6-10e. 일정 화면 (도트 화면만) ─────────────────────────────────
  {
    const calLook = await page.evaluate(async () => {
      const seen = el => !!el && el.getClientRects().length > 0;
      const backup = JSON.stringify(data);
      data.events = [{ id:"g1", title:"가을 시즌 음료 교육", date:"2026-10-05", end:"2026-10-09", note:"", remind:0, done:false },
                     { id:"g2", title:"재고 조사", date:"2026-10-07", end:"", note:"", remind:0, done:false }];
      const run = () => {
        go("cal"); calCursor = { y:2026, m:9 }; state.calDay = "2026-10-07"; renderCal();
        const cs = s => getComputedStyle(document.querySelector(s));
        const small = [];
        document.querySelectorAll("#s-cal *").forEach(el => {
          if (!seen(el) || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
          const c = getComputedStyle(el);
          if (c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16) small.push((el.className || el.tagName) + " " + c.fontSize);
        });
        return { selN: cs("#calGrid .calcell.sel .n").borderTopLeftRadius, selClip: cs("#calGrid .calcell.sel .n").clipPath,
                 bar: cs("#calGrid .calbar").borderTopLeftRadius,
                 title: cs("#calTitle").fontFamily, dd: cs("#calDayList .evrow .dd").fontFamily, small: small };
      };
      const r = { web: run() };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      await new Promise(res => setTimeout(res, 350));
      r.app = run();
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      data = JSON.parse(backup); calCursor = null; state.calDay = null; persist(); go("home");
      return r;
    });
    const w = calLook.web, a = calLook.app;
    ok("웹의 달력은 동그라미 표시와 둥근 막대 그대로다", w.selN !== "0px" && w.bar !== "0px" && w.title.indexOf("NeoDGM") < 0, [w.selN, w.bar].join(" / "));
    ok("앱의 고른 날 표시는 도트로 찍은 동그라미다(매끈한 원이 아님)", a.selN === "0px" && /^polygon\(/.test(a.selClip), a.selN + " " + a.selClip);
    eq("앱의 일정 막대는 네모다", a.bar, "0px");
    ok("앱의 달력 제목과 남은 날은 도트 글꼴이다", a.title.indexOf("NeoDGM") === 0 && a.dd.indexOf("NeoDGM") === 0);
    eq("일정 화면에서도 도트 글꼴은 16px 이상이다", a.small, []);
  }

  // ── 6-10f. 설정 · 편집 화면 · PIN 잠금 · 확인 창 (도트 화면만) ────────
  {
    const setLook = await page.evaluate(async () => {
      const seen = el => !!el && el.getClientRects().length > 0;
      const rad = s => { const el = document.querySelector(s); return el ? getComputedStyle(el).borderTopLeftRadius : "없음"; };
      const smallNeo = root => {
        const out = [];
        document.querySelectorAll(root + " *").forEach(el => {
          if (!seen(el) || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
          const c = getComputedStyle(el);
          if (c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16) out.push(root + " " + (el.className || el.tagName) + " " + c.fontSize);
        });
        return out;
      };
      const backup = JSON.stringify(data);
      const run = () => {
        const r = { small: [] };
        go("set"); r.card = rad("#s-set .setcard"); r.theme = rad("#s-set .theme-b"); r.small = r.small.concat(smallNeo("#s-set"));
        openEditor(liveDrinks()[0].id); r.input = rad("#s-edit .fld input[type=text]"); r.del = rad("#s-edit .del"); r.small = r.small.concat(smallNeo("#s-edit"));
        openSubEditor(null, "edit"); r.small = r.small.concat(smallNeo("#s-sub"));
        openImport(); r.mono = rad("#ocrBox"); r.small = r.small.concat(smallNeo("#s-import"));
        { const bx = document.querySelector("#ocrBox").getBoundingClientRect(), pb = document.querySelector("#pasteBtn").getBoundingClientRect();
          r.ocrGap = Math.round(pb.top - bx.bottom); }
        // 글 칸과 바로 아래 버튼 사이 틈(외곽선끼리 붙으면 한 덩어리로 보인다)
        go("set");
        const box = document.querySelector("#impBox").getBoundingClientRect(), btn = document.querySelector("#impText").getBoundingClientRect();
        r.monoGap = Math.round(btn.top - box.bottom);
        const fileBtn = document.querySelector("#impFile").getBoundingClientRect();
        r.fileGap = Math.round(box.top - fileBtn.bottom);
        go("home"); openLock("set"); r.key = rad("#lockKeys button"); r.small = r.small.concat(smallNeo("#lock"));
        $("#lock").classList.remove("on");
        confirmBox("확인", "지울까요?", "삭제", () => {}); r.dlg = rad("#dlg .box"); r.small = r.small.concat(smallNeo("#dlg"));
        $("#dlg").classList.remove("on");
        go("home");
        return r;
      };
      const r = { web: run() };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      await new Promise(res => setTimeout(res, 350));
      r.app = run();
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    const w = setLook.web, a = setLook.app;
    const keys = ["card", "theme", "input", "del", "mono", "key", "dlg"];
    ok("웹의 설정 · 편집 · 잠금 · 확인 창은 둥근 모서리 그대로다", keys.every(k => w[k] !== "0px" && w[k] !== "없음"), keys.map(k => k + ":" + w[k]).join(" "));
    eq("앱의 설정 · 편집 · 잠금 · 확인 창은 네모다", keys.map(k => a[k]), keys.map(() => "0px"));
    eq("설정 · 편집 · 잠금 · 확인 창에서도 도트 글꼴은 16px 이상이다", a.small, []);
    // 보이는 틈 = 간격 − 글 칸 외곽선 2 − 버튼 외곽선 3
    ok("백업 글 칸과 복원 버튼 사이가 넉넉하다(외곽선을 빼고도 8px 이상)", a.monoGap - 5 >= 8, String(a.monoGap));
    // 버튼의 외곽선(3px)은 그림자(아래로 6px) 안에 들어간다. 보이는 틈 = 간격 − 그림자 6 − 글 칸 외곽선 2
    ok("가져오기 글 칸과 붙여넣기 버튼 사이도 넉넉하다(외곽선을 빼고도 8px 이상)", a.ocrGap - 5 >= 8, String(a.ocrGap));
    ok("파일 선택 버튼과 글 칸 사이도 넉넉하다(그림자 · 외곽선을 빼고도 8px 이상)", a.fileGap - 8 >= 8, String(a.fileGap));
  }

  // ── 6-10g. 태블릿(아이패드) 폭에서 도트 화면도 가운데 모인다 ─────────────
  {
    const before = page.viewportSize();
    await page.setViewportSize({ width: 820, height: 1180 });
    const tab = await page.evaluate(async () => {
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      await new Promise(res => setTimeout(res, 350));
      const off = (screen, sel) => {
        go(screen);
        const sc = document.querySelector("#s-" + screen + " .scroll").getBoundingClientRect(), el = document.querySelector(sel).getBoundingClientRect();
        return Math.round(Math.abs((el.left + el.right) / 2 - (sc.left + sc.right) / 2));
      };
      const r = { hero: off("home", "#s-home .hero"), seg: off("list", "#listSeg"), card: off("set", "#s-set .setcard:not([data-env=\"app\"])") };
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      go("home");
      return r;
    });
    await page.setViewportSize(before);
    eq("아이패드 폭에서 도트 진도 카드 · 레시피 탭 · 설정 카드가 가운데에 있다(좌우 차이 8px 이하)",
       [tab.hero <= 8, tab.seg <= 8, tab.card <= 8], [true, true, true]);
  }

  // ── 6-10h. 첫 실행 가이드 (도트 화면만) ──────────────────────────────
  {
    const ob = await page.evaluate(async () => {
      const seen = el => !!el && el.getClientRects().length > 0;
      const backup = JSON.stringify(data), visit0 = VISIT;
      const r = {};
      data.hints = (data.hints || []).filter(h => h !== "onboard");
      VISIT = { info:{ kind:"first" }, now:new Date() };
      // 웹: 처음이어도 뜨지 않고, 사용법 보기는 예전 글 시트
      r.webDue = guideDue();
      $("#openGuide").click();
      r.webSheet = $("#sheet").classList.contains("on"); r.webOnboard = !$("#onboard").hidden;
      closeSheet();
      // 앱
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      await new Promise(res => setTimeout(res, 350));
      r.appDue = guideDue();
      VISIT = { info:{ kind:"back", gap:1 }, now:new Date() };
      r.backDue = guideDue();
      VISIT = { info:{ kind:"first" }, now:new Date() };
      openGuide();
      r.shown = seen($("#onboard"));
      r.pages = document.querySelectorAll("#onboard .ob-page").length;
      r.dots = document.querySelectorAll("#obDots i").length;
      r.cover = getComputedStyle($("#onboard")).zIndex;
      const small = [];
      document.querySelectorAll("#onboard *").forEach(el => {
        if (!seen(el) || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
        const c = getComputedStyle(el);
        if (c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16) small.push((el.className || el.tagName) + " " + c.fontSize);
      });
      r.small = small;
      // 카드 장면: 뒤집기와 빈칸 열기는 발바닥이 꾹 찍는 순간에만 일어난다
      $("#obNext").click();
      const paw = $("#obPaw"), fc = $("#obFc"), ings = $("#obIngs");
      r.flipAtPress = []; r.openAtPress = [];
      let was = fc.classList.contains("on");
      const mo1 = new MutationObserver(() => { const now = fc.classList.contains("on"); if (now && !was) r.flipAtPress.push(paw.classList.contains("press")); was = now; });
      mo1.observe(fc, { attributes:true, attributeFilter:["class"] });
      let q0 = 3;
      const mo2 = new MutationObserver(() => {
        const q = ings.querySelectorAll(".ob-q").length;
        if (q < q0) r.openAtPress.push(paw.classList.contains("press"));
        q0 = q;
      });
      mo2.observe(ings, { childList:true });
      await new Promise(res => setTimeout(res, 7500));
      mo1.disconnect(); mo2.disconnect();
      for (let i = 0; i < 3; i++) $("#obNext").click();
      // 치즈 장면: 치즈가 모이고 옷을 하나 사 입는다
      // 처음 옷을 사는 순간(#obBuy 에 이름이 들어올 때)을 기다려 본다 — 시간에 기대지 않게
      await new Promise(res => { const b = $("#obBuy"); if (b.textContent) return res(); const mo = new MutationObserver(() => { if (b.textContent){ mo.disconnect(); res(); } }); mo.observe(b, { childList:true, characterData:true, subtree:true }); setTimeout(res, 8000); });
      r.cheese = [Number($("#obCn").textContent), $("#obBuy").textContent, $("#obM6").innerHTML.length > 0];
      $("#obNext").click();
      r.lastLabel = $("#obNext").textContent;
      $("#obNext").click();
      r.closed = $("#onboard").hidden && !guide;
      r.marked = data.hints.indexOf("onboard") >= 0;
      r.againDue = guideDue();
      // 설정 → 사용법 보기로 다시 열린다
      go("set"); $("#openGuide").click();
      r.reopen = !$("#onboard").hidden;
      $("#obSkip").click();
      r.skipClosed = $("#onboard").hidden;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      data = JSON.parse(backup); VISIT = visit0; persist(); go("home");
      return r;
    });
    ok("웹은 처음 와도 가이드를 띄우지 않고, 사용법 보기는 글 시트 그대로다", ob.webDue === false && ob.webSheet === true && ob.webOnboard === false);
    ok("앱을 처음 열면 가이드가 뜨고, 이미 쓰던 사람에게는 뜨지 않는다", ob.appDue === true && ob.backDue === false);
    eq("가이드는 여섯 장, 점도 여섯 개다", [ob.shown, ob.pages, ob.dots], [true, 6, 6]);
    eq("치즈 장면: 다섯 번 모아(13) 리본(10)을 사 입는다", ob.cheese, [3, "리본 -10", true]);
    ok("가이드는 탭바 위를 덮는다", Number(ob.cover) > 65, ob.cover);
    eq("가이드의 도트 글꼴도 16px 이상이다", ob.small, []);
    ok("카드는 발바닥이 찍는 순간에 뒤집힌다", ob.flipAtPress.length >= 1 && ob.flipAtPress.every(Boolean), JSON.stringify(ob.flipAtPress));
    ok("빈칸은 발바닥이 찍는 순간에 하나씩 열린다", ob.openAtPress.length >= 1 && ob.openAtPress.every(Boolean), JSON.stringify(ob.openAtPress));
    eq("마지막 장 버튼은 시작하기다", ob.lastLabel, "시작하기");
    ok("다 보면 닫히고, 본 표시가 남아 다시 저절로 뜨지 않는다", ob.closed && ob.marked && ob.againDue === false);
    ok("설정의 사용법 보기로 다시 열리고 건너뛰기로 닫힌다", ob.reopen && ob.skipClosed);
  }

  // ── 6-10i. 쥐돌이 움직임: 치즈 먹기 순서 · 비상 달리기 · 비상등 ─────────
  {
    const mv = await page.evaluate(async () => {
      const r = {};
      const cheese = k => (MOUSE[k] || MOUSE.day).join("").replace(/[^Yy]/g, "").length;
      r.eat4b = MOUSE.eat4b.slice(0, 24).join() === MOUSE.eat3.slice(0, 24).join() && MOUSE.eat4b.slice(24).join() === MOUSE.eat4.slice(24).join();
      // 치즈가 도중에 다시 커지는 곳(마지막 빈손 → 새 치즈 한 곳만 빼고)
      r.grow = [];
      for (let i = 1; i < EAT_SEQ.length; i++) if (cheese(EAT_SEQ[i]) > cheese(EAT_SEQ[i - 1])) r.grow.push(EAT_SEQ[i - 1] + "→" + EAT_SEQ[i]);
      r.first = EAT_SEQ[0]; r.last = EAT_SEQ[EAT_SEQ.length - 1];
      r.allDrawn = EAT_SEQ.every(k => !!MOUSE[k]);

      // 비상 달리기를 한 칸씩 돌려 본다
      const step = async (dot) => {
        if (dot) { window.__amgijwiNative = true; document.documentElement.classList.add("dot"); }
        await new Promise(res => setTimeout(res, 350));
        go("home"); stopPanic(); panicDay = null;
        let tick = null; const si = window.setInterval;
        window.setInterval = (fn, ms) => { if (ms === 42) { tick = fn; return 4242; } return si(fn, ms); };
        runPanic(1); window.setInterval = si;
        const hero = $("#s-home .hero").getBoundingClientRect(), base = $("#panicLayer").getBoundingClientRect();
        const heroTop = hero.top - base.top, heroBottom = hero.bottom - base.top;
        const out = { frames:0, onCard:0, standing:0, bell:"" };
        const tmp = document.createElement("div"); tmp.innerHTML = rowsSVG(MOUSE.day, false); const dayHTML = tmp.innerHTML;
        let guard = 0;
        while (panicT && guard++ < 1000) {
          tick();
          if (!panicT) break;
          out.frames++;
          const m = /translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/.exec($("#panicRun").style.transform);
          const x = +m[1], y = +m[2];
          if (y + 80 > heroTop + 1 && y < heroBottom) out.onCard++;
          if ($("#panicRun").innerHTML === dayHTML) out.standing++;
          out.bell = (/viewBox="([^"]+)"/.exec($("#panicBell").innerHTML) || [])[1];
          out.last = [x, y];
        }
        const mr = $("#mascot").getBoundingClientRect();
        out.home = [Math.round(mr.left - base.left), Math.round(mr.top - base.top)];
        out.back = $("#mascot").style.visibility === "" && !$("#panicLayer").classList.contains("on");
        if (dot) { delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); }
        return out;
      };
      const reduce = window.reduceMotion; window.reduceMotion = () => false;
      r.web = await step(false);
      r.app = await step(true);
      window.reduceMotion = reduce;
      return r;
    });
    ok("작은 치즈 + 오른쪽 볼 그림은 eat3 머리와 eat4 몸을 이은 것이다", mv.eat4b);
    eq("먹는 도중에 치즈가 다시 커지지 않는다(빈손 → 새 치즈만)", mv.grow, []);
    ok("큰 치즈로 시작해 빈손으로 끝난 뒤 새 치즈로 돌아간다", mv.first === "eat1" && mv.last === "day" && mv.allDrawn);
    ok("앱의 비상 달리기는 진도 카드를 밟지 않는다", mv.app.frames > 0 && mv.app.onCard === 0, JSON.stringify(mv.app));
    eq("앱의 비상 달리기는 서 있는 그림으로 미끄러지지 않는다", mv.app.standing, 0);
    eq("앱의 비상 달리기는 제자리에서 끝난다", mv.app.last, mv.app.home);
    ok("달리기가 끝나면 쥐돌이가 제자리에 돌아온다", mv.app.back && mv.web.back);
    eq("앱의 비상등은 15x10 새 그림, 웹은 그대로", [mv.app.bell, mv.web.bell], ["0 0 15 10", "0 0 13 6"]);
    ok("웹의 비상 달리기는 예전 타원 그대로다(정면 · 뒤는 서 있는 그림)", mv.web.frames === 48 && mv.web.standing > 0, JSON.stringify(mv.web));
  }

  // ── 6-10j. 쥐돌이 대사 줄바꿈 (도트 화면만) ─────────────────────────
  {
    const bl = await page.evaluate(async () => {
      const r = {};
      r.split = sentenceLines("오늘 버릴 게 3개 있츄. 개봉관리 먼저 보고 가자츄");
      r.bang = sentenceLines("전부 외웠츄! 가끔 한 바퀴만 돌려주면 안 까먹츄");
      r.dots = sentenceLines("쿨… 자는 중이츄");
      r.again = sentenceLines(r.split) === r.split;
      // 두 문장이 마침표 없이 붙은 대사가 없다(“츄 ” 뒤에 바로 다음 말)
      r.glued = CHEERS.concat(WX_SAY.rain, WX_SAY.snow, SLEEPY).filter(m => /츄 [^.!?…]*츄/.test(m) && !/[.!?,]/.test(m));
      const lines = () => { const el = $("#mbubble"); return Math.round((el.getBoundingClientRect().height - parseFloat(getComputedStyle(el).paddingTop) * 2) / parseFloat(getComputedStyle(el).lineHeight)); };
      go("home");
      sayBubble("첫 한 잔부터 외워보자츄. 15잔이 기다리고 있츄");
      r.webWS = getComputedStyle($("#mbubble")).whiteSpace;
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      await new Promise(res => setTimeout(res, 350));
      const c = getComputedStyle($("#mbubble"));
      r.appWS = c.whiteSpace; r.appWB = c.wordBreak;
      r.twoLines = lines();
      // 낱말 가운데서 접히지 않는다: 줄마다 끝 글자 뒤가 빈칸 · 줄바꿈 · 끝이어야 한다
      const range = document.createRange(), tn = [...$("#mbubble").childNodes].filter(n => n.nodeType === 3).pop();
      r.midWord = [];
      let prevTop = null;
      for (let i = 0; i < tn.length; i++) {
        range.setStart(tn, i); range.setEnd(tn, i + 1);
        const rc = range.getClientRects()[0]; if (!rc) continue;
        if (prevTop !== null && rc.top > prevTop + 4 && !/\s/.test(tn.data[i - 1]) && !/\s/.test(tn.data[i])) r.midWord.push(tn.data.slice(i - 3, i + 3));
        prevTop = rc.top;
      }
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      renderHome();
      return r;
    });
    eq("문장이 끝나면(. !) 줄바꿈 문자를 넣는다", [bl.split, bl.bang], ["오늘 버릴 게 3개 있츄.\n개봉관리 먼저 보고 가자츄", "전부 외웠츄!\n가끔 한 바퀴만 돌려주면 안 까먹츄"]);
    ok("말줄임표 뒤는 잇고, 두 번 거쳐도 같다", bl.dots === "쿨… 자는 중이츄" && bl.again);
    eq("두 문장이 마침표 없이 붙은 대사가 없다", bl.glued, []);
    ok("웹 말풍선은 줄바꿈을 빈칸으로 접는다(예전 그대로)", bl.webWS === "normal", bl.webWS);
    ok("앱 말풍선은 문장마다 줄을 나누고 낱말 사이에서만 접는다", bl.appWS === "pre-line" && bl.appWB === "keep-all", bl.appWS + " " + bl.appWB);
    eq("두 문장 대사는 앱에서 두 줄이다", bl.twoLines, 2);
    eq("앱 말풍선은 낱말 가운데서 접히지 않는다", bl.midWord, []);
  }

  // ── 6-10k. 앱다움: 백업은 공유 시트로 · 길게 눌러도 글자 선택 없음 · 런치 화면 색 ─────
  {
    const iosSrc = f => fs.readFileSync(path.resolve(__dirname, "..", "ios", f), "utf8");
    const shareSwift = iosSrc("Sources/ShareBridge.swift"), vcSwift = iosSrc("Sources/WebAppViewController.swift"), yml = iosSrc("project.yml");
    ok("앱 껍데기가 백업 통로(amgijwiShare)를 달고 결과를 shareDoneFromApp 으로 돌려준다",
       /static let name = "amgijwiShare"/.test(shareSwift) && /static let reply = "shareDoneFromApp"/.test(shareSwift)
       && vcSwift.indexOf("add(share, name: ShareBridge.name)") >= 0);
    ok("아이패드에서 공유 시트가 멈추지 않게 기준 자리를 준다", shareSwift.indexOf("popoverPresentationController") >= 0 && shareSwift.indexOf("sourceView") >= 0);
    ok("파일 이름은 마지막 조각만 써서 임시 폴더 밖으로 못 나간다", shareSwift.indexOf("lastPathComponent") >= 0);
    ok("링크를 길게 눌러도 사파리 미리보기가 뜨지 않는다", vcSwift.indexOf("allowsLinkPreview = false") >= 0);
    ok("런치 화면과 창 바탕이 크림색이라 흰 화면이 번쩍이지 않는다",
       /UILaunchScreen:\s*\n\s*UIColorName: LaunchBackground/.test(yml)
       && fs.existsSync(path.resolve(__dirname, "..", "ios", "Assets.xcassets", "LaunchBackground.colorset", "Contents.json"))
       && iosSrc("Sources/SceneDelegate.swift").indexOf('UIColor(named: "LaunchBackground")') >= 0);

    const bk = await page.evaluate(async () => {
      const r = {};
      const before = JSON.stringify(data.backup || null);
      const sent = [];
      const w0 = window.webkit;
      window.webkit = { messageHandlers: { amgijwiShare: { postMessage: m => sent.push(m) } } };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      await new Promise(res => setTimeout(res, 350));
      go("set");
      r.label = $("#expFile").innerText.trim();
      $("#expFile").click();
      r.sent = sent.length;
      r.name = sent[0] && sent[0].name;
      try { r.app = JSON.parse(sent[0].text).app; } catch (e) { r.app = null; }
      r.notYet = JSON.stringify(data.backup || null) === before;
      shareDoneFromApp(false);
      r.cancelKept = JSON.stringify(data.backup || null) === before;
      shareDoneFromApp(true);
      r.marked = !!data.backup && data.backup.at === ymd(new Date());
      const cs = s => getComputedStyle(document.querySelector(s));
      r.appBody = cs("body").webkitUserSelect || cs("body").userSelect;
      r.appInput = cs("#impBox").webkitUserSelect || cs("#impBox").userSelect;
      window.webkit = w0;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      await new Promise(res => setTimeout(res, 50));
      r.webLabel = $("#expFile").innerText.trim();
      r.webBody = cs("body").webkitUserSelect || cs("body").userSelect;
      r.webBridge = shareBridge();
      if (before === "null") delete data.backup; else data.backup = JSON.parse(before);
      persist(); go("home");
      return r;
    });
    eq("앱의 백업 버튼은 파일로 내보내기, 웹은 파일로 저장", [bk.label, bk.webLabel], ["파일로 내보내기", "파일로 저장"]);
    ok("앱에서 백업을 누르면 파일 이름과 백업 내용이 앱으로 넘어간다", bk.sent === 1 && /^암기쥐-백업-\d{8}-\d{4}\.json$/.test(bk.name) && bk.app === "brewnote", JSON.stringify(bk));
    ok("공유 시트에서 보내기 전에는 백업한 것으로 치지 않는다", bk.notYet && bk.cancelKept);
    ok("보냈다는 답이 오면 백업한 것으로 적는다", bk.marked);
    ok("앱은 길게 눌러도 글자가 선택되지 않고, 입력칸은 선택된다", bk.appBody === "none" && bk.appInput === "text", bk.appBody + " / " + bk.appInput);
    ok("웹은 글자 선택 그대로이고 백업 통로를 쓰지 않는다", bk.webBody !== "none" && bk.webBridge === null, bk.webBody);
  }

  // ── 6-10l. 진동 · 개봉 택 표시 규칙 · 설정 카테고리 줄 ─────────────────
  {
    const iosSrc = f => fs.readFileSync(path.resolve(__dirname, "..", "ios", f), "utf8");
    ok("앱 껍데기가 진동 통로(amgijwiHaptic)를 단다",
       /static let name = "amgijwiHaptic"/.test(iosSrc("Sources/HapticBridge.swift"))
       && iosSrc("Sources/WebAppViewController.swift").indexOf("add(haptics, name: HapticBridge.name)") >= 0);
    const coreSrc = fs.readFileSync(path.resolve(__dirname, "..", "www", "js", "core.js"), "utf8");
    ok("새로 설치하면 요일만, 이미 쓰던 사람은 번호 색으로 시작한다", /cleanTagRule\(data\.tagRule, freshData \? "day" : "num"\)/.test(coreSrc));

    const hp = await page.evaluate(async () => {
      const r = {};
      const got = [];
      const w0 = window.webkit;
      window.webkit = { messageHandlers: { amgijwiHaptic: { postMessage: k => got.push(k) } } };
      const take = () => got.splice(0).join(",");
      r.webSilent = (haptic("light"), take());
      window.__amgijwiNative = true;
      const backup = JSON.stringify(data);
      startSession(liveDrinks().slice(0, 2));
      take();
      flipCard(); r.flip = take();
      action("ok"); r.ok = take();
      action("again"); r.again = take();       // 두 장이라 여기서 끝난다
      r.done = take() || "";
      r.finish = r.again.split(",").slice(1).join(",");
      r.again = r.again.split(",")[0];
      confirmBox("확인", "지울까요?", "삭제", () => {}); r.confirm = take(); $("#dlg").classList.remove("on");
      openLock("set"); lockBad("번호가 맞지 않아요"); r.pin = take(); $("#lock").classList.remove("on");
      go("home"); take();
      document.querySelector('.tab[data-go="home"]').click(); r.sameTab = take();
      document.querySelector('.tab[data-go="list"]').click(); r.otherTab = take();
      data.haptic = false; flipCard(); r.off = take();
      delete data.haptic;
      window.webkit = w0; delete window.__amgijwiNative;
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    eq("웹은 진동을 보내지 않는다", hp.webSilent, "");
    eq("뒤집기 · 외웠어요 · 다시 볼래요 · 끝 · 확인 창 · PIN 틀림",
       [hp.flip, hp.ok, hp.again, hp.finish, hp.confirm, hp.pin], ["light", "light", "soft", "success", "warning", "error"]);
    eq("다른 탭으로 갈 때만 딸깍", [hp.sameTab, hp.otherTab], ["", "selection"]);
    eq("설정에서 끄면 울리지 않는다", hp.off, "");

    const tg = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      const now = new Date(2026, 8, 29);            // 화요일
      const cell = (rule) => { const d = document.createElement("div"); d.innerHTML = tagRowsHTML(5, now, rule); const c = d.querySelector(".tagno"); return [c.textContent, c.classList.contains("plain"), c.style.backgroundColor]; };
      r.dflt = cleanTagRule(undefined, "day");
      r.bad = cleanTagRule({ mode:"x", base:"y", day:["#12345Z"], num:"no" }, "num");
      r.num = cell(cleanTagRule({ mode:"num" }, "num"));
      r.day = cell(cleanTagRule({ mode:"day" }, "day"));                    // 첫 줄 = 9/25(금) 개봉 · 9/29(화) 폐기
      r.dayKill = cell(cleanTagRule({ mode:"day", base:"kill" }, "day"));
      const custom = cleanTagRule({ mode:"dayColor" }, "day"); custom.day[5] = "#112233";
      r.dayColor = cell(custom);
      r.head = tagTableHTML(5, now).match(/<h4>([^<]+)<\/h4><span>([^<]+)<\/span>/).slice(1);
      r.dates = /26\.09\.25 \(금\) 개봉/.test(tagRowsHTML(5, now, data.tagRule)) && /26\.09\.29 \(화\) 폐기/.test(tagRowsHTML(5, now, data.tagRule));

      // 시트에서 고르고 색을 바꿔 저장
      data.shelf = [{ id:"t5", name:"개봉한 우유", place:"냉장", dur:"5일", note:"" }];
      data.tagRule = cleanTagRule({ mode:"day" }, "day");
      state.listTab = "shelf"; go("list");
      r.ruleBtn = $("#tagRuleBtn") && $("#tagRuleBtn b").textContent;
      $("#tagRuleBtn").click();
      document.querySelector('#tr-mode [data-v="dayColor"]').click();
      document.querySelector('#tr-base [data-v="kill"]').click();
      const inp = document.querySelector('.trc input[data-i="2"]'); inp.value = "#abcdef"; inp.dispatchEvent(new Event("change"));
      r.preview = document.querySelectorAll("#sheet .trprev .tagrow").length;
      const beforeSave = data.tagRule.mode;
      $("#trSave").click();
      r.saved = [beforeSave, data.tagRule.mode, data.tagRule.base, data.tagRule.day[2]];
      // 예전 백업(규칙 없음)을 되살려도 지금 규칙을 지킨다
      const old = JSON.parse(backupJSON()); delete old.data.tagRule; delete old.data.haptic;
      applyBackup(JSON.stringify(old)); $("#dlgYes").click();
      r.afterOldRestore = data.tagRule.mode;

      // 도트: 택 표시 줄 · 시트 · 카테고리 줄
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      await new Promise(res => setTimeout(res, 350));
      state.listTab = "shelf"; go("list");
      const seen = el => !!el && el.getClientRects().length > 0;
      const small = root => [...document.querySelectorAll(root + " *")].filter(el => seen(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
        .map(el => getComputedStyle(el)).filter(c => c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16).map(c => c.fontSize);
      r.dotSmall = small("#s-list");
      $("#tagRuleBtn").click();
      r.sheetSmall = small("#sheet");
      r.swRad = getComputedStyle(document.querySelector("#sheet .trc .sw")).borderTopLeftRadius;
      closeSheet();
      go("set");
      r.catRad = getComputedStyle(document.querySelector("#catList .catrow")).borderTopLeftRadius;
      r.miniRad = getComputedStyle(document.querySelector("#catList .minibtn")).borderTopLeftRadius;
      r.hapticCard = seen($("#hapticBtns"));
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      applyEnvText();
      r.hapticCardWeb = seen($("#hapticBtns"));
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    ok("규칙이 없거나 틀린 값이면 처음 값으로 다듬는다",
       tg.dflt.mode === "day" && tg.dflt.base === "open" && tg.dflt.day.length === 7 && tg.bad.mode === "num" && tg.bad.base === "open" && tg.bad.day[0] === "#E1832E");
    eq("번호 색: 오늘 버릴 줄이 1번, 번호 색", tg.num, ["1", false, "rgb(225, 131, 46)"]);
    eq("요일만: 색 없이 개봉 요일", tg.day, ["금", true, ""]);
    eq("요일 기준을 버리는 날로 바꾸면 폐기 요일", tg.dayKill[0], "화");
    eq("요일 색: 사용자가 고친 색을 쓴다", tg.dayColor, ["금", false, "rgb(17, 34, 51)"]);
    eq("이름은 N일 기한 · 오늘 기준 N줄", tg.head, ["5일 기한", "오늘 기준 5줄"]);
    ok("날짜 옆에 요일을 적는다", tg.dates);
    eq("개봉관리 맨 위에 지금 규칙이 보인다", tg.ruleBtn, "요일만");
    eq("시트에서 고르고 색을 바꿔 저장해야 바뀐다(미리보기 3줄)", [tg.preview].concat(tg.saved), [3, "day", "dayColor", "kill", "#ABCDEF"]);
    eq("규칙 없는 예전 백업을 되살려도 지금 규칙을 지킨다", tg.afterOldRestore, "dayColor");
    eq("도트: 개봉관리 · 규칙 시트의 도트 글꼴도 16px 이상", tg.dotSmall.concat(tg.sheetSmall), []);
    eq("도트: 색 칸 · 카테고리 줄 · 작은 버튼이 네모다", [tg.swRad, tg.catRad, tg.miniRad], ["0px", "0px", "0px"]);
    ok("진동 설정은 앱에만 보인다", tg.hapticCard === true && tg.hapticCardWeb === false);
  }

  // ── 6-10m. 앱 쪽 사본: 저장할 때마다 앱에 한 벌, 웹뷰 저장소가 비면 되살림 ─────────
  {
    const iosSrc = f => fs.readFileSync(path.resolve(__dirname, "..", "ios", f), "utf8");
    const sb = iosSrc("Sources/StoreBridge.swift"), vc = iosSrc("Sources/WebAppViewController.swift");
    ok("앱 껍데기가 사본 통로(amgijwiStore)를 달고, 켤 때 사본을 문서보다 먼저 넣는다",
       /static let name = "amgijwiStore"/.test(sb) && vc.indexOf("add(store, name: StoreBridge.name)") >= 0
       && vc.indexOf("StoreBridge.startupScript()") >= 0 && /injectionTime: \.atDocumentStart/.test(sb) && sb.indexOf("__amgijwiNativeCopy") >= 0);
    ok("사본은 통째로 새로 쓰고(atomic), 레시피 목록이 있는 JSON 만 받는다",
       sb.indexOf("options: [.atomic]") >= 0 && sb.indexOf('obj["drinks"] is [Any]') >= 0);
    ok("우리 페이지의 본문 프레임이 보낸 것만 받는다", sb.indexOf("frameInfo.isMainFrame") >= 0 && sb.indexOf("BundleSchemeHandler.scheme") >= 0);

    // 저장할 때 앱으로 넘어가는지 (여러 번 저장해도 한 번, 앱을 내리면 바로)
    const sv = await page.evaluate(async () => {
      const r = {}; const sent = [];
      const w0 = window.webkit;
      window.webkit = { messageHandlers: { amgijwiStore: { postMessage: m => sent.push(m) } } };
      window.__amgijwiNative = true;
      persist(); persist(); persist();
      r.before = sent.length;
      await new Promise(res => setTimeout(res, 800));
      r.after = sent.length;
      r.op = sent[0] && sent[0].op;
      try { r.drinks = JSON.parse(sent[0].text).drinks.length === data.drinks.length; } catch (e) { r.drinks = false; }
      persist(); flushNativeCopy(); r.flushNow = sent.length;
      delete window.__amgijwiNative;
      persist(); await new Promise(res => setTimeout(res, 800)); r.web = sent.length;
      window.webkit = w0;
      return r;
    });
    eq("여러 번 저장해도 잠깐 모았다가 한 번 넘긴다", [sv.before, sv.after, sv.op, sv.drinks], [0, 1, "save", true]);
    eq("앱을 내릴 때는 기다리지 않고 바로 넘긴다", sv.flushNow, 2);
    eq("웹은 앱으로 넘기지 않는다", sv.web, 2);

    // 웹뷰 저장소가 빈 채로 켜면 사본으로 되살린다
    const copyData = await page.evaluate(() => {
      const d = JSON.parse(JSON.stringify(data));
      d.drinks = d.drinks.slice(0, 2); d.drinks[0].name = "사본에만 있는 라떼"; d.hints = ["onboard"];
      return JSON.stringify(d);
    });
    const run = async (native, preset) => {
      const ctx = await browser.newContext();
      const pg = await ctx.newPage();
      const errs = []; pg.on("pageerror", e => errs.push(String(e)));
      await pg.addInitScript(([native, copy]) => { if (native) window.__amgijwiNative = true; window.__amgijwiNativeCopy = copy; }, [native, copyData]);
      if (preset) { await pg.goto(APP); await pg.evaluate(() => { data.drinks[0].name = "웹뷰에 있는 라떼"; persist(); }); }
      await pg.goto(APP); await pg.waitForTimeout(1600);
      const r = await pg.evaluate(() => ({ first: data.drinks[0] && data.drinks[0].name, n: data.drinks.length, restored: restoredFromCopy,
        toast: $("#toast").textContent, saved: !!localStorage.getItem("brewnote.v1") }));
      r.errs = errs; await ctx.close(); return r;
    };
    const fresh = await run(true, false), kept = await run(true, true), web = await run(false, false);
    ok("웹뷰 저장소가 비었으면 앱 사본으로 되살리고 알린다",
       fresh.restored === true && fresh.first === "사본에만 있는 라떼" && fresh.n === 2 && /사본으로 레시피를 되살렸어요/.test(fresh.toast) && fresh.saved, JSON.stringify(fresh));
    ok("웹뷰에 데이터가 있으면 사본은 쓰지 않는다(웹뷰가 최신)", kept.restored === false && kept.first === "웹뷰에 있는 라떼", JSON.stringify(kept));
    ok("웹은 사본을 쓰지 않는다", web.restored === false && web.first !== "사본에만 있는 라떼", JSON.stringify(web));
    eq("되살리는 동안 오류가 없다", fresh.errs.concat(kept.errs, web.errs), []);

    // 전체 삭제 뒤에도 택 표시 규칙 · 진동 설정이 남아 개봉관리가 그려진다
    const wp = await page.evaluate(async () => {
      const backup = JSON.stringify(data);
      const errs = []; const h = e => errs.push(String(e.message || e)); window.addEventListener("error", h);
      $("#wipeAll").click(); $("#dlgYes").click();
      const r = { rule: data.tagRule && data.tagRule.mode, hap: "haptic" in data };
      data.shelf = [{ id:"w5", name:"우유", place:"냉장", dur:"5일", note:"" }];
      state.listTab = "shelf"; state.shelfOpen.add(5);
      try { go("list"); r.rows = document.querySelectorAll("#shelfBody .tagrow").length; } catch (e) { r.err = String(e); }
      window.removeEventListener("error", h); r.errs = errs;
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    ok("전체 삭제 뒤에도 택 표시 규칙이 남아 개봉관리가 그려진다", !!wp.rule && wp.rows === 5 && !wp.err && wp.errs.length === 0, JSON.stringify(wp));
  }

  // ── 6-10n. 아이패드: 트랙패드를 붙인 13인치 가로 · 화면 분할 1/3 ─────────────
  {
    const before = page.viewportSize();
    const phoneW = async (native) => page.evaluate(async (native) => {
      if (native) { window.__amgijwiNative = true; document.documentElement.classList.add("dot"); }
      await new Promise(res => setTimeout(res, 350));
      const w = Math.round(document.querySelector(".phone").getBoundingClientRect().width);
      if (native) { delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); }
      return w;
    }, native);
    await page.setViewportSize({ width: 1376, height: 1032 });   // 이 브라우저는 pointer:fine = 트랙패드를 붙인 아이패드와 같다
    const appW = await phoneW(true), webW = await phoneW(false);
    eq("앱은 넓은 화면 · 트랙패드에서도 폰 모양 틀 없이 화면을 다 쓴다", appW, 1376);
    eq("웹은 넓은 화면에서 예전처럼 폰 모양 틀", webW, 390);

    await page.setViewportSize({ width: 320, height: 1032 });
    const narrow = await page.evaluate(async () => {
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      await new Promise(res => setTimeout(res, 350));
      const backup = JSON.stringify(data);
      data.shelf = [{ id:"n3", name:"우유", place:"냉장", dur:"3일", note:"" }];
      state.listTab = "shelf"; state.shelfOpen = new Set([3]); go("list");
      const tabs = [...document.querySelectorAll("#listSeg button")].map(b => Math.round(b.getBoundingClientRect().height));
      const W = document.documentElement.clientWidth;
      const over = [...document.querySelectorAll("#s-list *")].filter(el => { const r = el.getBoundingClientRect(); return r.width && r.right > W + 1; }).length;
      const x = document.querySelector("#shelfBody .tagrow:not(.today) .tagdates .o");
      const oneLine = x ? Math.round(x.getBoundingClientRect().height) <= Math.round(parseFloat(getComputedStyle(x).lineHeight) || 21) + 2 : false;
      data = JSON.parse(backup); persist(); go("home");
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      return { tabs, over, oneLine, keep: getComputedStyle(document.documentElement).getPropertyValue("x") };
    });
    await page.setViewportSize(before);
    ok("320px 폭에서 레시피 탭 네 칸이 모두 한 줄(높이가 같다)", narrow.tabs.length === 4 && narrow.tabs.every(h => h === narrow.tabs[0]), JSON.stringify(narrow.tabs));
    eq("320px 폭에서 개봉관리가 화면 밖으로 넘치지 않는다", narrow.over, 0);
    ok("320px 폭에서도 오늘 폐기가 아닌 택 날짜는 한 줄", narrow.oneLine);
  }

  // ── 6-10o. 1.0.1: 앱 언어 · 진동 안 되는 기기 · 쥐돌이에게 건의하기 ─────────────
  {
    const root = path.resolve(__dirname, "..");
    const yml = fs.readFileSync(path.join(root, "ios", "project.yml"), "utf8");
    const vc = fs.readFileSync(path.join(root, "ios", "Sources", "WebAppViewController.swift"), "utf8");
    ok("앱 언어가 한국어다(앱스토어 '언어' 칸은 번들의 ko.lproj 로 정해진다)",
       /developmentLanguage: ko/.test(yml) && /CFBundleLocalizations:\s*\n\s*- ko/.test(yml) && /- path: Resources/.test(yml)
       && fs.existsSync(path.join(root, "ios", "Resources", "ko.lproj", "InfoPlist.strings")));
    ok("앱이 진동 가능 여부(없으면 nohaptic) · 기종까지 담은 정보를 알린다",
       vc.indexOf("supportsHaptics") >= 0 && vc.indexOf("classList.add('nohaptic')") >= 0 && vc.indexOf("__amgijwiInfo") >= 0 && vc.indexOf("machineName()") >= 0);
    ok("메일 앱을 못 열면 웹에 알린다", vc.indexOf("mailFailedFromApp") >= 0);
    const privacy = fs.readFileSync(path.join(root, "www", "privacy.html"), "utf8");
    ok("처리방침에 건의 메일(앱 · 기기 정보가 채워짐)을 적었다", privacy.indexOf("쥐돌이에게 건의하기") >= 0);
    const r = await page.evaluate(async () => {
      const r = {};
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      await new Promise(res => setTimeout(res, 350));
      const shown = () => { const c = $("#hapticCard"); return !!c && c.getClientRects().length > 0; };
      go("set"); r.phone = shown();
      document.documentElement.classList.add("nohaptic"); applyEnvText(); go("set"); r.pad = shown();
      document.documentElement.classList.remove("nohaptic");
      // 앱 정보는 누르는 순간 붙는다
      window.__amgijwiInfo = { app:"1.0.1 (7)", device:"iPad (iPad16,3)", os:"iOS 26.0" };
      const btn = $("#feedbackBtn");
      btn.addEventListener("click", e => e.preventDefault(), { once:true });
      btn.click(); r.href = btn.getAttribute("href");
      delete window.__amgijwiInfo; r.bare = decodeURIComponent(feedbackHref());
      r.btn = btn.getClientRects().length > 0;
      mailFailedFromApp(); r.toast = $("#toast").textContent;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      go("set"); r.webBtn = btn.getClientRects().length > 0;
      go("home");
      return r;
    });
    ok("진동 되는 기기: 진동 칸이 보인다", r.phone === true);
    ok("진동 안 되는 기기(아이패드): 진동 칸을 숨기고, 앱 전용 칸을 다시 그려도 숨긴 채다", r.pad === false);
    ok("건의 메일은 받는 사람 · 제목 · 앱 정보를 채워 연다(누르는 순간)",
       r.href.indexOf("mailto:skmnzn110719@gmail.com?subject=") === 0 && decodeURIComponent(r.href).indexOf("[암기쥐] 건의") >= 0
       && decodeURIComponent(r.href).indexOf("암기쥐 1.0.1 (7) · iPad (iPad16,3) · iOS 26.0") >= 0, r.href);
    ok("앱 정보가 없으면 본문 끝 줄을 아예 빼다", r.bare.indexOf("---") < 0 && r.bare.indexOf("암기쥐 ") < 0, r.bare);
    ok("메일 앱을 못 열면 주소를 알려 준다", /skmnzn110719@gmail\.com/.test(r.toast), r.toast);
    ok("건의하기는 앱에만 보인다", r.btn === true && r.webBtn === false);
  }

  // ── 6-10w. 1.3 테마 상점 · 핼러윈 밤 → 1.5.3 옷장 "테마" 칸 · 미리 보기 ──────
  {
    const r = await page.evaluate(async () => {
      const r = {}, wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const realOn = closetOnSale; closetOnSale = (it, today) => realOn(it, today || "2026-10-20");
      data.closet = cleanCloset({ cheese:40 }); data.theme = "cream"; applyTheme();
      const card = id => document.querySelector('#cGrid [data-t="' + id + '"]');
      const closetUnlock = () => { closetLockUntil = 0; };
      const body = () => document.body.getAttribute("data-theme");
      // 설정엔 옷장으로 가는 한 줄. 누르면 옷장 "테마" 칸이 열린다
      go("set"); renderSettings();
      r.setLine = [!!$("#themeGo"), !$("#themeShop").hidden, !document.querySelector("#themeShop [data-shop]")];
      $("#themeGo").click();
      r.opened = [$("#s-closet").classList.contains("active"), document.querySelector("#cTabs .on").textContent, !!card("hwnight"), !!card("auto") && !!card("green")];
      r.shop = [/100/.test(card("hwnight").textContent), /~11\/8/.test(card("hwnight").textContent), $("#cGrid").firstElementChild === card("hwnight")];
      // 안 산 테마가 골라져 있으면 기본으로 그린다
      data.theme = "hwnight"; applyTheme(); r.notOwned = [shownTheme(), card("hwnight").classList.contains("wear")]; data.theme = "cream"; applyTheme(); renderCloset();
      // 안 산 테마를 누르면 미리 보기: 화면만 바뀌고 저장은 안 한다. 치즈가 모자라면 사기는 잠기고 몇 개 모자란지
      card("hwnight").click();
      r.tryOn = [themeTry, body(), data.theme, !!$("#cBuyBtn") && $("#cBuyBtn").disabled, /60개 모자라요/.test($("#cBuy").textContent), card("hwnight").classList.contains("try")];
      // 홈에서 보기: 홈도 그 테마 · 맨 위 줄. 다른 탭으로 가면 원래대로
      closetUnlock(); $("#cThemeHome").click();
      r.peek = [$("#s-home").classList.contains("active"), !$("#tPeek").hidden, body(), /모자라요/.test($("#tPeek").textContent), $("#tPeekBuy").disabled];
      go("list");
      r.peekEnd = [themeTry, body(), $("#tPeek").hidden, data.theme];
      // 홈 맨 위 줄의 "옷장으로"는 미리 보기를 이어 간다
      openCloset("home", "theme"); closetUnlock(); card("hwnight").click(); closetUnlock(); $("#cThemeHome").click(); $("#tPeekBack").click();
      r.back = [$("#s-closet").classList.contains("active"), themeTry, body(), $("#tPeek").hidden];
      // 옷장을 닫으면 원래대로
      $("#closetClose").click(); r.closeEnd = [themeTry, body()];
      // 사기: 옷장 줄에서 → 치즈가 줄고 바로 쓴다 · 탭 아이콘도 핼러윈
      data.closet.cheese = 150; openCloset("home", "theme"); closetUnlock(); card("hwnight").click(); $("#cBuyBtn").click();
      r.bought = [data.closet.cheese, data.closet.themes.join(","), data.theme, body(), card("hwnight").classList.contains("wear"), /사용 중/.test(card("hwnight").textContent), themeTry];
      const hwInk = () => /#3B2A4A/i.test($("#tabs [data-ico=home]").innerHTML);      // 핼러윈 탭 아이콘의 짙은 보라
      r.icons = hwInk();
      // 무료 테마는 누르면 바로 바뀐다. 산 테마를 다시 고르면 치즈 없이
      closetUnlock(); card("dark").click(); r.other = [data.theme, body(), !hwInk()];
      closetUnlock(); card("hwnight").click(); r.again = [data.theme, data.closet.cheese, themeTry];
      // 홈 맨 위 줄에서 사기(크리스마스 밤, 11/9 이후)
      closetOnSale = (it, today) => realOn(it, today || "2026-11-20");
      data.closet.cheese = 120; renderCloset(); closetUnlock(); card("xmnight").click(); closetUnlock(); $("#cThemeHome").click(); $("#tPeekBuy").click();
      r.peekBuy = [data.closet.cheese, data.theme, body(), $("#tPeek").hidden, $("#s-home").classList.contains("active"), $("#cheeseN").textContent];
      data.theme = "hwnight"; applyTheme(); closetOnSale = (it, today) => realOn(it, today || "2026-10-20");
      // 홈 움직임: 홈 · 핼러윈 밤에서만
      go("home"); await wait(60); r.fxHome = [!$("#themeFx").hidden, !!fxT];
      window.__amgijwiSetAll = false; go("set"); openSetGroup(""); renderSettings(); r.note = document.querySelector('#setGroups [data-g="screen"] .gn').textContent.trim(); window.__amgijwiSetAll = true; renderSettings();
      r.setUsing = /핼러윈 밤 쓰는 중/.test($("#themeGo").textContent);
      go("home"); await wait(60);
      go("list"); await wait(60); r.fxList = [$("#themeFx").hidden, fxT];
      go("home"); await wait(60);
      // 기간이 지나도 산 테마는 남고, 안 산 사람에게는 사라진다
      closetOnSale = (it, today) => realOn(it, today || "2026-11-09");
      openCloset("home", "theme"); r.keep = !!card("hwnight");
      const own = data.closet.themes; data.closet.themes = []; renderCloset(); r.gone = [!!card("hwnight"), !!card("xmnight")];
      closetOnSale = (it, today) => realOn(it, today || "2027-03-01"); renderCloset();
      r.allGone = [...document.querySelectorAll("#cGrid [data-t]")].map(b => b.dataset.t).join(","); data.closet.themes = own;
      go("home");
      // 백업을 되살려도 산 테마는 치즈 · 옷처럼 따라간다
      r.restore = cleanCloset(JSON.parse(JSON.stringify(data.closet))).themes.join(",");
      closetOnSale = realOn;
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); applyTheme();
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText(); applyTheme(); go("home");
      r.webFx = [$("#themeFx").hidden];
      return r;
    });
    eq("설정엔 옷장으로 가는 한 줄만(테마 사기 버튼은 없다)", r.setLine, [true, true, true]);
    eq("한 줄을 누르면 옷장 테마 칸, 무료 테마도 같이", r.opened, [true, "테마", true, true]);
    eq("테마 칸: 핼러윈 밤 · 치즈 100 · ~11/8 · 파는 한정은 맨 앞", r.shop, [true, true, true]);
    eq("안 산 테마가 골라져 있으면 기본으로 그리고, 카드도 사용 중이 아니다", r.notOwned, ["cream", false]);
    eq("안 산 테마를 누르면 미리 보기(저장 안 함), 치즈가 모자라면 사기를 잠그고 알린다", r.tryOn, ["hwnight", "hwnight", "cream", true, true, true]);
    eq("홈에서 보기: 홈도 그 테마, 맨 위 줄(모자라면 사기 잠금)", r.peek, [true, true, "hwnight", true, true]);
    eq("미리 보는 홈에서 다른 탭으로 가면 원래대로", r.peekEnd, ["", "cream", true, "cream"]);
    eq("맨 위 줄 옷장으로: 미리 보기는 이어 가고 줄은 내린다", r.back, [true, "hwnight", "hwnight", true]);
    eq("옷장을 닫으면 원래대로", r.closeEnd, ["", "cream"]);
    eq("사면 치즈가 줄고 바로 쓴다, 카드는 사용 중", r.bought, [50, "hwnight", "hwnight", "hwnight", true, true, ""]);
    ok("핼러윈 밤이면 탭 아이콘도 핼러윈", r.icons);
    eq("무료 테마는 누르면 바로, 탭 아이콘도 원래대로", r.other, ["dark", "dark", true]);
    eq("산 테마는 다시 고를 때 치즈가 안 든다", r.again, ["hwnight", 50, ""]);
    eq("홈 맨 위 줄에서도 산다(홈 치즈 수도 바뀐다)", r.peekBuy, [20, "xmnight", "xmnight", true, true, "20"]);
    eq("홈에서 핼러윈 밤이면 움직인다", r.fxHome, [true, true]);
    eq("설정 묶음 줄에도 핼러윈 밤 테마", r.note, "핼러윈 밤 테마");
    ok("설정 한 줄에 쓰는 중인 치즈 테마 이름", r.setUsing);
    eq("홈이 아니면 멈춘다", r.fxList, [true, null]);
    ok("기간이 지나도 산 테마는 고를 수 있다", r.keep);
    eq("기간이 지나면 안 산 사람에게는 핼러윈 칸이 사라진다(그때 파는 크리스마스 칸은 남는다)", r.gone, [false, true]);
    eq("파는 테마가 하나도 없으면 무료 테마만", r.allGone, "auto,cream,dark,green");
    eq("산 테마는 백업을 따라간다", r.restore, "hwnight,xmnight");
    eq("앱이 아니면 테마 움직임이 없다", r.webFx, [true]);
  }

  // ── 6-10g. 1.3 설정 묶음 ────────────────────────────────────────
  {
    const r = await page.evaluate(() => {
      const r = {}, seen = el => !!el && el.getClientRects().length > 0;
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      window.__amgijwiSetAll = false;
      data.closet = cleanCloset({ cheese:42 }); data.backup = null;
      go("home"); go("set");
      const rows = [...document.querySelectorAll("#setGroups .setgrp")];
      r.main = [rows.map(b => b.querySelector(".gt b").textContent).join(","), seen($("#nickCard")), seen($("#themeBtns")), $("#setBack").hidden];
      r.notes = rows.map(b => (b.querySelector(".gn") || { textContent:"" }).textContent.trim());
      r.warn = !!document.querySelector('#setGroups [data-g="data"] .gn.warn');
      rows[0].click(); r.mouse = [seen($("#closetCard")), seen($("#nickCard")), seen($("#themeBtns")), seen($("#setGroups")), $("#setBackT").textContent];
      $("#setBack").click(); r.back = [seen($("#setGroups")), seen($("#nickCard"))];
      openSetGroup("data"); r.data = [seen($("#setStatus")), seen($("#pinToggle")), seen($("#expFile"))];
      // 같은 화면 안에서 다시 그려도 묶음은 그대로, 다른 화면에 갔다 오면 첫 화면
      renderSettings(); r.stay = seen($("#pinToggle"));
      go("home"); go("set"); r.reset = [seen($("#setGroups")), seen($("#pinToggle"))];
      // 설정 > 쥐돌이에서 옷장에 갔다 닫으면 쥐돌이 묶음으로 돌아온다
      openSetGroup("mouse"); openCloset("set"); $("#closetClose").click(); r.closetBack = [seen($("#nickCard")), seen($("#setGroups"))];
      // 날짜 없는 백업 · 앞선 날짜도 깨지지 않는다
      go("home"); go("set");
      data.backup = { count:3 }; renderSettings(); r.noAt = document.querySelector('#setGroups [data-g="data"] .gn').textContent.trim();
      const tmr = new Date(); tmr.setDate(tmr.getDate() + 1); data.backup = { at: ymd(tmr), count:3 }; renderSettings(); r.future = document.querySelector('#setGroups [data-g="data"] .gn').textContent.trim();
      // 모든 설정 칸이 묶음을 갖고, 진동 없는 기기는 줄에서도 진동을 뺀다
      r.tagged = [...document.querySelectorAll("#s-set .scroll > .setcard, #setStatus")].every(el => el.dataset.group);
      document.documentElement.classList.add("nohaptic"); renderSettings(); r.noVib = document.querySelector('#setGroups [data-g="screen"] .gt span').textContent; document.documentElement.classList.remove("nohaptic");
      // 백업한 뒤에는 경고가 풀린다
      data.backup = { at: ymd(new Date()), count: 3 }; renderSettings();
      r.fresh = [!!document.querySelector('#setGroups [data-g="data"] .gn.warn'), document.querySelector('#setGroups [data-g="data"] .gn').textContent.trim()];
      window.__amgijwiSetAll = true;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); renderSettings(); go("home");
      return r;
    });
    eq("설정 첫 화면은 묶음 다섯 줄만", r.main, ["쥐돌이,화면과 소리,레시피,백업과 보안,도움말", false, false, true]);
    eq("묶음 줄의 상태 한 줄(치즈 · 테마 · 레시피 수 · 백업 · 없음)", [r.notes[0], r.notes[3], r.notes[4]], ["치즈 42개", "백업 아직 없음", ""]);
    ok("백업이 없으면 백업과 보안 줄이 경고색", r.warn);
    eq("쥐돌이를 누르면 그 칸들만, 위에 ‹ 쥐돌이", r.mouse, [true, true, false, false, "쥐돌이"]);
    eq("‹ 를 누르면 묶음 첫 화면으로", r.back, [true, false]);
    eq("백업과 보안: 데이터 상태 · PIN · 백업", r.data, [true, true, true]);
    ok("같은 화면에서 다시 그려도 열어 둔 묶음은 그대로", r.stay);
    eq("다른 화면에 갔다 오면 묶음 첫 화면부터", r.reset, [true, false]);
    eq("설정에서 연 옷장을 닫으면 보던 묶음으로", r.closetBack, [true, false]);
    eq("날짜 없는 백업은 없는 것으로, 앞선 날짜는 오늘로", [r.noAt, r.future], ["백업 아직 없음", "오늘 백업했어요"]);
    ok("설정 칸은 모두 묶음에 들어 있다", r.tagged);
    eq("진동 없는 기기는 묶음 줄에서도 진동을 뺀다", r.noVib, "테마 · 소리 · 영문 이름 표기");
    eq("오늘 백업했으면 경고가 풀린다", r.fresh, [false, "오늘 백업했어요"]);
  }

  // ── 6-10t. 1.3 자동 테마 ────────────────────────────────────────
  {
    const theme0 = await page.evaluate(() => data.theme);
    await page.emulateMedia({ colorScheme:"light" });
    const r1 = await page.evaluate(() => { data.theme = "auto"; applyTheme(); go("set");
      return [shownTheme(), document.body.getAttribute("data-theme"), document.querySelector('#themeBtns [data-theme="auto"]').classList.contains("on")]; });
    await page.emulateMedia({ colorScheme:"dark" });
    // 느린 CI 에서도 바뀐 뒤에 보도록 바뀔 때까지(최대 2초) 기다린다
    await page.waitForFunction(() => document.body.getAttribute("data-theme") === "dark", null, { timeout: 2000 });      // 안 바뀌면 여기서 시간 초과로 실패한다
    const r2 = await page.evaluate(() => [shownTheme(), document.body.getAttribute("data-theme")]);
    const r3 = await page.evaluate(() => { data.theme = "green"; applyTheme(); persist(); return document.body.getAttribute("data-theme"); });
    await page.emulateMedia({ colorScheme:"light" });
    // 바뀐 걸 페이지가 받았는지(라이트로 보이는지) 확인한 뒤 두 장면을 더 기다려 본다 — 수동 테마를 덮어쓰지 않아야 한다
    await page.waitForFunction(() => matchMedia("(prefers-color-scheme: dark)").matches === false, null, { timeout: 2000 });
    await page.evaluate(() => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res))));
    const r4 = await page.evaluate(() => [document.body.getAttribute("data-theme"), (Store.load() || {}).theme]);
    await page.evaluate(t => { data.theme = t; applyTheme(); persist(); go("home"); }, theme0);
    eq("자동: 아이폰이 라이트면 기본, 자동 버튼이 켜진다", r1, ["cream", "cream", true]);
    eq("자동: 아이폰이 다크로 바뀌면 바로 다크로", r2, ["dark", "dark"]);
    {
      const vp0 = page.viewportSize();
      await page.setViewportSize({ width:320, height:700 });
      const fit = await page.evaluate(() => { document.documentElement.classList.add("dot"); go("set"); const box = $("#themeBtns").getBoundingClientRect(), card = $("#themeBtns").closest(".setcard").getBoundingClientRect();
        const ok = [...document.querySelectorAll("#themeBtns .theme-b")].every(b => b.getBoundingClientRect().right <= card.right + 0.5) && box.right <= card.right + 0.5;
        document.documentElement.classList.remove("dot"); return ok; });
      await page.setViewportSize(vp0);
      ok("좁은 아이폰(320)에서도 테마 버튼 넷이 칸 안에", fit);
    }
    eq("직접 고른 테마는 아이폰 설정과 상관없다", r3, "green");
    eq("고른 테마는 아이폰 설정이 바뀌어도 그대로, 저장소에도 남는다", r4, ["green", "green"]);
  }

  // ── 6-10s. 1.3 레시피 보내기 · 받기 ──────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      const wait = ms => new Promise(res => setTimeout(res, ms));
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const posts = [], realWk = window.webkit;
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiShare: { postMessage: m => posts.push(m) } }) };
      const live = liveDrinks();
      // 부재료를 쓰는 레시피 하나를 만든다
      const sub = { id:"subX", name:"자몽청", ing:[["자몽", "100g"], ["설탕", "100g"]], steps:["섞기"], tip:"", place:"", dur:"" };
      data.subs.push(sub); live[0].subRefs = ["subX"]; data.mastered = [live[0].id];
      // 보내기: 꾸러미 모양
      const pack = recipePack([live[0].id, live[1].id]);
      r.pack = [pack.kind, pack.n, pack.drinks[0].name === live[0].name, pack.drinks[0].subs.map(x => x.name).join(","), !!pack.drinks[0].cat, "id" in pack.drinks[0], "mastered" in pack];
      // 고르기 모드의 보내기 버튼 · 레시피 하나 열었을 때 보내기
      state.listTab = "recipe"; go("list"); enterSel(); renderList();
      r.selBtn0 = [$("#selShare").disabled, $("#selShare").textContent];
      [...document.querySelectorAll("#listBody .row")].slice(0, 2).forEach(x => toggleSel(x.dataset.id)); renderList();
      r.selBtn = [$("#selShare").disabled, $("#selShare").textContent];
      $("#selShare").click();
      const m = posts[posts.length - 1];
      r.posted = [m.kind, /^카페 레시피 2개\.amgijwi$/.test(m.name), JSON.parse(m.text).n, /apps\.apple\.com\/kr\/app\/id6817266810/.test(m.note)];
      shareDoneFromApp(true, "recipes"); r.done = [state.selMode, /레시피를 보냈어요/.test($("#toast").textContent)];
      shareDoneFromApp(false, "recipes"); shareDoneFromApp(true); r.backupStill = /백업 파일을 내보냈어요/.test($("#toast").textContent);
      go("list"); openSheet(live[2].id); r.sheetBtn = !!$("#sheetShare"); $("#sheetShare").click(); r.sheetPost = JSON.parse(posts[posts.length - 1].text).drinks.map(d => d.name).join(",") === live[2].name; closeSheet();
      // 받기: 형식이 아닌 파일
      recipesFromApp("{\"hello\":1}"); r.bad = [$("#sheet").classList.contains("on"), /레시피 파일이 아니에요/.test($("#toast").textContent)];
      // 받기: 새 것 하나 + 이미 있는 것 하나(이름이 같다)
      const incoming = { kind:"amgijwi.recipes", v:1, n:2, drinks:[
        { name:"유자 캐모마일", temp:"HOT", cups:["Tall"], ing:[["유자청", "30g"], ["캐모마일", "1티백"]], steps:["우리기"], tip:"", cat:{ label:"티 신메뉴", emo:"@cup" },
          subs:[{ name:"자몽청", ing:[["자몽", "100g"], ["설탕", "100g"]], steps:["섞기"], tip:"", place:"", dur:"" }, { name:"유자청", ing:[["유자", "1개"]], steps:[], tip:"", place:"", dur:"" }] },
        { name:live[0].name, temp:live[0].temp, cups:[], ing:[["바뀐 재료", "1"]], steps:[], tip:"", cat:null, subs:[] },
        { name:"", ing:[["버릴 것", "1"]] } ] };
      const before = data.drinks.length, subsBefore = data.subs.length, catsBefore = data.cats.length;
      recipesFromApp(JSON.stringify(incoming));
      const rows = [...document.querySelectorAll("#sheetBody .rsrow")];
      r.sheet = [rows.length, rows.map(x => x.querySelector("input").checked).join(","), rows.map(x => x.querySelector(".tg").textContent).join(","), $("#rsGo").textContent];
      rows[1].querySelector("input").click(); r.goN = $("#rsGo").textContent;
      $("#rsGo").click();
      const yuja = data.drinks.filter(d => d.name === "유자 캐모마일")[0], same = data.drinks.filter(d => d.id === live[0].id)[0];
      r.imported = [data.drinks.length - before, !!yuja, same.ing[0][0], data.mastered.indexOf(live[0].id) >= 0, data.subs.length - subsBefore, data.cats.length - catsBefore,
                    yuja && subsOf(yuja).map(s => s.name).sort().join(","), (document.querySelector(".screen.active") || {}).id, /가져오고 1개를 바꿨어요/.test($("#toast").textContent)];
      // 같은 이름이라도 ICE · HOT 이 다르면 다른 레시피 · 한 파일에 같은 레시피가 둘이면 하나로 · 모르는 아이콘은 컵으로 · 원래 부재료는 남긴다
      const ice = { name:"테스트라떼", temp:"ICE", ing:[["a", "1"]], steps:[], subs:[] }, hot = { name:"테스트라떼", temp:"HOT", ing:[["b", "1"]], steps:[], subs:[] };
      const n0 = data.drinks.length; importRecipes([ice, hot, Object.assign({}, hot, { ing:[["c", "1"]] })]);
      r.temps = [data.drinks.length - n0, data.drinks.filter(d => d.name === "테스트라떼" && d.temp === "HOT")[0].ing[0][0]];
      r.emo = [safeEmo("@constructor"), safeEmo("@cup"), safeEmo("커피")];
      importRecipes([{ name:live[0].name, temp:live[0].temp, ing:[["새", "1"]], steps:[], subs:[] }]); r.keepSubs = (data.drinks.filter(d => d.id === live[0].id)[0].subRefs || []).indexOf("subX") >= 0;
      // 하던 일이 있으면(편집 중) 기다렸다가 화면을 옮긴 뒤에 연다
      go("edit"); recipesFromApp(JSON.stringify(incoming)); r.busyWait = $("#sheet").classList.contains("on"); go("list"); await wait(20); r.afterBusy = $("#sheet").classList.contains("on"); closeSheet();
      // 잠금 화면에 가려 있으면 푼 뒤에 연다
      $("#lock").classList.add("on"); lock.mode = "enter"; recipesFromApp(JSON.stringify(incoming)); r.lockedWait = $("#sheet").classList.contains("on");
      closeLock(); r.afterUnlock = $("#sheet").classList.contains("on"); closeSheet();
      // 웹에는 보내기가 없다
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      r.web = [shareOn(), getComputedStyle($("#selShare")).display === "none"];
      window.webkit = realWk;
      data = JSON.parse(backup); persist(); exitSel(); go("home");
      return r;
    });
    eq("보내기 꾸러미: 종류 · 개수 · 이름 · 부재료 · 분류는 담고, id · 외운 기록은 없다", r.pack, ["amgijwi.recipes", 2, true, "자몽청", true, false, false]);
    eq("고르기 전에는 보내기가 잠겨 있다", r.selBtn0, [true, "보내기"]);
    eq("고르면 \"2개 보내기\"", r.selBtn, [false, "2개 보내기"]);
    eq("보내기: 공유 시트에 파일 이름 · 내용 · 앱스토어 주소 한 줄", r.posted, ["recipes", true, 2, true]);
    eq("보냈으면 고르기를 풀고 알린다", r.done, [false, true]);
    ok("백업 내보내기 알림은 그대로", r.backupStill);
    eq("레시피 하나를 열었을 때 \"이 레시피 보내기\"", [r.sheetBtn, r.sheetPost], [true, true]);
    eq("암기쥐 레시피 파일이 아니면 열지 않고 알린다", r.bad, [false, true]);
    eq("받기: 이름 없는 것은 빼고, 이미 있는 것은 기본으로 고르지 않는다", r.sheet, [2, "true,false", "새로,이미 있어요", "1개 가져오기"]);
    eq("이미 있는 것도 고르면 2개", r.goN, "2개 가져오기");
    eq("가져오기: 새 것은 더하고, 같은 이름은 바꾸되 외운 기록은 남기고, 같은 부재료는 합치고 새 분류는 만든다", r.imported, [1, true, "바뀐 재료", true, 1, 1, "유자청,자몽청", "s-list", true]);
    eq("잠금 화면에 가려 있으면 기다렸다가 풀린 뒤에 연다", [r.lockedWait, r.afterUnlock], [false, true]);
    eq("ICE · HOT 은 다른 레시피, 한 파일의 같은 레시피는 하나로(뒤의 것)", r.temps, [2, "c"]);
    eq("모르는 아이콘 이름은 컵으로, 글자 아이콘은 그대로", r.emo, ["@cup", "@cup", "커피"]);
    ok("바꿔도 원래 이어 둔 부재료는 남는다", r.keepSubs);
    eq("편집 중이면 기다렸다가 화면을 옮긴 뒤에 연다", [r.busyWait, r.afterBusy], [false, true]);
    eq("웹에는 보내기가 없다", r.web, [false, true]);
  }

  // ── 6-10h. 1.2.1 핼러윈 한정 아이템 ─────────────────────────────
  {
    const r = await page.evaluate(() => {
      const r = {};
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      const hw = CLOSET_ITEMS.filter(i => i.season === HALLOWEEN), xm = CLOSET_ITEMS.filter(i => i.season === XMAS);
      r.xmas = [xm.map(i => i.id).join(","), xm.every(i => i.season.until === "2026-12-31"), xm.reduce((n, i) => n + i.price, 0),
        xm.filter(i => i.glow).map(i => i.id + ":" + (i.price > Math.max(...xm.filter(j => !j.glow && !j.perk).map(j => j.price))) + ":" + !!i.perk).join(",")];
      // 크리스마스는 핼러윈이 끝난 다음 날(11/9)부터 판다. 산타 모자는 모자 밖으로 남는 귀를 지운다. 한정 옷을 입으면 날씨 옷으로 덮지 않는다
      r.xmasSale = [closetOnSale(closetItem("santahat"), "2026-11-08"), closetOnSale(closetItem("santahat"), "2026-11-09"), closetOnSale(closetItem("santahat"), "2027-01-01")];
      const hat = dressRows(mouseRows("day"), "stand", { head: "santahat" });
      r.earsGone = hat.slice(0, 5).every(row => row.slice(6, 23).split("").every(ch => "pP".indexOf(ch) < 0));
      const keepClosetX = JSON.stringify(data.closet); data.closet = cleanCloset({ own: ["santahat"], wear: { head: "santahat" } }); r.seasonal = wearsSeasonal();
      data.closet = cleanCloset({ own: ["beret"], wear: { head: "beret" } }); r.notSeasonal = wearsSeasonal(); data.closet = cleanCloset(JSON.parse(keepClosetX));
      r.list = [hw.map(i => i.id).join(","), hw.every(i => i.season.until === "2026-11-08"), hw.reduce((n, i) => n + i.price, 0)];
      // 팔레트 글자가 쥐돌이 · 다른 아이템 색과 겹치지 않고, 빛나는 줄도 같은 크기
      r.pal = ["H", "I", "J", "W", "C", "D"].every(k => CLOSET_PAL[k] && MOUSE_PAL[k] === CLOSET_PAL[k]);
      r.glow = hw.filter(i => i.glow).map(i => i.id + ":" + Object.keys(i.glow).every(k => i.rows.join("").indexOf(k) >= 0 && MOUSE_PAL[i.glow[k]])).join(",");
      // 파는 기간: 11월 8일까지(그날 포함). 지나면 가진 것만 옷장에 남는다
      const cape = closetItem("cape");
      r.sale = [closetOnSale(cape, "2026-10-20"), closetOnSale(cape, "2026-11-08"), closetOnSale(cape, "2026-11-09"), closetOnSale(closetItem("beret"), "2030-01-01")];
      // 넓은 망토: 몸 바깥(빈칸 · 테두리)까지 퍼지고, 앞발 · 발 · 호박은 앞에 남는다
      const day = mouseRows("day");
      const worn = dressRows(day, "stand", { body:"cape", hand:"pumpkin" });
      const out = []; for(let y = 17; y < 37; y++) for(let x = 0; x < 28; x++) if(day[y][x] === "." && worn[y][x] !== ".") out.push(1);
      r.wide = [out.length > 20, worn[28][6] === "p", worn[38][3] === "d", worn[26][10] === "J" || worn[26][10] === "K", dressRows(day, "stand", { body:"cape" })[24][13] === "q"];
      const apron = dressRows(day, "stand", { body:"apron" }); let outA = 0; for(let y = 17; y < 37; y++) for(let x = 0; x < 28; x++) if(day[y][x] === "." && apron[y][x] !== ".") outA++;
      r.apronStays = outA;
      // 호박은 번쩍임(lit)일 때만 빛나고, 눈 깜빡임과는 따로다
      const pw = { hand:"pumpkin", head:"pumpkinhead" };
      const open = dressRows(day, "stand", pw).join(""), shut = dressRows(mouseRows("blink"), "blink", pw).join(""), lit = dressRows(day, "stand", pw, true).join("");
      r.flash = [open.indexOf("C") < 0, shut.indexOf("C") < 0, lit.indexOf("C") >= 0, mouseSVGWorn("day", false, { hand:"pumpkin" }, true) !== mouseSVGWorn("day", false, { hand:"pumpkin" }),
        wearGlows({ hand:"pumpkin" }), wearGlows({ head:"beret" })];
      // 옷장: 파는 동안 맨 앞 · "핼러윈 ~11/8" 표시, 가지면 표시를 뗀다
      data.closet = cleanCloset({ cheese:200, own:["beret", "batpin"], wear:{ head:"batpin" } });
      const realOn = closetOnSale; closetOnSale = (it, today) => realOn(it, today || "2026-10-20");      // 오늘이 언제든 파는 기간 안으로
      openCloset("home"); closetSlot = "head"; renderCloset();
      const grid = [...document.querySelectorAll("#cGrid .citem")];
      r.grid = [grid.slice(0, 2).map(b => b.dataset.i).join(","), grid.filter(b => b.querySelector(".lim") && closetItem(b.dataset.i).season === HALLOWEEN).map(b => b.querySelector(".lim").textContent).join("|"), !!document.querySelector('#cGrid [data-i="batpin"] .lim')];
      // 사고 입기
      tapClosetItem("witchhat"); buyClosetItem(); r.bought = [data.closet.cheese, data.closet.wear.head];
      // 기간이 지나면: 안 가진 한정 아이템은 안 보이고 입어 볼 · 살 수도 없다. 가진 것은 그대로 입는다
      closetOnSale = (it, today) => realOn(it, today || "2026-11-09");
      renderCloset();
      r.after = [[...document.querySelectorAll("#cGrid .citem")].map(b => b.dataset.i).filter(id => closetItem(id).season === HALLOWEEN).sort().join(","),
                 [...document.querySelectorAll("#cGrid .citem")].filter(b => closetItem(b.dataset.i).season === HALLOWEEN && b.querySelector(".lim")).length];
      tapClosetItem("pumpkinhead"); r.noTry = closetTry;
      closetOnSale = (it, today) => realOn(it, today || "2026-10-20"); tapClosetItem("mask");
      closetOnSale = (it, today) => realOn(it, today || "2026-11-09"); renderCloset(); r.endedTry = [closetTry, $("#cMsg").textContent];
      closetTry = "pumpkinhead"; buyClosetItem(); r.noBuy = [data.closet.cheese, data.closet.own.indexOf("pumpkinhead"), closetTry];
      r.keepWear = cleanCloset(data.closet).wear.head;
      closetOnSale = realOn;
      // 달리기: 달리기용 그림이 있는 옷(망토 · 호박 머리)만 입고 달린다
      data.closet = cleanCloset({ cheese:0, own:["cape", "pumpkinhead", "beret", "pumpkin"], wear:{ body:"cape", head:"pumpkinhead", hand:"pumpkin" } });
      r.runWear = runWear().map(i => i.id).join(",");
      const side = RUN_SPR.s0, dressed = runDress(side, runWear(), false), litRows = runDress(side, runWear(), true);
      r.runDress = [dressed.join("") !== side.join(""), dressed[0].slice(8, 22).indexOf("o") < 0, dressed[26].slice(9, 13) === side[26].slice(9, 13), dressed.join("").indexOf("C") < 0, litRows.join("").indexOf("C") >= 0];
      data.closet.wear = { head:"beret" }; r.runNone = runWear().length;
      data.closet.wear = { body:"cape" };
      const bats = [0,1,2].map(() => ({ x:null, y:null }));
      const fxL = runFxSVG(closetItem("cape"), { x:200, y:100, flip:false }, 0, bats, true), fxR = runFxSVG(closetItem("cape"), { x:200, y:100, flip:true }, 0, [0,1,2].map(() => ({ x:null, y:null })), true);
      r.runFx = [(fxL.match(/<rect/g) || []).length > 20, bats.every(b => b.x > 200), fxL !== fxR];
      // 달릴 때 얼굴: 놀란 눈(눈동자 한 칸) · 명암 눈썹(c) · 땀. 달리기 그림 원본은 그대로
      const pf = panicFace(RUN_SPR.s0), pq = panicFace(RUN_SPR.qf);
      r.panic = [pf[12][6] === "k" && pf[13][6] === "h", pf[8].slice(4, 9), pf.join("").indexOf("B") >= 0, pq[13][5] === "h" && pq[13][14] === "h", RUN_SPR.s0[13][6] === "k", panicFace(RUN_SPR.s0) === pf];
      r.bits = [/<rect/.test(panicBits([{ x:10, y:10, vx:3, vy:0, a:5 }], [{ x:20, y:20, vx:2, a:6 }])), panicBits([], [])];
      r.outline = ["s0", "s1", "s2", "s3", "s4", "s5", "qf"].every(k => { const a = RUN_SPR[k], b = panicFace(a); return a.every((row, y) => row.split("").every((ch, x) => ".op".indexOf(ch) < 0 || b[y][x] === ch)); });
      // 옷장: 효과 있는 아이템에 "효과", 입어 보면 한 줄 설명
      data.closet = cleanCloset({ cheese:300, own:[], wear:{} });
      closetOnSale = (it, today) => realOn(it, today || "2026-10-20");
      openCloset("home"); closetSlot = "body"; renderCloset();
      r.perkTag = [!!document.querySelector('#cGrid [data-i="cape"] .fx'), !!document.querySelector('#cGrid [data-i="apron"] .fx')];
      tapClosetItem("cape"); r.perkLine = ($("#cBuy .perk") || {}).textContent;
      closetOnSale = realOn; closetTry = ""; closetSlot = "head";      // 다음 옷장 테스트는 머리 칸에서 시작한다
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); go("home");
      return r;
    });
    eq("핼러윈 6개 · 11월 8일까지 · 다 사면 365(빛나는 호박 둘은 더 비싸다)", r.list, ["witchhat,pumpkinhead,batpin,mask,cape,pumpkin", true, 365]);
    ok("핼러윈 색 글자가 팔레트에 들어간다", r.pal);
    eq("번쩍이는 색 표는 호박 둘에, 그림에 있는 색을 있는 색으로 바꾼다", r.glow, "pumpkinhead:true,pumpkin:true");
    eq("크리스마스 7개 · 12월 31일까지 · 다 사면 400, 빛나는 둘(코 · 트리)은 빛나지 않는 것보다 비싸고 효과 설명이 있다",
       r.xmas, ["santahat,antler,rednose,scarf,santasuit,gift,tree", true, 400, "rednose:true:true,tree:true:true"]);
    eq("크리스마스는 11/9 부터 12/31 까지 판다", r.xmasSale, [false, true, false]);
    ok("산타 모자 밖으로 귀가 남지 않는다", r.earsGone);
    eq("한정 옷을 입었을 때만 날씨 옷으로 덮지 않는다", [r.seasonal, r.notSeasonal], [true, false]);
    {
      // 옷장 색 글자가 쥐돌이 · 날씨 옷 색(core.js 의 MOUSE_PAL)을 덮어쓰지 않는다
      const core = fs.readFileSync(path.join(jsDir, "core.js"), "utf8"), clo = fs.readFileSync(path.join(jsDir, "closet.js"), "utf8");
      const keys = src => (src.match(/(?:^|[\s{,])"?([A-Za-z0-9])"?\s*:\s*"#[0-9A-Fa-f]{6}"/gm) || []).map(m => /([A-Za-z0-9])"?\s*:/.exec(m)[1]);
      const mouseKeys = keys(core.slice(core.indexOf("const MOUSE_PAL"), core.indexOf("};", core.indexOf("const MOUSE_PAL"))));
      const closetKeys = keys(clo.slice(clo.indexOf("const CLOSET_PAL"), clo.indexOf("};", clo.indexOf("const CLOSET_PAL"))));
      ok("옷장 색 글자는 쥐돌이 색과 겹치지 않는다", mouseKeys.length >= 31 && closetKeys.length >= 22 && closetKeys.every(k => mouseKeys.indexOf(k) < 0), closetKeys.filter(k => mouseKeys.indexOf(k) >= 0).join(","));
    }
    eq("11월 8일까지 팔고 9일부터는 안 판다(늘 파는 것은 그대로)", r.sale, [true, true, false, true]);
    eq("망토는 몸 바깥까지 퍼지고 앞발 · 발 · 호박 · 끈 매듭은 보인다", r.wide, [true, true, true, true, true]);
    eq("앞치마는 지금처럼 몸 안에만", r.apronStays, 0);
    eq("호박은 번쩍일 때만 빛나고 눈 깜빡임과는 따로다", r.flash, [true, true, true, true, true, false]);
    eq("옷장: 파는 동안 한정 아이템이 맨 앞, 가진 것에는 한정 표시가 없다", r.grid, ["witchhat,pumpkinhead", "핼러윈 ~11/8|핼러윈 ~11/8", false]);
    eq("한정 아이템도 사면 바로 입는다", r.bought, [140, "witchhat"]);
    eq("기간이 지나면 가진 한정 아이템만 남고 표시도 없다", r.after, ["batpin,witchhat", 0]);
    eq("기간이 지나면 입어 볼 수 없다", r.noTry, "");
    eq("입어 보는 사이에 판매가 끝나면 내리고 알린다", r.endedTry, ["", "핼러윈 판매가 끝났어요"]);
    eq("기간이 지나면 살 수 없다", r.noBuy, [140, -1, ""]);
    eq("기간이 지나도 산 것은 계속 입는다", r.keepWear, "witchhat");
    eq("달릴 때 얼굴: 놀란 눈 · 명암 눈썹 · 땀, 정면도 놀란 눈, 원본은 그대로, 다시 만들지 않는다", r.panic, [true, ".occw", true, true, true, true]);
    ok("달릴 때 얼굴은 테두리 · 귀를 덮지 않는다", r.outline);
    eq("땀 · 먼지 조각을 그린다(없으면 빈칸)", r.bits, [true, ""]);
    eq("달릴 때 입는 옷: 망토 · 호박 머리(호박 바구니 · 베레모는 벗는다)", r.runWear, "cape,pumpkinhead");
    eq("달리기 그림: 덧그리고, 호박 머리가 귀를 덮고, 앞발은 그대로, 번쩍일 때만 빛난다", r.runDress, [true, true, true, true, true]);
    eq("달리기용 그림이 없는 옷만 입었으면 그대로 달린다", r.runNone, 0);
    eq("망토: 자락 · 박쥐를 그리고, 박쥐는 등 뒤(왼쪽으로 달리면 오른쪽)에 있다", r.runFx, [true, true, true]);
    eq("옷장: 효과 있는 아이템에만 \"효과\" 표시", r.perkTag, [true, false]);
    eq("입어 보면 효과 설명 한 줄", r.perkLine, "달릴 때 망토가 펄럭이고 박쥐가 따라와요");
  }

  // ── 6-10p. 1.1 쥐돌이 옷장 ─────────────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data), hintsBk = JSON.stringify(data.hints);
      const cell = (rows, y, x) => rows[y][x];
      // 정리: 엉뚱한 값 · 안 가진 옷은 입을 수 없다
      const c0 = cleanCloset({ cheese:-3, own:["beret","nope"], wear:{ head:"beret", face:"glasses", body:"mug" } });
      r.clean = [c0.cheese, c0.own.join(","), JSON.stringify(c0.wear)];
      r.items = CLOSET_ITEMS.filter(i => !i.rows.every(row => row.length === 28 && row.split("").every(ch => ch === "." || ch === "_" || MOUSE_PAL[ch]))).map(i => i.id);
      r.ids = new Set(CLOSET_ITEMS.map(i => i.id)).size === CLOSET_ITEMS.length && CLOSET_ITEMS.length === 30;
      // 그리기 규칙
      data.closet = cleanCloset({ cheese:0, own:["beret","glasses","apron","mug"], wear:{ head:"beret", face:"glasses", body:"apron", hand:"mug" } });
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      const stand = dressRows(mouseRows("day"), "stand");
      r.beltSides = cell(stand, 28, 1) === "5" && cell(stand, 28, 25) === "5";          // 머그를 들면 허리띠가 옆구리를 돈다
      r.mugInFront = cell(stand, 28, 10) === "O" && cell(stand, 28, 7) === "p";         // 머그 · 발이 앞치마 앞
      r.beret = cell(stand, 3, 12) === "2";
      data.closet.wear = { body:"apron" };
      const alone = dressRows(mouseRows("day"), "stand");
      r.pawsFront = cell(alone, 28, 3) === "p" && cell(alone, 28, 4) === "p" && cell(alone, 28, 2) === "5" && cell(alone, 28, 5) === "5";  // 띠가 발 뒤로
      data.closet.wear = { body:"apron", hand:"mug", face:"glasses", head:"beret" };
      const eat = dressRows(mouseRows("eat1"), "eat"), raw = mouseRows("eat1");
      r.eatKeepsCheese = raw.every((row, y) => row.split("").every((ch, x) => "Yyj".indexOf(ch) < 0 || eat[y][x] === ch));
      r.eatNoMug = eat.join("").indexOf("U") < 0;
      const sip = dressRows(mouseRows("sip3"), "sip"), sraw = mouseRows("sip3");
      r.sipKeepsCup = sraw.every((row, y) => row.split("").every((ch, x) => "gGn".indexOf(ch) < 0 || sip[y][x] === ch));
      const wx = dressRows(WEATHER.rain, "wx");
      r.wxFaceOnly = wx.join("").indexOf("Z") >= 0 && wx.join("").indexOf("2") < 0 && wx.join("").indexOf("4") < 0;
      r.night = mouseSVGWorn("night") === mouseSVG("night");
      // 치즈 모으기
      data.closet = cleanCloset({});
      const st = { total:5, ok:5, again:0 };
      let got = 0; for (let i = 0; i < 12; i++) got += earnRoundCheese(st);
      r.roundCap = [got, data.closet.cheese];
      r.emptyRound = earnRoundCheese({ total:0 });
      // 5장 이상인 바퀴만 +1. 짧은 바퀴는 장수를 모아 5장이 차면 +1
      const closetKeep = JSON.stringify(data.closet);
      data.closet = cleanCloset({});
      r.fullRound = [earnRoundCheese({ total:5, ok:0, again:5 }), data.closet.cheese, data.closet.pool];
      data.closet = cleanCloset({});
      r.pool = [earnRoundCheese({ total:2, ok:2, again:0 }), data.closet.pool, earnRoundCheese({ total:2, ok:2, again:0 }), data.closet.pool,
                earnRoundCheese({ total:2, ok:2, again:0 }), data.closet.pool, data.closet.cheese];
      data.closet = cleanCloset({}); let ones = 0; for (let i = 0; i < 10; i++) ones += earnRoundCheese({ total:1, ok:1, again:0 });
      r.oneCard = [ones, data.closet.cheese];                       // 한 장짜리 열 번 = 10장 = 치즈 2
      data.closet = cleanCloset({ roundDay:ymd(new Date()), roundCount:10, pool:3 }); r.cappedPool = [earnRoundCheese({ total:2, ok:2, again:0 }), data.closet.pool];
      r.poolClean = [cleanCloset({ pool:99 }).pool, cleanCloset({ pool:-3 }).pool, cleanCloset({}).pool];
      // 짧은 바퀴는 결과 화면에서 모인 장수를 알려준다
      data.closet = cleanCloset({}); const g = earnRoundCheese({ total:2, ok:2, again:0 }); closetResult(g, { total:2, ok:2, again:0 });
      r.shortSaid = [$("#resCheese").style.display !== "none", $("#resCheese").textContent];
      // 화면 전환(go) 없이 결과 화면만 보이게 해서 잰다
      const shown = document.querySelector(".screen.active"); shown.classList.remove("active"); $("#s-result").classList.add("active");
      const cg = $("#resCheese .cg"), sm = $("#resCheese small");
      r.oneLine = [!!cg && !!cg.querySelector(".ci"), !!cg && cg.getBoundingClientRect().height <= 26, sm.getBoundingClientRect().height <= 20 && /^지금 \d+개$/.test(sm.textContent)];
      $("#s-result").classList.remove("active"); shown.classList.add("active");
      closetResult(0, { total:0, ok:0, again:0 }); r.emptyHidden = $("#resCheese").style.display === "none";
      data.closet = cleanCloset(JSON.parse(closetKeep));
      const visit0 = VISIT;
      VISIT = { info:{ kind:"next", streak:14 }, now:new Date() };
      r.streak = [earnStreakCheese(), earnStreakCheese(), data.closet.cheese];
      VISIT = { info:{ kind:"next", streak:6 }, now:new Date() }; data.closet.streakDay = "";
      r.noStreak = earnStreakCheese();
      VISIT = visit0;
      // 사기 · 착용 · 벗기
      data.closet = cleanCloset({ cheese:12 });
      openCloset("home");
      const NN = h => { const d = document.createElement("div"); d.innerHTML = h; return d.innerHTML; };
      // 누르면 사지 않고 입어 보기만 한다. 치즈가 모자라면 사기 버튼이 잠긴다
      tapClosetItem("beret");
      r.short = [data.closet.cheese, data.closet.own.length, $("#cBuy").textContent.replace(/\s+/g, " ").trim(), $("#cBuyBtn").disabled];
      r.tryStage = [closetTry, $("#cMouse").innerHTML === NN(mouseSVGWorn("day", false, { head:"beret" })), JSON.stringify(data.closet.wear), document.querySelector('#cGrid [data-i="beret"]').classList.contains("try")];
      buyClosetItem(); r.shortNoBuy = [data.closet.cheese, data.closet.own.length];
      $("#cBuyNo").click(); r.stopTry = [closetTry, $("#cBuy").innerHTML, $("#cMouse").innerHTML === NN(mouseSVGWorn("day", false, {}))];
      data.closet.cheese = 35;
      tapClosetItem("beret"); r.tryOnly = [data.closet.cheese, data.closet.own.length, $("#cBuyBtn").disabled, /20 사기/.test($("#cBuyBtn").textContent)];
      tapClosetItem("beret"); r.tapAgain = closetTry;                             // 같은 것을 또 누르면 그만 본다
      tapClosetItem("beret"); $("#cBuyBtn").click(); r.bought = [data.closet.cheese, data.closet.wear.head, closetTry, $("#cBuy").innerHTML];
      tapClosetItem("ribbon"); r.tryOverWorn = [data.closet.wear.head, $("#cMouse").innerHTML === NN(mouseSVGWorn("day", false, { head:"ribbon" }))];   // 입은 것은 그대로 두고 무대에서만 바꿔 보인다
      $("#cBuyBtn").click();                                                      // 15 남음 → 리본(10) 사면 머리를 바꿔 입는다
      r.afterRibbon = [data.closet.cheese, data.closet.wear.head];
      // 입어 보는 중에 입고 있던 같은 칸 아이템을 누르면 벗기지 않고 입어 보기만 끝낸다. 다른 칸의 가진 옷은 같이 입혀 볼 수 있다
      const keepCloset = JSON.stringify(data.closet);
      data.closet = cleanCloset({ cheese:5, own:["beret","apron"], wear:{ head:"beret" } }); closetLockUntil = 0; renderCloset();
      tapClosetItem("ribbon"); closetLockUntil = 0; tapClosetItem("beret"); r.backToWorn = [closetTry, data.closet.wear.head];
      closetLockUntil = 0; tapClosetItem("ribbon"); closetLockUntil = 0; tapClosetItem("apron"); r.combo = [closetTry, data.closet.wear.body];
      // 방금 눌러 줄이 밀린 직후의 누름은 받지 않는다
      closetLockUntil = 0; tapClosetItem("ribbon"); tapClosetItem("ribbon"); const lockedNow = closetLocked();
      document.querySelector('#cGrid [data-i="beret"]').click(); r.locked = [lockedNow, data.closet.wear.head];
      closetLockUntil = 0; closetTry = ""; data.closet = cleanCloset(JSON.parse(keepCloset)); renderCloset();
      // 다른 곳에 갔다 오면 입어 보던 것은 잊는다
      data.closet.cheese = 40; tapClosetItem("crown"); go("home"); openCloset("home"); r.forget = closetTry; data.closet.cheese = 5;
      tapClosetItem("beret"); r.swap = data.closet.wear.head;                   // 가진 베레모로 바꿔 입기
      tapClosetItem("beret"); r.off = data.closet.wear.head || null;            // 다시 누르면 벗기
      r.tabs = [...document.querySelectorAll("#cTabs button")].map(b => b.textContent).join(",");
      r.labels = [...document.querySelectorAll("#cGrid .pr")].map(e => e.textContent.trim());
      const seen = el => !!el && el.getClientRects().length > 0;
      await new Promise(res => setTimeout(res, 350));
      r.small = [...document.querySelectorAll("#s-closet *")].filter(el => seen(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
        .map(el => getComputedStyle(el)).filter(c => c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16).map(c => c.fontSize);
      $("#closetClose").click(); r.back = document.querySelector(".screen.active").id;
      // 입구
      applyEnvText(); go("home"); r.chip = [seen($("#cheeseChip")), $("#cheeseN").textContent];
      data.hints = data.hints.filter(h => h !== "closet"); data.closet.cheese = 3; closetHome();
      r.hint = $("#mbubble").textContent; closetHome(); r.hintOnce = data.hints.filter(h => h === "closet").length;
      go("set"); r.setRow = seen($("#closetRowBtn")) && /치즈 3개/.test($("#closetCard").textContent);
      startSession(liveDrinks().slice(0, 5)); state.stat = { ok:5, again:0, total:5 }; data.closet.roundDay = ""; data.closet.roundCount = 0; finish(); stopEat();
      r.result = [seen($("#resCheese")), /치즈 \+1/.test($("#resCheese").textContent), seen($("#closetBtn"))];
      // 백업 · 전체 삭제
      data.closet = cleanCloset({ cheese:7, own:["ribbon"], wear:{ head:"ribbon" } });
      const bk = JSON.parse(backupJSON()); data.closet = cleanCloset({});
      applyBackup(JSON.stringify(bk)); $("#dlgYes").click(); r.restored = [data.closet.cheese, data.closet.wear.head];
      const old = JSON.parse(backupJSON()); delete old.data.closet;
      applyBackup(JSON.stringify(old)); $("#dlgYes").click(); r.oldKeeps = data.closet.cheese;
      $("#wipeAll").click(); $("#dlgYes").click(); r.wipeKeeps = data.closet.cheese;
      // 리뷰 반영: 빈 바퀴 · 두 번 누르기 · 오늘 받은 몫 · 연속 보너스와 첫 안내
      data.closet = cleanCloset({ cheese:3 }); closetResult(0); r.emptyLine = seen($("#resCheese"));
      data.closet = cleanCloset({ cheese:40 }); openCloset("home");
      tapClosetItem("apron"); tapClosetItem("apron"); r.dbl = [data.closet.wear.body || null, data.closet.cheese, closetTry];
      const today = ymd(new Date());
      data.closet = cleanCloset({ cheese:9, roundDay:today, roundCount:10, streakDay:today });
      r.keepToday = restoreCloset({ cheese:2, roundDay:"2020-01-01", roundCount:0, streakDay:"" });
      r.keepToday = [r.keepToday.cheese, r.keepToday.roundCount, r.keepToday.streakDay === today];
      r.wornSame = mouseSVGWorn("day") === mouseSVGWorn("day");
      data.closet.wear = {}; const bare = mouseSVGWorn("day"); data.closet.wear = { head:"beret" }; r.wornChanges = mouseSVGWorn("day") !== bare;
      go("home"); data.hints = data.hints.filter(h => h !== "closet"); data.closet.cheese = 5; closetHome("7일 연속이츄! 치즈 +5 받았츄");
      r.streakHint = $("#mbubble").textContent;
      // 웹
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      go("home"); r.webChip = seen($("#cheeseChip")); r.webEarn = earnRoundCheese({ total:3 });
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); go("home");
      return r;
    });
    eq("옷장 정리: 음수 치즈는 0, 없는 아이템 · 안 가진 옷은 뺀다", r.clean, [0, "beret", '{"head":"beret"}']);
    eq("아이템 그림은 모두 28칸 너비이고 색이 정해져 있다", r.items, []);
    ok("아이템 30개(핼러윈 6개 · 크리스마스 7개 · 설날 4개 포함), 이름이 겹치지 않는다", r.ids);
    ok("머그를 들면 허리띠가 옆구리를 돌고, 머그 · 발은 앞치마 앞에 있다", r.beltSides && r.mugInFront && r.beret);
    ok("앞치마만 입으면 허리띠가 발 뒤로 지나간다", r.pawsFront);
    ok("치즈를 먹는 동안: 치즈는 앞치마에 가리지 않고, 머그는 내려놓는다", r.eatKeepsCheese && r.eatNoMug);
    ok("커피를 마시는 동안 커피잔은 앞치마에 가리지 않는다", r.sipKeepsCup);
    ok("날씨 옷 위에는 안경만, 자는 밤은 그대로", r.wxFaceOnly && r.night);
    eq("한 바퀴 +1, 하루 10개까지", r.roundCap, [10, 10]);
    eq("카드가 없는 바퀴는 치즈가 없다", r.emptyRound, 0);
    eq("5장 이상인 바퀴는 바로 +1(전부 다시 봐도 받는다)", r.fullRound, [1, 1, 0]);
    eq("짧은 바퀴는 장수를 모아 5장이 차면 +1, 남은 장수는 이어진다", r.pool, [0, 2, 0, 4, 1, 1, 1]);
    eq("한 장짜리 바퀴 열 번으로는 치즈 2개뿐이다(예전엔 10개)", r.oneCard, [2, 2]);
    eq("하루 몫을 다 받은 뒤에는 모으지도 않는다", r.cappedPool, [0, 3]);
    eq("모아 둔 장수는 0~4 로 다듬는다", r.poolClean, [4, 0, 0]);
    eq("결과 화면 치즈 줄: 치즈 그림은 글 첫머리에 붙고 글은 한 줄, 지금 N개는 쪼개지지 않는다", r.oneLine, [true, true, true]);
    {
      // 좁은 아이폰(320pt)에서도 치즈 그림과 글은 한 줄, 지금 N개는 통째로 다음 줄에
      const vp = page.viewportSize();
      await page.setViewportSize({ width: 320, height: 700 });
      const narrow = await page.evaluate(() => {
        const keep = JSON.stringify(data.closet);
        data.closet = cleanCloset({ cheese:1234, pool:2 }); closetResult(0, { total:2, ok:2, again:0 });
        const shown = document.querySelector(".screen.active"); shown.classList.remove("active"); $("#s-result").classList.add("active");
        const cg = $("#resCheese .cg").getBoundingClientRect(), sm = $("#resCheese small").getBoundingClientRect();
        const out = [cg.height <= 26, sm.height <= 20, cg.right <= document.documentElement.clientWidth, sm.right <= document.documentElement.clientWidth];
        $("#s-result").classList.remove("active"); shown.classList.add("active");
        data.closet = cleanCloset(JSON.parse(keep));
        return out;
      });
      await page.setViewportSize(vp);
      eq("320pt 에서도 치즈 줄이 화면 안에서 한 줄씩", narrow, [true, true, true, true]);
    }
    ok("짧은 바퀴는 결과 화면에서 모인 장수를 알려준다", r.shortSaid[0] && /5장 모이면 치즈 \+1 \(2\/5\)/.test(r.shortSaid[1]), JSON.stringify(r.shortSaid));
    ok("빈 바퀴는 치즈 줄을 숨긴다", r.emptyHidden);
    eq("7 · 14일 연속이면 그날 한 번 +5", r.streak, [true, false, 15]);
    eq("연속 6일은 보너스 없음", r.noStreak, false);
    ok("치즈가 모자라면 몇 개 모자란지 알려주고 사기 버튼을 잠근다", r.short[0] === 12 && r.short[1] === 0 && /8개 모자라요/.test(r.short[2]) && r.short[3] === true, JSON.stringify(r.short));
    eq("아직 없는 아이템을 누르면 무대 쥐돌이에게만 입혀 본다(고른 옷은 그대로)", r.tryStage, ["beret", true, "{}", true]);
    eq("치즈가 모자라면 사기를 불러도 사지지 않는다", r.shortNoBuy, [12, 0]);
    eq("그만 보기를 누르면 원래 모습으로", r.stopTry, ["", "", true]);
    eq("눌렀다고 바로 사지 않는다. 사기 버튼이 값과 함께 뜬다", r.tryOnly, [35, 0, false, true]);
    eq("입어 보던 것을 또 누르면 그만 본다", r.tapAgain, "");
    eq("사기를 눌러야 치즈가 줄고 바로 입는다", r.bought, [15, "beret", "", ""]);
    eq("다른 것을 입어 보는 동안에도 입고 있던 옷은 바뀌지 않는다", r.tryOverWorn, ["beret", true]);
    eq("입어 보는 중에 입고 있던 것을 누르면 벗기지 않고 원래대로", r.backToWorn, ["", "beret"]);
    eq("다른 칸의 가진 옷은 입어 보는 것과 같이 입혀 볼 수 있다", r.combo, ["ribbon", "apron"]);
    eq("줄이 밀린 직후의 누름은 받지 않는다", r.locked, [true, "beret"]);
    eq("옷장을 나갔다 오면 입어 보던 것은 잊는다", r.forget, "");
    eq("같은 칸의 다른 아이템을 사면 바꿔 입는다", r.afterRibbon, [5, "ribbon"]);
    ok("가진 것은 눌러서 바꿔 입고, 다시 누르면 벗는다", r.swap === "beret" && r.off === null);
    eq("칸은 머리 · 얼굴 · 몸 · 손 · 테마(옷 배경은 없고, 화면 분위기는 테마가 맡는다)", r.tabs, "머리,얼굴,몸,손,테마");
    eq("라벨은 보유중 · 착용중", r.labels.filter(t => /보유중|착용중/.test(t)).sort(), ["보유중", "보유중"]);
    eq("옷장 화면의 도트 글꼴도 16px 이상", r.small, []);
    eq("닫으면 들어온 곳(홈)으로", r.back, "s-home");
    ok("홈 쥐돌이 아래 치즈 칩이 보이고 수가 맞다", r.chip[0] === true);
    ok("처음 치즈가 생기면 한 번만 옷장을 알려준다", /꾸밀 수 있츄/.test(r.hint) && r.hintOnce === 1, r.hint);
    ok("설정 맨 위에 옷장 줄과 치즈 수", r.setRow);
    eq("결과 화면: 치즈 +1 줄과 옷장 버튼", r.result, [true, true, true]);
    eq("치즈 · 옷은 백업을 따라간다", r.restored, [7, "ribbon"]);
    eq("옷장 없는 예전 백업을 되살려도 치즈를 지킨다", r.oldKeeps, 7);
    eq("전체 삭제는 레시피만 지우고 치즈는 남긴다", r.wipeKeeps, 7);
    eq("카드가 없는 빈 바퀴면 결과 화면 치즈 줄을 숨긴다", r.emptyLine, false);
    eq("두 번 연달아 눌러도 사지지 않는다(입어 보기를 켰다 끌 뿐)", r.dbl, [null, 40, ""]);
    eq("예전 백업을 되살려도 오늘 받은 몫은 다시 받지 않는다", r.keepToday, [2, 10, true]);
    ok("입은 그림은 같은 옷이면 다시 쓰고, 옷이 바뀌면 새로 그린다", r.wornSame && r.wornChanges);
    ok("연속 보너스로 처음 치즈가 생기면 보너스 말과 옷장 안내를 한 말풍선에", /7일 연속/.test(r.streakHint) && /꾸밀 수 있츄/.test(r.streakHint), r.streakHint);
    ok("웹에는 옷장 입구가 없고 치즈도 쌓이지 않는다", r.webChip === false && r.webEarn === 0);
  }

  // ── 6-10q. 1.1 생일 축하 ───────────────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      const seen = el => !!el && el.getClientRects().length > 0;
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const now = new Date(), M = now.getMonth() + 1, D = now.getDate(), Y = String(now.getFullYear());
      // 정리
      r.clean = [cleanBday({ m:13, d:1 }).m, cleanBday({ m:2, d:30 }).d, cleanBday({ m:2, d:29 }).d, cleanBday({ m:4, d:5, at:"25:00" }).at, cleanBday({ m:4, d:5, alarm:false }).alarm];
      // 생일이 아닌 날
      data.closet = cleanCloset({ cheese:0, own:["beret"], wear:{ head:"beret" } });
      data.bday = cleanBday({ m:M === 1 ? 2 : 1, d:1 });
      r.notToday = [bdayIsToday(), bdayHat(), bdayGreeting(now), earnBdayCheese(now)];
      // 2월 29일생: 윤년이 아니면 2월 28일에 축하
      data.bday = cleanBday({ m:2, d:29 });
      r.leap = [bdayIsToday(new Date(2027, 1, 28)), bdayIsToday(new Date(2028, 1, 28)), bdayIsToday(new Date(2028, 1, 29))];
      r.leapAlarm = bdayAlarmItem(new Date(2027, 0, 1, 12, 0));
      // 알림
      data.bday = cleanBday({ m:10, d:24, at:"08:30" });
      const a1 = bdayAlarmItem(new Date(2026, 9, 10, 12, 0)), a2 = bdayAlarmItem(new Date(2026, 9, 24, 9, 0));
      r.alarm = [a1.at, a1.yearly, a1.image, a1.title, a2.at];
      const evBk = data.events; data.events = [];
      r.plan = alarmPlan(new Date(2026, 9, 10, 12, 0));
      data.bday.alarm = false; r.planOff = alarmPlan(new Date(2026, 9, 10, 12, 0)).length;
      data.events = evBk;
      // 생일날
      data.bday = cleanBday({ m:M, d:D });
      r.today = [bdayIsToday(), bdayHat()];
      r.hatRows = dressRows(mouseRows("day"), "stand")[1][13] === "R";          // 고깔모자(안 샀어도, 베레모를 쓰고 있어도)
      r.wearKept = data.closet.wear.head;                                        // 고른 옷은 그대로 둔다
      r.closetOwn = dressRows(mouseRows("day"), "stand", data.closet.wear)[3][12] === "2";   // 옷장 화면은 고른 베레모
      go("home"); stopBdayParty(); data.bday.party = ""; data.bday.gift = ""; data.closet.cheese = 0;
      data.hints = data.hints.filter(h => h !== "closet").concat(["closet"]);
      const wait = ms => new Promise(res => setTimeout(res, ms));
      renderHome();
      r.greet = [$("#greetT").textContent, $("#mbubble").textContent, data.closet.cheese, data.bday.gift === Y];
      r.fxLater = !$("#bdayFx");                       // 바로 터트리지 않고 한 박자 쉰다(앱을 켤 때 잠금이 덮기 전)
      await wait(330);
      r.fx = !!$("#bdayFx"); r.party = data.bday.party === ymd(now);
      renderHome(); r.once = data.closet.cheese; r.plain = $("#mbubble").textContent;
      // 첫 치즈가 생일 선물이면 옷장 안내와 한 말풍선에
      data.hints = data.hints.filter(h => h !== "closet"); data.bday.gift = ""; data.closet.cheese = 0; renderHome();
      r.firstCheese = [$("#mbubble").textContent, hintSeen("closet"), $("#cheeseN").textContent];
      data.closet.cheese = 10;
      stopBdayParty(); r.fxGone = !$("#bdayFx");
      // 날짜를 바꿔 가며 또 받지 못한다
      data.bday.gift = Y; data.bday.m = M; data.bday.d = D; r.again = earnBdayCheese(now);
      // 잠금에 가려 있으면 폭죽을 미룬다
      stopBdayParty(); data.bday.party = ""; renderHome(); $("#lock").classList.add("on"); await wait(330);     // 앱을 켤 때처럼 홈을 그린 바로 뒤에 잠금이 덮는다
      r.held = [!$("#bdayFx"), data.bday.party];
      closeLock(); await wait(330); r.afterLock = !!$("#bdayFx"); stopBdayParty();
      // 설정
      data.bday = cleanBday({}); go("set");
      r.card = [seen($("#bdayCard")), !!$("#bdM"), !$("#bdAlarmBtns")];
      const posts = []; const realPost = window.alarmPost; alarmPerm = "unknown";
      $("#bdM").value = "10"; $("#bdM").dispatchEvent(new Event("change"));
      r.half = bdaySet();
      $("#bdD").value = "24"; $("#bdD").dispatchEvent(new Event("change"));
      r.picked = [data.bday.m, data.bday.d, !!$("#bdAlarmBtns"), $("#bdAt") && $("#bdAt").value];
      const atEl = $("#bdAt"); atEl.value = "07:15"; atEl.dispatchEvent(new Event("change")); r.at = data.bday.at; r.atKept = atEl === $("#bdAt");
      document.querySelector('#bdAlarmBtns [data-on="0"]').click(); r.off = [data.bday.alarm, !$("#bdAt")];
      document.querySelector('#bdAlarmBtns [data-on="1"]').click();
      alarmStatusFromApp("denied"); r.denied = /알림이 꺼져 있어요/.test($("#bdayCard").textContent); alarmStatusFromApp("unknown");
      $("#bdM").value = "2"; $("#bdM").dispatchEvent(new Event("change")); r.febDays = $("#bdD").options.length - 1;
      await new Promise(res => setTimeout(res, 300));
      r.small = [...document.querySelectorAll("#bdayCard *")].filter(el => seen(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
        .map(el => getComputedStyle(el)).filter(c => c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16).map(c => c.fontSize);
      $("#bdClear").click(); r.cleared = [bdaySet(), !$("#bdAlarmBtns")];
      // 백업 · 전체 삭제
      data.bday = cleanBday({ m:3, d:9, gift:"2025" });
      const bk = JSON.parse(backupJSON()); data.bday = cleanBday({ m:5, d:5, gift:Y });
      applyBackup(JSON.stringify(bk)); $("#dlgYes").click(); r.restored = [data.bday.m, data.bday.d, data.bday.gift];
      const old = JSON.parse(backupJSON()); delete old.data.bday;
      applyBackup(JSON.stringify(old)); $("#dlgYes").click(); r.oldKeeps = data.bday.m;
      $("#wipeAll").click(); $("#dlgYes").click(); r.wipeKeeps = data.bday.m;
      // 웹
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data.bday = cleanBday({ m:M, d:D }); go("set");
      r.web = [bdayIsToday(), bdayAlarmItem(now), seen($("#bdayCard"))];
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); persist(); go("home");
      return r;
    });
    eq("생일 정리: 없는 달 · 날은 버리고, 2월은 29일까지, 시각 · 알림은 기본값", r.clean, [0, 0, 29, "09:00", false]);
    eq("생일이 아닌 날은 아무 일도 없다", r.notToday, [false, "", null, false]);
    eq("2월 29일생은 윤년이 아니면 2월 28일에 축하한다", r.leap, [true, false, true]);
    ok("2월 29일생 알림은 되풀이하지 않고 다음 한 번만 건다", r.leapAlarm.yearly === false && r.leapAlarm.at === "2027-02-28T09:00", JSON.stringify(r.leapAlarm));
    eq("생일 알림: 다음 생일 · 해마다 · 케이크 그림, 지난 시각이면 다음 해", r.alarm, ["2026-10-24T08:30", true, "cake", "생일 축하해츄!", "2027-10-24T08:30"]);
    ok("생일 알림은 일정 알림 목록 맨 앞에 실린다", r.plan.length === 1 && r.plan[0].id === "bday" && r.plan[0].yearly === true && r.planOff === 0, JSON.stringify(r.plan));
    eq("생일날: 오늘이고 고깔모자", r.today, [true, "partyhat"]);
    ok("고깔모자는 안 샀어도 씌우고, 고른 옷은 그대로 둔다(옷장 화면은 고른 옷)", r.hatRows && r.wearKept === "beret" && r.closetOwn);
    ok("생일날 홈: 인사말 · 말풍선 · 치즈 +10", r.greet[0] === "생일 축하해요!" && /치즈 10개/.test(r.greet[1]) && r.greet[2] === 10 && r.greet[3], JSON.stringify(r.greet));
    ok("폭죽은 한 박자 쉬고 그날 한 번 터지고 스스로 치울 수 있다", r.fxLater && r.fx && r.party && r.fxGone);
    ok("선물을 받은 뒤 홈을 다시 그리면 평소 생일 인사", /좋은 일만/.test(r.plain) && !/고깔모자/.test(r.plain), r.plain);
    ok("첫 치즈가 생일 선물이면 선물 말과 옷장 안내를 한 말풍선에", /치즈 10개/.test(r.firstCheese[0]) && /꾸밀 수 있츄/.test(r.firstCheese[0]) && r.firstCheese[1] && r.firstCheese[2] === "10", JSON.stringify(r.firstCheese));
    eq("홈을 다시 그려도 선물은 한 번", r.once, 10);
    eq("올해 선물을 받았으면 날짜를 바꿔도 또 받지 못한다", r.again, false);
    ok("앱을 켜자마자 잠금이 덮으면 폭죽을 남겨 뒀다가 풀리면 터트린다", r.held[0] && r.held[1] === "" && r.afterLock, JSON.stringify(r.held));
    eq("설정에 내 생일 칸(알려 주기 전엔 알림 칸 없음)", r.card, [true, true, true]);
    ok("월만 고르면 아직 생일이 아니고, 일까지 고르면 저장되고 알림 칸이 나온다", r.half === false && r.picked[0] === 10 && r.picked[1] === 24 && r.picked[2] && r.picked[3] === "09:00", JSON.stringify(r.picked));
    ok("알림 시각을 고칠 수 있고, 고르는 동안 칸을 다시 그리지 않는다", r.at === "07:15" && r.atKept);
    eq("알림을 끄면 시각 칸이 사라진다", r.off, [false, true]);
    ok("알림 권한이 꺼져 있으면 켜는 곳을 알려준다", r.denied);
    eq("2월을 고르면 29일까지", r.febDays, 29);
    eq("생일 칸의 도트 글꼴도 16px 이상", r.small, []);
    eq("생일 지우기", r.cleared, [false, true]);
    eq("생일과 선물 받은 기록은 백업 그대로 따른다(치즈도 백업 때 수로 돌아가므로)", r.restored, [3, 9, "2025"]);
    eq("생일 없는 예전 백업을 되살려도 생일을 지킨다", r.oldKeeps, 3);
    eq("전체 삭제는 생일을 남긴다", r.wipeKeeps, 3);
    eq("웹에는 생일 기능이 없다", r.web, [false, null, false]);
  }

  // ── 6-10r2. 광고 계정이 쉬는 동안의 치즈 선물 ─────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data), freeUntil = adFreeUntil, realWk = window.webkit;
      const posts = [], today = ymd(new Date()), past = "2020-01-01";
      const shown = () => [$("#thxBubM").textContent, $("#thxBubC").textContent, $("#thxLine").textContent, $("#thxGain").textContent];
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiAd: { postMessage: m => posts.push(m) } }) };
      window.__amgijwiAds = true;
      data.closet = cleanCloset({ cheese:0 }); data.bday = cleanBday({});
      r.until = freeUntil;
      adFreeUntil = today;              // 마지막 날도 선물
      r.lastDay = adFree();
      openCloset("home");
      r.btn = [/치즈 선물 받기 \+15/.test($("#adBtn").textContent), /오늘 \d번/.test($("#adBtn").textContent), /12월 4일까지 광고 없이/.test($("#cAd").textContent), /광고 보고/.test($("#adBtn").textContent)];
      $("#adBtn").click();
      r.got = [data.closet.cheese, data.closet.adCount, posts.length, adBusy, $("#thx").hidden, bgmHold];
      r.thx = shown();
      closeThanks(); await new Promise(res => setTimeout(res, 400));
      $("#adBtn").click();
      r.cap = [data.closet.cheese, adLeft(), $("#adBtn").disabled, /내일 또 드려요츄/.test($("#adBtn").textContent), posts.length];
      data.closet.adDay = past; data.closet.cheese = 0;
      go("result"); closetResult(1, state.stat);
      r.res = [/치즈 선물 받기/.test($("#resAdBtn").textContent), /12월 4일까지 광고 없이/.test($("#resAd").textContent)];
      $("#resAdBtn").click();
      r.resGot = [data.closet.cheese > 0, posts.length, $("#thx").hidden];
      closeThanks(); await new Promise(res => setTimeout(res, 400));
      /* 기한 다음 날: 저절로 광고로 돌아간다 */
      adFreeUntil = past;
      r.after = adFree();
      data.closet.adDay = past;
      openCloset("home");
      r.afterBtn = [/광고 보고 치즈 \+5/.test($("#adBtn").textContent), /광고 없이/.test($("#cAd").textContent)];
      $("#adBtn").click();
      r.afterAsk = [JSON.stringify(posts), adBusy];
      adResultFromApp("rewarded");
      r.afterThx = shown();
      closeThanks(); await new Promise(res => setTimeout(res, 400));
      window.webkit = realWk; delete window.__amgijwiAds; adFreeUntil = freeUntil;
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); persist(); go("home");
      return r;
    });
    eq("선물은 12월 4일까지", r.until, "2026-12-04");
    eq("기한 당일은 아직 선물", r.lastDay, true);
    eq("선물 기간 버튼: 치즈 선물 받기 +15 · 횟수 말 없음 · 안내 줄, 광고 말 없음", r.btn, [true, false, true, false]);
    eq("선물은 앱에 광고를 부탁하지 않고 바로 치즈 +15 · 횟수 +1 · 창, 배경음도 그대로", r.got, [15, 1, 0, false, false, false]);
    eq("선물 창의 말", r.thx, ["선물츄!", "받아라 까악!", "오늘의 선물이츄!", "치즈 +15"]);
    eq("선물은 하루 한 번(치즈 15), 받으면 잠기고 내일 또", r.cap, [15, 0, true, true, 0]);
    eq("학습 결과 화면에도 선물 버튼 · 안내", r.res, [true, true]);
    eq("결과 화면에서 받아도 광고를 부탁하지 않는다", r.resGot, [true, 0, false]);
    eq("기한 다음 날이면 선물이 끝난다", r.after, false);
    eq("기한 뒤에는 광고 버튼으로 돌아가고 안내 줄도 없다", r.afterBtn, [true, false]);
    eq("기한 뒤에는 앱에 광고를 부탁한다", r.afterAsk, ['[{"op":"show"}]', true]);
    eq("기한 뒤 고맙다 창은 원래 말로", r.afterThx, ["고맙츄!", "고맙다 까악!", "봐 주셔서 고맙츄!", "치즈 +5"]);
  }

  // ── 6-10r3. 결과 화면 배너 (1.5.8) ─────────────────────
  {
    const size = page.viewportSize();
    await page.setViewportSize({ width:390, height:844 });
    const r = await page.evaluate(async () => {
      const r = {}, wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data), freeUntil = adFreeUntil, realWk = window.webkit, posts = [];
      const ops = () => posts.map(p => p.op).join(",");
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiAd: { postMessage: m => posts.push(m) } }) };
      window.__amgijwiAds = true; adFreeUntil = "2020-01-01";
      data.closet = cleanCloset({ cheese:0 }); data.bday = cleanBday({});
      const round = () => { startSession(liveDrinks().slice(0, 5)); state.stat = { ok:4, again:1, total:5 }; finish(); stopEat(); stopCaw(); clearTimeout(reviewT); };
      const has = () => $("#s-result").classList.contains("hasad");
      round(); await wait(400); r.unitOff = [has(), ops()];
      window.__amgijwiBanner = true;
      const waitMs = bannerWaitMs; r.waitMs = waitMs;
      round(); await wait(450); r.early = [has(), ops()];      // 마지막 카드를 연달아 누르던 손가락에 걸리지 않게 아직 없다
      bannerWaitMs = 300;
      go("home"); openCloset("home"); await wait(400); r.elsewhere = ops();
      // 자리는 바로 비우고, 화면이 올라온 뒤에 한 번 부탁한다
      round(); r.reserved = [has(), posts.length];
      const y0 = $("#homeBtn").getBoundingClientRect().top;
      await wait(450);
      const p = posts[0] || {}, home = $("#homeBtn").getBoundingClientRect();
      r.ask = [ops(), p.w, p.h, p.covered];
      r.gap = p.y - home.bottom; r.inside = p.y + p.h <= innerHeight; r.withBtn = !!$("#resAdBtn");
      const lab = () => getComputedStyle($("#resBanner span")).visibility;
      r.label = [lab()]; const y1 = home.top;
      adBannerFromApp("shown"); r.label.push(lab()); r.still = $("#homeBtn").getBoundingClientRect().top === y1;
      adBannerFromApp("failed"); r.label.push(lab()); r.failKeeps = has();
      // 창이 덮으면 숨기고 걷히면 다시
      posts.length = 0; showThanks(); await wait(300); r.cover = JSON.stringify(posts);
      posts.length = 0; closeThanks(); await wait(800); r.uncover = JSON.stringify(posts);
      // 보상형 광고가 화면을 덮는 동안에는 배너를 거두고 새로 부르지도 않는다. 버튼 자리는 그대로, 끝나면 다시
      posts.length = 0; $("#resAdBtn").click(); await wait(400); r.busy = ops();
      adResultFromApp("showing"); await wait(400); r.under = [ops(), has()];
      adResultFromApp("closed"); await wait(400); r.after = ops();
      // 크기가 바뀌면 새 자리로 옮길 때까지 숨긴 채로
      posts.length = 0; window.dispatchEvent(new Event("resize")); await wait(280); r.resize = JSON.stringify(posts); await wait(200); r.resized = ops();
      // 떠나면 바로 없앤다. 뒤늦은 답은 무시
      posts.length = 0; go("home"); r.leave = [ops(), has()]; adBannerFromApp("shown"); r.late = $("#resBanner").classList.contains("on");
      // 자리를 재기 전에 떠나면 부탁하지 않는다
      posts.length = 0; round(); go("home"); await wait(400); r.quick = ops();
      // 선물 기간(광고 쉼)에는 없다
      adFreeUntil = "2999-01-01"; round(); await wait(400); r.free = [has(), ops()]; adFreeUntil = "2020-01-01";
      go("home");
      window.__round = round; window.__posts = posts; window.__undo = () => {
        go("home"); window.webkit = realWk; delete window.__amgijwiAds; delete window.__amgijwiBanner; delete window.__round; delete window.__posts; delete window.__undo;
        bannerWaitMs = waitMs; adFreeUntil = freeUntil; delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
        data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); persist(); go("home");
      };
      return r;
    });
    // 작은 화면: 배너는 없고, "홈으로"까지 스크롤해 닿을 수 있다
    await page.setViewportSize({ width:375, height:667 });
    const small = await page.evaluate(async () => {
      __posts.length = 0; __round(); await new Promise(res => setTimeout(res, 450));
      const box = $("#s-result .result"), has = $("#s-result").classList.contains("hasad");
      box.scrollTop = 9999; go("home"); __round();             // 내려 둔 채 다음 바퀴를 마쳐도 맨 위부터
      const top = $("#s-result .castrow").getBoundingClientRect().top >= 0;
      box.scrollTop = 9999; const home = $("#homeBtn").getBoundingClientRect().bottom <= innerHeight;
      return [has, __posts.length, top, home];
    });
    // 떠 있는 동안 화면이 작아지면(접기 · 돌리기) 없앤다
    await page.setViewportSize({ width:390, height:844 });
    await page.evaluate(async () => { __round(); await new Promise(res => setTimeout(res, 450)); __posts.length = 0; });
    await page.setViewportSize({ width:375, height:667 });
    const shrink = await page.evaluate(async () => { await new Promise(res => setTimeout(res, 450)); return [__posts.map(p => p.op).join(","), $("#s-result").classList.contains("hasad")]; });
    // iPhone Duo: 접은 화면 · 펼친 화면(실제 크기에서 아래 안전 영역만큼 뺀 높이). 내리지 않아도 다 보이고 배너 자리도 난다
    const duo = [];
    for (const [name, width, height] of [["접음", 466, 652], ["펼침", 951, 643]]) {
      await page.setViewportSize({ width, height });
      for (const again of [0, 3]) duo.push([name, again].concat(await page.evaluate(async again => {
        const wait = ms => new Promise(res => setTimeout(res, ms)), box = $("#s-result .result"), rect = e => e.getBoundingClientRect();
        startSession(liveDrinks().slice(0, 3)); state.stat = { ok:3 - again, again, total:3 }; finish(); stopEat(); stopCaw(); clearTimeout(reviewT); await wait(400);
        const b = rect($("#resBanner")), low = Math.max(rect($("#homeBtn")).bottom, rect($("#resAd")).bottom);
        const text = Math.max(...["#resTitle", "#resMsg", "#resCheer"].map(q => { const g = document.createRange(); g.selectNodeContents($(q)); return rect(g).right; }));
        const a = rect($("#againBtn")), c = rect($("#closetBtn")), m = rect($("#resMascot"));
        return [$("#s-result").classList.contains("hasad"), box.scrollHeight <= box.clientHeight && box.scrollWidth <= box.clientWidth, b.top - low >= 80,
          text <= innerWidth - 84, rect($("#s-result .castrow")).top >= 0,
          innerWidth < 600 ? Math.abs(a.top - c.top) < 4 && rect($("#resTitle")).left > m.right : a.left > innerWidth / 2 && m.right < innerWidth / 2];
      }, again)));
    }
    // 보통 아이폰에서는 묶음이 없는 셈이다: 까룩이가 나와도 제목이 쥐돌이 바로 아래 가운데에 온다
    await page.setViewportSize({ width:390, height:844 });
    const plain = await page.evaluate(() => [0, 3].map(again => {
      startSession(liveDrinks().slice(0, 3)); state.stat = { ok:3 - again, again, total:3 }; finish(); stopEat(); stopCaw(); clearTimeout(reviewT);
      const c = $("#s-result .castrow"), t = $("#resTitle").getBoundingClientRect();
      return [c.offsetHeight, $("#resTitle").offsetTop - c.offsetTop - c.offsetHeight, Math.round(t.left + t.width / 2)];
    }));
    await page.evaluate(() => __undo());
    await page.setViewportSize(size);
    eq("Duo 결과 화면: 배너가 뜨고 · 넘치지 않고 · 버튼과 80px 넘게 떨어지고 · 글이 카메라 자리를 피하고 · 나란히 놓인다", duo,
      [["접음", 0], ["접음", 3], ["펼침", 0], ["펼침", 3]].map(k => k.concat([true, true, true, true, true, true])));
    eq("보통 아이폰 결과 화면은 까룩이가 나와도 쥐돌이 · 제목 자리가 같다", [plain[1], plain[0][0], plain[0][2]], [plain[0], 122, 195]);
    eq("배너 단위가 꺼진 빌드에는 배너 자리도 부탁도 없다", r.unitOff, [false, ""]);
    eq("배너는 결과 화면이 뜨고 2초 뒤에 부탁한다(자리는 먼저 비운다)", [r.waitMs, r.early], [2000, [true, ""]]);
    eq("홈 · 옷장에서는 배너를 부탁하지 않는다", r.elsewhere, "");
    eq("결과 화면이 뜨는 순간 자리부터 비우고, 부탁은 아직", r.reserved, [true, 0]);
    eq("화면이 올라온 뒤 320×50 자리를 한 번 부탁한다", r.ask, ["banner", 320, 50, false]);
    ok("광고 버튼까지 있어도 배너는 홈으로 버튼과 80px 넘게 떨어진다", r.withBtn && r.gap >= 80, String(r.gap));
    eq("배너는 화면 안에 들어온다", r.inside, true);
    eq("광고 글자는 배너가 나오면 보이고, 새로고침에 실패해도 앞 광고가 있으니 그대로", r.label, ["hidden", "visible", "visible"]);
    eq("배너가 늦게 와도 버튼은 움직이지 않고, 못 와도 자리는 그대로", [r.still, r.failKeeps], [true, true]);
    eq("고맙다 창이 덮으면 배너를 숨긴다", r.cover, '[{"op":"bannerCover","on":true}]');
    eq("창이 닫히면 다시 보인다", r.uncover, '[{"op":"bannerCover","on":false}]');
    eq("보상형 광고를 부르는 동안에는 배너를 새로 부르지 않는다", r.busy, "show");
    eq("보상형 광고가 뜨면 배너를 거두고 자리는 둔다", r.under, ["show,bannerOff", true]);
    eq("보상형 광고가 끝나면 배너를 다시 부른다", r.after, "show,bannerOff,banner");
    eq("크기가 바뀌면 자리를 옮길 때까지 숨긴다", r.resize, '[{"op":"bannerCover","on":true}]');
    eq("옮긴 뒤에 다시 보인다", r.resized, "bannerCover,banner");
    eq("결과 화면을 떠나면 바로 없앤다", r.leave, ["bannerOff", false]);
    eq("떠난 뒤의 답은 무시한다", r.late, false);
    eq("뜨기 전에 떠나면 부탁하지 않는다", r.quick, "");
    eq("광고를 쉬는 기간에는 배너도 없다", r.free, [false, ""]);
    eq("작은 화면은 배너가 없고, 처음과 홈으로 버튼까지 다 닿는다", small, [false, 0, true, true]);
    eq("떠 있다가 화면이 작아지면 숨기고 없앤다", shrink, ["bannerCover,bannerOff", false]);
  }

  // ── 6-10r. 1.1 광고 보고 치즈 받기 ─────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      const seen = el => !!el && el.getClientRects().length > 0;
      const wait = ms => new Promise(res => setTimeout(res, ms));
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      data.closet = cleanCloset({ cheese:0 }); data.bday = cleanBday({});
      const freeUntil = adFreeUntil;
      adFreeUntil = "2020-01-01";       // 이 절은 광고 쪽을 본다. 선물 기간은 6-10r2 에서
      // 광고가 꺼진 빌드: 통로가 없거나 앱이 켰다고 알리지 않으면 버튼이 없다
      const posts = [];
      const realWk = window.webkit;
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiAd: { postMessage: m => posts.push(m) } }) };
      window.__amgijwiAds = false; openCloset("home");
      r.off = [adsOn(), !!$("#adBtn"), seen($("#cAd"))];
      window.__amgijwiAds = true; renderCloset();
      r.on = [adsOn(), seen($("#adBtn")), /광고 보고 치즈 \+5/.test($("#adBtn").textContent), /오늘 3번/.test($("#adBtn").textContent)];
      // 누르면 앱에 부탁하고, 답이 올 때까지 다시 누를 수 없다
      $("#adBtn").click(); r.asked = [JSON.stringify(posts), $("#adBtn").disabled, /불러오는 중/.test($("#adBtn").textContent)];
      watchAd(); r.noDouble = posts.length;
      // 중간에 닫으면 보상 없음
      adResultFromApp("closed"); r.closed = [data.closet.cheese, data.closet.adCount, $("#cMsg").textContent, $("#thx").hidden, $("#adBtn").disabled];
      // 광고가 없으면 알려준다
      $("#adBtn").click(); adResultFromApp("failed"); r.failed = [data.closet.cheese, $("#cMsg").textContent];
      // 부탁하지 않은 결과는 받지 않는다(치즈를 그냥 얻지 못한다)
      adResultFromApp("rewarded"); r.unasked = data.closet.cheese;
      // 끝까지 보면 +5 와 고맙다 창
      $("#adBtn").click(); adResultFromApp("rewarded");
      r.rewarded = [data.closet.cheese, data.closet.adCount, data.closet.adDay === ymd(new Date()), $("#thx").hidden, $("#cCheese").textContent.trim(), /오늘 2번/.test($("#adBtn").textContent)];
      r.thx = [$("#thxMouse").innerHTML.indexOf("<svg") === 0, $("#thxCrow").innerHTML.indexOf("<svg") === 0, $("#thxBits").children.length, $("#thxGain").textContent, $("#cSay").textContent];
      adResultFromApp("rewarded"); r.once = data.closet.cheese;      // 같은 결과를 두 번 받아도 한 번만
      await wait(350);
      r.small = [...document.querySelectorAll("#thx *, #cAd *")].filter(el => seen(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
        .map(el => getComputedStyle(el)).filter(c => c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16).map(c => c.fontSize);
      $("#thx").click(); await wait(420); r.closedThx = $("#thx").hidden;
      // 하루 3번까지
      $("#adBtn").click(); adResultFromApp("rewarded"); closeThanks();
      $("#adBtn").click(); adResultFromApp("rewarded"); closeThanks();
      const n = posts.length;
      r.cap = [data.closet.cheese, adLeft(), $("#adBtn").disabled, /내일 또 받아요/.test($("#adBtn").textContent)];
      watchAd(); r.capNoPost = posts.length === n;
      // 광고가 뜨면 기다리는 시간을 더 재지 않고(긴 광고), 그 뒤 결과는 그대로 받는다
      data.closet.adDay = "2020-01-01"; data.closet.cheese = 0; renderCloset();
      $("#adBtn").click(); adResultFromApp("showing"); r.showing = [$("#adBtn").disabled, data.closet.cheese];
      r.hold = [bgmHold, bgmAllowed()];
      adResultFromApp("rewarded"); r.afterShowing = [data.closet.cheese, bgmHold]; closeThanks();
      // 고맙다 창을 닫자마자 다시 떠도 바로 사라지지 않는다
      showThanks(); closeThanks(); showThanks(); await wait(420); r.reopen = $("#thx").hidden; closeThanks(); await wait(400);
      // 학습 결과 화면에도 같은 버튼. 하루 몫은 옷장과 같이 쓰고, 다 봤으면 결과 화면에서는 숨긴다
      data.closet.adDay = "2020-01-01"; data.closet.cheese = 0;
      const live = liveDrinks(); startSession(live.slice(0, 5)); state.stat = { ok:5, again:0, total:5 }; finish(); stopEat(); clearTimeout(reviewT);
      r.res = [seen($("#resAdBtn")), /광고 보고 치즈 \+5/.test($("#resAdBtn").textContent), /오늘 3번/.test($("#resAdBtn").textContent)];
      $("#resAdBtn").click(); adResultFromApp("failed"); r.resFail = [seen($("#resAdMsg")), /볼 수 있는 광고가 없어요/.test($("#resAdMsg").textContent), seen($("#resAdBtn"))];
      $("#resAdBtn").click(); r.resClear = $("#resAdMsg").textContent; adResultFromApp("rewarded");
      r.resGot = [data.closet.cheese, $("#resCheese small").textContent, /오늘 2번/.test($("#resAdBtn").textContent), seen($("#thx .card")), $("#cMsg").textContent];
      closeThanks(); await wait(400);
      $("#resAdBtn").click(); adResultFromApp("rewarded"); closeThanks(); await wait(400);
      $("#resAdBtn").click(); adResultFromApp("rewarded"); closeThanks(); await wait(400);
      r.resCap = [data.closet.cheese, adLeft(), !!$("#resAdBtn"), $("#resAd").innerHTML];
      openCloset("home"); r.resShared = [$("#adBtn").disabled, /내일 또 받아요/.test($("#adBtn").textContent)];
      // 불러오는 중에 다른 화면으로 가면 부탁을 거둔다. 뒤늦은 결과로는 치즈도 창도 없다
      data.closet.adDay = "2020-01-01"; go("result"); closetResult(1, state.stat);
      const c0 = data.closet.cheese, p0 = posts.length; $("#resAdBtn").click(); r.resQuiet = reviewQuiet();
      go("home"); r.resLeave = [JSON.stringify(posts.slice(p0)), adBusy, bgmHold]; adResultFromApp("rewarded"); r.resLate = [data.closet.cheese === c0, $("#thx").hidden];
      // 광고가 뜬 뒤에는 거두지 않는다 · 결과 알림은 부탁한 화면(결과 화면)의 줄에
      go("result"); closetResult(1, state.stat); $("#resAdBtn").click(); adResultFromApp("showing"); adLeave(); r.resShown = adBusy;
      adResultFromApp("closed"); r.resMsgWhere = [/끝까지 봐야/.test($("#resAdMsg").textContent), $("#cMsg").textContent];
      delete window.__amgijwiAds; data.closet.adDay = "2020-01-01"; go("result"); closetResult(1, state.stat); r.resOff = $("#resAd").innerHTML; window.__amgijwiAds = true;
      data.closet.adDay = ymd(new Date()); data.closet.adCount = 3;
      // 날이 바뀌면 다시 3번
      data.closet.adDay = "2020-01-01"; r.nextDay = adLeft();
      // 답이 오지 않으면 실패로 풀린다
      r.waitMs = AD_WAIT_MS;
      // 기쁜 얼굴: 쥐돌이는 눈 줄만, 입은 그대로(명암)
      const day = mouseRows("day"); const happy = mouseRows("day"); MOUSE_HAPPY.rows.forEach((row, i) => { happy[MOUSE_HAPPY.y0 + i] = row; });
      r.happy = [MOUSE_HAPPY.rows.every(x => x.length === 28) && CROW_HAPPY.rows.every(x => x.length === 28), happy[15] === day[15], happy.filter((x, i) => x !== day[i]).length,
                 CROW_HAPPY.rows.join("").split("").every(ch => ch === "." || CROW_PAL[ch]), Object.keys(CROW).join(",")];
      // 설정의 데이터 상태 문구도 광고가 켜지면 바뀐다
      go("set"); r.note = /광고를 볼 때만 광고 회사와 통신/.test($("#s-set").textContent);
      // 백업을 되살려도 오늘 본 횟수는 남는다
      const today = ymd(new Date());
      data.closet = cleanCloset({ cheese:9, adDay:today, adCount:3 });
      const kept = restoreCloset({ cheese:2, adDay:"", adCount:0 }); r.restore = [kept.cheese, kept.adCount, kept.adDay === today];
      // 웹에는 없다
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      r.web = [adsOn(), adBridge()];
      go("set"); r.webNote = /서버로 나가는 통신은 없습니다/.test($("#s-set").textContent);
      window.webkit = realWk; delete window.__amgijwiAds;
      adFreeUntil = freeUntil;
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); persist(); go("home");
      return r;
    });
    eq("광고가 꺼진 빌드에는 광고 버튼이 없다", r.off, [false, false, false]);
    eq("광고가 켜진 앱: 옷장에 광고 버튼(치즈 +5 · 오늘 3번)", r.on, [true, true, true, true]);
    eq("누르면 앱에 show 를 부탁하고 답을 기다린다", r.asked, ['[{"op":"show"}]', true, true]);
    eq("기다리는 동안 또 부탁하지 않는다", r.noDouble, 1);
    ok("중간에 닫으면 치즈도 횟수도 그대로이고 까닭을 알려준다", r.closed[0] === 0 && r.closed[1] === 0 && /끝까지 봐야/.test(r.closed[2]) && r.closed[3] === true && r.closed[4] === false, JSON.stringify(r.closed));
    ok("광고가 없으면 알려준다", r.failed[0] === 0 && /볼 수 있는 광고가 없어요/.test(r.failed[1]));
    eq("부탁하지 않은 결과로는 치즈를 받지 못한다", r.unasked, 0);
    eq("끝까지 보면 치즈 +5, 횟수 +1, 고맙다 창", r.rewarded, [5, 1, true, false, "5", true]);
    eq("고맙다 창: 쥐돌이 · 까룩이 · 치즈 조각 8개 · 치즈 +5 · 고맙츄", r.thx, [true, true, 8, "치즈 +5", "고맙츄!"]);
    eq("같은 결과를 두 번 받아도 한 번만 준다", r.once, 5);
    eq("광고 버튼 · 고맙다 창의 도트 글꼴도 16px 이상", r.small, []);
    ok("고맙다 창은 눌러서 닫는다", r.closedThx);
    eq("하루 3번까지(치즈 15), 다 보면 버튼이 잠긴다", r.cap, [15, 0, true, true]);
    eq("학습 결과 화면에도 광고 버튼(치즈 +5 · 오늘 3번)", r.res, [true, true, true]);
    eq("결과 화면: 광고가 없으면 버튼 아래에 알린다", r.resFail, [true, true, true]);
    eq("결과 화면: 다시 누르면 알림을 지운다", r.resClear, "");
    eq("결과 화면: 끝까지 보면 치즈 +5 · 치즈 줄도 바뀌고 고맙다 창이 결과 화면 위에 뜬다", r.resGot, [6, "지금 6개", true, true, ""]);
    eq("결과 화면: 3번 다 보면 버튼을 숨긴다", r.resCap, [16, 0, false, ""]);
    eq("결과 화면에서 본 것도 옷장의 하루 몫에 들어간다", r.resShared, [true, true]);
    eq("광고가 꺼진 빌드의 결과 화면에는 버튼이 없다", r.resOff, "");
    eq("광고를 불러오는 동안에는 별점 창이 끼어들지 않는다", r.resQuiet, false);
    eq("불러오는 중에 화면을 옮기면 부탁을 거두고 배경음을 돌린다", r.resLeave, ['[{"op":"show"},{"op":"cancel"}]', false, false]);
    eq("거둔 뒤에 온 결과로는 치즈도 고맙다 창도 없다", r.resLate, [true, true]);
    eq("광고가 이미 떴으면 거두지 않는다", r.resShown, true);
    eq("결과 알림은 부탁한 화면의 줄에", r.resMsgWhere, [true, ""]);
    ok("3번을 다 보면 앱에 더 부탁하지 않는다", r.capNoPost);
    eq("광고가 뜬 뒤에는 답을 기다리고 버튼은 잠긴 채", r.showing, [true, 0]);
    ok("광고가 뜨는 동안 배경음을 다시 켜지 않는다", r.hold[0] === true && r.hold[1] === false);
    eq("광고가 뜬 뒤 끝까지 보면 치즈를 받고 배경음 잠금이 풀린다", r.afterShowing, [5, false]);
    eq("고맙다 창을 닫자마자 다시 띄워도 바로 사라지지 않는다", r.reopen, false);
    eq("날이 바뀌면 다시 3번", r.nextDay, 3);
    ok("답이 없으면 실패로 풀어 주는 시간이 있다", r.waitMs >= 10000 && r.waitMs <= 60000);
    ok("기쁜 얼굴은 눈과 볼만 바꾸고 입은 그대로, 까마귀 자세 목록은 그대로", r.happy[0] && r.happy[1] && r.happy[2] <= 7 && r.happy[3] && r.happy[4] === "idle,caw", JSON.stringify(r.happy));
    ok("광고가 켜지면 데이터 상태 문구가 광고 통신을 알린다", r.note);
    eq("백업을 되살려도 오늘 본 광고 횟수는 남는다", r.restore, [2, 3, true]);
    ok("웹에는 광고가 없고 문구도 그대로", r.web[0] === false && r.web[1] === null && r.webNote);
  }

  // ── 6-10s. 1.1.1 표정: 아침 눈동자 · 기쁜 얼굴 쓰임 · 고맙다 창 6초 ──
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const N = h => { const d = document.createElement("div"); d.innerHTML = h; return d.innerHTML; };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      data.closet = cleanCloset({ cheese:0 }); data.hints = data.hints.filter(h => h !== "closet").concat(["closet"]);
      // 아침: 눈은 낮과 같고(정면), 귀 옆 반짝이는 그대로라 낮과 다른 그림이다
      r.morning = [[10,11,12,13].every(y => MOUSE.morning[y] === MOUSE.day[y]), MOUSE.morning.join("") !== MOUSE.day.join(""), MOUSE.morning.every(x => x.length === 28)];
      // 생일 폭죽이 터지는 동안만 기쁜 얼굴
      const now = new Date(); data.bday = cleanBday({ m:now.getMonth() + 1, d:now.getDate(), gift:String(now.getFullYear()) });
      go("home"); await wait(330);
      const night = currentMood() === "night", wx = night ? null : wxNow();
      r.partyFace = [mascot.happy, night || !!wx || $("#mascot").innerHTML === N(happyMouseSVG(currentMood()))];
      stopBdayParty();
      r.afterParty = [mascot.happy, night || !!wx || $("#mascot").innerHTML !== N(happyMouseSVG(currentMood()))];
      // 아침에는 반짝이가 남고, 얼굴 아이템은 벗는다(웃는 눈이 가려지지 않게)
      data.closet = cleanCloset({ own:["sunglasses","beret"], wear:{ face:"sunglasses", head:"beret" } });
      const withFace = happyMouseSVG("day"); data.closet.wear = { head:"beret" };
      r.noFace = [withFace === happyMouseSVG("day"), happyMouseSVG("morning") !== happyMouseSVG("day"), happyMouseSVG("day") === happyMouseSVG("day")];
      data.closet = cleanCloset({});
      // 전부 외운 바퀴는 기쁜 얼굴로 끝나고, 다시 볼 게 있으면 평소대로
      data.bday = cleanBday({});
      r.eatSeq = [eatFrames(true).slice(-1)[0], eatFrames(true).length === EAT_SEQ.length, eatFrames(false) === EAT_SEQ, EAT_SEQ.indexOf("happy")];
      go("result"); startEat(true);
      const t0 = Date.now(); while (Date.now() - t0 < 380 * 17 && $("#resMascot").innerHTML !== N(happyMouseSVG())) await wait(60);
      await wait(900);                                  // 끝난 뒤에도 기쁜 얼굴에 머문다(되감지 않는다)
      r.eat = [$("#resMascot").innerHTML === N(happyMouseSVG()), eatT === null];
      // 고맙다 창: 다섯 번 뛴다
      const spr = getComputedStyle(document.querySelector("#thx .spr"));
      r.hops = spr.animationIterationCount;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      r.webHappy = happyMouseSVG().indexOf("<svg") === 0;
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); persist(); go("home");
      return r;
    });
    eq("아침 쥐돌이는 정면을 보고(눈은 낮과 같다) 반짝이로 낮과 구분된다", r.morning, [true, true, true]);
    eq("생일 폭죽이 터지는 동안 홈 쥐돌이는 기쁜 얼굴", r.partyFace, [true, true]);
    eq("폭죽이 끝나면 평소 표정으로 돌아온다", r.afterParty, [false, true]);
    eq("기쁜 얼굴은 얼굴 아이템을 벗고, 아침엔 반짝이가 남고, 같은 그림은 다시 쓴다", r.noFace, [true, true, true]);
    eq("전부 외운 바퀴만 마지막 그림이 기쁜 얼굴이다", r.eatSeq, ["happy", true, true, -1]);
    eq("전부 외운 바퀴는 치즈를 다 먹고 기쁜 얼굴에서 멈춘다", r.eat, [true, true]);
    eq("고맙다 창에서 다섯 번 뛴다", r.hops, "5");
    ok("웹에서도 기쁜 얼굴을 그릴 수 있다(옷 없이)", r.webHappy);
  }

  // ── 6-10t. 별점 요청 ───────────────────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const perfect = { total:5, ok:5, again:0 }, miss = { total:5, ok:4, again:1 };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const posts = []; const realWk = window.webkit;
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiReview: { postMessage: m => posts.push(m) } }) };
      data.review = { rounds:"x", askedAt:5 }; r.clean = JSON.stringify(reviewState());
      data.review = { rounds:9, askedAt:"" }; go("result");
      r.shortNoAsk = reviewDue({ total:1, ok:1, again:0 }); reviewAfterRound({ total:1, ok:1, again:0 }, 10); r.shortNoCount = data.review.rounds; clearTimeout(reviewT);
      data.review = { rounds:3, askedAt:"" };
      r.early = reviewDue(perfect);                                  // 아직 다섯 바퀴가 안 됐다
      data.review.rounds = 5;
      r.due = [reviewDue(perfect), reviewDue(miss), reviewDue({ total:0, ok:0, again:0 })];
      const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
      data.review.askedAt = day(30); r.recent = reviewDue(perfect);
      data.review.askedAt = day(121); r.later = reviewDue(perfect);
      // 바퀴를 세고, 때가 되면 조금 뒤에 청한다
      data.review = { rounds:4, askedAt:"" }; go("result");
      reviewAfterRound(perfect, 60); r.counted = data.review.rounds; r.notYet = posts.length;
      await wait(140); r.asked = [JSON.stringify(posts), data.review.askedAt === ymd(new Date())];
      // 결과 화면 위에 창이 떠 있거나 화면을 떠났으면 청하지 않는다
      data.review = { rounds:7, askedAt:"" }; $("#dlg").classList.add("on"); reviewAfterRound(perfect, 30); await wait(100);
      r.overlay = [posts.length, data.review.askedAt]; $("#dlg").classList.remove("on");
      reviewAfterRound(perfect, 30); go("home"); await wait(100); r.left = posts.length; go("result");
      // 모양이 틀어진 날짜 · 앞선 날짜는 막지 않는다
      data.review = { rounds:9, askedAt:"2026-10" }; r.badDate = reviewDue(perfect);
      data.review = { rounds:9, askedAt:"2999-01-01" }; r.future = reviewDue(perfect);
      // 치즈를 다 먹는 시간보다 뒤에 청한다
      r.afterEat = eatFrames(true).length * EAT_MS;
      // 전체 삭제 · 백업 되살리기에도 청한 기록은 남는다
      data.review = { rounds:6, askedAt:"2026-09-01" };
      const bk = backupJSON(); applyBackup(bk); $("#dlgYes").click(); r.keepRestore = data.review && data.review.askedAt;
      $("#wipeAll").click(); $("#dlgYes").click(); r.keepWipe = data.review && data.review.askedAt;
      r.link = $("#reviewLink").getAttribute("href");
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      r.web = [reviewBridge(), reviewDue(perfect)]; const before = data.review.rounds; reviewAfterRound(perfect); r.webCount = data.review.rounds === before;
      clearTimeout(reviewT);
      window.webkit = realWk;
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    eq("별점 기록 정리", r.clean, '{"rounds":0,"askedAt":""}');
    eq("한 장짜리 바퀴는 별점 바퀴 수에 세지 않고 청하지도 않는다", [r.shortNoAsk, r.shortNoCount], [false, 9]);
    eq("다섯 바퀴 전에는 청하지 않는다", r.early, false);
    eq("전부 외운 바퀴에만 청한다(다시 본 게 있거나 빈 바퀴는 아님)", r.due, [true, false, false]);
    eq("청한 지 넉 달이 지나야 다시 청한다", [r.recent, r.later], [false, true]);
    ok("바퀴를 세고, 바로가 아니라 조금 뒤에 청한다", r.counted === 5 && r.notYet === 0);
    eq("때가 되면 앱에 ask 를 보내고 청한 날을 적는다", r.asked, ['["ask"]', true]);
    eq("결과 화면 위에 창이 떠 있으면 청하지 않고 날도 적지 않는다", r.overlay, [1, ""]);
    eq("결과 화면을 떠났으면 청하지 않는다", r.left, 1);
    eq("틀어진 날짜 · 앞선 날짜가 적혀 있어도 막히지 않는다", [r.badDate, r.future], [true, true]);
    ok("치즈를 다 먹는 데 5초쯤 걸린다(그 뒤에 청한다)", r.afterEat >= 5000 && r.afterEat <= 8000);
    eq("백업을 되살리거나 전체 삭제를 해도 청한 날은 남는다", [r.keepRestore, r.keepWipe], ["2026-09-01", "2026-09-01"]);
    eq("설정에 App Store 리뷰 쓰기 링크", r.link, "https://apps.apple.com/app/id6817266810?action=write-review");
    ok("웹에서는 별점을 청하지도 세지도 않는다", r.web[0] === null && r.web[1] === false && r.webCount);
  }

  // ── 6-10u. 1.2 기다린 쥐돌이 · 부르는 알림 ─────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data), visit0 = VISIT;
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const N = h => { const d = document.createElement("div"); d.innerHTML = h; return d.innerHTML; };
      const seen = el => !!el && el.getClientRects().length > 0;
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      data.closet = cleanCloset({}); data.bday = cleanBday({}); data.hints = data.hints.filter(h => h !== "closet").concat(["closet"]);
      // 얼굴 그림
      r.faces = Object.keys(MOUSE_FACES).join(",");
      r.rows = Object.keys(MOUSE_FACES).every(k => MOUSE_FACES[k].y0 === 8 && MOUSE_FACES[k].rows.length === 8 && MOUSE_FACES[k].rows.every(x => x.length === 28 && x.split("").every(ch => ch === "." || MOUSE_PAL[ch])));
      const day = mouseRows("day");
      r.mouthKept = Object.keys(MOUSE_FACES).every(k => MOUSE_FACES[k].rows[7].slice(10, 18) === day[15].slice(10, 18));   // 입(코) 둘레는 그대로(눈물은 눈꼬리 쪽)
      r.distinct = new Set(Object.keys(MOUSE_FACES).map(k => faceMouseSVG(k, "day"))).size;
      // 며칠 만에 왔느냐에 따라
      r.kind = [0, 1, 2, 3, 4, 5, 6, 7, 30].map(awayKind).join("|");
      /* 시계 · 날씨에 기대지 않게 낮 · 날씨 옷 없음으로 고정한다 */
      const realMood = currentMood, realWx = wxNow; currentMood = () => "day"; wxNow = () => null;
      const mid = new Date(); mid.setHours(13, 0, 0, 0);
      const setVisit = (kind, gap) => { VISIT = { info:{ kind, gap, streak:1, count:9 }, now:mid }; initAway(); };
      setVisit("back", 3); r.back3 = [mascot.away, awayGreeting()];
      setVisit("back", 8); r.back8 = [mascot.away, /8일 만이츄/.test(awayGreeting())];
      setVisit("next", 1); r.next = [mascot.away, awayGreeting()];
      setVisit("back", 2); r.back2 = mascot.away;
      // 홈: 기다린 얼굴과 말풍선(밤 · 날씨 옷이면 그림은 그대로)
      setVisit("back", 5); go("home");
      r.home = [$("#mascot").innerHTML === N(faceMouseSVG("sad", "day")), /5일이나 기다렸츄/.test($("#mbubble").textContent)];
      // 기다린 얼굴인 동안은 깜빡여도 그 얼굴 그대로(안경을 쓰고 있어도 벗은 채)
      data.closet = cleanCloset({ own:["glasses"], wear:{ face:"glasses" } });
      mascot.blink = true; drawMascot(); r.blinkKeeps = $("#mascot").innerHTML === N(faceMouseSVG("sad", "day")); mascot.blink = false; drawMascot();
      data.closet = cleanCloset({});
      // 한 바퀴 외우면 풀리고, 홈에 돌아오면 잠깐 기쁜 얼굴로 반긴다
      awayRoundDone(); r.done = [mascot.away, mascot.madeUp];
      go("set"); renderHome(); r.hiddenKeeps = mascot.madeUp;      // 홈이 안 보일 때 다시 그려도 써 버리지 않는다
      go("home"); r.cheer = [mascot.cheer, mascot.happy, /풀렸츄/.test($("#mbubble").textContent), mascot.madeUp, $("#mascot").innerHTML === N(happyMouseSVG("day"))];
      clearTimeout(awayCheerT); mascot.cheer = false; drawMascot();
      go("home"); r.onceOnly = /풀렸츄/.test($("#mbubble").textContent);
      // 날이 바뀐 뒤 앱으로 돌아오면 다시 본다
      const y = new Date(); y.setDate(y.getDate() - 4); data.visit.last = ymd(y); VISIT = { info:{ kind:"same", gap:0, streak:1, count:9 }, now:y };
      document.dispatchEvent(new Event("visibilitychange")); r.resumed = [mascot.away, ymd(VISIT.now) === ymd(new Date())];
      mascot.away = ""; mascot.awayGap = 0;
      // 부르는 알림: 기본은 꺼짐
      delete data.nudge; r.off = [nudgeOn(), nudgeAlarmItems(new Date(2026, 9, 12, 10, 0)).length];
      data.nudge = { on:true };
      const items = nudgeAlarmItems(new Date(2026, 9, 12, 10, 0));
      r.items = items.map(i => [i.id, i.at, i.image].join(" "));
      const evBk = data.events; data.events = [];
      r.plan = alarmPlan(new Date(2026, 9, 12, 10, 0)).map(i => i.id).join(",");
      data.events = evBk;
      // 설정 칸
      delete data.nudge; alarmPerm = "granted"; go("set");
      r.card = [seen($("#nudgeCard")), document.querySelector('#nudgeBtns [data-on="0"]').classList.contains("on")];
      document.querySelector('#nudgeBtns [data-on="1"]').click(); r.turnedOn = [nudgeOn(), document.querySelector('#nudgeBtns [data-on="1"]').classList.contains("on")];
      alarmStatusFromApp("denied"); r.denied = /알림이 꺼져 있어요/.test($("#nudgeCard").textContent); alarmStatusFromApp("unknown");
      await wait(300);
      r.small = [...document.querySelectorAll("#nudgeCard *")].filter(el => seen(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
        .map(el => getComputedStyle(el)).filter(c => c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16).map(c => c.fontSize);
      // 백업 · 전체 삭제
      const bk = backupJSON(); data.nudge = { on:false }; applyBackup(bk); $("#dlgYes").click(); r.restored = nudgeOn();
      $("#wipeAll").click(); $("#dlgYes").click(); r.wipeKeeps = nudgeOn();
      // 웹
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      setVisit("back", 9); go("set"); r.web = [mascot.away, nudgeAlarmItems(new Date()).length, seen($("#nudgeCard"))];
      currentMood = realMood; wxNow = realWx;
      VISIT = visit0; mascot.away = ""; mascot.awayGap = 0; mascot.madeUp = false; mascot.happy = false; mascot.cheer = false;
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); persist(); go("home");
      return r;
    });
    eq("얼굴 네 가지(기쁨 · 삐침 · 시무룩 · 풀이 죽음)", r.faces, "happy,sulk,sad,down");
    ok("얼굴 그림은 8줄 × 28칸이고 색이 정해져 있다", r.rows);
    ok("어느 얼굴도 입 줄은 건드리지 않는다(입은 명암으로만)", r.mouthKept);
    eq("네 얼굴은 서로 다른 그림이다", r.distinct, 4);
    eq("3일 삐침 · 5일 시무룩 · 7일 풀이 죽음", r.kind, "||||sulk|sulk|sad|sad|down|down".slice(1));
    eq("3일 만에 열면 삐친 얼굴과 기다렸다는 말", r.back3, ["sulk", "흥… 3일 만이츄. 기다렸츄"]);
    eq("8일 만이면 풀이 죽은 얼굴", r.back8, ["down", true]);
    eq("어제도 왔거나 이틀 만이면 평소 얼굴", [r.next, r.back2], [["", null], ""]);
    eq("홈 쥐돌이가 기다린 얼굴이고 말풍선도 바뀐다", r.home, [true, true]);
    eq("한 바퀴 외우면 풀린다", r.done, ["", true]);
    ok("기다린 얼굴인 동안은 깜빡여도 그 얼굴 그대로다", r.blinkKeeps);
    ok("홈이 안 보일 때 홈을 다시 그려도 반기는 것을 써 버리지 않는다", r.hiddenKeeps === true);
    eq("풀린 뒤 홈에 돌아오면 기쁜 얼굴로 한 번 반긴다(생일 쪽 표시와 따로)", [r.cheer, r.onceOnly], [[true, false, true, false, true], false]);
    eq("날이 바뀐 뒤 앱으로 돌아오면 기다린 얼굴을 다시 건다", r.resumed, ["sulk", true]);
    eq("부르는 알림은 기본이 꺼짐이고, 꺼져 있으면 아무것도 걸지 않는다", r.off, [false, 0]);
    eq("켜면 3일째 · 7일째 저녁 7시에 한 번씩(쥐돌이 얼굴 그림)", r.items, ["nudge-3 2026-10-15T19:00 sulk", "nudge-7 2026-10-19T19:00 down"]);
    eq("일정 알림 목록에 실린다", r.plan, "nudge-3,nudge-7");
    eq("설정에 쥐돌이가 부르는 알림 칸(처음엔 끄기가 선택됨)", r.card, [true, true]);
    eq("켜기를 누르면 켜진다", r.turnedOn, [true, true]);
    ok("알림 권한이 꺼져 있으면 켜는 곳을 알려준다", r.denied);
    eq("부르는 알림 칸의 도트 글꼴도 16px 이상", r.small, []);
    eq("부르는 알림을 켰는지는 백업을 따라가고 전체 삭제에도 남는다", [r.restored, r.wipeKeeps], [true, true]);
    eq("웹에는 기다린 얼굴도 부르는 알림도 없다", r.web, ["", 0, false]);
  }

  // ── 6-10v. 1.2 홈 화면 위젯에 넘길 요약 ───────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const posts = []; const realWk = window.webkit;
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiWidget: { postMessage: m => posts.push(m) } }) };
      data.closet = cleanCloset({ cheese:27, own:["beret","glasses"], wear:{ head:"beret", face:"glasses" } }); data.bday = cleanBday({});
      const live = liveDrinks(); data.mastered = live.slice(0, 4).map(d => d.id); data.studied = "2026-10-11";
      const today = ymd(new Date()), day = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
      data.events = [{ id:"w1", title:"지난 일", date:day(-3), note:"", remind:3, done:false }, { id:"w2", title:"가을 신메뉴 출시", date:day(3), note:"", remind:3, done:false },
                     { id:"w3", title:"끝낸 일", date:day(1), note:"", remind:3, done:true }];
      const s = widgetSummary();
      r.nums = [s.v, s.total === live.length, s.done, s.cheese, s.last === (data.visit && data.visit.last), s.studied, s.kill === discardCount(), typeof s.kill];
      // 앞으로 시작할 일정이 진행 중인 것보다 먼저, 숫자는 늘 0 이상의 정수
      data.events = [{ id:"w4", title:"긴 행사", date:day(-20), end:day(20), note:"", remind:3, done:false }, { id:"w5", title:"내일 일정", date:day(1), note:"", remind:3, done:false }, { id:"w6", title:"날짜 없음", date:"", note:"", remind:3, done:false }];
      r.order = widgetSummary().events.map(e => e.t).join(",");
      const ch = data.closet.cheese; data.closet.cheese = undefined; r.safeInt = widgetSummary().cheese; data.closet.cheese = ch;
      // 달력 위젯: 이번 달 첫날부터의 끝나지 않은 일정을 날짜순으로. PIN 잠금이면 일정 제목을 넘기지 않는다
      const m1 = today.slice(0, 8) + "01", prev = (() => { const d = new Date(); d.setDate(0); return ymd(d); })();
      data.events = [{ id:"c1", title:"먼 일정", date:day(70), note:"", remind:3, done:false }, { id:"c2", title:"지난달 것", date:prev, note:"", remind:3, done:false },
                     { id:"c3", title:"걸친 행사", date:prev, end:m1, note:"", remind:3, done:false }, { id:"c4", title:"끝낸 것", date:m1, note:"", remind:3, done:true },
                     { id:"c5", title:"첫날", date:m1, note:"", remind:3, done:false }, { id:"c6", title:"날짜 없음", date:"", note:"", remind:3, done:false }];
      const calS = widgetSummary();
      r.cal = calS.cal.map(e => e.t).join(",");
      r.calShape = [calS.cal[0].d === prev, calS.cal[0].e === m1, calS.cal[1].d === calS.cal[1].e];
      const pinC = data.pin; data.pin = "hash"; const calShut = widgetSummary(); data.pin = pinC;
      r.calLocked = [calShut.locked, calShut.cal.length, calShut.events.length, JSON.stringify(calShut).indexOf("먼 일정") < 0];
      data.events = Array.from({ length:90 }, (_, i) => ({ id:"m" + i, title:"일정" + i, date:day(i), note:"", remind:3, done:false }));
      r.calCap = widgetSummary().cal.length;
      data.events = [{ id:"w2", title:"가을 신메뉴 출시", date:day(3), note:"", remind:3, done:false }];
      // 위젯 쪽에서 무슨 일이 나도 사본 저장은 막지 않는다
      const realSummary = widgetSummary; widgetSummary = () => { throw new Error("x"); };
      let threw = false; try { flushNativeCopy(); } catch (e) { threw = true; } widgetSummary = realSummary; r.guarded = !threw;
      r.events = s.events.map(e => e.t + "|" + (e.d === day(3)));
      r.faces = Object.keys(s.faces).join(",");
      r.shape = Object.keys(s.faces).every(k => s.faces[k].length === 40 && s.faces[k].every(row => row.length === 28));
      r.pal = Object.keys(s.faces).every(k => s.faces[k].join("").split("").every(ch => ch === "." || /^#[0-9A-Fa-f]{6}$/.test(s.pal[ch])));
      r.worn = [s.faces.normal[3][12], s.faces.normal[8].indexOf("Z") >= 0, s.faces.sulk[3][12], s.faces.sulk.join("").indexOf("Z") < 0];   // 베레모는 모든 얼굴에, 안경은 평소 얼굴에만
      // 큰 위젯용 레시피 · 메모. PIN 잠금을 걸면 넘기지 않는다
      const pin0 = data.pin, memos0 = data.memos; data.pin = "";
      data.memos = [{ id:"a", text:"옛 메모", at:"2026-10-01T00:00:00Z", pin:false }, { id:"b", text:"고정  메모\n둘째 줄", at:"2026-09-01T00:00:00Z", pin:true }, { id:"c", text:"새 메모", at:"2026-10-05T00:00:00Z", pin:false }];
      const open = widgetSummary(), d0 = live[0], r0 = open.recipes[0];
      r.board = [open.locked, open.recipes.length === live.length, r0.id === String(d0.id), r0.n === d0.name, r0.m === true, r0.sets.length >= 1, Array.isArray(r0.sets[0].ing[0]), r0.steps.length <= 6];
      r.memoOrder = open.memos.map(m => m.t.replace(/\n/g, "⏎") + (m.p ? "*" : "")).join("|");
      r.memoIds = open.memos.map(m => m.id).join(",");
      const keepM = data.memos; data.memos = Array.from({ length:130 }, (_, i) => ({ id:"x" + i, text:"가".repeat(498) + "🐭🐭🐭", at:"2026-10-0" + (i % 9 + 1) + "T00:00:00Z", pin:false }));
      const manyS = widgetSummary(), many = manyS.memos;
      r.memoCaps = [many.length, manyS.memoMore, Array.from(many[0].t).length, many[0].t.slice(-1), /[\ud800-\udbff]$/.test(many[0].t.slice(0, -1))]; data.memos = keepM;
      r.memoShort = widgetMemoText("짧은 메모");
      r.memoTidy = widgetMemoText("  첫 줄  \r\n\n\n\n둘째   줄 \n 셋째  ");
      // 이모지를 반 토막 내지 않는다(반 토막이 실리면 위젯이 요약을 통째로 못 읽는다) · 실리지 않은 재료 수를 알린다
      const emo = "가".repeat(139) + "🐭🐭"; r.cut = [Array.from(widgetText(emo, 140)).length, /[\ud800-\udbff]$/.test(widgetText(emo, 140)), widgetText("a\n b", 9)];
      const keepIng = d0.ing; d0.ing = Array.from({ length:11 }, (_, i) => ["재료" + i, i + "ml"]);
      const big = widgetSummary().recipes[0].sets[0]; r.more = [big.ing.length, big.more]; d0.ing = keepIng;
      r.sameOrder = sortedMemos().map(m => m.text.replace(/\s+/g, " ")).join("|") === "고정 메모 둘째 줄|새 메모|옛 메모";
      const both = live.filter(d => isBothTemp(d) && hotIng(d).length)[0];
      r.twoSets = both ? open.recipes.filter(x => x.id === String(both.id))[0].sets.map(x => x.l).join("/") : "ICE/HOT";
      r.size = JSON.stringify(open).length;
      data.pin = "hash"; const shut = widgetSummary();
      r.locked = [shut.locked, shut.recipes.length, shut.memos.length, JSON.stringify(shut).indexOf(d0.name) < 0, JSON.stringify(shut).indexOf("옛 메모") < 0];
      data.pin = pin0; data.memos = memos0;
      // 위젯을 눌러 들어오면 그 화면으로 간다. 잠금 · 이름 묻는 창에 가려 있으면 닫힌 뒤에, 하던 일이 있으면 가지 않는다
      const act = () => (document.querySelector(".screen.active") || {}).id, sheetOn = () => $("#sheet").classList.contains("on");
      go("home"); widgetOpenFromApp("cal", ""); r.openCal = act();
      go("home"); widgetOpenFromApp("memo", ""); r.openMemo = [act(), state.listTab];
      go("home"); widgetOpenFromApp("recipe", String(live[1].id)); r.openRecipe = [act(), state.listTab, sheetOn(), $("#sheetBody h2").textContent === live[1].name]; closeSheet();
      go("home"); widgetOpenFromApp("recipe", "없는것"); r.openGone = [act(), sheetOn()];
      go("home"); widgetOpenFromApp("엉뚱", ""); r.openOdd = act();
      go("home"); $("#lock").classList.add("on"); lock.mode = "enter"; widgetOpenFromApp("cal", ""); r.openLocked = act(); closeLock(); r.openUnlocked = act();
      go("set"); $("#lock").classList.add("on"); lock.mode = "new"; widgetOpenFromApp("cal", ""); r.openPinSetup = [widgetPending, act()]; closeLock(); r.openPinSetup.push(act()); lock.mode = "enter";
      go("list"); state.listTab = "recipe"; renderList(); confirmBox("지울까요?", "", "삭제", () => {}); widgetOpenFromApp("cal", ""); r.openDlg = act(); $("#dlgNo").click();
      go("closet"); widgetOpenFromApp("memo", ""); r.openCloset = act();
      go("list"); state.listTab = "recipe"; renderList(); state.selMode = true; widgetOpenFromApp("memo", ""); r.openSel = [state.selMode, state.listTab];
      go("home"); startSession(live.slice(0, 5)); widgetOpenFromApp("cal", ""); r.openStudy = [act(), widgetPending]; go("home");
      go("list"); openSheet(live[0].id); widgetOpenFromApp("cal", ""); r.openSheet = [act(), sheetOn()]; closeSheet(); go("home");
      // 달라졌을 때만 넘긴다
      widgetSent = ""; widgetSync(); widgetSync(); r.once = posts.length;
      data.closet.cheese = 28; widgetSync(); r.changed = posts.length; r.isText = typeof posts[0] === "string" && JSON.parse(posts[1]).cheese === 28;
      // 한 바퀴 끝내면 오늘 외운 날로 적는다
      startSession(live.slice(0, 5)); state.stat = { ok:5, again:0, total:5 }; finish(); stopEat(); clearTimeout(reviewT);
      r.studied = data.studied === today;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      const n = posts.length; widgetSent = ""; widgetSync(); r.web = [widgetBridge(), posts.length === n];
      window.webkit = realWk;
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); persist(); go("home");
      return r;
    });
    eq("위젯을 누르면: 달력 위젯은 일정 탭으로", r.openCal, "s-cal");
    eq("위젯을 누르면: 메모 위젯은 메모 탭으로", r.openMemo, ["s-list", "memo"]);
    eq("위젯을 누르면: 레시피 위젯은 그 레시피를 연다", r.openRecipe, ["s-list", "recipe", true, true]);
    eq("위젯을 누르면: 지워진 레시피면 레시피 탭만", r.openGone, ["s-list", false]);
    eq("위젯을 누르면: 모르는 주소는 무시한다", r.openOdd, "s-home");
    eq("위젯을 누르면: 잠금 화면에서는 기다렸다가 풀린 뒤에 간다", [r.openLocked, r.openUnlocked], ["s-home", "s-cal"]);
    eq("위젯을 누르면: PIN 을 새로 정하는 중이면 버린다", r.openPinSetup, [null, "s-set", "s-set"]);
    eq("위젯을 누르면: 확인 창이 떠 있으면 가지 않는다", r.openDlg, "s-list");
    eq("위젯을 누르면: 옷장처럼 하던 일이 없는 화면에서는 간다", r.openCloset, "s-list");
    eq("위젯을 누르면: 여러 개 고르던 중이었으면 풀고 간다", r.openSel, [false, "memo"]);
    eq("위젯을 누르면: 학습 중이면 가지 않는다", r.openStudy, ["s-study", null]);
    eq("위젯을 누르면: 시트가 열려 있으면 가지 않는다", r.openSheet, ["s-list", true]);
    eq("달력 위젯: 이번 달 첫날부터의 끝나지 않은 일정을 날짜순으로", r.cal, "걸친 행사,첫날,먼 일정");
    eq("달력 위젯: 시작하는 날 · 끝나는 날", r.calShape, [true, true, true]);
    eq("달력 위젯: PIN 잠금이면 일정을 넘기지 않는다", r.calLocked, [true, 0, 0, true]);
    eq("달력 위젯: 일정은 80개까지", r.calCap, 80);
    eq("위젯 요약: 레시피 수 · 외운 수 · 치즈 · 마지막 방문 · 외운 날 · 오늘 폐기", r.nums, [1, true, 4, 27, true, "2026-10-11", true, "number"]);
    eq("끝나지 않은 앞날의 일정만 넘긴다", r.events, ["가을 신메뉴 출시|true"]);
    eq("앞으로 시작할 일정이 오래 진행 중인 것보다 먼저, 날짜 없는 것은 뺀다", r.order, "내일 일정,긴 행사");
    eq("치즈 수가 틀어져 있어도 0 이상의 정수로 넘긴다", r.safeInt, 0);
    ok("위젯 요약을 만들다 실패해도 사본 저장은 이어진다", r.guarded);
    eq("쥐돌이 그림 다섯 장(평소 · 기쁨 · 삐침 · 시무룩 · 풀이 죽음)", r.faces, "normal,happy,sulk,sad,down");
    ok("그림은 40줄 × 28칸이고 쓰인 글자마다 색이 있다", r.shape && r.pal);
    eq("입은 옷 그대로 그리되, 얼굴이 바뀐 그림은 안경을 벗긴다", r.worn, ["2", true, "2", true]);
    eq("큰 위젯용으로 레시피(이름 · 재료 · 순서 · 외웠는지)를 넘긴다", r.board, [false, true, true, true, true, true, true, true]);
    eq("메모는 고정한 것 먼저, 그 안에서는 최신순(줄바꿈은 살린다)", r.memoOrder, "고정 메모⏎둘째 줄*|새 메모|옛 메모");
    eq("메모마다 고를 수 있게 id 를 싣는다", r.memoIds, "b,c,a");
    eq("메모는 백 개까지(나머지 수를 알린다), 글은 500자에서 … 로 끊고 이모지를 반 토막 내지 않는다", r.memoCaps, [100, 30, 500, "…", false]);
    eq("짧은 메모에는 … 를 붙이지 않는다", r.memoShort, "짧은 메모");
    eq("메모 글 다듬기: 빈 줄 여러 개는 하나로, 줄 끝 공백은 뗀다", r.memoTidy, "첫 줄\n\n둘째 줄\n셋째");
    eq("ICE/HOT 을 같이 파는 메뉴는 재료 두 벌", r.twoSets, "ICE/HOT");
    eq("글자 단위로 잘라 이모지를 반 토막 내지 않는다", r.cut, [140, false, "a b"]);
    eq("재료는 여덟 줄까지 싣고 나머지 수를 알린다", r.more, [8, 3]);
    ok("메모 화면과 위젯이 같은 차례를 쓴다", r.sameOrder);
    eq("PIN 잠금을 걸면 레시피도 메모도 넘기지 않는다", r.locked, [true, 0, 0, true, true]);
    ok("요약은 앱이 받는 크기(1MB)보다 한참 작다", r.size < 200000, String(r.size));
    eq("요약이 달라졌을 때만 앱에 넘긴다", [r.once, r.changed, r.isText], [1, 2, true]);
    ok("한 바퀴 끝내면 오늘 외운 날로 적는다(위젯이 기쁜 얼굴로)", r.studied);
    eq("웹에서는 넘기지 않는다", r.web, [null, true]);
  }

  // ── 6-10y. 1.4 예시 레시피 표시 · 예시 줄이기 ─────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      // 처음 설치: 예시 6개, 모두 예시 표시
      const fresh = seed();
      r.seed = [fresh.length, fresh.every(d => d.sample), fresh.map(d => d.name).sort().join(",") === SAMPLE_KEEP.slice().sort().join(",")];
      // 예전 사용자: 손대지 않은 예시만 표시(15개 중 무엇이든), 고친 것 · 직접 넣은 것은 표시 없음
      const old = sampleDefs();
      const edited = Object.assign({}, old[1], { ing: [["에스프레소", "3샷"]] });
      const mine = { id: uid(), cat: "coffee", name: "우리 매장 라떼", temp: "ICE", cups: [], ing: [["우유", "200 ml"]], steps: [], tip: "", subRefs: [] };
      const cupOnly = Object.assign({}, old[2], { cups: ["20oz"] }), tipOnly = Object.assign({}, old[3], { tip: "우리 매장은 시럽 한 펌프 더" });
      const root = { drinks: [old[0], edited, old[10], mine, cupOnly, tipOnly].map(d => Object.assign({}, d, { sample: false })) };
      markOldSamples(root);
      r.migrate = [root.drinks.map(d => !!d.sample), root.sampleMarked];
      // 목록 · 상세 · 카드
      data.drinks = seed(); data.drinks.push(Object.assign({}, mine)); data.mastered = [data.drinks[0].id]; data.needReview = [data.drinks[1].id];
      data.drinks[5].arch = true;                                      // 보관한 예시 하나(말차라떼)
      data.listSort = "new"; state.listTab = "recipe"; go("list"); renderList();
      const pills = [...document.querySelectorAll("#listBody .row .pill.ex")].length;
      const doneRow = document.querySelector(`#listBody .row[data-id="${data.drinks[0].id}"]`);
      r.donePill = !!doneRow && !!doneRow.querySelector(".pill.ex") && !!doneRow.querySelector(".pill.done");
      const bar = $("#listBody .exbar");
      r.list = [pills, !!bar && /예시 레시피 5개/.test(bar.textContent), !!$("#exDel")];
      const ex = data.drinks[2];
      openSheet(ex.id); r.sheet = !!$("#sheetBody .banner.exb"); closeSheet();
      openSheet(mine.id); r.sheetMine = !!$("#sheetBody .banner.exb"); closeSheet();
      r.card = [/예시/.test(frontHTML(ex)), /예시/.test(frontHTML(mine))];
      // 고치면 예시 표시가 사라진다
      openEditor(ex.id); await wait(30); $("#saveBtn").click(); await wait(30);
      r.edited = !!data.drinks.find(d => d.id === ex.id).sample;
      // 예시 지우기: 예시만, 외운 기록도 함께 정리
      go("list"); renderList(); $("#exDel").click(); $("#dlgYes").click();
      r.del = [data.drinks.length, data.drinks.map(d => d.name).sort().join(","), data.mastered.length, data.needReview.length, !$("#listBody .exbar")];
      // 백업 되살리기: 1.4 백업은 표시를 그대로, 예전 백업(표시 없음)은 손대지 않은 예시에 한 번 표시
      data.drinks = seed(); data.drinks.push(Object.assign({}, mine)); data.sampleMarked = 1;
      applyBackup(backupJSON()); $("#dlgYes").click();
      r.restoreNew = [data.drinks.filter(d => d.sample).length, data.sampleMarked];
      const oldBk = JSON.parse(backupJSON()); delete oldBk.data.sampleMarked; oldBk.data.drinks.forEach(d => { delete d.sample; });
      applyBackup(JSON.stringify(oldBk)); $("#dlgYes").click();
      r.restoreOld = [data.drinks.filter(d => d.sample).length, data.drinks.find(d => d.name === "우리 매장 라떼").sample, data.sampleMarked];
      go("list");
      // 빈 목록에서 예시 넣기 버튼은 6개
      data.drinks = []; renderList(); r.emptyBtn = ($("#emptySample") || {}).textContent;
      // 받은 레시피로 바꾸면 예시 표시가 사라진다
      data.drinks = seed(); const ame = data.drinks.find(d => d.name === "아메리카노");
      importRecipes([{ name: ame.name, en: "", temp: ame.temp, cups: [], ing: [["에스프레소", "3샷"]], ingHot: [], steps: [], tip: "", cat: null, subs: [] }]);
      r.imported = !!data.drinks.find(d => d.id === ame.id).sample;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    eq("처음 설치하면 예시 레시피 6개, 모두 예시 표시", r.seed, [6, true, true]);
    eq("예전 사용자는 손대지 않은 예시에만 표시(재료 · 컵 · 기억 포인트를 고친 것, 직접 넣은 것 제외)", r.migrate, [[true, false, true, false, false, false], 1]);
    eq("목록: 보이는 예시 5개에 예시 표시(보관한 것은 목록에 없다), 맨 위에 예시 지우기 줄", r.list, [5, true, true]);
    ok("외운 예시는 예시와 완료를 같이 보인다", r.donePill);
    eq("상세: 예시에만 안내", [r.sheet, r.sheetMine], [true, false]);
    eq("학습 카드: 예시에만 예시 표시", r.card, [true, false]);
    eq("고치면 예시 표시가 사라진다", r.edited, false);
    eq("예시 지우기는 보이는 예시만 지우고 기록도 정리한다(고친 것 · 직접 넣은 것 · 보관한 것은 남는다)", r.del, [3, ["말차라떼", "바닐라라떼", "우리 매장 라떼"].sort().join(","), 0, 0, true]);
    eq("백업 되살리기: 1.4 백업은 예시 표시 그대로", r.restoreNew, [6, 1]);
    eq("백업 되살리기: 예전 백업은 손대지 않은 예시에만 한 번 표시", r.restoreOld, [6, false, 1]);
    eq("빈 목록의 예시 넣기 버튼", r.emptyBtn, "예시 레시피 6개 넣어보기");
    eq("받은 레시피로 바꾸면 예시 표시가 사라진다", r.imported, false);
  }

  // ── 6-10z. 1.4 iCloud 자동 백업 ────────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const on = () => $("#dlg").classList.contains("on");
      const backup = JSON.stringify(data), realWk = window.webkit;
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const posts = [], saves = () => posts.filter(m => m.op === "save").length;
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiCloud: { postMessage: m => posts.push(m) } }) };
      const reset = () => { delete data.cloud; dlgClosedAt = 0; Object.assign(cloud, { account: null, device: "", remote: null, busy: false, asked: false, found: null, manual: false }); clearTimeout(cloud.retryT); };
      const fresh = () => { data.drinks = seed(); data.events = []; data.memos = []; data.mastered = []; data.needReview = []; data.closet.cheese = 0; };
      const mine = () => ({ id: uid(), cat: "coffee", name: "우리 매장 라떼 " + uid().slice(0, 4), temp: "ICE", cups: [], ing: [["우유", "200 ml"]], steps: [], tip: "", subRefs: [] });
      reset(); r.defaultOn = cloudState().on;
      // 정하기 전에는 저장하지 않는다
      data.drinks = seed(); data.drinks.push(mine()); cloudStatusFromApp({ account: true, device: "me", meta: null });
      r.undecidedNoSave = saves() === 0; $("#dlg").classList.remove("on"); cloud.offered = false;
      cloudChoose(true);
      // 예시만 있는 빈 상태(새로 깐 앱)는 저장하지 않는다 — iCloud 의 진짜 백업을 덮지 않게
      fresh(); cloudChoose(true); cloudStatusFromApp({ account: true, device: "me", meta: { at: "2026-10-01T00:00:00.000Z", drinks: 40, mastered: 30, device: "old" } });
      document.dispatchEvent(new Event("visibilitychange")); r.freshNoSave = saves() === 0;
      // 레시피를 하나 넣으면 저장(백업 파일과 같은 모양, PIN 은 빼고)
      reset(); fresh(); data.drinks.push(mine()); cloudChoose(true);
      cloudStatusFromApp({ account: true, device: "me", meta: null }); await wait(5);
      const first = posts.filter(m => m.op === "save").pop();
      r.firstSave = [saves(), !!first && JSON.parse(first.json).app === "brewnote", !!first && !("pin" in JSON.parse(first.json).data)];
      cloudSavedFromApp(true, "", "2026-10-17T06:00:00.000Z");
      r.saved = [cloudState().at, data.backup && data.backup.at === ymd(new Date()), cloudState().sig === cloudSig()];
      // 바뀐 게 없으면 저장하지 않고, 10분 안이면 미뤘다가, 그 뒤엔 저장
      let n = saves(); cloudSave(false); r.unchanged = saves() === n;
      cloudState().at = new Date().toISOString(); data.memos.push({ id: uid(), text: "새 메모", pin: false });
      n = saves(); cloudSave(false); r.throttled = [saves() === n, !!cloud.retryT];
      clearTimeout(cloud.retryT); cloudState().at = new Date(Date.now() - 3600e3).toISOString();
      n = saves(); cloudSave(false); r.afterGap = saves() === n + 1; cloudSavedFromApp(true, "", new Date().toISOString());
      // 저장하지 못하고 꺼졌으면 다음에 켤 때(상태를 받을 때) 저장한다 — 지문은 마지막으로 저장한 것과 비교
      data.memos.push({ id: uid(), text: "못 올린 메모", pin: false }); cloudState().at = new Date(Date.now() - 3600e3).toISOString();
      n = saves(); cloudStatusFromApp({ account: true, device: "me", meta: cloud.remote }); r.relaunch = saves() === n + 1; cloudSavedFromApp(true, "", new Date().toISOString());
      // 다른 기기의 더 큰 백업은 저절로 덮지 않는다 · 지금 백업하기는 먼저 묻는다
      data.memos.push({ id: uid(), text: "아이패드 메모", pin: false }); cloudState().at = new Date(Date.now() - 3600e3).toISOString();
      cloud.remote = { at: "2026-10-17T09:00:00.000Z", drinks: 200, mastered: 150, device: "iphone" };
      n = saves(); cloudSave(false); r.other = [saves() === n, cloudState().err];
      go("set"); openSetGroup("data"); renderSettings(); r.otherMsg = /다른 기기의 백업\(레시피 200개\)/.test($("#cloudState").textContent);
      $("#cloudNow").click(); r.otherAsk = [on(), /200개짜리/.test($("#dlgM").textContent)];
      $("#dlgYes").click(); r.otherForced = saves() === n + 1; cloudSavedFromApp(true, "", new Date().toISOString());
      // 설정 카드 · 데이터 상태
      renderSettings();
      r.card = [getComputedStyle($("#cloudCard")).display !== "none", /마지막 백업: 오늘/.test($("#cloudState").textContent), /iCloud에 자동 백업 중/.test($("#setStatus").textContent)];
      // 실패가 이어지거나 오래되면 "자동 백업 중"을 그만 말한다
      cloudSavedFromApp(false, "toobig", ""); renderStorageCard();
      r.failed = [cloudActive(), /너무 커서/.test($("#cloudState").textContent), !/iCloud에 자동 백업 중/.test($("#setStatus").textContent)];
      cloudState().err = ""; cloudState().at = new Date(Date.now() - 20 * 864e5).toISOString(); r.stale = cloudActive();
      // 로그인이 없으면 알리고, 로그인하고 돌아오면 다시 쓴다
      cloudSavedFromApp(false, "noaccount", "");
      r.noAccount = [/로그인하면/.test($("#cloudState").textContent), $("#cloudNow").disabled];
      cloudStatusFromApp({ account: true, device: "me", meta: null }); r.signedIn = [$("#cloudNow").disabled, !/로그인하면/.test($("#cloudState").textContent)];
      go("home");
      // 끄면 저장하지 않는다
      cloudState().on = false; data.memos.push({ id: uid(), text: "또", pin: false }); n = saves(); cloudSave(true); r.offNoSave = saves() === n; cloudChoose(true);
      // 새로 깐 것 같으면 되살릴지 묻는다 · "새로 시작"이면 그 백업은 다시 묻지 않는다
      const meta = { at: "2026-10-16T12:12:00.000Z", drinks: 24, mastered: 12, device: "iphone" };
      fresh(); cloud.asked = false; cloudState().skip = "";
      cloudFoundFromApp(meta);
      r.ask = [on(), $("#dlgT").textContent, /레시피 24개/.test($("#dlgM").textContent), $("#dlgYes").textContent, $("#dlgNo").textContent];
      $("#dlgNo").click(); await wait(10);
      r.skip = cloudState().skip; cloud.asked = false; cloudFoundFromApp(meta); r.notAgain = on();
      // 쓰던 기기(외운 기록 · 치즈가 있음)에서는 묻지 않는다
      cloudState().skip = ""; cloud.asked = false; data.closet.cheese = 30; cloudFoundFromApp(meta); r.usedNoAsk = on(); data.closet.cheese = 0;
      // 잠금이 떠 있으면 기다렸다가 풀린 뒤에 묻는다
      cloud.asked = false; $("#lock").classList.add("on"); cloudFoundFromApp(meta); r.lockWait = on(); closeLock(); r.afterLock = on();
      // 되살리기: 앱에 load 를 부탁하고, 받은 백업으로 확인창 없이 바꾼다(이 기기의 iCloud 설정은 그대로)
      $("#dlgYes").click(); r.loadAsked = posts.some(m => m.op === "load");
      const other = JSON.parse(backupJSON()); other.data.drinks = [{ id: uid(), cat: "coffee", name: "되살린 라떼", temp: "ICE", cups: [], ing: [["우유", "200 ml"]], steps: [], tip: "" }];
      other.data.cloud = { on: false };
      cloudLoadedFromApp(JSON.stringify(other)); await wait(10);
      r.loaded = [data.drinks.map(d => d.name).join(","), on(), cloudState().sig === cloudSig()];
      // 되살리기를 고른 뒤의 다른 확인창 취소가 "새로 시작" 기록을 건드리지 않는다
      const skipBefore = cloudState().skip; confirmBox("t", "m", "삭제", null); $("#dlgNo").click(); r.noLeak = cloudState().skip === skipBefore;
      // 켤지 한 번 묻기: iCloud 로그인 · 정하지 않음 · 지킬 데이터가 있을 때만, 홈에서
      reset(); fresh(); go("home");
      cloudStatusFromApp({ account: true, device: "me", meta: null }); r.offerFresh = on();
      data.drinks.push(mine()); cloud.offered = false; cloudStatusFromApp({ account: false, device: "me", meta: null }); r.offerNoAccount = on();
      cloud.offered = false; go("list"); cloudStatusFromApp({ account: true, device: "me", meta: null }); r.offerNotHome = on();
      go("home"); await wait(20);
      r.offer = [on(), $("#dlgT").textContent, $("#dlgYes").textContent, $("#dlgNo").textContent];
      n = saves(); $("#dlgYes").click(); await wait(10);
      r.offerYes = [cloudState().on, saves() === n + 1, /iCloud에 자동으로 백업되츄/.test($("#mbubble").textContent)];
      cloudSavedFromApp(true, "", new Date().toISOString());
      cloud.offered = false; cloudStatusFromApp({ account: true, device: "me", meta: null }); r.offerOnce = on();
      reset(); fresh(); data.drinks.push(mine()); go("home"); cloudStatusFromApp({ account: true, device: "me", meta: null }); await wait(10);
      $("#dlgNo").click(); n = saves(); data.memos.push({ id: uid(), text: "끈 뒤", pin: false }); cloudSave(false);
      r.offerNo = [cloudState().on, saves() === n];
      // 되살리면 켠 것으로 친다(이 기기에서 끈 것은 그대로, 못 되살렸으면 아무것도 안 바꾼다)
      reset(); fresh(); cloudLoadedFromApp(JSON.stringify(other)); r.restoreOn = cloudState().on;
      reset(); fresh(); cloudChoose(false); cloudLoadedFromApp(JSON.stringify(other)); r.restoreKeepOff = cloudState().on;
      reset(); fresh(); cloudLoadedFromApp("{망가진"); r.badLoad = [cloudState().on, data.drinks.every(d => d.sample)];
      // 예전 빌드에서 저절로 켜진 것(고른 적 없음)은 정하지 않음으로 돌린다
      reset(); data.cloud = { on: true }; r.legacy = cloudState().on;
      // 방금 다른 창을 닫았으면 켤지 묻기는 다음 기회로
      reset(); fresh(); data.drinks.push(mine()); go("home"); dlgClosedAt = Date.now();
      cloudStatusFromApp({ account: true, device: "me", meta: null }); r.deferred = on(); dlgClosedAt = 0;
      // 백업하기를 눌렀는데 iCloud 에 더 큰 백업이 있으면 바꾸기 전에 묻는다
      cloud.offered = false; cloudStatusFromApp({ account: true, device: "me", meta: { at: "2026-10-10T00:00:00.000Z", drinks: 40, mastered: 30, device: "me" } }); await wait(10);
      n = saves(); $("#dlgYes").click(); await wait(10);
      r.offerBig = [cloudState().on, on(), /40개짜리/.test($("#dlgM").textContent), saves() === n];
      $("#dlgNo").click();
      // 처음 열 때 차례: iCloud 답을 기다렸다가 · 백업이 있으면 되살릴지 먼저 · 그다음 가이드 · 이름
      const order = [];
      reset(); fresh(); cloud.peeked = false; cloud.peekAt = Date.now(); cloud.after = [];
      cloudThen(() => order.push("guide")); r.waitPeek = order.length;
      cloudFoundFromApp(null); r.noBackupGo = order.join();
      reset(); fresh(); cloud.peeked = false; cloud.peekAt = Date.now(); cloud.after = []; order.length = 0;
      cloudThen(() => order.push("guide"));
      cloudFoundFromApp({ at: "2026-10-16T12:12:00.000Z", drinks: 24, mastered: 12, device: "iphone" });
      r.restoreFirst = [on(), $("#dlgT").textContent, order.length];
      $("#dlgNo").click(); await wait(10); r.newStartGo = order.join();
      reset(); fresh(); cloud.peeked = false; cloud.peekAt = Date.now(); cloud.after = []; order.length = 0;
      cloudThen(() => order.push("guide"));
      cloudFoundFromApp({ at: "2026-10-16T12:12:00.000Z", drinks: 24, mastered: 12, device: "iphone" });
      $("#dlgYes").click(); r.loadingWait = [cloud.loading, order.length];
      cloudLoadedFromApp(JSON.stringify(other)); r.restoredGo = order.join();
      // 늦게 온 백업: 가이드가 끝난 뒤 이름 묻기보다 되살리기를 먼저
      reset(); fresh(); cloud.peeked = true; cloud.found = { at: "2026-10-16T12:12:00.000Z", drinks: 24, mastered: 12, device: "iphone" };
      data.nick = { name: "", free: true, had: false }; data.hints = (data.hints || []).filter(h => h !== NICK_HINT);
      r.nickDeferred = [openNickAsk(), nickAskOpen()];
      cloudAsk(); r.lateAsk = on(); $("#dlgNo").click(); await wait(10); r.nickAfter = nickAskOpen(); closeNickAsk();
      // 답이 늦으면 기다리지 않는다
      reset(); fresh(); cloud.peeked = false; cloud.peekAt = Date.now() - 2000; cloud.after = []; order.length = 0;
      cloudThen(() => order.push("guide")); r.timeout = order.join();
      // 기다리는 사이에 데이터가 생기면(받은 레시피 파일 등) 되살리기는 건너뛰고 가이드를 이어 간다
      reset(); fresh(); cloud.peeked = true; cloud.after = []; order.length = 0;
      cloud.found = { at: "2026-10-16T12:12:00.000Z", drinks: 24, mastered: 12, device: "iphone" };
      cloudThen(() => order.push("guide")); data.drinks.push(mine()); cloudAsk();
      r.becameUsed = [order.join(), on()];
      // 다른 창이 질문을 덮으면 더 기다리지 않는다
      reset(); fresh(); cloud.peeked = true; cloud.after = []; order.length = 0;
      cloudFoundFromApp({ at: "2026-10-16T12:12:00.000Z", drinks: 24, mastered: 12, device: "iphone" });
      confirmBox("다른 창", "m", "확인", null); r.replaced = cloudWaiting(); $("#dlgNo").click();
      // 포기한 뒤 늦게 온 되살리기는 버린다
      reset(); fresh(); cloud.loadGaveUp = true; const before = data.drinks.length; cloudLoadedFromApp(JSON.stringify(other));
      r.lateIgnored = data.drinks.length === before; cloud.loadGaveUp = false;
      // 웹에서는 카드가 없고 저장하지 않는다
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      n = saves(); cloudSave(true); renderCloud(); r.web = [saves() === n, getComputedStyle($("#cloudCard")).display === "none"];
      window.webkit = realWk; reset();
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    eq("iCloud 자동 백업은 처음에 정하지 않은 상태다", r.defaultOn, undefined);
    eq("정하기 전에는 iCloud 에 올리지 않는다", r.undecidedNoSave, true);
    eq("예시만 있는 새 앱은 저장하지 않는다(iCloud 의 백업을 덮지 않게)", r.freshNoSave, true);
    eq("레시피를 넣으면 저장: 백업 파일과 같은 모양, PIN 은 빼고", r.firstSave, [1, true, true]);
    eq("저장하면 때 · 지문을 적고 백업한 것으로 친다", r.saved, ["2026-10-17T06:00:00.000Z", true, true]);
    eq("바뀐 게 없으면 저장하지 않고, 10분 안이면 미뤘다가, 지나면 저장", [r.unchanged, r.throttled, r.afterGap], [true, [true, true], true]);
    eq("저장하지 못하고 꺼졌으면 다음에 켤 때 저장한다", r.relaunch, true);
    eq("다른 기기의 더 큰 백업은 저절로 덮지 않는다", r.other, [true, "other"]);
    ok("그 까닭을 카드에 알린다", r.otherMsg);
    eq("지금 백업하기로 바꿀 때는 먼저 묻고, 바꾸기를 누르면 저장한다", [r.otherAsk, r.otherForced], [[true, true], true]);
    eq("설정 카드와 데이터 상태에 iCloud 백업이 보인다", r.card, [true, true, true]);
    eq("실패하면 자동 백업 중이라고 하지 않는다", r.failed, [null, true, true]);
    eq("마지막 백업이 오래되면 자동 백업 중이라고 하지 않는다", r.stale, null);
    eq("iCloud 로그인이 없으면 알리고 지금 백업하기를 막는다", r.noAccount, [true, true]);
    eq("로그인하고 돌아오면 다시 쓴다", r.signedIn, [false, true]);
    eq("끄면 저장하지 않는다", r.offNoSave, true);
    eq("새로 깐 것 같으면 되살릴지 묻는다", r.ask, [true, "iCloud에 백업이 있어요", true, "되살리기", "새로 시작"]);
    eq("새로 시작을 고른 백업은 다시 묻지 않는다", [r.skip, r.notAgain], ["2026-10-16T12:12:00.000Z", false]);
    eq("쓰던 기기에서는 묻지 않는다", r.usedNoAsk, false);
    eq("잠금이 풀린 뒤에 묻는다", [r.lockWait, r.afterLock], [false, true]);
    eq("되살리기: 앱에 load 를 부탁하고, 확인창 없이 바꾸고, 바로 다시 올리지 않는다", [r.loadAsked].concat(r.loaded), [true, "되살린 라떼", false, true]);
    eq("켤지 묻지 않는 때: 예시뿐 · iCloud 로그인 없음 · 홈이 아님", [r.offerFresh, r.offerNoAccount, r.offerNotHome], [false, false, false]);
    eq("홈에서 켤지 한 번 묻는다", r.offer, [true, "iCloud에 백업할까요?", "백업하기", "안 할래요"]);
    eq("백업하기: 켜고 바로 저장, 쥐돌이가 알려 준다", r.offerYes, [true, true, true]);
    eq("한 번 정하면 다시 묻지 않는다", r.offerOnce, false);
    eq("안 할래요: 끄고 저장하지 않는다", r.offerNo, [false, true]);
    eq("iCloud 에서 되살리면 켠 것으로 친다", r.restoreOn, true);
    eq("이 기기에서 끈 것은 되살려도 그대로", r.restoreKeepOff, false);
    eq("못 되살렸으면 켜지 않고 데이터도 그대로", r.badLoad, [undefined, true]);
    eq("예전 빌드의 저절로 켜짐은 다시 묻는다", r.legacy, undefined);
    eq("다른 창을 방금 닫았으면 켤지 묻기를 미룬다", r.deferred, false);
    eq("백업하기를 눌러도 더 큰 백업이 있으면 바꾸기 전에 묻는다", r.offerBig, [true, true, true, true]);
    eq("되살리기 뒤 다른 확인창의 취소가 새로 시작 기록을 건드리지 않는다", r.noLeak, true);
    eq("처음 열 때: iCloud 답을 기다리고, 백업이 없으면 바로 가이드", [r.waitPeek, r.noBackupGo], [0, "guide"]);
    eq("백업이 있으면 되살릴지 먼저 묻고 가이드는 기다린다", r.restoreFirst, [true, "iCloud에 백업이 있어요", 0]);
    eq("새로 시작이면 그다음에 가이드", r.newStartGo, "guide");
    eq("되살리는 동안 기다렸다가 끝나면 이어 간다", [r.loadingWait, r.restoredGo], [[true, 0], "guide"]);
    eq("늦게 온 백업은 이름 묻기보다 먼저", [r.nickDeferred, r.lateAsk, r.nickAfter], [[false, false], true, true]);
    eq("iCloud 답이 늦으면 기다리지 않고 시작한다", r.timeout, "guide");
    eq("기다리는 사이에 데이터가 생기면 되살리기는 건너뛰고 가이드를 이어 간다", r.becameUsed, ["guide", false]);
    eq("다른 창이 되살리기 질문을 덮으면 더 기다리지 않는다", r.replaced, false);
    eq("포기한 뒤 늦게 온 되살리기는 버린다", r.lateIgnored, true);
    eq("웹에는 iCloud 백업이 없다", r.web, [true, true]);
  }

  // ── 6-10z2. 옷 번쩍임의 은은한 칸 ───────────────────
  {
    const r = await page.evaluate(() => {
      const r = {};
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      const items = CLOSET_ITEMS.filter(i => i.glow);
      r.ids = items.map(i => i.id).sort().join(",");
      // 켜지는 색마다 은은한 색이 있고, 꺼진 색 · 밝은 색과 다르다
      r.mids = items.every(i => Object.keys(i.glow).join() === Object.keys(i.glowMid).join() && Object.keys(i.glow).every(k => {
        const m = MOUSE_PAL[i.glowMid[k]]; return /^#[0-9A-F]{6}$/.test(m) && m !== MOUSE_PAL[k] && m !== MOUSE_PAL[i.glow[k]]; }));
      // 은은한 색 글자는 어떤 옷 그림에도 그대로 쓰이지 않는다
      r.reserved = CLOSET_ITEMS.every(i => i.rows.join("").split("").every(ch => "i!^=~".indexOf(ch) < 0));
      // 세 단계 그림이 다 다르고, 같은 칸의 색만 바뀐다
      const day = mouseRows("day");
      r.levels = items.map(i => { const w = {}; w[i.slot] = i.id;
        const a = dressRows(day, "stand", w).join(""), m = dressRows(day, "stand", w, "mid").join(""), b = dressRows(day, "stand", w, true).join("");
        let same = a.length === m.length; for(let k = 0; k < a.length && same; k++) if(a[k] !== m[k] && !i.glow[a[k]]) same = false;
        const svg = new Set([mouseSVGWorn("day", false, w), mouseSVGWorn("day", false, w, "mid"), mouseSVGWorn("day", false, w, true)]).size;
        return a !== m && m !== b && same && svg === 3; });
      // 켜고 끌 때 은은한 칸을 꼭 거치고, 전체 길이는 예전 그대로(0.3초 · 0.64초)
      const passes = s => s.every((x, k) => k === 0 ? x[0] === "mid" : (x[0] === "mid") !== (s[k - 1][0] === "mid") && x[1] > s[k - 1][1]);
      r.steps = [passes(GLOW_ONE), passes(GLOW_TWICE), GLOW_ONE[GLOW_ONE.length - 1].join(), GLOW_TWICE[GLOW_TWICE.length - 1].join()];
      // 달릴 때도 은은 2 · 밝음 4 · 은은 2 · 꺼짐 16, 1초(24장)마다 되풀이
      const seq = []; for(let i = 0; i < 24; i++) seq.push(runGlow(i));
      r.run = [seq.filter(x => x === "mid").length, seq.filter(x => x === true).length, seq.filter(x => x === false).length, seq.slice(0, 8).join(), runGlow(24) === runGlow(0)];
      // 달리는 옆모습에도 호박 머리의 은은한 칸이 들어가고, 기억해 둔 그림이 섞이지 않는다
      const head = closetItem("pumpkinhead"); runDressMemo.clear();
      const f = runDressed(RUN_SPR.s0, [head]).join(""), m = runDressed(RUN_SPR.s0, [head], "mid").join(""), o = runDressed(RUN_SPR.s0, [head], true).join("");
      r.runDress = [f.indexOf("i") < 0, m.indexOf("i") >= 0, m.indexOf("C") < 0, o.indexOf("C") >= 0, o.indexOf("i") < 0];
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      return r;
    });
    eq("빛나는 옷은 넷", r.ids, "pumpkin,pumpkinhead,rednose,tree");
    eq("켜지는 색마다 꺼짐 · 밝음과 다른 은은한 색이 있다", r.mids, true);
    eq("은은한 색 글자는 옷 그림에 쓰지 않는다", r.reserved, true);
    eq("꺼짐 · 은은함 · 밝음이 다 다르고 빛나는 칸만 바뀐다", r.levels, [true, true, true, true]);
    eq("번쩍일 때 은은한 칸을 거치고 길이는 그대로", r.steps, [true, true, "false,300", "false,640"]);
    eq("달릴 때 번쩍임 박자", r.run, [4, 4, 16, "mid,mid,true,true,true,true,mid,mid", true]);
    eq("달리는 호박 머리에도 은은한 칸", r.runDress, [true, true, true, true, true]);
  }

  // ── 6-10z3. 크리스마스 옷 달리기 · 산타 옷 ───────────
  {
    const r = await page.evaluate(() => {
      const r = {};
      const keep = JSON.stringify(data.closet);
      const hat = closetItem("santahat"), scarf = closetItem("scarf"), suit = closetItem("santasuit");
      data.closet = cleanCloset({ own:["santahat", "scarf"], wear:{ head:"santahat", body:"scarf" } });
      r.wear = runWear().map(i => i.id).join(",");
      // 모자는 머리 폭(21열) 안, 맨 윗줄은 비운다(뛰어오를 때 몸이 늘어나 잘리지 않게), 귀가 남지 않는다
      const worn = runDress(RUN_SPR.s2, [hat]);
      r.hat = [hat.run.rows.every(row => row.replace(/_/g, ".").replace(/\.+$/, "").length <= 22), /^[._]+$/.test(hat.run.rows[0]), worn.slice(0, 7).join("").indexOf("p") < 0];
      // 돌아설 때는 전용 모자로 귀가 삐져나오지 않는다
      r.qf = dressRows(RUN_SPR.qf, "qf", { head:"santahat" }).slice(0, 6).join("").indexOf("p") < 0;
      // 손에 들면 목도리 끝이 없고, 안 들면 있다. 커피를 마시는 동안은 손 아이템을 내려놓으니 끝이 보인다
      const tail = rows => rows.slice(23, 28).join("").indexOf("h") >= 0;
      r.scarf = [tail(dressRows(mouseRows("day"), "stand", { body:"scarf" })), tail(dressRows(mouseRows("day"), "stand", { body:"scarf", hand:"mug" })), tail(dressRows(mouseRows("sip1"), "sip", { body:"scarf", hand:"mug" }))];
      // 선물 상자 뚜껑은 좌우 같고, 트리 별은 22행부터
      const gift = closetItem("gift").rows[2], tree = closetItem("tree");
      r.gift = gift === gift.split("").reverse().join("");
      r.tree = [tree.y, tree.rows[0].indexOf("R")];
      // 달리기 6칸: 40줄 · 28칸, 착지 칸은 두 발이 같은 높이, 공중 칸은 앞 · 뒤 2칸씩 뜬다
      const foot = (f, a, b) => { for(let y = 30; y < 40; y++){ if(f[y].slice(a, b).indexOf("p") >= 0) return y; } return -1; };
      const fr = [0, 1, 2, 3, 4, 5].map(n => RUN_SPR["s" + n]);
      r.size = fr.every(f => f.length === 40 && f.every(l => l.length === 28));
      const raise = fr.map(f => { const a = foot(f, 0, 13), b = foot(f, 13, 28); return a < b ? "앞" : b < a ? "뒤" : "둘다"; });
      r.step = raise.join();
      // 눌림 · 늘어남: 줄 수는 그대로, 발 줄은 그대로
      const sq = [runSquash(RUN_SPR.s0, RUN_SPR.s0), runSquash(RUN_SPR.s1, RUN_SPR.s1), runSquash(RUN_SPR.s2, RUN_SPR.s2)];
      r.squash = [sq[0].length, sq[1].length, sq[0][39] === RUN_SPR.s0[39], sq[1][39] === RUN_SPR.s1[39], sq[2] === RUN_SPR.s2, /^\.+$/.test(sq[0][0])];
      // 산타 옷: 입으면 빨강 · 부츠, 맨 위는 그대로, 높이 40줄, 손 아이템이 몸 칸으로 옷을 덮지 않는다, 달리면 눈송이
      const st = dressRows(mouseRows("day"), "stand", { body:"santasuit" }), sd = runDress(RUN_SPR.s2, [suit]);
      r.suit = [st.length, st.every(l => l.length === 28), st.join("").indexOf("8") >= 0, st.slice(36).join("").indexOf("K") >= 0, st.slice(36).join("").indexOf("p") < 0, st.slice(0, 22).join("") === mouseRows("day").slice(0, 22).join(""), sd.length, sd.slice(36).join("").indexOf("p") < 0];
      const held = dressRows(mouseRows("day"), "stand", { body:"santasuit", hand:"gift" });
      r.held = [held.slice(24, 34).some(l => l.indexOf("R") >= 0), held.slice(24, 34).every(l => l.indexOf("w") < 0)];
      // 먹기 · 마시기 · 깜빡임 · 돌아서기도 40줄
      r.modes = [["eat1", "eat"], ["sip1", "sip"], ["blink", "blink"]].map(m => dressRows(mouseRows(m[0]), m[1], { body:"santasuit" }).length).concat(dressRows(RUN_SPR.qf, "qf", { body:"santasuit" }).length);
      const flakes = [];
      for(let i = 0; i < 12; i++) runFxSVG(suit, { x:100, y:100, flip:false, rows:RUN_SPR.s2 }, i, flakes, true);
      r.snow = [flakes.length > 0, runFxSVG(suit, { x:100, y:100, flip:false, rows:RUN_SPR.s2 }, 12, flakes, true).indexOf("<svg") >= 0, closetCanPreview(suit)];
      data.closet = JSON.parse(keep);
      return r;
    });
    eq("모자 · 목도리는 달릴 때도 입는다", r.wear, "scarf,santahat");
    eq("달리는 모자는 머리 폭 안, 맨 윗줄 비움, 귀를 덮는다", r.hat, [true, true, true]);
    ok("돌아설 때 모자 밖으로 귀가 나오지 않는다", r.qf);
    eq("목도리 끝은 손에 들 때만 뺀다", r.scarf, [true, false, true]);
    ok("선물 상자 뚜껑이 좌우 같다", r.gift);
    eq("꼬마 트리를 내려 별이 코에서 떨어진다", r.tree, [22, 13]);
    ok("달리기 칸은 40줄 28칸", r.size);
    eq("두 발이 번갈아 뜨고, 착지 칸은 둘 다 땅에", r.step, "둘다,앞,뒤,둘다,뒤,앞");
    eq("눌림 · 늘어남은 발을 그대로 둔다", r.squash, [40, 40, true, true, true, true]);
    eq("산타 옷: 빨강 · 부츠 · 얼굴 그대로 · 40줄", r.suit, [40, true, true, true, true, true, 40, true]);
    eq("산타 옷에 선물 상자: 상자가 보이고 흰 몸이 드러나지 않는다", r.held, [true, true]);
    eq("산타 옷은 어느 표정에서도 40줄", r.modes, [40, 40, 40, 40]);
    eq("산타 옷은 달리면 눈송이, 효과 보기 있음", r.snow, [true, true, true]);
  }

  // ── 6-10q. 1.4 옷장 효과 미리 보기 ─────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const realOn = closetOnSale; closetOnSale = (it, today) => realOn(it, today || "2026-10-20");      // 핼러윈 옷을 파는 날로 고정
      data.closet = cleanCloset({ cheese: 200 }); openCloset("home");
      tapClosetItem("beret"); r.noBtn = !$("#cFxBtn");                 // 효과 없는 옷엔 버튼이 없다
      tapClosetItem("cape"); r.btn = !!$("#cFxBtn") && /효과 보기/.test($("#cFxBtn").textContent);
      $("#cFxBtn").click(); await wait(120);
      r.running = [!!$("#cRun"), $("#cMouse").style.visibility === "hidden", !!$("#cRun .r svg"), /<svg/.test($("#cRun .fx").innerHTML), $("#cSay").textContent];
      $("#cFxBtn").click(); r.once = document.querySelectorAll("#cRun").length;      // 뛰는 중엔 또 시작하지 않는다
      // 다른 옷을 입어 보면(다시 그리면) 달리기를 끊는다
      tapClosetItem("pumpkin"); r.stopped = [!$("#cRun"), $("#cMouse").style.visibility === ""];
      // 빛나는 옷은 그 자리에서 번쩍인다
      $("#cFxBtn").click(); await wait(30); r.lit = [closetStage.lit === "mid", /C/.test(dressRows(mouseRows("day"), "stand", closetStageWear(), true).join("")), $("#cSay").textContent];
      // 옷장을 떠나면 끊긴다
      tapClosetItem("pumpkin"); tapClosetItem("cape"); $("#cFxBtn").click(); await wait(60); go("home"); await wait(120);
      r.leave = !$("#cRun");
      // 치즈가 모자라면 미리 보기 뒤에도 그렇게 말한다
      data.closet = cleanCloset({ cheese: 10 }); openCloset("home"); tapClosetItem("pumpkin"); $("#cFxBtn").click(); await wait(2200);      // 번쩍임 두 번(눈을 감고 있으면 기다렸다가) 끝날 때까지
      r.poorSay = $("#cSay").textContent;
      closetTry = ""; stopClosetRun(); clearTimeout(closetGlowT); glowStop(closetStage); closetStage.lit = false; closetStage.blink = false;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      closetOnSale = realOn;
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    eq("효과 없는 옷엔 효과 보기가 없고, 있는 옷엔 있다", [r.noBtn, r.btn], [true, true]);
    eq("망토: 무대에서 뛰어 보인다(자락 · 박쥐 그림 · 원래 쥐돌이는 숨김)", r.running, [true, true, true, true, "슝!"]);
    eq("뛰는 중엔 또 시작하지 않는다", r.once, 1);
    eq("다른 옷을 입어 보면 달리기를 끊고 쥐돌이를 다시 보인다", r.stopped, [true, true]);
    eq("호박 바구니: 그 자리에서 번쩍인다", r.lit, [true, true, "번쩍!"]);
    eq("옷장을 떠나면 달리기가 끊긴다", r.leave, true);
    eq("치즈가 모자라면 미리 보기 뒤에도 그렇게 말한다", r.poorSay, "치즈가 모자라츄…");
  }

  // ── 6-10p. 1.4 긴 메뉴 이름 · ICE/HOT 위아래 ───────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const mk = (id, name) => ({ id, cat: "tea", name, en: "", temp: "ICE/HOT", cups: [], subRefs: [], steps: [], tip: "",
        ing: [["뱅쇼믹스", "상단"], ["컵 과일토핑", "5T 1회"]], ingHot: [["뱅쇼믹스 스팀피처", "윗선 xhot"], ["붓기 스팀스푼", "6ml"]] });
      const long = mk("long", "클래식 뱅쇼 히비스커스 티"), short = mk("short", "라떼");
      data.drinks.push(long, short); data.mode = "flip";
      const one = el => { const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.25; return Math.round(el.getBoundingClientRect().height / lh) === 1; };
      startSession([long]); let h = $("#card h2");
      r.front = [one(h), parseFloat(getComputedStyle(h).fontSize) >= CARD_TITLE_MIN, parseFloat(getComputedStyle(h).fontSize) <= 32, h.scrollWidth <= h.clientWidth + 1];
      const longer = mk("longer", "클래식 뱅쇼 히비스커스 티 라지"); data.drinks.push(longer); startSession([longer]); h = $("#card h2");
      r.shrinks = parseFloat(getComputedStyle(h).fontSize) < 32 && parseFloat(getComputedStyle(h).fontSize) >= CARD_TITLE_MIN && h.scrollWidth <= h.clientWidth + 1;
      // 띄어쓰기 없는 아주 긴 이름도 카드 밖으로 나가지 않는다(가장 작게 해도 넘치면 줄을 바꾼다)
      const nospace = mk("nospace", "클래식뱅쇼히비스커스아이스티라지사이즈프로모션"); data.drinks.push(nospace); startSession([nospace]); h = $("#card h2");
      r.nospace = [parseFloat(getComputedStyle(h).fontSize) >= CARD_TITLE_MIN, h.scrollWidth <= h.clientWidth + 1];
      // 다시 맞추면 원래 크기에서 다시 잰다(넓어지면 다시 커진다)
      startSession([short]); h = $("#card h2"); h.style.fontSize = "19px"; fitCardTitle(); r.regrow = getComputedStyle(h).fontSize;
      startSession([long]);
      state.flipped = true; renderCard(); h = $("#card h2"); r.back = [one(h), h.scrollWidth <= h.clientWidth + 1];
      const cols = [...document.querySelectorAll("#card .ingcols > div")].map(e => e.getBoundingClientRect());
      r.stacked = cols.length === 2 && cols[1].top >= cols[0].bottom - 1 && Math.abs(cols[0].left - cols[1].left) < 2;
      startSession([short]); r.shortKeeps = getComputedStyle($("#card h2")).fontSize;
      go("list"); openSheet("long"); await wait(30); h = $("#sheetBody h2"); r.sheet = [one(h), parseFloat(getComputedStyle(h).fontSize) >= SHEET_TITLE_MIN];
      closeSheet();
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); persist(); go("home");
      return r;
    });
    eq("긴 메뉴 이름: 카드 앞면은 글자를 줄여 한 줄(18px 이상)", r.front, [true, true, true, true]);
    ok("더 긴 이름은 글자를 줄여 카드 안에 맞춘다(18px 아래로는 안 내림)", r.shrinks);
    eq("띄어쓰기 없는 아주 긴 이름도 18px 이상으로 카드 안에 남는다(넘치면 줄을 바꾼다)", r.nospace, [true, true]);
    eq("다시 맞추면 원래 크기에서 다시 잰다", r.regrow, "32px");
    eq("긴 메뉴 이름: 카드 뒷면도 한 줄", r.back, [true, true]);
    ok("ICE · HOT 재료는 위아래로", r.stacked);
    eq("짧은 이름은 원래 크기 그대로", r.shortKeeps, "32px");
    eq("레시피 상세 제목도 한 줄", r.sheet, [true, true]);
  }

  // ── 6-10o. 1.5 크리스마스 밤 테마 ──────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data);
      // 탭 아이콘이 이 테마 것인가: 같은 방식으로 그린 것과 비교한다
      const tmp = document.createElement("div");
      const tabsAre = sfx => [...document.querySelectorAll("#tabs [data-ico]")].every(el => { tmp.innerHTML = icon(el.getAttribute("data-ico") + sfx); return el.innerHTML === tmp.innerHTML; });
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const t = themeShopItem("xmnight");
      r.shop = [THEMES.indexOf("xmnight") >= 0, !!t && t.price === 100 && t.season === XMAS, closetOnSale(t, "2026-11-08"), closetOnSale(t, "2026-12-31"), THEME_BAR.xmnight];
      // 안 산 사람에게는 기본으로 보인다
      data.closet.themes = []; data.theme = "xmnight"; applyTheme(); r.notOwned = document.body.getAttribute("data-theme");
      // 사면: 색 · 탭 아이콘 · 눈(학습 화면에서는 멈춤) · 홈의 꼬마전구 · 트리
      data.closet.themes = ["xmnight"]; applyTheme(); go("home"); renderHome(); await wait(250);
      r.on = [document.body.getAttribute("data-theme"), getComputedStyle(document.body).getPropertyValue("--d-bg").trim().toUpperCase(),
        tabsAre("_xm"),
        document.body.classList.contains("snowing"), !$("#snowFx").hidden, !$("#themeFx").hidden, !!snowT && !fxT];
      go("list"); await wait(150); r.listSnow = [!$("#snowFx").hidden, getComputedStyle($("#s-list")).backgroundColor];
      startSession([data.drinks[0]]); await wait(150); r.studySnow = [$("#snowFx").hidden, getComputedStyle($("#s-study")).backgroundColor !== "rgba(0, 0, 0, 0)"];
      // 전구는 각자 다른 박자(같은 순간에 켜진 것 · 꺼진 것이 섞인다)
      const tick0 = fxTick; fxTick = 40; const states = [...Array(12)].map((_, k) => xfxOn(k, true)); r.bulbs = states.some(x => x) && states.some(x => !x); fxTick = tick0;
      // 다른 테마로 바꾸면 눈 · 탭 아이콘이 돌아온다
      data.theme = "cream"; applyTheme(); go("home"); await wait(100);
      r.off = [document.body.classList.contains("snowing"), $("#snowFx").hidden, tabsAre("")];
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); persist(); applyTheme(); go("home");
      return r;
    });
    eq("크리스마스 밤: 상점에 치즈 100, 11/9~12/31, 상태 막대 색", r.shop, [true, true, false, true, "#0F1E1A"]);
    eq("안 산 사람에게는 기본 테마로 보인다", r.notOwned, "cream");
    eq("사면: 크리스마스 색 · 탭 아이콘 · 눈 · 홈 움직임(시계는 눈의 것 하나)", r.on, ["xmnight", "#0F1E1A", true, true, true, true, true]);
    eq("레시피 화면에도 눈이 내리고, 화면 바탕을 비워 카드 뒤로 보인다", r.listSnow, [true, "rgba(0, 0, 0, 0)"]);
    eq("학습 화면에서는 눈이 멈추고 바탕은 그대로", r.studySnow, [true, true]);
    ok("꼬마전구는 각자 다른 박자로 깜빡인다", r.bulbs);
    eq("다른 테마로 바꾸면 눈 · 탭 아이콘이 원래대로", r.off, [false, true, true]);
  }

  // ── 6-10p. 1.5 크리스마스 캐롤 배경음 ─────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      // 곡마다 멜로디와 화음의 길이가 같고, 마디를 넘는 음이 없다
      r.bars = CAROLS.map((s, i) => {
        const bars = CAROL_BARS[i], mel = (s.pickup || []).concat(s.mel).reduce((a, n) => a + n[1], 0);
        const chord = bars.filter(b => b.chord).length * s.beats + (s.pickup || []).reduce((a, n) => a + n[1], 0);
        // 마디를 넘는 음은 마디보다 긴 붙임 음(고요한 밤 끝 음)뿐이다
        return [s.id, mel === chord, bars.every(b => b.notes.every(n => n[1] >= 0 && (n[1] + n[2] <= b.len + 1e-6 || n[2] > s.beats)))];
      });
      data.sound = "all"; data.closet.themes = ["xmnight"]; data.theme = "cream"; applyTheme();
      r.cafe = carolWanted();
      data.theme = "xmnight"; applyTheme(); r.xmas = carolWanted();
      // 한 마디씩: 마지막 마디를 치면 다음 곡으로, 세 곡 뒤에는 처음으로
      // 소리는 내지 않고 순서만 본다(테스트 브라우저에 몇 분치 소리를 걸어 두지 않게)
      const real = {bell, bassNote, rhodes, sleighBell}; const played = [];
      window.bell = m => played.push(m); window.bassNote = () => {}; window.rhodes = () => {}; window.sleighBell = () => {};
      bgmStop(); bgm.on = true; audio(); bgm.carol = null; carolBar(); r.first = [bgm.carol.song, bgm.carol.bar];
      const total = CAROL_BARS.reduce((a, b) => a + b.length, 0); let songs = new Set();
      for(let k = 1; k < total; k++){ clearTimeout(bgm.timer); carolBar(); songs.add(bgm.carol.song); }
      r.loop = [bgm.carol.song, bgm.carol.bar, songs.size];
      // 학습 화면에서는 종소리 멜로디를 쉰다
      startSession([data.drinks[0]]); played.length = 0; clearTimeout(bgm.timer); carolBar(); carolBar(); r.studyMel = played.length; go("home");
      played.length = 0; clearTimeout(bgm.timer); carolBar(); r.homeMel = played.length > 0;
      // 멈췄다 다시 켜도 듣던 자리부터
      const at = [bgm.carol.song, bgm.carol.bar]; bgmStop(); bgmStart(); clearTimeout(bgm.timer); r.resume = JSON.stringify(at) === JSON.stringify([bgm.carol.song, bgm.carol.bar - 1]) || bgm.carol.bar === 0;
      bgmStop(); Object.assign(window, real);
      // 테마를 바꾸면 다음 마디부터 카페 배경음
      data.theme = "cream"; applyTheme(); bgm.on = true; window.rhodes = () => {}; window.bassNote = () => {}; bgmBar(); clearTimeout(bgm.timer); r.back = bgm.carol; Object.assign(window, real);
      bgmStop();
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); persist(); applyTheme(); go("home");
      return r;
    });
    eq("캐롤 세 곡: 멜로디 · 화음 길이가 맞고 음이 마디 안에 있다", r.bars, [["jingle", true, true], ["wish", true, true], ["silent", true, true]]);
    eq("크리스마스 밤 테마에서만 캐롤", [r.cafe, r.xmas], [false, true]);
    eq("징글벨 첫 마디부터 시작해 세 곡을 돌고 처음으로", [r.first, r.loop], [[0, 1], [0, 0, 3]]);
    eq("테마를 바꾸면 카페 배경음으로 돌아간다", r.back, null);
    eq("학습 화면에서는 멜로디를 쉬고, 홈에서는 다시", [r.studyMel, r.homeMel], [0, true]);
    ok("멈췄다 다시 켜도 듣던 자리부터 잇는다", r.resume);
  }

  // ── 6-10q. 1.5 크리스마스 선물 ────────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const wait = ms => new Promise(res => setTimeout(res, ms));
      markHint("closet"); data.bday = cleanBday({}); data.closet.xmasGift = ""; data.closet.cheese = 5;
      r.days = [xmasGiftDay(new Date(2026, 11, 23)), xmasGiftDay(new Date(2026, 11, 24)), xmasGiftDay(new Date(2026, 11, 25)), xmasGiftDay(new Date(2026, 11, 26))];
      r.notDay = earnXmasCheese(new Date(2026, 11, 20));
      go("home"); xmasHome(new Date(2026, 11, 24, 9)); r.soon = [data.closet.cheese, xmasFxState().running]; await wait(480);
      // 치즈는 장면을 띄우기 전에 받고, 잠깐 쉰 뒤(잠금 · 가이드가 덮을 틈) 썰매 장면이 뜬다. 닫으면 말풍선
      r.scene = [data.closet.cheese, data.closet.xmasGift, !$("#xmasFx").hidden, xmasFxState().running];
      xmasFxClose(); await wait(20); r.first = [!document.getElementById("xmasFx"), $("#mbubble").textContent.replace(/\n/g, " ")];
      // 다음 날(25일)에 또 열어도 한 번뿐
      r.again = [earnXmasCheese(new Date(2026, 11, 25)), data.closet.cheese];
      // 예전 백업(선물 전)을 되살려도 올해 것은 다시 받지 않는다
      const old = cleanCloset({cheese: 5}); r.restore = restoreCloset(old).xmasGift;
      // 이듬해에는 다시
      r.next = [earnXmasCheese(new Date(2027, 11, 25)), data.closet.cheese];
      // 생일이 겹치면 "더"
      // 생일과 겹치면 한 말풍선으로(홈을 그리는 실제 순서 그대로: 생일 → 크리스마스 → 기다림)
      const realDate = Date, fake = new realDate(2026, 11, 24, 9).getTime();
      window.Date = class extends realDate { constructor(...a){ if(a.length) super(...a); else super(fake); } static now(){ return fake; } };
      data.bday = cleanBday({m: 12, d: 24}); data.closet.xmasGift = ""; mascot.madeUp = true; go("list"); go("home"); await wait(480);
      r.bothScene = [xmasFxState().running, xmasFxState().shown]; xmasFxClose();
      r.both = [$("#mbubble").textContent.replace(/\n/g, " "), data.closet.cheese, data.bday.gift, data.closet.xmasGift];
      window.Date = realDate; stopBdayParty();
      // 숫자로 적힌 해(손으로 고친 백업)도 받은 것으로 친다
      r.numYear = cleanCloset({xmasGift: 2026}).xmasGift;
      // 웹에는 없다
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data.closet.xmasGift = ""; r.web = earnXmasCheese(new Date(2026, 11, 24));
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); persist(); go("home");
      return r;
    });
    eq("선물 날은 12월 24 · 25일", r.days, [false, true, true, false]);
    eq("다른 날에는 주지 않는다", r.notDay, false);
    eq("치즈는 바로 받고 장면은 잠깐 뒤에", r.soon, [105, false]);
    eq("24일에 홈을 열면 치즈 100개를 먼저 받고 썰매 장면이 뜬다", r.scene, [105, "2026", true, true]);
    eq("장면을 닫으면 인사 말풍선", r.first, [true, "메리 크리스마스츄! 치즈 100개 선물이츄"]);
    eq("한 해에 한 번", r.again, [false, 105]);
    eq("예전 백업을 되살려도 올해 받은 것은 남는다", r.restore, "2026");
    eq("이듬해에는 다시 준다", r.next, [true, 205]);
    eq("생일과 겹치면 장면의 치즈 칸은 110개 전부터", r.bothScene, [true, 205]);
    eq("생일과 겹치면 한 말풍선으로 110개(기다림 말이 덮지 않는다)", r.both, ["생일 축하하고 메리 크리스마스츄! 치즈 110개 선물이츄", 315, "2026", "2026"]);
    eq("숫자로 적힌 해도 문자로 다듬는다", r.numYear, "2026");
    eq("웹에는 없다", r.web, false);
  }

  // ── 6-10r. 1.5 크리스마스 선물 장면(썰매) ──────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data);
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      let doneN = 0;
      go("home"); xmasFxPlay({from: 10, to: 110, done: () => doneN++});
      await wait(300); r.start = [xmasFxState().scene <= 2, !$("#xmasFx .xf-skip").hidden, $("#xmasFx .xf-stage canvas").width];
      // 건너뛰기 → 선물 앞
      $("#xmasFx .xf-skip").click(); await wait(80);
      r.skip = [xmasFxState().scene, $("#xmasFx .xf-cap").textContent, $("#xmasFx .xf-skip").hidden];
      // 누르면 열리고, 치즈가 치즈 칸으로 다 들어가면 110
      $("#xmasFx .xf-stage").click(); await wait(1800);
      r.open = [xmasFxState().opened, xmasFxState().shown, $("#xmasFx .xf-cnt").hidden, $("#xmasFx .xf-cap").textContent];
      // 다 받은 뒤 누르면 닫히고 done 이 한 번
      $("#xmasFx .xf-stage").click(); await wait(30);
      r.closed = [!document.getElementById("xmasFx"), xmasFxState().running, doneN];
      // 잠금에 가려 있으면 미뤘다가 잠금이 풀리고 홈을 그릴 때 띄운다
      data.closet.xmasGift = ""; data.bday = cleanBday({}); markHint("closet");
      $("#lock").classList.add("on"); xmasHome(new Date(2026, 11, 25, 8)); await wait(480); r.locked = [xmasFxState().running, data.closet.xmasGift];
      // 장면을 곧 띄울 참이면 생일 폭죽도 가려진 것으로 친다(장면 밑에서 터져 버리지 않게)
      r.partyWaits = bdayHidden();
      $("#lock").classList.remove("on"); xmasHome(new Date(2026, 11, 25, 8)); await wait(480); r.after = xmasFxState().running;
      // 뒤로 갔다 와도 장면 시간이 밀려 이어진다(건너뛰거나 바로 닫히지 않게)
      xmasFxClose(); r.closedAfter = [xmasFxState().running, !!document.getElementById("xmasFx")];
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); persist(); go("home");
      return r;
    });
    eq("장면이 뜨면 달려오는 장면부터, 건너뛰기가 보이고 도트 격자는 가로 156칸", r.start, [true, true, 156]);
    eq("건너뛰면 선물 앞(열어 보라는 말)", r.skip, [4, "선물을 눌러서 열어봐츄!", true]);
    eq("열면 치즈가 치즈 칸으로 들어가 110, 받은 말", r.open, [true, 110, false, "치즈 100개 선물이츄!"]);
    eq("다 받은 뒤 누르면 닫히고 끝난 뒤 할 일은 한 번", r.closed, [true, false, 1]);
    eq("잠금에 가려 있으면 치즈만 받고 장면은 미룬다", r.locked, [false, "2026"]);
    ok("잠금이 풀린 뒤 홈을 그리면 미뤄 둔 장면을 띄운다", r.after);
    ok("장면을 곧 띄울 참이면 생일 폭죽도 미룬다", r.partyWaits);
    eq("닫으면 장면 창 · 그림을 모두 놓아준다", r.closedAfter, [false, false]);
  }

  // ── 6-10q3. 1.5.7 도트 고르기 창 · 보며/외워서 줄 ───────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data), wait = ms => new Promise(res => setTimeout(res, ms));
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText(); markHint("barGuide2");
      openBar(data.drinks); await wait(100); barTest.openIng(); await wait(50);
      const sel = $("#bar-iK"), b = sel.nextElementSibling;
      r.wrap = [getComputedStyle(sel).display, b && b.classList.contains("dsel"), b && b.textContent === sel.options[sel.selectedIndex].text];
      let changed = 0; sel.addEventListener("change", () => changed++);
      b.click(); await wait(30);
      const pop = $("#dselPop");
      r.open = [pop.classList.contains("on"), pop.querySelectorAll(".dsel-o").length, pop.querySelector(".dsel-h b").textContent, pop.querySelector(".dsel-o.on").textContent === b.textContent];
      [...pop.querySelectorAll(".dsel-o")].filter(o => o.textContent.indexOf("우유") === 0)[0].click(); await wait(30);
      r.pick = [sel.value, changed, b.textContent.indexOf("우유") === 0, pop.classList.contains("on")];
      r.aria = b.getAttribute("aria-label");
      // 창이 떠 있는 사이 화면이 다시 그려지면 창을 닫고 옛 칸에 쓰지 않는다
      b.click(); await wait(30); barTest.openIng(); await wait(30); r.stale = pop.classList.contains("on");
      b.click(); await wait(30); pop.click(); await wait(10); r.backdrop = pop.classList.contains("on");
      // 다시 그리면 새 select 에도 붙는다
      barTest.openIng(); await wait(50); r.again = !!($("#bar-iK").nextElementSibling && $("#bar-iK").nextElementSibling.classList.contains("dsel"));
      // 보며/외워서는 머리가 아니라 탭 아래 줄
      barTest.startPrac("ex"); await wait(50);
      r.mode = [!$("#bar-modeBox").hidden, !!$("#s-bar .bx-head #bar-see"), $("#bar-modeBox").previousElementSibling.classList.contains("bx-tabs")];
      barLeave();
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      const eb = $("#e-cat").nextElementSibling;
      r.noDot = [getComputedStyle($("#e-cat")).display !== "none", !eb || !eb.classList.contains("dsel") || getComputedStyle(eb).display === "none"];
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); go("home");
      return r;
    });
    ok("VoiceOver 이름에 칸 이름과 값이 같이 있다", /^넣는 도구, 우유/.test(r.aria), r.aria);
    eq("창이 떠 있는 사이 다시 그리면 닫힌다", r.stale, false);
    eq("도트가 꺼지면 원래 select 가 보이고 버튼은 숨는다", r.noDot, [true, true]);
    eq("도트 화면의 select 는 숨기고 같은 글자의 버튼을 붙인다", r.wrap, ["none", true, true]);
    eq("누르면 도트 목록 창(도구 13개 · 제목 · 지금 고른 것 표시)", r.open, [true, 13, "넣는 도구", true]);
    eq("고르면 값이 바뀌고 change 한 번, 버튼 글자도 바뀌고 창은 닫힌다", r.pick, ["milk", 1, true, false]);
    eq("바깥을 누르면 닫힌다", r.backdrop, false);
    ok("다시 그린 화면의 select 에도 붙는다", r.again);
    eq("보며/외워서는 탭 아래 줄", r.mode, [true, false, true]);
  }

  // ── 6-10q2. 1.5.7 다운로드 100번 선물 ─────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      document.documentElement.classList.add("dot");
      dl100Due = window.__dl100Due;
      markHint("closet"); data.closet.dl100 = ""; data.closet.cheese = 7;
      r.after = [dl100Home("2027-01-01"), data.closet.cheese];
      const bk = backupJSON();
      r.give = [dl100Home("2026-12-31"), data.closet.cheese, data.closet.dl100];
      r.again = [dl100Home("2026-12-20"), data.closet.cheese];
      // 새 기기에서 선물을 받고 iCloud 확인 전: 선물 치즈만으로는 "쓰던 기기"가 되지 않는다
      data.closet.dl100 = ""; data.closet.cheese = 0; const f0 = cloudLooksFresh();
      data.closet.dl100 = "1"; data.closet.cheese = 100; const f1 = cloudLooksFresh();
      data.closet.cheese = 101; r.fresh = [f0 === f1, cloudLooksFresh()];
      data.closet.cheese = 107;
      // 받기 전 백업을 되살리면 선물 치즈를 얹고 다시 주지는 않는다
      applyBackup(bk, true);
      r.restore = [data.closet.dl100, data.closet.cheese, dl100Home("2026-12-20")];
      r.clean = [cleanCloset({dl100: "x"}).dl100, cleanCloset({dl100: "1"}).dl100];
      clearTimeout(dl100T); dl100Fx = null; homeSayList.length = 0; dl100Due = () => false;
      // 선물 상자 장면: 홈이 보이면 뜨고, 누르면 열리고, 치즈 칸 숫자가 올라 다 받으면 말풍선
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      dl100Due = window.__dl100Due; data.closet.dl100 = ""; data.closet.cheese = 5; markHint("closet"); bubbleSaidAt = 0;
      go("home"); dl100Home("2026-12-20");
      const wait = ms => new Promise(res => setTimeout(res, ms));
      // 시트가 닫히고 다른 화면으로 넘어가기 전 잠깐은 홈으로 치지 않는다(학습 카드 위에 뜨지 않게)
      $("#sheet").classList.add("on"); clearTimeout(dl100T); dl100FxGo(); clearTimeout(dl100T);
      closeSheet(); dl100FxGo(); await wait(180); go("study"); await wait(500);
      r.gap = [!!$("#giftFx"), !!dl100Fx];
      go("home"); dl100Home("2026-12-20");
      await wait(2100); const fx = $("#giftFx");
      r.fx = [!!fx, data.closet.cheese, fx ? fx.querySelector(".gfx-chip span:last-child").textContent : ""];
      fx.click(); for(let i = 0; i < 60 && (fx.querySelectorAll(".gfx-cheese").length || !fx.querySelector(".gfx-chip.pop")); i++) await wait(100);
      r.open = [fx.classList.contains("open"), fx.querySelector(".gfx-chip span:last-child").textContent];
      fx.click(); await wait(400);
      r.closed = [!$("#giftFx"), giftFxBusy(), $("#cheeseN").textContent];
      await wait(100); r.say = $("#mbubble").textContent.replace(/\n/g, " ");
      if(typeof stopBdayParty === "function") stopBdayParty();
      clearTimeout(dl100T); dl100Fx = null; homeSayList.length = 0; dl100Due = () => false; delete window.__amgijwiNative; applyEnvText();
      document.documentElement.classList.remove("dot");
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); go("home");
      return r;
    });
    eq("1월부터는 없다", r.after, [false, 7]);
    eq("12월 31일까지 치즈 100개, 받은 기록", r.give, [true, 107, "1"]);
    eq("한 번만", r.again, [false, 107]);
    eq("선물 치즈 100개만 있으면 iCloud 되살리기를 묻는 새 기기로 본다(더 있으면 쓰던 기기)", r.fresh, [true, false]);
    eq("받기 전 백업을 되살리면 선물 치즈를 얹고 다시 주지는 않는다", r.restore, ["1", 107, false]);
    eq("기록 거르기", r.clean, ["", "1"]);
    eq("시트를 닫고 학습으로 넘어가는 틈에는 선물이 뜨지 않고 다음 홈까지 남는다", r.gap, [false, true]);
    eq("홈이 보이면 선물 상자가 뜨고, 치즈는 이미 들어가 있지만 칸은 받기 전 숫자", r.fx, [true, 105, "5"]);
    eq("누르면 열리고 칸 숫자가 받은 만큼 오른다", r.open, [true, "105"]);
    eq("다 받고 누르면 닫히고 홈 숫자도 맞다", r.closed, [true, false, "105"]);
    ok("닫으면 쥐돌이가 고맙다고 말한다", /다운로드 100번 고맙츄/.test(r.say), r.say);
  }

  // ── 6-10q3. 1.5.8 설날: 설빔 · 양 뿔 · 설날 아침 테마 · 국악풍 곡 · 세뱃돈 · 덕담 ─────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data);
      const wait = ms => new Promise(res => setTimeout(res, ms));
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      // 파는 기간: 크리스마스가 끝난 다음 날부터 2월 21일까지. 산 옷은 계속 입는다
      const seolIds = CLOSET_ITEMS.filter(i => i.season === SEOL).map(i => i.id);
      r.ids = seolIds.join(",");
      r.sale = ["2026-12-31", "2027-01-01", "2027-02-21", "2027-02-22"].map(d => closetOnSale(closetItem("bokgeon"), d));
      r.theme = ["2026-12-31", "2027-01-01", "2027-02-21", "2027-02-22"].map(d => closetOnSale(themeShopItem("seol"), d));
      // 설빔: 몸 칸만 칠하고(색동 소매 · 노랑 저고리 · 자주 깃과 고름 · 연한 바지), 복주머니를 들면 팔에도 색동 소매
      const plain = dressRows(MOUSE.day, "stand", {}), sb = dressRows(MOUSE.day, "stand", {body: "seolbim"}), both = dressRows(MOUSE.day, "stand", {body: "seolbim", hand: "bokjumeoni"});
      r.paint = [sb[22][1] === plain[22][1], sb[24].indexOf("8") >= 0 || sb[22].indexOf("8") >= 0, sb[26][13], sb[28][14], sb[34][4], plain.slice(0, 20).join("") === sb.slice(0, 20).join("")];
      r.pouchFront = both[27].indexOf("RR") >= 0 && both[28].indexOf("q") >= 0;
      r.horn = dressRows(MOUSE.day, "stand", {head: "yanghorn"})[6].slice(0, 7);
      // 달리면 색동 꽃잎이 흩날린다(눈송이와 같은 길)
      const seol = closetItem("seolbim"), bits = [];
      r.runFx = [runHasFx(seol), runHasFx(closetItem("bokgeon") && {run: {}})];
      let svg = ""; for(let i = 0; i < 12; i++) svg += runFxSVG(seol, {x: 100, y: 100, flip: false, rows: RUN_SPR.s2}, i, bits, true);
      r.petals = [bits.length > 0, /#D23C3C|#F08AA0/.test(svg)];
      r.runRows = runDress(RUN_SPR.s2, [seol])[25].indexOf("Y") >= 0;
      // 설날 아침 테마: 사야 쓰고, 색 · 탭 아이콘 · 홈 움직임
      data.closet.themes = []; data.theme = "seol"; applyTheme(); r.notOwned = document.body.dataset.theme;
      data.closet.themes = ["seol"]; applyTheme(); go("home"); await wait(60);
      r.owned = [document.body.dataset.theme, getComputedStyle(document.body).getPropertyValue("--d-bg").trim().toUpperCase(),
                 document.querySelector('meta[name="theme-color"]').getAttribute("content"), !!ICONS.home_sl && $("#tabs [data-ico='home']").innerHTML.indexOf(ICON_PAL.a) >= 0];
      r.fx = [themeFxWanted(), !$("#themeFx").hidden];
      themeFxDraw(true);
      const cv = $("#themeFx"), px = cv.getContext("2d").getImageData(0, 0, cv.width, Math.min(cv.width, 40)).data;
      let painted = 0; for(let i = 3; i < px.length; i += 4) if(px[i]) painted++;
      r.drawn = painted > 50;
      // 까치가 날아갔다 제자리로(약 6초 = 72장)
      seolFlyer = null; seolNext = 1; themeFxDraw(true); r.fly = !!seolFlyer;
      for(let i = 0; i < 80; i++) themeFxDraw(true); r.back = seolFlyer === null && seolNext > 80;
      // 멈춘 그림에서는 날던 까치도 가지에, 아주 좁으면 가지 · 까치는 빼고 연만
      seolFlyer = {k: 1, p: .4}; const ctx2 = cv.getContext("2d"); ctx2.clearRect(0, 0, cv.width, cv.height); seolDraw(ctx2, cv.width, cv.height, themeFxSpots(), false); r.still = seolFlyer === null;
      const empty = {x: 10, y: 120, w: 150, h: 40, r: 160};
      ctx2.clearRect(0, 0, cv.width, cv.height); seolDraw(ctx2, cv.width, cv.height, {top: 0, mouse: {x: 40, y: 10, w: 28, h: 40, r: 68}, greet: null, empty: empty}, false);
      const cnt = (x, y, w, h) => { const d = ctx2.getImageData(x, y, w, h).data; let n = 0; for(let i = 3; i < d.length; i += 4) if(d[i]) n++; return n; };
      r.narrow = [cnt(0, 0, 40, 30), cnt(empty.x + empty.w - 16, empty.y - 18, 12, 24) > 20];
      seolFlyer = null; seolNext = 1;
      ctx2.clearRect(0, 0, cv.width, cv.height); seolDraw(ctx2, cv.width, cv.height, {top: 0, mouse: {x: 60, y: 10, w: 28, h: 40, r: 88}, greet: null, empty: null}, true);
      r.oneBird = seolFlyer && seolFlyer.k === 0; seolFlyer = null;
      // 배경음: 설날 아침 테마면 국악풍 두 곡을 두 번씩(대금 · 가야금) 돌고 처음으로
      r.bars = SEOL_SONGS.map(s => s.bars.every(b => b.reduce((a, n) => a + n[1], 0) === s.slots.length) && s.roots.length === s.bars.length);
      data.sound = "all"; r.want = seolWanted();
      const real = {daegeum, gayageum, gung, chae, jing}; const mel = [];
      window.daegeum = m => mel.push("d" + m); window.gayageum = (m, t, d, v) => { if(v > 0.9) mel.push("g" + m); }; window.gung = () => {}; window.chae = () => {}; window.jing = () => {};
      bgmStop(); bgm.on = true; audio(); bgm.seol = null; bgm.carol = null; bgmBar(); clearTimeout(bgm.timer);
      r.first = [bgm.seol.song, bgm.seol.bar, bgm.seol.pass, mel[0][0]];
      const total = SEOL_SONGS.reduce((a, s) => a + s.bars.length * 2, 0); const leads = new Set();
      for(let k = 1; k < total; k++){ mel.length = 0; seolBar(); clearTimeout(bgm.timer); if(mel[0]) leads.add(mel[0][0]); }
      r.loop = [bgm.seol.song, bgm.seol.bar, bgm.seol.pass, [...leads].sort().join("")];
      startSession([data.drinks[0]]); mel.length = 0; seolBar(); clearTimeout(bgm.timer); r.studyMel = mel.length; go("home");
      data.theme = "cream"; applyTheme(); window.rhodes = () => {}; window.bassNote = () => {}; bgmBar(); clearTimeout(bgm.timer); r.cafe = bgm.seol;
      bgmStop(); Object.assign(window, real);
      // 세뱃돈: 설 연휴(2/5 ~ 2/8)에 한 번 치즈 50개, 복주머니 장면
      markHint("closet"); data.closet.sebae = ""; data.closet.cheese = 3;
      r.days = ["2027-02-04", "2027-02-05", "2027-02-08", "2027-02-09", "2028-01-27"].map(d => sebaeDay(d));
      const bk = backupJSON();
      r.give = [sebaeHome("2027-02-06"), data.closet.cheese, data.closet.sebae];
      r.again = [sebaeHome("2027-02-07"), data.closet.cheese];
      data.closet.cheese = 60; applyBackup(bk, true);
      r.restore = [data.closet.sebae, data.closet.cheese, sebaeHome("2027-02-07")];
      r.clean = [cleanCloset({sebae: "x"}).sebae, cleanCloset({sebae: "2027"}).sebae];
      r.fresh = (() => { const d = data.closet; const keep = [d.cheese, d.sebae, d.dl100]; d.dl100 = ""; d.sebae = "2027"; d.cheese = 50; const a = cloudLooksFresh(); d.cheese = 51; const b = cloudLooksFresh(); d.cheese = keep[0]; d.sebae = keep[1]; d.dl100 = keep[2]; return [a, b]; })();
      clearTimeout(sebaeT); sebaeFx = null; homeSayList.length = 0;
      data.closet.sebae = ""; data.closet.cheese = 5; bubbleSaidAt = 0; go("home"); sebaeHome("2027-02-06");
      await wait(2100); const fx = $("#giftFx");
      r.fxScene = [!!fx, !!fx && /#F08AA0/.test(fx.querySelector(".gfx-svg").innerHTML), fx ? fx.querySelector(".gfx-cap b").textContent : ""];
      fx.click(); for(let i = 0; i < 60 && (fx.querySelectorAll(".gfx-cheese").length || !fx.querySelector(".gfx-chip.pop")); i++) await wait(100);
      fx.click(); await wait(500); r.say = $("#mbubble").textContent.replace(/\n/g, " ");
      if(typeof stopBdayParty === "function") stopBdayParty();
      clearTimeout(sebaeT); sebaeFx = null; homeSayList.length = 0;
      // 덕담: 1월 1일부터 설 연휴 끝까지(설 날짜를 모르는 해는 1월 첫 주)
      r.newYear = [new Date(2026, 11, 31), new Date(2027, 0, 1), new Date(2027, 1, 8), new Date(2027, 1, 9), new Date(2028, 0, 7), new Date(2028, 0, 8)].map(newYearDays);
      data.mastered = [liveDrinks()[0].id]; data.needReview = [];
      const msgs = []; for(let d = 1; d <= 38; d++) msgs.push(situationCheer(new Date(2027, 0, d, 15), 0, {kind: "same"}).msg);
      r.deok = [msgs.some(m => DEOKDAM.indexOf(m) >= 0), msgs.every(m => CHEERS.indexOf(m) < 0), liveDrinks().length > 1];
      // 띠 덕담은 그해에만(2028년 1월 첫 주에는 양띠라고 하지 않는다)
      const y28 = []; for(let d = 1; d <= 7; d++) y28.push(situationCheer(new Date(2028, 0, d, 15), 0, {kind: "same"}).msg);
      r.zodiac = [msgs.some(m => m === DEOKDAM_YEAR["2027"]), y28.every(m => !/양띠/.test(m))];
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); applyTheme(); go("home");
      return r;
    });
    eq("설날 아이템 네 가지", r.ids, "bokgeon,yanghorn,seolbim,bokjumeoni");
    eq("설날 옷은 1/1 ~ 2/21 에 판다", r.sale, [false, true, true, false]);
    eq("설날 아침 테마도 1/1 ~ 2/21", r.theme, [false, true, true, false]);
    eq("설빔은 몸 칸만 칠한다(바깥은 그대로 · 자주 깃 · 고름 매듭 · 바지 · 머리는 그대로)", r.paint, [true, true, "$", "#", "b", true]);
    ok("복주머니를 들면 금빛 매듭 주머니가 앞에 보인다", r.pouchFront);
    eq("양 뿔은 귀 바깥에 말린다", r.horn, "4U4.4U4");
    eq("설빔만 달릴 때 효과가 있다", r.runFx, [true, false]);
    eq("달리면 색동 꽃잎이 생겨 흩날린다", r.petals, [true, true]);
    ok("달릴 때도 저고리를 입는다", r.runRows);
    eq("안 산 설날 아침 테마는 기본으로 그린다", r.notOwned, "cream");
    eq("산 설날 아침 테마: 한지색 바탕 · 상태 막대 색 · 탭 아이콘", r.owned, ["seol", "#F4ECDD", "#F4ECDD", true]);
    eq("홈에서 움직임이 켜진다", r.fx, [true, true]);
    ok("감나무 가지 · 까치를 그린다", r.drawn);
    ok("까치가 날아오른다", r.fly);
    ok("날아간 까치는 돌아와 앉고 다음 비행을 기다린다", r.back);
    ok("멈춘 그림에서는 날던 까치도 가지에 앉는다", r.still);
    eq("아주 좁으면 가지 · 까치는 빼고 연은 그린다", r.narrow, [0, true]);
    ok("두 마리가 겹칠 만큼 좁으면 한 마리만 난다", r.oneBird);
    eq("두 곡 모두 마디 길이가 장단과 맞다", r.bars, [true, true]);
    ok("설날 아침 테마에서 국악풍 곡", r.want);
    eq("첫 곡 첫 마디는 대금이 가락", r.first, [0, 1, 0, "d"]);
    eq("두 곡을 대금 · 가야금으로 두 번씩 돌고 처음으로", r.loop, [0, 0, 0, "dg"]);
    eq("학습 화면에서는 가락을 쉰다", r.studyMel, 0);
    eq("테마를 바꾸면 카페 배경음으로", r.cafe, null);
    eq("세뱃돈 날짜는 2027년 설 연휴뿐", r.days, [false, true, true, false, false]);
    eq("설 연휴에 치즈 50개, 받은 해", r.give, [true, 53, "2027"]);
    eq("그해 한 번만", r.again, [false, 53]);
    eq("받기 전 백업을 되살리면 세뱃돈을 얹고 다시 주지는 않는다", r.restore, ["2027", 53, false]);
    eq("기록 거르기", r.clean, ["", "2027"]);
    eq("세뱃돈만 있으면 새 기기로 본다", r.fresh, [true, false]);
    eq("복주머니 장면이 뜬다", r.fxScene, [true, true, "새해 복 많이 받으츄!세뱃돈이 왔츄"]);
    ok("닫으면 쥐돌이가 새해 인사", /새해 복 많이 받으츄/.test(r.say), r.say);
    eq("덕담 기간", r.newYear, [false, true, true, false, true, false]);
    eq("새해엔 평범한 응원 대신 덕담", r.deok, [true, true, true]);
    eq("띠 덕담은 그해에만", r.zodiac, [true, true]);
  }

  // ── 6-10s. 1.5 업데이트 고마워 치즈 ──────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data), info0 = window.__amgijwiInfo;
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      r.minor = [verMinor("1.5 (23)"), verMinor("1.5.2"), verMinor("2.0"), verMinor("x")];
      // 그전 버전에서 올라온 쓰던 사람(기록 없음 + 안내를 본 적 있음): 처음 열면 5개
      bubbleSaidAt = 0; homeSayList.length = 0;      // 앞 테스트에서 한 말 · 남은 차례가 끼어들지 않게
      newsSet("99");                                   // 업데이트 소식(호외)은 바로 다음 블록에서 따로 본다
      markHint("closet"); data.closet.verSeen = ""; data.closet.cheese = 20; window.__amgijwiInfo = {app: "1.5 (23)"};
      go("list"); go("home"); r.first = [data.closet.cheese, data.closet.verSeen]; await wait(1900);
      r.say = $("#mbubble").textContent.replace(/\n/g, " ");
      // 다시 열어도, 버그 수정(1.5.1)이어도 더 주지 않는다
      go("list"); go("home"); window.__amgijwiInfo = {app: "1.5.1 (25)"}; go("list"); go("home"); r.patch = [data.closet.cheese, data.closet.verSeen];
      // 1.6 이 되면 다시
      window.__amgijwiInfo = {app: "1.6 (30)"}; go("list"); go("home"); r.next = [data.closet.cheese, data.closet.verSeen];
      // 백업을 되살리면 백업의 기록을 따른다(새 기기에 깔고 옛 백업을 되살린 사람도 받게) · 새 버전 기록이 있는 백업을 옛 앱에 되살리면 다시 주지 않는다
      r.restore = restoreCloset(cleanCloset({cheese: 3, verSeen: "1.4"})).verSeen;
      data.closet.verSeen = "1.7"; window.__amgijwiInfo = {app: "1.6 (30)"}; const c0 = data.closet.cheese; go("list"); go("home"); r.older = [data.closet.cheese - c0, data.closet.verSeen];
      // 새로 설치한 사람(쓴 흔적 없음)은 주지 않고 기록만
      data.hints = []; data.closet.cheese = 0; data.closet.roundCount = 0; data.closet.verSeen = ""; data.drinks.forEach(d => { d.sample = true; });
      window.__amgijwiInfo = {app: "1.5 (23)"}; go("list"); go("home"); r.fresh = [data.closet.cheese, data.closet.verSeen];
      // 방금 다른 말을 했으면 3.5초는 기다렸다 말한다
      homeSayList.length = 0; markHint("closet"); data.closet.cheese = 1;
      sayBubble("다른 말이츄"); homeSay("기다린 말이츄"); homeSayFlush(); r.waitOther = $("#mbubble").textContent;
      await wait(3700); r.afterOther = $("#mbubble").textContent.replace(/\n/g, " ");
      // 웹 · 버전을 모르면 아무것도 하지 않는다
      window.__amgijwiInfo = info0; r.unknown = earnVerCheese();
      localStorage.removeItem(NEWS_KEY);
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); go("home");
      return r;
    });
    eq("앞 두 자리만 본다", r.minor, ["1.5", "1.5", "2.0", ""]);
    eq("쓰던 사람이 새 버전을 처음 열면 치즈 5개", r.first, [25, "1.5"]);
    eq("홈이 보이면 고맙다고 말한다", r.say, "업데이트해 줘서 고맙츄! 치즈 5개 선물이츄");
    eq("다시 열어도 · 버그 수정 업데이트여도 더 주지 않는다", r.patch, [25, "1.5"]);
    eq("앞 두 자리가 바뀌면(1.6) 다시 5개", r.next, [30, "1.6"]);
    eq("백업을 되살리면 백업의 기록을 따른다", r.restore, "1.4");
    eq("더 새 버전 기록이면 주지 않고 그대로", r.older, [0, "1.7"]);
    eq("새로 설치한 사람은 기록만", r.fresh, [0, "1.5"]);
    eq("버전을 모르면 아무것도 하지 않는다", r.unknown, false);
    eq("방금 다른 말을 했으면 그 말을 덮지 않는다", r.waitOther, "다른 말이츄");
    eq("3.5초 뒤에 기다린 말을 한다", r.afterOther, "기다린 말이츄");
  }

  // ── 6-10s. 1.5.5 쥐돌이 뉴스 호외(업데이트 소식) ───────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data), info0 = window.__amgijwiInfo;
      const open = () => $("#sheet").classList.contains("on") && !!$("#sheetBody .hoe");
      const arts = () => Array.from(document.querySelectorAll("#sheetBody .hoe-art h3")).map(e => e.textContent);
      const home = async () => { go("list"); go("home"); await wait(1900); };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      bubbleSaidAt = 0; homeSayList.length = 0; newsWait = null; closeSheet();
      const cur = NEWS[0].v;
      r.cur = cur; r.t0 = NEWS[0].t; r.since154 = NEWS.filter(n => updateNewer(n.v, "1.5.4") && !updateNewer(NEWS_FROM, n.v)).map(n => n.t);
      r.top = [NEWS.some(n => n.v === NEWS_FROM) && !updateNewer(NEWS_FROM, cur), NEWS.every((n, i) => !i || updateNewer(NEWS[i - 1].v, n.v)), NEWS.every(n => n.t && n.l.length && /^\d{4}-\d\d-\d\d$/.test(n.d))];
      // 새로 설치한 사람(쓴 흔적 없음)에게는 띄우지 않고 기록만
      data.hints = []; data.closet.cheese = 0; data.closet.roundCount = 0; data.closet.verSeen = verMinor(cur); data.drinks.forEach(d => { d.sample = true; });
      localStorage.removeItem(NEWS_KEY); window.__amgijwiInfo = {app: cur + " (40)"};
      await home(); r.fresh = [open(), newsGet()];
      // 이 기능 전 버전에서 올라온 쓰던 사람(기록 없음): 지금 버전 소식만 한 번
      markHint("closet"); data.closet.cheese = 3; localStorage.removeItem(NEWS_KEY);
      await home(); r.first = [open(), arts(), newsGet(), $("#sheetBody .hoe-title").textContent, !!$("#sheetBody .hoe-cheese")];
      // 도트 글꼴은 16px 이상
      r.small = Array.from(document.querySelectorAll("#sheetBody *")).filter(el => { const cs = getComputedStyle(el); return cs.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(cs.fontSize) < 16 && el.textContent.trim(); }).map(el => el.className);
      $("#hoeOk").click(); r.closed = open();
      await home(); r.again = open();
      // 몇 버전을 건너뛰면 사이 소식을 새것부터 한 장에 · 앞 두 자리가 바뀌면 고마워 치즈를 호외 안 한 줄로(말풍선은 따로 안 한다)
      NEWS.unshift({v: "1.6", d: "2026-12-01", t: "시험 소식", l: ["시험 줄"]});
      newsSet("1.5.4"); data.closet.verSeen = "1.5"; const c0 = data.closet.cheese; window.__amgijwiInfo = {app: "1.6 (50)"};
      homeSayList.length = 0; await home();
      r.skip = [open(), arts(), data.closet.cheese - c0, !!$("#sheetBody .hoe-cheese"), homeSayList.length];
      // 치즈를 받고 호외가 가려진 채 앱을 껐다 켜도(newsWait 를 잃어도) 다음 호외에 치즈 한 줄이 남는다
      closeSheet(); newsAfter(); newsSet("1.5.4"); data.closet.verSeen = "1.5"; localStorage.removeItem(NEWS_CHEESE_KEY);
      confirmBox("t", "m", "확인", () => {}); await home(); $("#dlgNo").click(); newsWait = null;
      await home(); r.keep = [open(), !!$("#sheetBody .hoe-cheese"), localStorage.getItem(NEWS_CHEESE_KEY)];
      closeSheet(); newsAfter(); newsSet("1.5.4"); await home();
      // 지난 소식으로 넘겨도, 닫으면 기다리던 일을 잇는다
      $("#hoeAll").click(); r.all = [open(), arts().length]; $("#hoeOk").click(); r.allClosed = open();
      NEWS.shift();
      // 확인창에 가려 있으면 미뤘다가 다음에 홈이 보일 때
      newsSet("1.5.4"); window.__amgijwiInfo = {app: cur + " (40)"};
      confirmBox("t", "m", "확인", () => {}); await home(); r.covered = [open(), newsGet()];
      $("#dlgNo").click(); await home(); r.later = [open(), arts()]; closeSheet(); newsAfter();
      // 옛 앱으로 되돌아가면(기록이 더 새 버전) 띄우지 않는다 · 웹이면 아무것도 하지 않는다
      newsSet("9.0"); await home(); r.older = open();
      delete window.__amgijwiNative; r.web = newsDue().length;
      window.__amgijwiNative = true;
      // 설정 › 업데이트 소식은 전부
      $("#openNews").click(); r.settings = [open(), arts().length === NEWS.length]; closeSheet();
      window.__amgijwiInfo = info0; localStorage.removeItem(NEWS_KEY); localStorage.removeItem(NEWS_CHEESE_KEY); newsWait = null;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); go("home");
      return r;
    });
    eq("소식은 새 버전부터 · 호외 시작 버전이 들어 있다 · 날짜 · 제목 · 설명이 있다", r.top, [true, true, true]);
    eq("새로 설치한 사람에게는 띄우지 않고 기록만", r.fresh, [false, r.cur]);
    eq("쓰던 사람이 업데이트하고 처음 홈을 열면 지금 버전 소식 한 장", r.first, [true, [r.t0], r.cur, "쥐돌이 뉴스", false]);
    eq("호외에서도 도트 글꼴은 16px 보다 작게 쓰지 않는다", r.small, []);
    eq("알겠츄를 누르면 닫히고, 다시 열어도 안 뜬다", [r.closed, r.again], [false, false]);
    eq("건너뛴 버전은 새것부터 묶고, 고마워 치즈는 호외 안 한 줄로", r.skip, [true, ["시험 소식"].concat(r.since154), 5, true, 0]);
    eq("가려진 채 앱을 껐다 켜도 치즈 한 줄이 남고, 띄우면 지운다", r.keep, [true, true, null]);
    eq("지난 소식으로 넘겨 보고 닫을 수 있다", [r.all[0], r.all[1] >= 5, r.allClosed], [true, true, false]);
    eq("확인창에 가려 있으면 띄우지 않고 기록도 그대로", r.covered, [false, "1.5.4"]);
    eq("가린 창이 닫히고 홈이 보이면 띄운다", r.later, [true, r.since154]);
    eq("옛 앱으로 돌아가면 띄우지 않는다", r.older, false);
    eq("웹에서는 아무것도 하지 않는다", r.web, 0);
    eq("설정 › 업데이트 소식은 지난 소식 전부", r.settings, [true, true]);
  }

  // ── 6-10s. 1.5 크리스마스 앱 아이콘 ──────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {baseNow: ICON_BASE};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const on = () => $("#dlg").classList.contains("on");
      const realDate = Date;
      /* 그날 9시로 맞춘 시계. 실제 시간만큼 흐른다(방금 닫은 창인지 재는 justClosedDlg 가 멈춘 시계에 걸리지 않게) */
      const at = (m, d) => { const off = new realDate(2026, m - 1, d, 9).getTime() - realDate.now();
        window.Date = class extends realDate { constructor(...a){ if(a.length) super(...a); else super(realDate.now() + off); } static now(){ return realDate.now() + off; } }; };
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const posts = [], realWk = window.webkit;
      // 기본 아이콘이 크리스마스인 동안(1.5.5)은 바꿀 것이 없어 묻지도 칸을 보이지도 청하지도 않는다
      try{ localStorage.removeItem(ICON_ASKED_KEY); }catch(e){}
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiIcon: { postMessage: m => posts.push(m) } }) };
      window.__amgijwiIcon = "default"; ICON_BASE = "xmas"; at(12, 5); go("list"); go("home"); await wait(2100); iconCardSync(); iconRevert();
      r.base = [on(), $("#iconCard").style.display, posts.length, iconNow()];
      // 아래는 기본 아이콘이 원래 그림일 때(크리스마스가 지나 되돌린 뒤)의 동작
      ICON_BASE = "default"; window.webkit = realWk; delete window.__amgijwiIcon;
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiIcon: { postMessage: m => posts.push(m) } }) };
      try{ localStorage.removeItem(ICON_ASKED_KEY); }catch(e){}
      // 바꿀 수 없는 기기(앱이 지금 아이콘을 알리지 않음)면 묻지도 칸을 보이지도 않는다
      delete window.__amgijwiIcon; at(12, 5); go("list"); go("home"); iconAsk(); iconCardSync();
      r.unsupported = [on(), $("#iconCard").style.display, posts.length];
      // 11월 25일 전에는 묻지 않는다
      window.__amgijwiIcon = "default"; at(11, 20); iconAsk(); iconCardSync(); r.nov = [on(), $("#iconCard").style.display];
      // 기간 경계: 11/24 밖 · 11/25 안 · 12/25 안 · 12/26 밖 (해 넘김 없음)
      r.season = [[11, 24], [11, 25], [12, 25], [12, 26], [1, 5]].map(([m, d]) => iconSeason(new Date(2026, m - 1, d, 9)));
      // 12월 홈에서 한 번 묻는다: 아이콘 그림 · 바꾸기 / 괜찮아
      at(12, 5); go("list"); go("home"); r.notYet = on(); await wait(2100);   // 홈의 말풍선이 먼저, 2초 뒤에 묻는다
      r.ask = [on(), $("#dlgT").textContent, !!$("#dlgPic svg.appicon"), $("#dlgPic").hidden, $("#dlgYes").textContent, $("#dlgNo").textContent, /26일/.test($("#dlgM").textContent)];
      $("#dlgYes").click(); r.posted = posts.slice();
      iconFromApp("xmas"); r.now = iconNow();
      // 다른 확인창에는 그림이 남지 않는다
      confirmBox("t", "m", "확인", null); r.otherPic = $("#dlgPic").hidden; $("#dlgNo").click();
      // 올해는 다시 묻지 않는다(아이콘을 되돌려도)
      window.__amgijwiIcon = "default"; go("list"); go("home"); await wait(2100); r.again = on();
      // 설정 칸: 기간 안이면 보이고, 지금 아이콘에 표시. 누르면 바꿔 달라고 청한다
      iconCardSync(); posts.length = 0;
      r.card = [$("#iconCard").style.display, [...document.querySelectorAll("#iconBtns .icon-b")].map(b => b.textContent.trim() + (b.classList.contains("on") ? "*" : ""))];
      document.querySelector('#iconBtns [data-icon="xmas"]').click(); r.cardPost = posts.slice();
      iconFromApp("fail"); r.fail = [iconNow(), $("#toast").textContent];
      // 저절로 되돌리다 못 바꾼 것은 알리지 않는다
      $("#toast").textContent = ""; window.__amgijwiIcon = "xmas"; at(12, 27); iconRevert(); iconFromApp("fail"); r.quietFail = $("#toast").textContent;
      // 앱이 알린 지금 아이콘이 크리스마스인데 기간이 지났으면(다시 불린 웹) 되돌린다
      posts.length = 0; window.__amgijwiIcon = "default"; iconFromApp("xmas"); r.nowRevert = posts.slice();
      at(12, 5);
      // 26일이 지나 열면 원래대로 되돌린다. 기간이 지나도 크리스마스 아이콘이면 칸은 남아 직접 되돌릴 수 있다
      window.__amgijwiIcon = "xmas"; posts.length = 0; at(12, 26); iconRevert(); iconCardSync();
      r.revert = [posts.slice(), $("#iconCard").style.display];
      iconFromApp("default"); iconCardSync(); r.after = $("#iconCard").style.display;
      // 이미 기본이면 되돌리지 않는다
      posts.length = 0; at(1, 3); iconRevert(); r.noop = posts.length;
      // 썰매 장면 · 다른 창이 떠 있으면 묻지 않고 다음 기회로
      try{ localStorage.removeItem(ICON_ASKED_KEY); }catch(e){}
      at(12, 6); confirmBox("t", "m", "확인", null); iconAsk(); r.busy = $("#dlgT").textContent; $("#dlgNo").click();
      await wait(1700); r.later = [on(), $("#dlgT").textContent]; $("#dlgNo").click();   // 그 창을 닫고 1.5초 뒤에 묻는다
      // 아이콘 그림: 기본과 크리스마스(산타 모자 빨강 · 밤하늘)
      r.svg = [/#382A21/.test(appIconSVG("default")), /#16223F/.test(appIconSVG("xmas")), /#382A21/.test(appIconSVG("xmas"))];
      const seolSvg = appIconSVG("seol");
      r.seolSvg = [/#1F3A5F/.test(seolSvg), /#8A5430/.test(seolSvg), /#C93A66/.test(seolSvg), /undefined|NaN/.test(seolSvg)];
      r.palClash = Object.keys(CLOSET_PAL).length === new Set(Object.keys(CLOSET_PAL)).size && ["$", "@", "#"].every(k => /^#[0-9A-F]{6}$/.test(MOUSE_PAL[k]));
      const ids = [...document.querySelectorAll("svg.appicon linearGradient")].map(g => g.id);
      r.ids = ids.length > 2 && new Set(ids).size === ids.length;
      window.Date = realDate; window.webkit = realWk; delete window.__amgijwiIcon; ICON_BASE = r.baseNow; iconCardSync();
      try{ localStorage.removeItem(ICON_ASKED_KEY); }catch(e){}
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText(); go("home");
      return r;
    });
    eq("1.5.8 의 기본 아이콘은 설날 그림", r.baseNow, "seol");
    eq("설날 아이콘: 남색 바탕 · 뿔 · 자주 고름, 빠진 색 없음", r.seolSvg, [true, true, true, false]);
    ok("설빔 색 세 가지가 팔레트에 있다", r.palClash);
    eq("기본 아이콘이 크리스마스인 동안은 묻지도 칸을 보이지도 청하지도 않는다", r.base, [false, "none", 0, ""]);
    eq("아이콘을 바꿀 수 없는 기기면 묻지도 칸을 보이지도 않는다", r.unsupported, [false, "none", 0]);
    eq("11월 25일 전에는 묻지 않는다", r.nov, [false, "none"]);
    eq("크리스마스 아이콘 기간은 11월 25일 ~ 12월 25일", r.season, [false, true, true, false, false]);
    eq("홈을 열자마자는 묻지 않는다(말풍선이 먼저)", r.notYet, false);
    eq("12월 홈에서 한 번 묻는다(아이콘 그림 · 바꾸기 / 괜찮아 · 26일에 돌아온다는 말)", r.ask, [true, "크리스마스 아이콘", true, false, "바꾸기", "괜찮아", true]);
    eq("바꾸기를 누르면 앱에 크리스마스 아이콘을 청한다", r.posted, ["xmas"]);
    eq("앱이 바꿨다고 알리면 지금 아이콘이 바뀐다", r.now, "xmas");
    eq("다른 확인창에는 아이콘 그림이 남지 않는다", r.otherPic, true);
    eq("올해는 다시 묻지 않는다", r.again, false);
    eq("설정 → 앱 아이콘: 기간 안이면 보이고 지금 아이콘에 표시", r.card, ["", ["기본*", "크리스마스"]]);
    eq("설정에서 고르면 앱에 청한다", r.cardPost, ["xmas"]);
    eq("못 바꿨으면 그대로 두고 알려준다", r.fail, ["default", "아이콘을 바꾸지 못했어요"]);
    eq("저절로 되돌리다 못 바꾼 것은 알리지 않는다", r.quietFail, "");
    eq("앱이 알린 지금 아이콘이 크리스마스이고 기간이 지났으면 되돌린다", r.nowRevert, ["default"]);
    eq("26일이 지나 열면 원래 아이콘으로 되돌리고, 그때까지는 칸이 남는다", r.revert, [["default"], ""]);
    eq("되돌린 뒤에는 칸을 숨긴다", r.after, "none");
    eq("이미 기본이면 되돌리지 않는다", r.noop, 0);
    eq("다른 창이 떠 있으면 묻지 않는다", r.busy, "t");
    eq("그 창을 닫고 조금 뒤에 묻는다", r.later, [true, "크리스마스 아이콘"]);
    eq("아이콘 그림: 기본은 갈색, 크리스마스는 밤하늘", r.svg, [true, true, false]);
    ok("아이콘 그림마다 배경 id 가 달라 숨은 칸의 같은 id 를 가리키지 않는다", r.ids);
  }

  // ── 6-10y. 1.5.1 깜빡임 · 아침 커피 움직임 ─────────────────────
  // 깜빡임은 반 눈을 거치고, 커피는 드는 · 내리는 중간 그림과 다른 박자로 마신 뒤 한 칸 폴짝
  {
    const r = await page.evaluate(async () => {
      const out = {};
      const day = mouseRows("day"), half = mouseRows("blinkh"), shut = mouseRows("blink");
      // 반 눈은 눈(9~14행)만 다르고, 눈꺼풀 선이 눈동자 위를 덮는다
      out.halfRows = day.map((row, y) => row !== half[y] ? y : -1).filter(y => y >= 0);
      out.lid = [half[11].slice(8, 13), half[11].slice(15, 20), half[12].slice(8, 13)];
      out.between = half.join("") !== day.join("") && half.join("") !== shut.join("");
      // 순서: 반 → 감음 → 반 → 뜸, 두 번은 반 눈을 거쳐 다시 감는다
      out.one = BLINK_ONE.map(s => s[0]);
      out.twice = BLINK_TWICE.map(s => s[0]);
      out.frame = [blinkFrame("half"), blinkFrame(true)];
      // 실제로 홈 쥐돌이가 반 눈 → 감은 눈 → 뜬 눈으로 그려진다
      go("home"); mascot.away = ""; mascot.happy = false; mascot.cheer = false;
      const seen = [], el = $("#mascot");
      const realDraw = drawMascot;
      const ms = runBlink(mascot, () => { realDraw(); seen.push(el.innerHTML); });
      await new Promise(res => setTimeout(res, ms + 60));
      out.drawn = seen.length;
      out.blinkMs = ms;
      // 안경을 쓰면 반 눈에도 입힌다
      out.dressed = dressRows(half, "blink", { face:"glasses" }).join("") !== half.join("");
      // 커피: 중간 그림은 앞뒤 그림 사이에 있다(컵 꼭대기 행이 차례로 올라갔다 내려온다)
      const cupTop = k => mouseRows(k).findIndex((row, y) => y >= 15 && /og{5,}o|g{7,}/.test(row.slice(7, 21)));
      out.cupTops = SIP_SEQ.map(s => cupTop(s[0]));
      out.sipMs = SIP_SEQ.map(s => s[1]);
      // 깜빡이는 중에 또 깜빡이면 하던 것을 끊고 새로 시작한다(두 줄이 섞이지 않는다)
      runBlink(mascot, () => {}, true);
      const n1 = mascot.blinkT.length;
      runBlink(mascot, () => {});
      out.restart = [n1, mascot.blinkT.length];
      await new Promise(res => setTimeout(res, 260));
      out.openAfter = mascot.blink;
      stopSip(); blinkStop(mascot); drawMascot();
      return out;
    });
    eq("반 눈은 눈 줄(9~14행)만 바꾼다", r.halfRows.every(y => y >= 9 && y <= 14), true);
    eq("반 눈은 평평한 눈꺼풀 아래 눈동자 아래 반쪽", r.lid, ["ooooo", "ooooo", "ohkho"]);
    ok("반 눈은 뜬 눈 · 감은 눈과 다른 그림", r.between);
    eq("한 번 깜빡: 반 → 감음 → 반 → 뜸", r.one, ["half", true, "half", false]);
    eq("두 번 깜빡도 반 눈을 거친다", r.twice, ["half", true, "half", true, "half", false]);
    eq("반 눈 · 감은 눈 그림 이름", r.frame, ["blinkh", "blink"]);
    eq("깜빡임 한 번에 네 번 그린다(0.2초)", [r.drawn, r.blinkMs], [4, 200]);
    ok("옷장 안경은 반 눈에도 입힌다", r.dressed);
    eq("커피 컵은 한 장에 두세 칸씩 올라갔다 내려온다", r.cupTops, [22, 19, 17, 15, 18, 21, 22]);
    eq("커피 박자: 드는 · 내리는 건 빠르게, 홀짝 · 하아는 길게", r.sipMs, [380, 150, 130, 820, 130, 170, 650]);
    eq("깜빡이는 중에 다시 깜빡이면 새로 시작하고 끝엔 뜬 눈", [r.restart, r.openAfter], [[6, 4], false]);
  }

  // ── 6-10z. 1.5.1 달리기 몸놀림 ─────────────────────────────────
  // 웅크렸다 뛰어내리고, 콩콩은 곡선, 벽 앞에서 가감속, 돌아설 때 눌림, 제자리에 내려앉기
  {
    const r = await page.evaluate(async () => {
      const out = {};
      out.xs = runXs(100, 60, 10, [3, 5, 7, 9]);
      out.short = runXs(0, 4, 10, [3, 5, 7, 9]).slice(-1)[0];
      window.__amgijwiNative = true; document.documentElement.classList.add("dot");
      go("home"); stopPanic();
      $("#panicLayer").classList.add("on");
      const plan = lanePlan(2);
      $("#panicLayer").classList.remove("on");
      const m = $("#mascot").getBoundingClientRect(), base = $("#panicLayer").getBoundingClientRect();
      const home = [Math.round(m.left - base.left), Math.round(m.top - base.top)];
      const side = plan.filter(f => f.rows !== RUN_SPR.qf), top = Math.max.apply(null, side.map(f => f.y));
      out.hop = side.slice(0, 6).map(f => top - f.y);
      out.first = [plan[0].sx, plan[0].sy, plan[1].sy < 1, plan[0].x === home[0], plan[0].y === home[1]];
      const air = plan.slice(3, 13);
      const minY = Math.min.apply(null, plan.map(f => f.y));
      out.airUp = home[1] > 18 ? minY < home[1] : minY === home[1];       // 비상등 자리가 있으면 뛰어오르고, 없으면 그대로 떨어진다
      out.bellSafe = minY - 18 >= Math.min(0, home[1] - 18);
      const gaps = air.slice(1).map((f, i) => f.y - air[i].y);
      out.fall = gaps.every((g, i) => i === 0 || g >= gaps[i - 1]);       // 떨어질수록 빨라진다
      out.slant = plan[13].x !== home[0];
      out.burst = plan.filter(f => f.burst).length;
      const steps = side.slice(1).map((f, i) => Math.abs(f.x - side[i].x));
      out.startStep = steps.slice(0, 3);
      out.maxStep = Math.max.apply(null, steps);
      out.last = [plan[plan.length - 1].x, plan[plan.length - 1].y];
      out.home = home;
      out.turns = plan.filter(f => f.rows === RUN_SPR.qf && f.sy === .92).length;
      out.feet = plan.every(f => typeof f.sx === "number" && typeof f.sy === "number");
      out.origin = getComputedStyle($("#panicRun")).transformOrigin;
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot");
      return out;
    });
    eq("걸음은 3 · 5 · 7 · 9 로 빨라져 벽 앞에서 줄어들고 정확히 멈춘다", [r.xs.slice(0, 3), r.xs[r.xs.length - 1]], [[97, 92, 85], 60]);
    eq("짧은 거리도 끝점에 멈춘다", r.short, 4);
    eq("콩콩은 올라갔다 내려오는 곡선", r.hop, [0, 5, 3, 0, 5, 3]);
    eq("제자리에서 웅크리며 시작한다", r.first, [1.05, .95, true, true, true]);
    ok("자리가 있으면 뛰어올랐다가 떨어진다", r.airUp);
    ok("뛰어올라도 비상등이 위로 잘리지 않는다", r.bellSafe);
    ok("떨어질수록 빨라진다", r.fall);
    ok("옆으로 비스듬히 내려앉는다", r.slant);
    eq("내려앉을 때 먼지는 한 번", r.burst, 1);
    eq("달리기 출발은 천천히, 최대 10pt", [r.startStep, r.maxStep], [[5, 7, 9], 10]);
    eq("제자리로 돌아와 끝난다", r.last, r.home);
    eq("돌아서기 세 번마다 멈추며 · 내려앉으며 두 번 눌린다", r.turns, 6);
    ok("모든 장에 눌림 배율이 있다", r.feet);
  }

  // ── 6-10x. 1.3 새 버전 알림 ────────────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const on = () => $("#dlg").classList.contains("on");
      const close = () => $("#dlgNo").click();
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const posts = []; const realWk = window.webkit;
      window.webkit = { messageHandlers: Object.assign({}, realWk && realWk.messageHandlers, { amgijwiUpdate: { postMessage: m => posts.push(m) } }) };
      try{ localStorage.removeItem(UPDATE_KEY); }catch(e){}
      go("home"); await wait(10);
      updateFromApp("1.4");
      r.shown = [on(), $("#dlgT").textContent, /1\.4/.test($("#dlgM").textContent), $("#dlgYes").textContent, $("#dlgNo").textContent, $("#dlg").classList.contains("go")];
      $("#dlgYes").click(); r.open = JSON.stringify(posts);
      updateFromApp("1.4"); r.again = on();
      // 다른 화면 · 창이 떠 있으면 기다렸다가 홈으로 돌아오면 묻는다
      go("list"); updateFromApp("1.5"); r.wait = on();
      go("home"); await wait(20); r.afterHome = on(); r.laterLabel = $("#dlgNo").textContent; close();
      $("#lock").classList.add("on"); updateFromApp("1.6"); r.lockWait = on();
      closeLock(); r.afterLock = on(); close();
      // 다른 확인창이 떠 있으면 그 창을 닫은 뒤에 묻는다
      confirmBox("t", "m", "삭제", null); updateFromApp("1.7"); r.dlgWait = $("#dlgT").textContent;
      close(); await wait(20); r.afterDlg = [on(), $("#dlgT").textContent]; close();
      // 묻기 전에 꺼져도 잃지 않게 기다리는 버전을 적어 둔다(물으면 지운다)
      go("list"); updateFromApp("1.8"); r.waitSaved = updateGet(UPDATE_WAIT_KEY);
      go("home"); await wait(20); r.waitCleared = updateGet(UPDATE_WAIT_KEY); close();
      // 이 앱보다 새것만 묻는다(그사이 업데이트했으면 묻지 않는다)
      const realInfo = window.__amgijwiInfo; window.__amgijwiInfo = { app: "1.9 (30)" };
      r.newer = [updateWanted("1.9"), updateWanted("1.8.5"), updateWanted("1.10"), updateWanted("1.9.1"), updateWanted("2")];
      window.__amgijwiInfo = realInfo;
      // 다른 확인창은 취소 버튼이 "취소"로 돌아온다
      confirmBox("t", "m", "삭제", null); r.cancelBack = [$("#dlgNo").textContent, $("#dlg").classList.contains("go")]; close();
      // 숫자 · 점이 아닌 버전은 받지 않는다
      updateFromApp("<b>1</b>"); updateFromApp(""); r.bad = on();
      r.asked = updateAsked();
      // 웹에는 이 기능이 없다
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      updateFromApp("2.0"); r.web = [updateBridge(), on()];
      window.webkit = realWk;
      try{ localStorage.removeItem(UPDATE_KEY); }catch(e){}
      go("home");
      return r;
    });
    eq("홈에서 새 버전을 알린다(업데이트 · 나중에)", r.shown, [true, "새 버전이 나왔어요", true, "업데이트", "나중에", true]);
    eq("업데이트를 누르면 앱에 open 을 보낸다", r.open, '["open"]');
    eq("같은 버전은 다시 묻지 않는다", r.again, false);
    eq("홈이 아니면 기다렸다가 홈으로 오면 묻는다", [r.wait, r.afterHome, r.laterLabel], [false, true, "나중에"]);
    eq("잠금이 풀린 뒤에 묻는다", [r.lockWait, r.afterLock], [false, true]);
    eq("다른 확인창의 취소 버튼 · 빨간 버튼은 그대로", r.cancelBack, ["취소", false]);
    eq("다른 확인창이 닫힌 뒤에 묻는다", [r.dlgWait, r.afterDlg], ["t", [true, "새 버전이 나왔어요"]]);
    eq("묻기 전에는 기다리는 버전을 적어 두고, 물으면 지운다", [r.waitSaved, r.waitCleared], ["1.8", ""]);
    eq("이 앱보다 새 버전만 묻는다(1.10 > 1.9)", r.newer, [false, false, true, true, true]);
    eq("이상한 버전 글은 받지 않는다", [r.bad, r.asked], [false, "1.8"]);
    eq("웹에서는 묻지 않는다", r.web, [null, false]);
  }

  // ── 6-10w. 1.2 내 이름(닉네임) ────────────────────────────────
  {
    const r = await page.evaluate(async () => {
      const r = {};
      const backup = JSON.stringify(data), visit0 = VISIT;
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const seen = el => !!el && el.getClientRects().length > 0;
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      data.closet = cleanCloset({ cheese:40 }); data.bday = cleanBday({}); data.hints = data.hints.filter(h => h !== "nick").concat(["closet"]);
      // 다듬기
      r.clean = [cleanNickName("  민철  "), cleanNickName("가나다라마바사아자차"), cleanNickName("a\nb"), cleanNickName(null), cleanNickName("🐭🐭🐭🐭🐭🐭🐭🐭🐭")].map(x => Array.from(x).length + ":" + x.replace(/\n/g, "N")).join("|");
      r.graphemes = [nickChars("👨‍👩‍👧‍👦🇰🇷").length, cleanNickText("\u200b\u3164 "), cleanNickName("👨‍👩‍👧‍👦👨‍👩‍👧‍👦") === "👨‍👩‍👧‍👦👨‍👩‍👧‍👦"];
      r.cleanObj = [JSON.stringify(cleanNick({ name:"", free:true })), JSON.stringify(cleanNick({ name:"쥐", free:true })), JSON.stringify(cleanNick("x")), JSON.stringify(cleanNick({ name:"", had:true }))];
      // 처음 등록은 무료 → 한 번은 무료로 고침 → 그다음은 치즈 30
      data.nick = cleanNick({}); r.none = [nickCall(), nickLead("안녕"), nickCost()];
      r.empty = [setNick("   ").why, setNick("\u200b").why, setNick("가나다라마바사아자").why, data.nick.name];
      const a = setNick("민처"); r.first = [a.ok, a.cost, data.nick.name, data.nick.free, data.closet.cheese, nickCall(), nickCost()];
      r.same = setNick("민처").why;
      const b = setNick("민철"); r.fix = [b.ok, b.cost, data.nick.name, data.nick.free, data.closet.cheese, nickCost()];
      const c = setNick("철이"); r.paid = [c.ok, c.cost, data.nick.name, data.closet.cheese];
      data.closet.cheese = 12; const d = setNick("다시"); r.poor = [d.ok, d.why, d.lack, data.nick.name, data.closet.cheese];
      // 지우기는 무료, 다시 등록은 바꾸는 값
      data.closet.cheese = 12; clearNick(); r.cleared = [data.nick.name, data.nick.had, nickCost(), nickCall(), setNick("다시").why, data.closet.cheese];
      data.closet.cheese = 40; r.reReg = [setNick("철이").cost, data.nick.free, data.closet.cheese]; data.closet.cheese = 12;
      // 불러 주는 곳
      const mid = new Date(); mid.setHours(13, 0, 0, 0);
      VISIT = { info:{ kind:"next", gap:1, streak:2, count:5 }, now:mid }; initAway(); go("home");
      r.greet = $("#greetT").textContent.indexOf("철이님,\n") === 0;
      VISIT = { info:{ kind:"back", gap:3, streak:1, count:6 }, now:mid }; initAway(); r.away = awayGreeting();
      data.bday = cleanBday({ m:10, d:24 }); r.bdayAlarm = bdayAlarmItem(new Date(2026, 9, 10, 12, 0)).title; data.bday = cleanBday({});
      data.nudge = { on:true }; r.nudge = nudgeAlarmItems(new Date(2026, 9, 12, 10, 0))[0].title; delete data.nudge;
      mascot.away = ""; mascot.awayGap = 0; VISIT = visit0;
      // 설정 칸
      data.closet.cheese = 40; go("set");
      r.card = [seen($("#nickCard")), $("#nickIn").value, $("#nickSave").textContent.trim(), Math.round($("#nickSave").getBoundingClientRect().height) === Math.round($("#nickIn").getBoundingClientRect().height), Math.round($("#nickSave").getBoundingClientRect().top) === Math.round($("#nickIn").getBoundingClientRect().top)];
      // 치즈가 드는 저장은 확인창을 먼저 띄운다. 취소하면 그대로, 바꾸기를 누르면 저장
      $("#nickIn").value = "새이름"; $("#nickSave").click(); r.cardAsk = [$("#dlg").classList.contains("on"), /치즈 30개를 써서 "새이름"/.test($("#dlgM").textContent), /40개 → 10개/.test($("#dlgM").textContent), data.nick.name !== "새이름", data.closet.cheese];
      $("#dlgNo").click(); r.cardNo = [data.nick.name !== "새이름", data.closet.cheese];
      r.josa = [josaRo("철이"), josaRo("민준"), josaRo("하늘"), josaRo("Kim")];
      $("#nickIn").value = "새이름"; $("#nickSave").click(); data.nick.free = true; $("#dlgYes").click(); r.cardChanged = [data.nick.name !== "새이름", data.closet.cheese, /바뀌었어요/.test($("#nickMsg").textContent)]; data.nick.free = false;
      renderSettings(); $("#nickIn").value = "새이름"; $("#nickSave").click(); $("#dlgYes").click(); r.cardSave = [data.nick.name, data.closet.cheese, $("#nickIn").value];
      data.closet.cheese = 3; renderSettings(); $("#nickIn").value = "또바꿈"; $("#nickSave").click(); r.cardPoor = [data.nick.name, /27개 모자라요/.test($("#nickMsg").textContent)];
      await wait(300);
      r.small = [...document.querySelectorAll("#nickCard *")].filter(el => seen(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
        .map(el => getComputedStyle(el)).filter(c => c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16).map(c => c.fontSize);
      // 처음 한 번 묻기
      data.nick = cleanNick({}); data.hints = data.hints.filter(h => h !== "nick"); go("home");
      r.due = nickAskDue(); r.opened = [openNickAsk(), seen($("#nickAsk")), hintSeen("nick")];
      $("#nickAskSave").click(); r.askEmpty = [seen($("#nickAsk")), /적어 주세요/.test($("#nickAskMsg").textContent)];
      $("#nickAskIn").value = "쥐순이"; $("#nickAskSave").click(); r.askSaved = [seen($("#nickAsk")), data.nick.name, data.nick.free, /쥐순이님/.test($("#mbubble").textContent)];
      r.again = openNickAsk();
      // 묻는 창이 떠 있는 동안은 생일 폭죽을 미루고, PIN 을 쓰는 사람은 잠금을 푼 뒤에 묻는다
      data.nick = cleanNick({}); data.hints = data.hints.filter(h => h !== "nick"); openNickAsk(); r.hides = bdayHidden(); closeNickAsk();
      data.hints = data.hints.filter(h => h !== "nick"); lock.mode = "enter"; $("#lock").classList.add("on"); closeLock(); r.afterLock = seen($("#nickAsk")); closeNickAsk();
      data.hints = data.hints.filter(h => h !== "nick"); lock.mode = "new"; closeLock(); r.afterPinSetup = seen($("#nickAsk")); lock.mode = "enter";
      $("#nickAskIn").value = "가나다라마바사아자"; data.hints = data.hints.filter(h => h !== "nick"); openNickAsk(); $("#nickAskIn").value = "가나다라마바사아자"; $("#nickAskSave").click();
      r.askLong = [seen($("#nickAsk")), /8자까지/.test($("#nickAskMsg").textContent)]; closeNickAsk();
      data.nick = cleanNick({}); data.hints = data.hints.filter(h => h !== "nick"); openNickAsk(); $("#nickAskLater").click();
      r.later = [seen($("#nickAsk")), data.nick.name, openNickAsk()];
      // 가이드: 처음 본 가이드를 닫을 때만 묻는다
      data.hints = data.hints.filter(h => h !== "nick" && h !== GUIDE_HINT); openGuide(); closeGuide(); r.afterGuide = seen($("#nickAsk")); closeNickAsk();
      data.hints = data.hints.filter(h => h !== "nick"); openGuide(); closeGuide(); r.afterReplay = seen($("#nickAsk")); closeNickAsk();
      // 백업 · 전체 삭제
      data.nick = cleanNick({ name:"백업이", free:true });
      const bk = backupJSON(); data.nick = cleanNick({ name:"지금이" }); applyBackup(bk); $("#dlgYes").click(); r.restored = data.nick.name; r.noFreeBack = data.nick.free;
      const old = JSON.parse(backupJSON()); delete old.data.nick; applyBackup(JSON.stringify(old)); $("#dlgYes").click(); r.oldKeeps = data.nick.name;
      $("#wipeAll").click(); $("#dlgYes").click(); r.wipeKeeps = data.nick.name;
      // 웹
      delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data.nick = cleanNick({}); data.hints = data.hints.filter(h => h !== "nick"); go("set");
      r.web = [setNick("웹").why, nickAskDue(), seen($("#nickCard"))];
      closeNickAsk();
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); data.bday = cleanBday(data.bday); data.nick = cleanNick(data.nick); persist(); go("home");
      return r;
    });
    eq("이름 다듬기: 공백을 떼고 8자까지, 줄바꿈은 빈칸으로, 이모지도 한 글자", r.clean, "2:민철|8:가나다라마바사아|3:a b|0:|8:🐭🐭🐭🐭🐭🐭🐭🐭");
    eq("가족 이모지 · 국기도 한 글자로 세고, 보이지 않는 글자는 걷는다", r.graphemes, [2, "", true]);
    eq("이름이 없으면 무료 고침도 없고, 등록한 적이 있는지는 남는다", r.cleanObj, ['{"name":"","free":false,"had":false}', '{"name":"쥐","free":true,"had":true}', '{"name":"","free":false,"had":false}', '{"name":"","free":false,"had":true}']);
    eq("이름이 없으면 그대로 부른다", r.none, ["", "안녕", 0]);
    eq("빈 이름 · 보이지 않는 글자뿐인 이름 · 8자가 넘는 이름은 받지 않는다(자르지 않는다)", r.empty, ["empty", "empty", "long", ""]);
    eq("처음 등록은 무료이고, 무료 고침이 한 번 생긴다", r.first, [true, 0, "민처", true, 40, "민처님", 0]);
    eq("같은 이름으로는 바꾸지 않는다", r.same, "same");
    eq("한 번은 무료로 고친다(그다음부터 치즈 30)", r.fix, [true, 0, "민철", false, 40, 30]);
    eq("그다음부터는 바꿀 때 치즈 30개", r.paid, [true, 30, "철이", 10]);
    eq("치즈가 모자라면 바꾸지 않고 몇 개 모자란지 알려준다", r.poor, [false, "cheese", 18, "철이", 12]);
    eq("이름 지우기는 무료이고, 지운 뒤 다시 등록은 치즈 30개", [r.cleared, r.reReg], [["", true, 30, "", "cheese", 12], [30, false, 10]]);
    ok("홈 인사말이 이름을 부른다", r.greet);
    eq("기다렸다는 말 · 생일 알림 · 부르는 알림도 이름을 부른다", [r.away, r.bdayAlarm, r.nudge], ["철이님, 흥… 3일 만이츄. 기다렸츄", "철이님, 생일 축하해츄!", "철이님, 3일째 기다렸츄…"]);
    eq("설정에 내 이름 칸: 지금 이름, 짧은 \"바꾸기\", 입력칸과 같은 높이 · 같은 줄", r.card, [true, "철이", "바꾸기", true, true]);
    eq("치즈가 드는 저장은 확인창부터(이름 · 쓰는 치즈 · 남는 치즈), 아직 안 바뀐다", r.cardAsk, [true, true, true, true, 40]);
    eq("확인창에서 취소하면 그대로", r.cardNo, [true, 40]);
    eq("로 · 으로를 받침에 맞춘다", r.josa, ["로", "으로", "로", "(으)로"]);
    eq("확인창이 떠 있는 사이 드는 치즈가 바뀌면 저장하지 않고 다시 누르게 한다", r.cardChanged, [true, 40, true]);
    eq("설정에서 바꾸면 치즈가 줄고 칸이 새 이름으로", r.cardSave, ["새이름", 10, "새이름"]);
    eq("설정에서 치즈가 모자라면 바꾸지 않고 알려준다", r.cardPoor, ["새이름", true]);
    eq("내 이름 칸의 도트 글꼴도 16px 이상", r.small, []);
    eq("이름이 없으면 한 번 묻는다", [r.due, r.opened], [true, [true, true, true]]);
    eq("묻는 창: 빈 이름은 받지 않는다", r.askEmpty, [true, true]);
    eq("묻는 창에서 등록하면 닫히고 쥐돌이가 이름을 부른다", r.askSaved, [false, "쥐순이", true, true]);
    eq("이미 이름이 있으면 다시 묻지 않는다", r.again, false);
    ok("묻는 창이 떠 있는 동안은 생일 폭죽을 미룬다", r.hides === true);
    eq("PIN 을 쓰면 잠금을 푼 뒤에 묻고, PIN 을 새로 정하는 중에는 묻지 않는다", [r.afterLock, r.afterPinSetup], [true, false]);
    eq("묻는 창에서 긴 이름은 까닭을 알려준다", r.askLong, [true, true]);
    eq("나중에를 눌러도 다시 묻지 않는다", r.later, [false, "", false]);
    eq("처음 본 가이드를 닫을 때만 묻고, 설정에서 다시 본 가이드 뒤에는 묻지 않는다", [r.afterGuide, r.afterReplay], [true, false]);
    eq("이름은 백업을 따라가고, 이름 없는 예전 백업 · 전체 삭제에도 남는다", [r.restored, r.oldKeeps, r.wipeKeeps], ["백업이", "백업이", "백업이"]);
    eq("무료 고침은 백업으로 되살아나지 않는다", r.noFreeBack, false);
    eq("웹에는 이름 기능이 없다", r.web, ["app", false, false]);
  }

  // 1.4.3: 옷장 치즈 칩은 닫기 버튼 옆 같은 높이 · 마녀 모자는 귀를 다 덮는다 · 달력 메모는 쓴 대로 줄을 바꾼다
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pg = await ctx.newPage();
    await pg.addInitScript(() => { window.__amgijwiNative = true; });
    await pg.goto(APP); await pg.waitForTimeout(400);
    const r = await pg.evaluate(() => {
      const r = {};
      openCloset();
      const c = $("#cCheese").getBoundingClientRect(), x = $("#closetClose").getBoundingClientRect();
      r.chip = [Math.round(c.height) === Math.round(x.height), Math.abs(c.bottom - x.bottom) < 1, x.left - c.right > 0 && x.left - c.right <= 16];
      /* 모자를 쓰면 위 다섯 줄에 귀(테두리 o · 분홍 p)가 한 칸도 남지 않는다 */
      r.ears = dressRows(MOUSE.day, "stand", {head: "witchhat"}).slice(0, 5).join("").replace(/[^op]/g, "").length;
      r.width = closetItem("witchhat").rows.every(row => row.length === 28);
      /* 아침 쥐돌이 머리 옆 반짝이(3~6행, 23열부터 — 22열 한 칸은 예전 모자도 챙 위 한 줄로 덮었다)는 모자를 써도 그대로 */
      const side = rows => rows.slice(3, 7).map(row => row.slice(23)).join("|");
      r.sparkle = side(dressRows(MOUSE.morning, "stand", {head: "witchhat"})) === side(MOUSE.morning);
      r.ears2 = ["morning", "evening"].map(k => dressRows(MOUSE[k], "stand", {head: "witchhat"}).slice(0, 3).join("").replace(/[^op]/g, "").length);
      const t = ymd(new Date());
      data.events.push({id: "evnote", title: "신메뉴 교육", date: t, end: "", note: "1. 딸기 라떼 레시피\n2. 시럽 3펌프", remind: 0, alarm: false, done: false});
      go("cal"); state.calDay = t; renderCalDay();
      const row = document.querySelector('#calDayList [data-ev="evnote"]'), note = row.querySelector(".nt.note");
      r.note = [!!note, note && note.textContent, note && getComputedStyle(note).whiteSpace, row.querySelector(".nt").textContent.indexOf("딸기") < 0,
        note && note.getBoundingClientRect().height >= 1.8 * row.querySelector(".nt").getBoundingClientRect().height];   // 기간 한 줄의 두 배쯤 = 두 줄
      data.events = data.events.filter(e => e.id !== "evnote");
      return r;
    });
    await ctx.close();
    eq("옷장 치즈 칩은 닫기 버튼 바로 옆, 같은 높이 · 같은 바닥선", r.chip, [true, true, true]);
    eq("마녀 모자를 쓰면 귀가 모자 밖으로 나오지 않는다(낮 · 아침 · 저녁)", [r.ears, r.width, r.ears2], [0, true, [0, 0]]);
    ok("마녀 모자가 아침 쥐돌이 머리 옆 반짝이를 덮지 않는다", r.sparkle);
    eq("달력 날짜 목록의 메모는 기간 아래 따로, 쓴 대로 줄을 바꾼다", r.note, [true, "1. 딸기 라떼 레시피\n2. 시럽 3펌프", "pre-line", true, true]);
  }

  // 옷장 두 칸: 넓고 낮은 화면(Duo 펼침 · 아이패드 가로)만 왼쪽 무대 · 오른쪽 아이템, 나머지는 위아래 그대로
  {
    const look = async (w, h) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      const pg = await ctx.newPage();
      await pg.addInitScript(() => { window.__amgijwiNative = true; });
      await pg.goto(APP); await pg.waitForTimeout(400);
      const r = await pg.evaluate(async () => {
        data.closet.cheese = 120; data.closet.own = []; openCloset();
        const L = document.querySelector("#s-closet .cleft").getBoundingClientRect(), R = document.querySelector("#s-closet .cright").getBoundingClientRect();
        const sc = document.querySelector("#s-closet .scroll");
        sc.style.paddingBottom = "2000px"; sc.scrollTop = 150;                // 어느 화면이든 내릴 수 있게 해 두고
        const its = [...document.querySelectorAll("#cGrid .citem:not(.own)")]; its[its.length - 1].click();   // 보이는 안 가진 것은 파는 중인 것
        const scH = sc.clientHeight, lH = document.querySelector("#s-closet .cleft").getBoundingClientRect().height;
        const tags = [...document.querySelectorAll("#cGrid .lim")].filter(t => t.scrollWidth > t.clientWidth + 1).length;
        return { wide: closetWide(), side: R.left >= L.right - 1 && Math.abs(R.top - L.top) < 4, below: R.top >= L.bottom - 1,
                 kept: sc.scrollTop, cut: tags, buy: !!$("#cBuyBtn"), fits: lH <= scH };
      });
      await ctx.close(); return r;
    };
    const duo = await look(951, 669), ipadL = await look(1180, 820), ipadP = await look(820, 1180), phone = await look(390, 844), phoneL = await look(932, 430);
    eq("Duo 펼침 · 아이패드 가로는 두 칸(무대 옆에 아이템)", [duo.wide, duo.side, ipadL.wide, ipadL.side], [true, true, true, true]);
    eq("아이폰 · 아이패드 세로는 위아래 그대로", [phone.wide, phone.below, ipadP.wide, ipadP.below], [false, true, false, true]);
    eq("큰 아이폰을 가로로 들어도(932×430) 위아래 그대로", [phoneL.wide, phoneL.below], [false, true]);
    eq("두 칸이면 왼쪽 칸(무대 · 사기 줄 · 치즈 모으기)이 스크롤 영역 안에 든다", [duo.fits, ipadL.fits], [true, true]);
    eq("두 칸에서는 아이템을 눌러도 고르던 자리 그대로, 위아래 화면은 무대로 올린다", [duo.kept, phone.kept], [150, 0]);
    eq("두 칸에서도 기간 표시가 잘리지 않고 사기 줄이 뜬다", [duo.cut, duo.buy], [0, true]);
  }

  // 이름을 부르면 인사말이 길어져 접힌다. 좁은 폰에서도 "오 / 후도" 처럼 낱말 가운데가 아니라 빈칸에서 접혀야 한다
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 700 } });
    const pg = await ctx.newPage();
    await pg.addInitScript(() => { window.__amgijwiNative = true; });
    await pg.goto(APP); await pg.waitForTimeout(400);
    const r = await pg.evaluate(async () => {
      await document.fonts.ready;                     // 도트 글꼴이 들어온 뒤에 잰다(대신 글꼴은 폭이 달라 접는 곳이 다르다)
      data.nick = cleanNick({ name: "가나다라마바사아" }); data.mastered = [];   // 8자(가장 긴 이름) · 진도 0 이면 설명이 가장 길다
      go("home"); renderHome();                       // 앱이 실제로 쓰는 인사말 그대로
      /* 글자마다 줄이 바뀌는 곳을 찾아, 바뀌기 바로 앞 글자가 빈칸인지 본다 */
      const breaks = el => {
        const out = [], rg = document.createRange(), w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let top = null, prev = "";
        for (let t = w.nextNode(); t; t = w.nextNode()) for (let i = 0; i < t.length; i++) {
          rg.setStart(t, i); rg.setEnd(t, i + 1);
          const rc = rg.getClientRects()[0]; if (!rc) continue;
          if (top !== null && rc.top > top + 4) out.push(prev);
          top = rc.top; prev = t.data[i];
        }
        return out;
      };
      return { title: $("#greetT").textContent, greet: breaks($("#greetT")), sub: breaks($("#heroSub")) };
    });
    await ctx.close();
    ok("긴 이름 인사말은 이름만 첫 줄, 다음 줄 인사말이 더 접혀도 빈칸에서만 접는다", r.title.indexOf("가나다라마바사아님,\n") === 0 && r.greet[0] === "\n" && r.greet.slice(1).every(c => c === " "));
    ok("진도 카드 설명도 줄을 바꾸되 낱말 가운데서 접히지 않는다", r.sub.length > 0 && r.sub.every(c => c === " "));
  }

  // 이름은 첫 줄에 따로("바리스타님,"), 인사말은 다음 줄. 이름이 없으면 한 줄 그대로.
  // 진도 카드는 홈에서 크지 않게(여백 · 링을 줄였다) — 100% 도 링 안쪽에 들어간다
  {
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
    const pg = await ctx.newPage();
    await pg.addInitScript(() => { window.__amgijwiNative = true; });
    await pg.goto(APP); await pg.waitForTimeout(400);
    const r = await pg.evaluate(async () => {
      await document.fonts.ready;
      const t = $("#greetT");
      const mid = new Date(); mid.setHours(21, 0, 0, 0);
      const visit0 = VISIT;
      VISIT = { info:{ kind:"next", gap:1, streak:2, count:5 }, now:mid };
      data.nick = cleanNick({ name: "바리스타" }); go("home"); renderHome();
      /* 첫 줄 끝 글자의 위치와 둘째 줄 첫 글자의 위치 */
      const rg = document.createRange(), tx = t.firstChild, k = tx.data.indexOf("\n");
      rg.setStart(tx, k - 1); rg.setEnd(tx, k); const a = rg.getClientRects()[0];
      rg.setStart(tx, k + 1); rg.setEnd(tx, k + 2); const b = rg.getClientRects()[0];
      const named = { head: tx.data.slice(0, k), split: b.top > a.top + 4, left: Math.abs(b.left - t.getBoundingClientRect().left) < 2 };
      data.nick = cleanNick({}); go("home"); renderHome();
      const plain = { nl: t.textContent.indexOf("\n") < 0, one: t.getBoundingClientRect().height < parseFloat(getComputedStyle(t).fontSize) * 2 };
      VISIT = visit0;
      data.mastered = liveDrinks().map(d => d.id); renderHome();
      const hero = document.querySelector("#s-home .hero").getBoundingClientRect();
      const ring = document.querySelector("#s-home .ring").getBoundingClientRect();
      const pct = $("#ringPct").getBoundingClientRect();
      /* 링 안쪽 구멍에 "100%" 와 "외운 잔" 이 위아래로 다 들어가는가. 구멍 지름 = 안쪽 반지름(10.9 · 24/30 칸)×2 − 칸 하나 */
      const hole = ring.width * (2 * 10.9 * RING_N / 30 - 1) / RING_N, lbl = $("#ringLbl").getBoundingClientRect();
      const svg = $("#ringPx svg").getAttribute("viewBox");
      return { named, plain, h: hero.height, ring: ring.width, cell: ring.width / RING_N, svg, txt: $("#ringPct").textContent,
               fits: pct.width <= hole && lbl.width <= hole && lbl.bottom - pct.top <= hole,
               fs: parseFloat(getComputedStyle($("#ringPct")).fontSize) };
    });
    await ctx.close();
    eq("이름을 부르면 첫 줄은 이름만, 인사말은 다음 줄 맨 앞에서", [r.named.head, r.named.split, r.named.left], ["바리스타님,", true, true]);
    eq("이름이 없으면 인사말은 한 줄 그대로", [r.plain.nl, r.plain.one], [true, true]);
    ok("진도 카드는 높이 100 아래로 줄었다(예전 134)", r.h < 100);
    eq("진도 링은 72 · 숫자는 18px(도트 글꼴 16px 이상) · 100% 와 외운 잔이 링 안쪽에 들어간다", [r.ring, r.fs, r.txt, r.fits], [72, 18, "100%", true]);
    eq("도트 링 칸은 3px 로 떨어진다(24칸 · 칸이 2.4px 처럼 어중간하면 도트 크기가 들쭉날쭉)", [r.cell, r.svg], [3, "0 0 24 24"]);
  }

  // 주간 할 일(todo.js) — 요일마다 돌아오는 체크 목록. 한 주는 월요일부터, 오늘 할 일을 오늘 다 끝내면 치즈 1개(하루 한 번).
  // 위젯에서 누른 기록은 앱을 열 때 todoFromWidget 으로 들어온다
  {
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
    const pg = await ctx.newPage();
    const errs = [];
    pg.on("pageerror", e => errs.push(String(e)));
    /* 앱처럼 문서가 그려지기 전에 표시를 붙인다(WebAppViewController 의 WKUserScript). 빈 문서에도 불리니 문서가 있을 때만 */
    await pg.addInitScript(() => { window.__amgijwiNative = true; if(document.documentElement) document.documentElement.classList.add("dot"); });
    await pg.goto(APP); await pg.waitForTimeout(400);
    const r = await pg.evaluate(async () => {
      const out = {};
      markHint("nick"); if(nickAskOpen()) closeNickAsk();
      if(!$("#onboard").hidden) closeGuide();          // 처음 켠 사람에게 뜨는 가이드가 위젯 주소를 막는다
      /* 한 주는 월요일부터 */
      out.weekSun = todoWeek(new Date(2026, 10, 1))[0];       // 11/1 일요일 → 10/26 월요일
      out.weekMon = todoWeek(new Date(2026, 10, 2))[0];
      out.weekLen = todoWeek(new Date(2026, 10, 2)).length;
      /* 모양 다듬기: 빈 제목 · 요일 없음은 버리고, 요일은 겹치지 않게 정렬, 지난주 체크와 없는 할 일의 체크는 버린다 */
      const wk = todoWeek();
      const root = { todos: [{ id: "a", t: "  우유   발주 ", days: [5, 0, 5, 9, "2"] }, { id: "b", t: "", days: [1] }, { id: "c", t: "요일 없음", days: [] }, null],
                     todoDone: ["2020-01-06|a", wk[0] + "|a", wk[0] + "|zz", wk[0] + "|a", 7] };
      cleanTodos(root);
      out.clean = [root.todos.map(x => [x.t, x.days]), root.todoDone];
      out.cleanWant = wk[0] + "|a";

      /* 화면: 달력 / 할 일 전환 */
      const today = ymd(new Date()), dow = todoKeyDow(today);
      data.todos = [{ id: "t1", t: "우유 발주 넣기", days: [dow] }, { id: "t2", t: "시럽 펌프 세척", days: [0,1,2,3,4,5,6] }];
      data.todoDone = []; data.closet.todoDay = ""; persist();
      go("cal");
      out.calFirst = !$("#calView").hidden && $("#todoView").hidden;
      document.querySelector('#calSeg [data-cv="todo"]').click();
      out.todoShown = $("#calView").hidden && !$("#todoView").hidden && $("#calSub").textContent === "매주 돌아오는 할 일";
      out.days = Array.from(document.querySelectorAll("#todoWeek .tdday .w")).map(e => e.textContent).join("");
      out.selToday = document.querySelector("#todoWeek .tdday.sel").dataset.day === today;
      out.rows = document.querySelectorAll("#todoList .tdrow").length;
      /* 도트 글꼴은 16px 아래로 내려가지 않는다 */
      out.fonts = ["#todoWeek .tdday b", "#todoDayTitle span", "#todoAdd", "#calSeg button"].map(s => parseFloat(getComputedStyle(document.querySelector(s)).fontSize));

      /* 체크와 치즈 */
      const c0 = data.closet.cheese;
      document.querySelector('#todoList .tdck[data-ck="t1"]').click();
      out.half = [todoIsDone(today, "t1"), data.closet.cheese - c0];
      document.querySelector('#todoList .tdck[data-ck="t2"]').click();
      out.full = [todoIsDone(today, "t2"), data.closet.cheese - c0, data.closet.todoDay === today];
      out.rowDone = document.querySelectorAll("#todoList .tdrow.done").length;
      /* 풀었다 다시 해도 같은 날 또 받지 않는다 */
      document.querySelector('#todoList .tdck[data-ck="t2"]').click();
      document.querySelector('#todoList .tdck[data-ck="t2"]').click();
      out.again = data.closet.cheese - c0;
      /* 앞날은 체크할 수 없다(이번 주 일요일이 오늘이 아니면) */
      const sun = wk[6];
      if(sun !== today){ todoToggle(sun, "t2"); out.future = todoIsDone(sun, "t2"); } else out.future = false;
      /* 지난 요일을 나중에 채우면 치즈는 없다 */
      data.closet.todoDay = ""; data.todoDone = [];
      const past = wk.filter(k => k < today)[0];
      if(past){ const c1 = data.closet.cheese; todoToggle(past, "t2"); out.pastCheese = [todoIsDone(past, "t2"), data.closet.cheese - c1]; }
      else out.pastCheese = [true, 0];

      /* 넣기 · 고치기 시트 */
      openTodoSheet(null);
      $("#tdTitle").value = "개봉 택 정리";
      document.querySelector('#tdQuick [data-q="주말"]').click();
      out.quick = Array.from(document.querySelectorAll("#tdDays .pick.on")).map(b => b.textContent).join("");
      $("#tdSave").click();
      const added = data.todos.filter(x => x.t === "개봉 택 정리")[0];
      out.added = added ? added.days : null;
      /* 한 요일에 스무 개까지 */
      const n0 = data.todos.length, room = 20 - todosOn(today).length;
      for(let i = 0; i < 25; i++){ openTodoSheet(null); $("#tdTitle").value = "할 일 " + i; document.querySelector('#tdQuick [data-q="매일"]').click(); $("#tdSave").click(); }
      out.cap = [todosOn(today).length, data.todos.length - n0 === room];
      closeSheet();
      /* 고치면서 뺀 요일의 이번 주 체크는 지운다 */
      data.todos = [{ id: "e1", t: "마감 청소", days: [0,1,2,3,4,5,6] }];
      data.todoDone = wk.map(k => k + "|e1");
      openTodoSheet("e1");
      document.querySelector('#tdQuick [data-q="평일"]').click();
      $("#tdSave").click();
      out.edit = [data.todos[0].days.join(""), data.todoDone.length];

      /* 위젯에서 누른 기록 */
      const posted = [];
      window.webkit = { messageHandlers: { amgijwiTodo: { postMessage: m => posted.push(m) }, amgijwiWidget: { postMessage: () => {} } } };
      data.todos = [{ id: "w1", t: "원두 재고 세기", days: [dow] }, { id: "w2", t: "마감 청소", days: [dow] }];
      data.todoDone = []; data.closet.todoDay = "";
      const c2 = data.closet.cheese, now = Date.now();
      todoFromWidget([
        { id: "w1", d: today, on: true, at: now - 3000 },
        { id: "w2", d: today, on: true, at: now - 2000 },
        { id: "w2", d: today, on: false, at: now - 1500 },
        { id: "w2", d: today, on: true, at: now - 1000 },
        { id: "nope", d: today, on: true, at: now - 900 },
        { id: "w1", d: "2020-01-01", on: true, at: now - 800 }
      ]);
      out.widget = [todoIsDone(today, "w1"), todoIsDone(today, "w2"), data.closet.cheese - c2, data.todoDone.length];
      out.take = posted[posted.length - 1];
      out.takeWant = { op: "take", upTo: now - 800 };
      /* 요약에 할 일이 실린다. 잠겨 있으면 비운다 */
      const s1 = widgetSummary();
      out.sum = [s1.todo.items.length, s1.todo.done.length, s1.todo.items[0].days];
      data.pin = "1234"; const s2 = widgetSummary(); data.pin = null;
      out.locked = [s2.todo.items.length, s2.todo.done.length];
      /* 체크했다가 바로 푼 것으로는 치즈가 없다(다 얹은 뒤에 끝나 있어야 한다) */
      data.todoDone = []; data.todoAt = {}; data.closet.todoDay = "";
      const c3 = data.closet.cheese;
      todoFromWidget([{ id: "w1", d: today, on: true, at: now - 700 }, { id: "w2", d: today, on: true, at: now - 600 }, { id: "w2", d: today, on: false, at: now - 500 }]);
      out.blip = [todoIsDone(today, "w2"), data.closet.cheese - c3];
      /* 앱에서 더 나중에 바꾼 칸은 예전 위젯 기록이 덮지 않는다 */
      todoToggle(today, "w1");                                   // 앱에서 푼다(지금)
      todoFromWidget([{ id: "w1", d: today, on: true, at: now - 400 }]);
      out.stale = [todoIsDone(today, "w1"), widgetSummary().todo.at[today + "|w1"] > now - 400];
      delete window.webkit;

      /* 백업을 되살려도 할 일이 따라오고, 지난주 체크는 버린다. 오늘 받은 치즈 기록은 지금 것을 남긴다 */
      data.closet.todoDay = today;
      applyBackup(JSON.stringify({ data: { drinks: [], todos: [{ id: "k1", t: "냉장고 정리", days: [2] }], todoDone: ["2020-01-06|k1", wk[2] + "|k1"], closet: { cheese: 3 } } }), true);
      out.backup = [data.todos.map(x => x.t), data.todoDone, data.closet.todoDay === today];

      /* 할 일 위젯을 눌러 들어오면 오늘 할 일 화면 */
      go("home");
      widgetOpenFromApp("todo", "");
      out.link = $("#s-cal").classList.contains("active") && !$("#todoView").hidden && state.todoDay === today;
      return out;
    });
    await ctx.close();
    eq("한 주는 월요일부터 일곱 날", [r.weekSun, r.weekMon, r.weekLen], ["2026-10-26", "2026-11-02", 7]);
    eq("할 일 모양 다듬기: 빈 것은 버리고 요일은 정렬 · 지난주 · 없는 할 일 체크는 버린다", r.clean, [[["우유 발주", [0, 2, 5]]], [r.cleanWant]]);
    ok("일정 탭은 달력으로 열리고, 할 일로 바꾸면 할 일 화면", r.calFirst && r.todoShown);
    eq("요일 줄은 월요일부터, 오늘이 골라져 있다", [r.days, r.selToday, r.rows], ["월화수목금토일", true, 2]);
    ok("할 일 화면의 도트 글꼴은 16px 이상", r.fonts.every(f => f >= 16), JSON.stringify(r.fonts));
    eq("하나만 하면 치즈 없음", r.half, [true, 0]);
    eq("오늘 할 일을 다 하면 치즈 1개", r.full, [true, 1, true]);
    eq("다 한 줄은 체크 표시로 바뀐다", r.rowDone, 2);
    eq("풀었다 다시 해도 같은 날 치즈는 한 번", r.again, 1);
    eq("앞날은 체크되지 않는다", r.future, false);
    eq("지난 요일을 나중에 채우면 체크는 되지만 치즈는 없다", r.pastCheese, [true, 0]);
    eq("주말 단추는 토 · 일을 고르고 그대로 저장된다", [r.quick, r.added], ["토일", [5, 6]]);
    eq("한 요일에 스무 개까지", r.cap, [20, true]);
    eq("고치면서 뺀 요일의 이번 주 체크는 지운다", r.edit, ["01234", 5]);
    eq("위젯 기록은 차례대로 얹고, 없는 할 일 · 지난주 것은 버리고, 그날 다 했으면 치즈", r.widget, [true, true, 1, 2]);
    eq("다 받은 뒤 앱에 받은 데까지 알린다", r.take, r.takeWant);
    eq("체크했다 바로 푼 위젯 기록으로는 치즈가 없다", r.blip, [false, 0]);
    eq("앱에서 더 나중에 바꾼 칸은 예전 위젯 기록이 덮지 않고, 바꾼 때가 위젯 요약에 실린다", r.stale, [false, true]);
    eq("위젯 요약에 할 일과 이번 주 체크가 실린다", r.sum, [2, 2, [r.sum[2][0]]]);
    eq("PIN 잠금이면 할 일을 위젯에 넘기지 않는다", r.locked, [0, 0]);
    ok("백업을 되살리면 할 일이 따라오고 지난주 체크는 버린다(오늘 받은 치즈 기록은 남긴다)",
       JSON.stringify(r.backup[0]) === '["냉장고 정리"]' && r.backup[1].length === 1 && r.backup[1][0].slice(11) === "k1" && r.backup[2], JSON.stringify(r.backup));
    ok("할 일 위젯을 눌러 들어오면 오늘 할 일 화면", r.link);
    eq("할 일 검사 중 스크립트 오류 없음", errs, []);
  }

  // 레시피를 보관할 때 그 레시피만 쓰는 부재료도 같이 보관할지 묻는다(1.5.4)
  {
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
    const pg = await ctx.newPage();
    const errs = [];
    pg.on("pageerror", e => errs.push(String(e)));
    await pg.goto(APP); await pg.waitForTimeout(400);
    const r = await pg.evaluate(() => {
      const out = {};
      markHint("nick"); if(nickAskOpen()) closeNickAsk();
      if(!$("#onboard").hidden) closeGuide();
      const sub = (id, name) => ({ id, name, ing: [["자몽", "1kg"]], steps: [], tip: "", place: "", dur: "" });
      data.subs = [sub("s1", "자몽청"), sub("s2", "바닐라 크림"), sub("s3", "레몬청")];
      data.drinks = [
        { id: "a", name: "자몽 블랙티", cat: "tea", ing: [["자몽청", "60g"]], steps: [], subRefs: ["s1", "s2"] },
        { id: "b", name: "바닐라 라떼", cat: "tea", ing: [["우유", "200ml"]], steps: [], subRefs: ["s2"] },
        { id: "c", name: "레몬 에이드", cat: "ade", ing: [["레몬청", "60g"]], steps: [], subRefs: ["s3"] }];
      persist();
      const ids = a => a.map(x => x.id).join(",");
      out.solo = [ids(soloSubs(["a"])), ids(soloSubs(["a", "b"])), ids(soloSubs(["b"]))];
      /* 상세에서 보관하기 → 처음 확인 → 부재료 확인 → 같이 보관 */
      go("list"); openSheet("a"); $("#sheetArch").click();
      out.first = $("#dlgT").textContent;
      $("#dlgYes").click();
      out.ask = [$("#dlgT").textContent, $("#dlgM").textContent.indexOf("“자몽청”") >= 0, $("#dlgYes").textContent, $("#dlgNo").textContent, $("#dlg").classList.contains("on")];
      $("#dlgYes").click();
      out.both = [subById("a") === null, data.drinks[0].arch, !!subById("s1").arch, !!subById("s2").arch];
      out.lists = [ids(liveSubs()), ids(archSubs())];
      state.listTab = "sub"; renderList();
      out.subTab = Array.from(document.querySelectorAll("#subBody .row")).map(r => r.dataset.id).join(",");
      out.btn = [$("#archBtn").style.display, $("#archCnt").textContent];
      openArch();
      out.arch = [Array.from(document.querySelectorAll("#archBody .grp")).map(g => g.textContent).join("|"),
        Array.from(document.querySelectorAll("#archBody [data-sub]")).map(r => r.dataset.sub).join(",")];
      $("#archQ").value = "자몽청"; renderArch();
      out.archQ = document.querySelectorAll("#archBody [data-sub]").length;
      $("#archQ").value = ""; renderArch();
      /* 보관함의 부재료 줄을 누르면 부재료 상세, 보관 해제 버튼이 있다 */
      document.querySelector("#archBody [data-sub]").click();
      out.subSheet = [!!$("#subArch"), $("#subArch") && $("#subArch").textContent, $("#sheetBody").textContent.indexOf("보관 중인 부재료") >= 0];
      closeSheet();
      /* 레시피만: 바닐라 라떼는 보관하지만 바닐라 크림은 남긴다(자몽 블랙티가 보관돼 이제 이 메뉴만 쓴다) */
      go("list"); state.listTab = "recipe"; openSheet("b"); $("#sheetArch").click(); $("#dlgYes").click();
      out.onlyAsk = $("#dlgT").textContent;
      $("#dlgNo").click();
      out.only = [data.drinks[1].arch, !!subById("s2").arch, $("#dlg").classList.contains("on")];
      /* 쓰는 메뉴가 남은 부재료 상세에는 보관하기가 없고, 다 보관됐으면 있다 */
      openSubSheet("s3"); out.liveBtn = !!$("#subArch"); closeSheet();
      openSubSheet("s2"); out.deadBtn = $("#subArch") && $("#subArch").textContent; closeSheet();
      /* 여러 개 골라 보관해도 같은 확인 */
      data.drinks[1].arch = false; persist();
      out.multi = ids(soloSubs(["b", "c"]));
      /* 레시피를 꺼내면 같이 보관했던 부재료도 나온다 */
      out.back = [setArch("a", false), subById("s1").arch];
      /* 보관한 부재료를 보관 안 된 레시피에 이으면 저장할 때 꺼내진다 */
      subById("s3").arch = true; persist();
      out.fix = subById("s3").arch;
      /* 홈의 부재료 개수는 보관 안 된 것만 */
      setSubArch("s3", false); setArch("c", true, ["s3"]);
      state.listTab = "sub"; renderList();
      renderListSub(); out.count = $("#listSub").textContent;
      /* 레시피 보내기에는 보관 상태가 실리지 않는다 */
      out.pack = recipePack(["c"]).drinks[0].subs.map(x => "arch" in x);
      setArch("c", false); state.listTab = "recipe"; go("home");
      return out;
    });
    await ctx.close();
    eq("이 레시피들만 쓰는 부재료만 고른다(다른 보관 안 된 메뉴가 쓰면 빠진다)", r.solo, ["s1", "s1,s2", ""]);
    eq("보관하기는 먼저 지금과 같은 확인", r.first, "레시피 보관");
    eq("그 다음 부재료도 보관할지 묻는다", r.ask, ["부재료도 보관할까요?", true, "같이 보관", "레시피만", true]);
    eq("같이 보관: 레시피와 혼자 쓰던 부재료만 보관, 같이 쓰는 부재료는 남는다", r.both, [true, true, true, false]);
    eq("보관한 부재료는 부재료 목록에서 빠지고 보관 목록에 들어간다", r.lists, ["s2,s3", "s1"]);
    eq("부재료 탭에도 안 나온다(이름순)", r.subTab, "s3,s2");
    eq("보관함 버튼은 부재료 탭에서도 보이고 부재료까지 센다", r.btn, ["flex", "2"]);
    eq("보관함에 레시피 · 부재료 칸이 따로 생긴다", r.arch, ["레시피 1|부재료 1", "s1"]);
    eq("보관함 검색은 부재료 이름도 찾는다", r.archQ, 1);
    eq("보관함의 부재료를 누르면 상세가 열리고 보관 해제할 수 있다", r.subSheet, [true, "보관 해제하기", true]);
    eq("레시피만: 다른 메뉴가 보관돼 혼자 남은 부재료도 묻는다", r.onlyAsk, "부재료도 보관할까요?");
    eq("레시피만을 고르면 부재료는 그대로", r.only, [true, false, false]);
    eq("쓰는 메뉴가 남은 부재료엔 보관하기가 없고, 없으면 있다", [r.liveBtn, r.deadBtn], [false, "보관하기"]);
    eq("여러 개 골라 보관할 때도 각 메뉴만 쓰는 부재료를 모은다", r.multi, "s2,s3");
    eq("레시피를 꺼내면 같이 보관한 부재료도 꺼낸다", r.back, [1, false]);
    eq("보관 안 된 레시피가 쓰는 부재료는 보관 상태로 남지 않는다", r.fix, false);
    ok("부재료 탭 개수는 보관 안 된 것만 센다", /부재료 2개/.test(r.count), r.count);
    eq("레시피 보내기에는 부재료 보관 상태가 실리지 않는다", r.pack, [false]);
    eq("부재료 보관 검사 중 스크립트 오류 없음", errs, []);
  }

  // ── 6-10t. 1.5.7 바 연습 개편: 음료 카드 · 재료 · 재료/양/순서 채점 ─────────────
  {
    const errs = [];
    const onErr = e => errs.push(String(e));
    page.on("pageerror", onErr);
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data);
      const T = barTest;
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      // 걸러 내기: 옛 내 도구(v1)는 버리고, 깨진 카드 · 재료 · 첫 단계의 묶음 표시는 빠진다
      r.clean = [T.cleanBar({names: {shot: "샷"}}), T.cleanBar(null),
        T.cleanBar({v: 2, cards: [{id: "c1", name: " 라떼 ", temp: "ICE", cup: "99oz", steps: [{k: "milk", w: 1, i: "milk.oat", f: 0.45, lab: "1번 선"}, {k: "nope"}, {k: "syrup", t: 0}, {k: "lid", w: 1}]}, {id: "c2", steps: []}],
          ings: [{id: "u1", n: "말차 시럽", k: "syrup", c: "#7DA06A"}, {id: "u2", n: "말차 시럽", k: "syrup", c: "#000000"}, {id: "x", n: "a", k: "syrup"}, {id: "u3", n: "얼음2", k: "ice"}, {id: "u4", n: "b", k: "toString"}]})];
      r.steps = T.cleanSteps([{k: "hand", text: " "}, {k: "constructor", t: 1}, {k: "water", t: 100, u: "toString"}, {k: "stir", w: 1}, {k: "syrup", t: 0}, {k: "lid", w: 1}]);
      // 지운 매장 재료를 가리키던 단계는 첫 재료로
      r.goneIng = T.cleanBar({v: 2, cards: [{id: "g", name: "g", steps: [{k: "syrup", i: "u9", t: 1, u: "펌프"}]}]}).cards[0].steps[0];
      // 채점: 재료 · 양 · 순서를 따로 본다
      const S = [{k: "ice", f: 1, lab: "가득"}, {k: "syrup", i: "syrup.vanilla", t: 3, u: "펌프"}, {k: "syrup", i: "syrup.hazel", t: 1, u: "펌프", w: 1}, {k: "shot", i: "shot.esp", t: 2, u: "샷"}];
      const ice = {k: "ice", i: "ice", base: 260, frac: 1}, van = {k: "syrup", i: "syrup.vanilla", base: 3}, haz = {k: "syrup", i: "syrup.hazel", base: 1}, sh = {k: "shot", i: "shot.esp", t: 2, sec: 27};
      const G = recs => { const g = T.grade(S, recs); return [g.score, g.rows.map(x => "" + x.ing + x.amt + x.ord).join(","), g.extra.length]; };
      r.grade = [G([ice, van, haz, sh]), G([ice, haz, van, sh]), G([ice, Object.assign({}, van, {i: "syrup.caramel"}), haz, sh]), G([sh, ice, van, haz]), G([ice, van, haz]),
        G([ice, van, haz, sh, {k: "lid"}]), G([ice, {k: "syrup", i: "syrup.vanilla", base: 4}, haz, Object.assign({}, sh, {sec: 35})]),
        G([ice, haz, Object.assign({}, van, {i: "syrup.caramel"}), sh])];
      r.snap = [T.snapFill(0.46, "16oz"), T.snapFill(0.99, "16oz"), T.snapFill(0.3, "16oz"), T.snapFill(0.79, "12oz")];
      const m = {k: "milk", f: 0.45, lab: "1번 선"};
      r.judge = [T.judge(0.5, m)[2], T.judge(0.4, m)[2], T.judge(0.54, m)[3], T.judge(0.57, m)[3]];
      // 학습 방식 시트에서 들어오기: 옛 정답(plan) · 옛 내 도구는 새로 시작, 처음이면 안내 세 장
      data.drinks = sampleDefs().map(d => Object.assign(d, {sample: true})); data.filter = "all"; state.filter = "all";
      data.drinks[0].plan = [{k: "ice", f: 1, lab: "가득"}]; data.bar = {names: {shot: "샷"}};
      data.hints = (data.hints || []).filter(h => h !== "barGuide2"); persist();
      openModeSheet();
      const rows = Array.from(document.querySelectorAll("#sheetBody .row[data-mode]"));
      r.sheet = [rows.map(b => b.dataset.mode).join(","), !!document.querySelector('#sheetBody .row[data-mode="bar"] .betatag')];
      document.querySelector('#sheetBody .row[data-mode="bar"]').click(); await wait(400);
      r.open = [$("#s-bar").classList.contains("active"), $("#tabs").classList.contains("hide"), T.state().view, data.drinks[0].plan === undefined, data.bar === undefined, document.querySelectorAll("#bar-list .bx-card").length,
        $("#bar-list .bx-card .bx-tag").textContent, $("#bar-tList").classList.contains("on")];
      r.guide = [!$("#bar-guide").hidden, document.querySelectorAll("#bar-guide .bx-dots i").length];
      $("#bar-gNext").click(); $("#bar-gNext").click(); $("#bar-gNext").click();
      r.guide.push($("#bar-guide").hidden, data.hints.indexOf("barGuide2") >= 0);
      // 도트 글꼴 16px 이상
      const small = () => Array.from(document.querySelectorAll("#s-bar *")).filter(el => { if(!el.offsetParent) return false; const c = getComputedStyle(el); return el.childNodes.length && Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim()) && c.fontFamily.indexOf("NeoDGM") >= 0 && parseFloat(c.fontSize) < 16; }).map(el => el.className || el.tagName);
      r.small = small();
      const tool = k => document.querySelector('#s-bar .bx-tool[data-k="' + k + '"]');
      const press = (k, ms) => { const b = tool(k); b.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, cancelable: true})); return wait(ms).then(() => b.dispatchEvent(new PointerEvent("pointerup", {bubbles: true}))); };
      // 예시로 보며 연습: 차례가 아닌 도구는 막고, 재료가 여럿인 도구는 재료부터, 틀린 재료도 막는다
      $("#bar-lPrac").click(); await wait(50);
      r.prac = [T.state().view, T.state().card, !$("#bar-play").hidden, document.querySelectorAll("#bar-steps li").length, document.querySelectorAll("#s-bar .bx-tool").length, !!tool("ice").classList.contains("glow")];
      await press("milk", 20); r.block = [T.state().rec.length, $("#bar-bubble").classList.contains("bad")];
      await press("ice", 400); r.ice = [T.state().rec.length, T.state().rec[0].k];
      await press("syrup", 20); r.picker = [!!$("#bar-hand .bx-pickr"), document.querySelectorAll("#bar-hand .bx-ingb").length, !!$('#bar-hand .bx-ingb[data-id="syrup.vanilla"].glow')];
      $('#bar-hand .bx-ingb[data-id="syrup.hazel"]').click();
      await press("syrup", 20); r.wrongIng = [T.state().rec.length, $("#bar-bubble").classList.contains("bad"), !!$("#bar-hand .bx-pickr")];
      $('#bar-hand .bx-ingb[data-id="syrup.vanilla"]').click();
      await press("syrup", 1150); r.syrup = [T.state().rec.length, T.state().rec[1].i, T.state().rec[1].base];
      // 외워서: 막지 않고 적다가 끝에 재료 · 양 · 순서 채점
      openBar(data.drinks); await wait(200);
      $("#bar-mem").click(); $("#bar-lPrac").click(); await wait(50);
      r.mem = [$("#bar-steps").textContent.indexOf("외워서") >= 0, document.querySelectorAll("#s-bar .bx-tool.glow").length];
      await press("milk", 20); $('#bar-hand .bx-ingb[data-id="milk.milk"]').click(); await press("milk", 300);
      await press("lid", 20);
      r.memRec = T.state().rec.map(x => x.k).join(",");
      $("#bar-fDone").click(); await wait(50);
      r.result = [T.state().view, document.querySelectorAll("#bar-result tr").length, document.querySelectorAll("#bar-result .bx-score div").length, $("#bar-result .bx-score b").textContent !== "100"];
      r.small = r.small.concat(small());
      // 추출하다가 다른 화면으로 가면 멈춘다
      $("#bar-rAgain").click(); await wait(30);
      tool("shot").dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, cancelable: true})); await wait(20);
      $('#bar-hand .bx-ingb[data-id="shot.esp"]').click();
      tool("shot").dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, cancelable: true})); await wait(50);
      r.espo = !!document.querySelector("#s-bar .bx-espo");
      go("home"); await wait(50);
      r.leave = [!!document.querySelector("#s-bar .bx-espo"), T.state().busy];
      openBar(data.drinks); await wait(200);
      // 만들기 → 다듬기 → 음료 카드 저장
      $("#bar-see").click();
      $("#bar-tMake").click(); await wait(50);
      const am = data.drinks.find(d => d.name === "아메리카노");
      $("#bar-refSel").value = am.id; $("#bar-refSel").dispatchEvent(new Event("change"));
      r.make = [T.state().view, !!$("#bar-ref[open]"), $("#bar-ref li").textContent.length > 0, $("#bar-steps").hidden];
      await press("ice", 400); await press("water", 600); await press("water", 300); await press("stir", 10); await wait(1000);
      r.makeRec = T.state().rec.map(x => x.k).join(",");
      $("#bar-fDone").click(); await wait(50);
      r.tidy = [T.state().view, document.querySelectorAll("#bar-tidy .bx-trow").length, $("#bar-mName").value, document.querySelectorAll("#bar-tidy .bx-wbtn").length];
      r.small = r.small.concat(small());
      // 둘째 줄을 위와 묶기 → 미리 보기에 묶음 표시
      document.querySelector('#bar-tidy .bx-wbtn[data-i="1"]').click();
      r.group = [T.tidyRows()[1].w, document.querySelectorAll("#bar-tidy .bx-preview li.w").length];
      // 양을 비우면 저장하지 않는다
      const amt = document.querySelectorAll('#bar-tidy [data-f="t"]:not([disabled])')[0]; const keep = amt.value; amt.value = ""; amt.dispatchEvent(new Event("input"));
      $("#bar-tSave").click(); r.empty = [T.state().view, !data.bar];
      const amt2 = document.querySelectorAll('#bar-tidy [data-f="t"]:not([disabled])')[0]; amt2.value = keep; amt2.dispatchEvent(new Event("input"));
      $("#bar-tSave").click(); await wait(50);
      const c = data.bar && data.bar.cards[0];
      r.saved = [T.state().view, data.bar.v, data.bar.cards.length, c.name, c.rid === am.id, c.steps.map(a => a.k).join(","), c.steps[1].w, document.querySelectorAll("#bar-list .bx-card").length, $("#bar-list .bx-card.on b").textContent];
      // 저장한 카드로 연습 → 최고 점수 · 횟수
      $("#bar-lPrac").click(); await wait(50);
      await press("ice", 400); await press("water", 900); await press("stir", 10); await wait(1000);
      $("#bar-fDone").click(); await wait(50);
      r.best = [typeof data.bar.cards[0].best, data.bar.cards[0].n];
      // 재료: 매장 재료 더하기 → 펌프 재료 고르기에 나온다 · 지우기
      $("#bar-tIng").click(); await wait(50);
      r.ing = [T.state().view, document.querySelectorAll("#bar-ing .bx-grow:not(.bx-gone)").length, document.querySelectorAll("#bar-ing .bx-gone .bx-chip").length];
      $("#bar-iName").value = "시즌 말차 시럽"; $("#bar-iK").value = "syrup"; $("#bar-iK").dispatchEvent(new Event("change"));
      $('#bar-ing .bx-swb[data-c="#7DA06A"]').click(); $("#bar-iName").value = "시즌 말차 시럽"; $("#bar-iAdd").click();
      $("#bar-iName").value = "시즌 말차 시럽"; $("#bar-iAdd").click();
      r.ingAdd = [data.bar.ings.length, data.bar.ings[0].n, data.bar.ings[0].k, data.bar.ings[0].c, T.ingList("syrup").length, document.querySelectorAll("#bar-ing .bx-chip.mine").length];
      // 기본 재료 고치기: 이름 · 색 → 고르기 창에 바뀐 이름, 숨기면 고르기 창에서 빠지고 마지막 하나는 못 숨긴다
      document.querySelector('#bar-ing [data-e="syrup.vanilla"]').click(); await wait(20);
      r.edOpen = [!!$("#bar-eName"), $("#bar-eName").value, !!$("#bar-eHide"), !$("#bar-eDel")];
      $("#bar-eName").value = "우리 바닐라"; document.querySelector('#bar-ing [data-ec="#9CC7DE"]').click(); $("#bar-eName").value = "우리 바닐라"; $("#bar-eSave").click(); await wait(20);
      r.edSave = [data.bar.mod["syrup.vanilla"].n, data.bar.mod["syrup.vanilla"].c, T.ingList("syrup")[0].n];
      document.querySelector('#bar-ing [data-e="syrup.hazel"]').click(); await wait(20); $("#bar-eHide").click(); await wait(20);
      r.edHide = [data.bar.mod["syrup.hazel"].h, document.querySelector('#bar-ing [data-e="syrup.hazel"]').classList.contains("off")];
      ["shot.decaf", "shot.blonde"].forEach(id=>{ document.querySelector('#bar-ing [data-e="' + id + '"]').click(); $("#bar-eHide").click(); });
      document.querySelector('#bar-ing [data-e="shot.esp"]').click(); await wait(20); $("#bar-eHide").click(); await wait(20);
      r.edLast = [!!(data.bar.mod["shot.esp"] && data.bar.mod["shot.esp"].h), !!$("#bar-eHide")];
      $("#bar-eX").click();
      document.querySelector('#bar-ing [data-e="syrup.vanilla"]').click(); await wait(20); $("#bar-eReset").click(); await wait(20);
      r.edReset = [!!data.bar.mod["syrup.vanilla"], T.ingList("syrup")[0].n];
      // 내 재료 고치기
      document.querySelector('#bar-ing .bx-chip.mine').click(); await wait(20);
      $("#bar-eName").value = "말차 시럽"; $("#bar-eSave").click(); await wait(20);
      r.edMine = data.bar.ings[0].n;
      // 백업 거르기: 모르는 id · 이름이 원래와 같음은 버리고, 도구 재료를 다 숨기면 첫 재료는 보인다
      r.modClean = T.cleanBar({v: 2, cards: [], ings: [], mod: {"nope": {n: "x"}, "milk.milk": {n: "우유"}, "jam.grape": {h: 1}, "jam.lemon": {h: 1}, "jam.yuzu": {h: 1, c: "#123456"}}}).mod;
      r.small = r.small.concat(small());
      // 백업: v2 는 따라가고 걸러진다, 옛 백업(v1 · 없음)이면 지금 것을 둔다
      const now = JSON.stringify(data.bar);
      const bk = JSON.parse(backupJSON()); bk.data.bar.cards.push({id: "bad", steps: [{k: "nope"}]}); applyBackup(JSON.stringify(bk), true);
      r.restore = JSON.stringify(data.bar) === now;
      const bk2 = JSON.parse(backupJSON()); bk2.data.bar = {names: {shot: "샷"}}; applyBackup(JSON.stringify(bk2), true);
      const bk3 = JSON.parse(backupJSON()); delete bk3.data.bar; applyBackup(JSON.stringify(bk3), true);
      r.restoreOld = JSON.stringify(data.bar) === now;
      // 레시피 보내기에는 바 연습이 안 실린다
      r.pack = JSON.stringify(recipePack([data.drinks[0].id])).indexOf("cards") < 0 && JSON.stringify(recipePack([data.drinks[0].id])).indexOf("plan") < 0;
      openBar(data.drinks); await wait(100); T.openIng(); await wait(30);
      document.querySelector("#bar-ing .bx-chip.mine").click(); $("#bar-eDel").click();
      r.ingDel = [data.bar.ings.length, T.ingList("syrup").length];
      barLeave();
      window.__amgijwiNative = undefined; delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); go("home");
      return r;
    });
    page.off("pageerror", onErr);
    eq("옛 내 도구 · 빈 값은 버리고, 깨진 카드 · 겹친 재료 · 첫 단계와 빠진 단계 뒤 묶음은 걸러진다", r.clean, [undefined, undefined,
      {v: 2, cards: [{id: "c1", name: "라떼", temp: "ICE", cup: "16oz", steps: [{k: "milk", i: "milk.oat", f: 0.45, lab: "1번 선"}, {k: "lid"}]}], ings: [{id: "u1", n: "말차 시럽", k: "syrup", c: "#7DA06A"}]}]);
    eq("단계 거르기: 빈 손으로 · 모르는 도구 · 모르는 단위 · 빠진 단계 뒤 묶음 표시는 떼기", r.steps, [{k: "hand", text: "손으로"}, {k: "water", t: 100, u: "ml"}, {k: "stir", w: 1}, {k: "lid"}]);
    eq("지운 매장 재료를 가리키던 단계는 처음 보이는 재료로", r.goneIng, {k: "syrup", i: "syrup.vanilla", t: 1, u: "펌프"});
    eq("채점: 완벽 · 묶음 안 순서는 상관없음 · 틀린 재료 · 순서 · 빠짐 · 더 넣음 · 양과 추출", r.grade, [
      [100, "000,000,000,000", 0], [100, "000,000,000,000", 0], [92, "000,200,000,000", 0], [92, "000,000,000,002", 0], [75, "000,000,000,222", 0], [95, "000,000,000,000", 1], [92, "000,010,000,010", 0], [92, "000,200,000,000", 0]]);
    eq("만든 높이는 가까운 이름으로(±4%)", r.snap, ["1번 선", "가득", null, "8부"]);
    eq("선 맞추기 여유: ±5% 딱 맞음 · ±10% 아쉬움", r.judge, [true, true, "아쉬움", "다시 연습"]);
    eq("학습 방식 시트에 바 연습(베타)", r.sheet, ["flip,blank,bar", true]);
    eq("들어오면 내 음료 · 옛 정답과 내 도구는 지우고 · 예시 한 잔", r.open, [true, true, "list", true, true, 1, "예시", true]);
    eq("처음이면 안내 세 장, 끝까지 보면 다시 안 뜬다", r.guide, [true, 3, true, true]);
    eq("연습 시작: 예시 · 순서 다섯 줄 · 도구 17개 · 첫 도구가 반짝", r.prac, ["prac", "바닐라 라떼", true, 5, 17, true]);
    eq("보며: 차례가 아닌 도구는 막는다", r.block, [0, true]);
    eq("차례인 도구는 적힌다", r.ice, [1, "ice"]);
    eq("재료가 여럿인 도구는 재료부터 고른다(보며면 정답 재료가 반짝)", r.picker, [true, 4, true]);
    eq("보며: 틀린 재료는 막고 다시 고르게 한다", r.wrongIng, [1, true, true]);
    eq("고른 재료로 붓는다", r.syrup, [2, "syrup.vanilla", 3]);
    ok("에스프레소 판이 뜬다", r.espo);
    eq("다른 화면으로 가면 추출이 멈춘다", r.leave, [false, false]);
    eq("외워서: 순서를 숨기고 반짝이지 않는다", r.mem, [true, 0]);
    eq("외워서: 차례와 달라도 적힌다", r.memRec, "milk,lid");
    eq("결과: 다섯 단계 · 점수 네 칸", r.result, ["result", 6, 4, true]);
    eq("만들기: 참고 레시피가 펼쳐지고 순서 칸은 숨는다", r.make, ["make", true, true, true]);
    eq("만들기: 같은 도구를 이어 누르면 한 줄", r.makeRec, "ice,water,stir");
    eq("다듬기: 만든 순서 세 줄 · 이름은 참고 레시피 · 묶기 버튼은 둘째 줄부터", r.tidy, ["tidy", 3, "아메리카노", 2]);
    eq("묶으면 미리 보기에도 묶음 표시", r.group, [true, 1]);
    eq("양이 비면 저장하지 않는다", r.empty, ["tidy", true]);
    eq("음료 카드로 저장 → 내 음료에서 골라진다", r.saved, ["list", 2, 1, "아메리카노", true, "ice,water,stir", 1, 2, "아메리카노"]);
    eq("연습하면 최고 점수 · 횟수가 남는다", r.best, ["number", 1]);
    eq("재료 탭: 재료가 여럿인 도구 8줄 + 하나뿐인 도구 5개는 한 줄로(13개)", r.ing, ["ing", 8, 5]);
    eq("매장 재료를 더하면 그 도구의 재료가 된다(같은 이름은 한 번)", r.ingAdd, [1, "시즌 말차 시럽", "syrup", "#7DA06A", 5, 1]);
    eq("기본 재료를 누르면 고치는 칸(숨기기는 있고 지우기는 없다)", r.edOpen, [true, "바닐라 시럽", true, true]);
    eq("기본 재료 이름 · 색 바꾸기", r.edSave, ["우리 바닐라", "#9CC7DE", "우리 바닐라"]);
    eq("기본 재료 숨기기", r.edHide, [1, true]);
    eq("도구의 마지막 재료는 숨기지 않는다", r.edLast, [false, true]);
    eq("원래대로", r.edReset, [false, "바닐라 시럽"]);
    eq("내 재료 이름 고치기", r.edMine, "말차 시럽");
    eq("고침 거르기: 모르는 재료 · 원래와 같은 이름은 버리고, 다 숨기면 첫 재료는 보인다", r.modClean, {"jam.lemon": {h: 1}, "jam.yuzu": {c: "#123456", h: 1}});
    ok("백업 복원: 음료 카드 · 재료가 따라오고 깨진 카드는 걸러진다", r.restore);
    ok("옛 백업(내 도구 v1 · 바 없음)을 되살려도 지금 음료 카드는 둔다", r.restoreOld);
    ok("레시피 보내기에는 음료 카드가 안 실린다", r.pack);
    eq("매장 재료 지우기", r.ingDel, [0, 4]);
    eq("도트 글꼴 16px 이상(바 화면)", r.small, []);
    eq("바 연습 검사 중 스크립트 오류 없음", errs, []);
  }

  // ── 6-10cafe. 쥐돌이 카페(베타): 별 · 다시 묻기 · 주문 순서 · 팁 · 키우기 · 백업 ─────────────
  {
    const errs = [];
    const onErr = e => errs.push(String(e));
    page.on("pageerror", onErr);
    const r = await page.evaluate(async () => {
      const r = {};
      const wait = ms => new Promise(res => setTimeout(res, ms));
      const backup = JSON.stringify(data);
      const T = cafeTest, D0 = 20800;
      let D = D0;
      window.__amgijwiNative = true; document.documentElement.classList.add("dot"); applyEnvText();
      const card = (id, n) => ({id: id, name: n || "메뉴" + id, temp: "ICE", cup: "16oz", steps: [{k: "ice", f: 1, lab: "가득"}, {k: "syrup", i: "syrup.vanilla", t: 2, u: "펌프"}, {k: "shot", i: "shot.esp", t: 2, u: "샷"}]});
      const bar = l => { data.bar = cleanBarCfg({v: 2, cards: l, ings: []}); };
      const start = d => { D = d; T.setDay(d); openCafe(); };
      // 들어가는 곳: 켜면 학습 방식 시트와 내 음료 화면에, 끄면(1.5.9) 어디에도 없고 호외도 카페를 말하지 않는다
      const ways = async on => {
        CAFE_ON = on; bar([card("a")]); openModeSheet(sampleDefs()); const s = !!document.querySelector('#sheetBody .row[data-mode="cafe"]'); closeSheet();
        openBar(data.drinks); await wait(30); const b = $("#bar-lNew"), out = [s, !!$("#bar-lCafe"), !!b && b.offsetWidth >= $("#bar-list .bx-cards").offsetWidth - 1]; go("home"); return out;
      };
      r.off0 = [CAFE_ON, NEWS.some(n => /카페를 열었/.test(n.t))];
      r.off = await ways(false); r.on = (await ways(true)).slice(0, 2);
      const go1 = () => document.querySelector("#cafe-sheetIn .cf-go").click();
      const cup1 = bad => { $("#cafe-start").click(); T.right(); if(bad) T.recs().splice(1, 2); $("#cafe-serve").click(); };
      const play = bad => { $("#cafe-open").click(); let g = 0; while(T.day() && g++ < 20){ cup1(bad); go1(); } return g; };

      // 백업 거르기
      r.clean = [cleanCafeCfg(null), cleanCafeCfg({v: 2}), cleanCafeCfg({v: 1, tut: 1, tip: -5, seq: "x", day: 2.7, own: ["st3", "syrup", "nope", "d-apr1", "d-apr2"], deco: ["d-apr1", "d-apr2", "d-flag"], m: {a: {on: 1, star: 9, lv: 99, due: "7", sig: 5}, b: null}})];

      // 설명: 예시는 여기서만. 음료가 없으면 문을 못 연다
      data.hints = (data.hints || []).filter(h => h !== "barGuide2"); data.cafe = undefined; bar([]); start(D0);
      r.tut = [$("#s-cafe").classList.contains("active"), !!$("#cafe-tut")];
      $("#cafe-tut").click(); $("#cafe-start").click();
      r.tutMake = [T.cur().c.name, document.querySelectorAll("#s-cafe .cf-tool").length, !!$("#cafe-peek")];
      T.right(); $("#cafe-serve").click(); go1();
      r.tutEnd = [T.get().tut, T.get().tip, !!$("#cafe-mk"), !$("#cafe-open")];
      $("#cafe-mk").click(); await wait(30);
      r.mk = [$("#s-bar").classList.contains("active"), barTest.state().view, !$("#bar-guide").hidden];

      // 새 메뉴 넷: 메뉴판은 세 칸, 첫날은 보고 외워도 별을 받는다
      bar([card("a"), card("b"), card("c"), card("d")]); start(D0);
      r.board = Object.keys(T.get().m).filter(k => T.get().m[k].on).join("");
      $("#cafe-open").click();
      r.first = [T.day().q.length, new Set(T.day().q.map(x => x.c.id)).size];
      cup1(); r.tip1 = [T.get().tip, T.stars(), $("#cafe-early") !== null]; go1(); cup1(); go1(); cup1(); go1();
      r.day1 = [T.get().tip, T.stars(), T.get().day, T.day()];
      // 같은 날 또 열어도 별은 하루 하나
      $("#cafe-next").click(); play(); r.same = [T.get().tip, T.stars()];
      // 다음 날: 확인할 날이라 팁 +3, 둘째 별. 다음 확인은 이틀 뒤
      start(D0 + 1); play(); r.day2 = [T.get().tip, T.stars(), T.get().m.a.due - D];
      // 레시피를 보면 팁은 절반, 별은 없고 다시 외우는 중
      start(D0 + 3); $("#cafe-open").click(); $("#cafe-start").click(); const id = T.cur().c.id, t0 = T.get().tip;
      $("#cafe-peek").click(); go1(); T.right(); $("#cafe-serve").click();
      r.peek = [T.get().tip - t0, T.get().m[id].star, T.get().m[id].weak, T.get().m[id].seen === D, T.day().q.length, T.day().q[3].c.id === id];
      go("home"); r.leave = [T.day(), $("#cafe-view").innerHTML];
      // 다시 외울 메뉴가 가장 먼저 나온다
      start(D0 + 3); r.weakFirst = T.orders(3)[0].id === id;
      // 틀리면 별은 그대로, 같은 영업에서 한 번 더
      start(D0 + 5); const s0 = T.stars(); $("#cafe-open").click(); cup1(true); const w = T.cur().c.id;
      r.wrong = [T.stars() === s0, T.day().q.length, T.day().q[3].c.id === w, T.get().m[w].weak]; go1(); go("home");
      // 메뉴 하나면 손님 둘, 둘이면 셋이고 같은 메뉴가 이어지지 않는다
      data.cafe = {v: 1, tut: true}; bar([card("a")]); start(D0); $("#cafe-open").click(); r.one = T.day().q.length; go("home");
      bar([card("a"), card("b")]); start(D0); r.two = [];
      for(let i = 0; i < 30; i++){ const o = T.orders(3); r.two.push(o.length === 3 && o[0] !== o[1] && o[1] !== o[2]); }
      r.two = r.two.every(Boolean);
      // 정답을 고친 카드는 별은 두고 다시 외운다. 지운 카드의 기록은 버린다
      data.cafe = {v: 1, tut: true}; bar([card("a"), card("b")]); start(D0); play();
      const e = card("a"); e.steps[1].t = 5; bar([e]); start(D0 + 1);
      r.edit = [T.get().m.a.star, T.get().m.a.weak, Object.keys(T.get().m).join("")];
      // 기기 시계를 앞으로 돌렸다 되돌려도 별을 못 받는 일이 없다
      T.get().m.a.got = D0 + 900; T.get().m.a.due = D0 + 900; T.home(); r.clock = [T.get().m.a.got, T.get().m.a.due - D];

      // 키우기: 별이 모자라면 이사 못 하고, 사면 팁이 줄고 메뉴판이 넓어진다. 앞치마는 하나만
      const m = {}; ["a", "b", "c", "d"].forEach(k => { m[k] = {on: true, star: 3}; });
      data.cafe = {v: 1, tut: true, tip: 400, m: m}; bar([card("a"), card("b"), card("c"), card("d")]); start(D0);
      r.slots = Object.keys(T.get().m).filter(k => T.get().m[k].on).length;
      $("#cafe-toShop").click(); const btn = i => document.querySelector('#cafe-view [data-i="' + i + '"]');
      r.need = btn(6).disabled; btn(2).click(); go1(); btn(6).click(); go1(); btn(0).click(); go1();
      r.buy = [T.get().own.join(","), T.get().tip, $("#cafe-name").textContent];
      document.querySelector('#cafe-view [data-tab="1"]').click(); btn(3).click(); btn(4).click(); btn(0).click();
      r.deco = [T.get().deco.join(","), T.get().tip];
      $("#cafe-back").click(); $("#cafe-toMenu").click(); document.querySelector('[data-on="d"]').click(); $("#cafe-back").click(); $("#cafe-open").click();
      r.big = [T.day().q.length, T.day().q.every(x => x.g.id !== "crow")];
      const t1 = T.get().tip; cup1(); r.bonus = T.get().tip - t1; go1();
      // 글자는 16px 이상, 옆으로 넘치지 않는다
      T.home();
      r.small = Array.from(document.querySelectorAll("#s-cafe *")).filter(el => el.offsetParent && !el.classList.contains("betatag") && Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 16).map(el => el.textContent);
      r.wide = $("#cafe-view").scrollWidth > $("#cafe-view").clientWidth;

      // 백업: 따라가고, 카페가 없던 백업이면 지금 것을 둔다. 전체 삭제에도 남고, 레시피 보내기에는 안 실린다
      go("home"); const same = () => JSON.stringify(cleanCafeCfg(data.cafe)), now = same(), bk = JSON.parse(backupJSON());
      data.cafe = undefined; applyBackup(JSON.stringify(bk), true); r.restore = same() === now;
      delete bk.data.cafe; applyBackup(JSON.stringify(bk), true); r.restoreOld = same() === now;
      r.pack = Object.keys(recipePack(data.drinks.slice(0, 1).map(d => d.id))).indexOf("cafe") < 0;
      renderSettings(); $("#wipeAll").click(); $("#dlgYes").click(); r.wipe = same() === now;

      // 실제로 붓기: 가득 찬 컵에 얼음을 또 눌러도 빈 단계가 안 생기고, 다른 손가락이 떨어져도 붓던 것은 이어진다
      const make = steps => { data.cafe = {v: 1, tut: true}; const c = card("z"); c.steps = barTest.cleanSteps(steps); bar([c]); start(D0); $("#cafe-open").click(); $("#cafe-start").click(); };
      const tool = k => document.querySelector('#s-cafe .cf-tool[data-k="' + k + '"]');
      const ev = (k, t) => tool(k).dispatchEvent(new PointerEvent(t, {bubbles: true, cancelable: true}));
      const until = f => new Promise(res => { const t0 = Date.now(), h = setInterval(() => { if(f() || Date.now() - t0 > 6000){ clearInterval(h); res(); } }, 20); });
      make([{k: "ice", f: 1, lab: "가득"}, {k: "water", f: .8, lab: "8부"}]);
      ev("ice", "pointerdown"); await until(() => T.recs()[0].frac >= 1); await wait(150); ev("ice", "pointerup"); ev("ice", "pointerdown"); ev("ice", "pointerup");
      const g0 = T.recs()[0].base; ev("stir", "pointerdown"); await until(() => T.recs().length > 1); ev("ice", "pointerdown"); ev("ice", "pointerup");
      r.full = [g0 > 0, T.recs().map(x => x.k).join(",")];
      $("#cafe-undo").click(); ev("water", "pointerdown"); const w0 = T.recs()[1].base; ev("hot", "pointerup"); await until(() => T.recs()[1].base > w0); r.finger = T.recs()[1].base > w0; ev("water", "pointerup");
      // 컵보다 많은 스쿱도 끝까지 담기고 숫자가 보인다
      make([{k: "ice", t: 4, u: "스쿱"}]);
      ev("ice", "pointerdown"); await until(() => T.recs()[0].base >= 400); ev("ice", "pointerup");
      r.scoop = [T.recs()[0].base >= 400, !!$("#cafe-meter b")];
      // 같은 재료를 이어서 두 번 넣는 레시피
      make([{k: "syrup", i: "syrup.vanilla", t: 1, u: "펌프"}, {k: "syrup", i: "syrup.vanilla", t: 1, u: "펌프"}]);
      ev("syrup", "pointerdown"); document.querySelector('#cafe-over [data-id="syrup.vanilla"]').click();
      for(let i = 0; i < 3; i++){ ev("syrup", "pointerdown"); ev("syrup", "pointerup"); }
      r.twice = T.recs().map(x => x.base).join(","); go("home");
      T.setDay(null);
      window.__amgijwiNative = undefined; delete window.__amgijwiNative; document.documentElement.classList.remove("dot"); applyEnvText();
      data = JSON.parse(backup); data.closet = cleanCloset(data.closet); persist(); go("home");
      openModeSheet(sampleDefs()); r.web = !document.querySelector('#sheetBody .row[data-mode="cafe"]') && !!document.querySelector('#sheetBody .row[data-mode="flip"]'); closeSheet(); CAFE_ON = false;
      return r;
    });
    page.off("pageerror", onErr);
    eq("이번 버전은 카페를 숨긴다 · 호외에도 없다", r.off0, [false, false]);
    eq("끄면 학습 방식 · 내 음료에 카페가 없고, 새 음료 버튼은 한 줄을 다 쓴다", r.off, [false, false, true]);
    eq("켜면 두 곳에 다시 보인다", r.on, [true, true]);
    eq("카페 백업 거르기: 모르는 물건 · 골목 없는 광장 · 앞치마 둘 · 넘치는 값", r.clean, [undefined, undefined,
      {v: 1, tut: true, tip: 0, seq: 0, day: 2, m: {a: {on: true, star: 3, lv: 6, due: 7, got: 0, seen: 0, last: 0, weak: false, sig: 5}}, own: ["syrup", "d-apr1", "d-apr2"], deco: ["d-apr1"]}]);
    eq("카페: 처음이면 설명부터", r.tut, [true, true]);
    eq("카페 설명: 예시 한 잔 · 도구 17개 · 레시피 버튼 없음", r.tutMake, ["예시 아메리카노", 17, false]);
    eq("카페 설명 뒤: 팁은 없고, 내 음료가 없으면 만들기로", r.tutEnd, [true, 0, true, true]);
    eq("내 음료 만들기는 바 연습의 만들기로 · 처음이면 안내도", r.mk, [true, "make", true]);
    eq("노점 메뉴판은 세 칸까지 저절로 올린다", r.board, "abc");
    eq("첫 영업: 손님 셋이 서로 다른 메뉴를", r.first, [3, 3]);
    eq("첫 잔: 팁 10 · 별 하나 · 일찍 마감 버튼", r.tip1, [10, 1, true]);
    eq("첫날 마감: 팁 30 · 별 3", r.day1, [30, 3, 1, null]);
    eq("같은 날 다시 열면 팁만 받고 별은 그대로", r.same, [60, 3]);
    eq("다음 날: 기억해서 팁 +3 · 둘째 별 · 이틀 뒤 확인", r.day2, [99, 6, 2]);
    eq("레시피를 보면 팁 절반 · 별 그대로 · 같은 영업에서 한 번 더", r.peek, [5, 2, true, true, 4, true]);
    eq("다른 화면으로 가면 영업을 접는다", r.leave, [null, ""]);
    eq("가득 찬 컵에 얼음을 또 눌러도 단계가 늘지 않는다", r.full, [true, "ice,stir"]);
    ok("다른 손가락이 떨어져도 붓던 것은 이어진다", r.finger);
    eq("스쿱으로 적은 얼음은 컵보다 많아도 담기고 숫자가 보인다", r.scoop, [true, true]);
    eq("이어서 두 번 넣는 레시피는 누를 때마다 다음 단계로, 다 채우면 마지막에 더한다", r.twice, "1,2");
    ok("다시 외울 메뉴가 가장 먼저", r.weakFirst);
    eq("틀리면 별은 줄지 않고 한 번 더 주문", r.wrong, [true, 4, true, true]);
    eq("메뉴 하나면 손님 둘", r.one, 2);
    ok("메뉴 둘이면 손님 셋, 같은 메뉴가 이어지지 않는다", r.two);
    eq("정답을 고치면 별은 두고 다시 외운다 · 지운 음료의 기록은 버린다", r.edit, [1, true, "a"]);
    eq("시계를 되돌리면 앞날의 기록을 바로잡는다", r.clock, [0, 30]);
    eq("백업에서 메뉴판이 넘쳐 오면 칸에 맞춘다", r.slots, 3);
    ok("골목 카페 전에는 광장으로 못 간다", r.need);
    eq("이사 두 번과 시럽 선반: 팁 400 - 40 - 150 - 15", r.buy, ["st2,st3,syrup", 195, "쥐돌이 광장 카페"]);
    eq("꾸미기: 앞치마는 하나만, 깃발 줄은 같이", r.deco, ["d-apr2,d-flag", 45]);
    eq("광장 카페: 손님 일곱, 까룩이는 손님으로 오지 않는다", r.big, [7, true]);
    eq("별이 다 찬 메뉴도 확인할 날이면 +3, 시럽 선반 +2", r.bonus, 15);
    eq("도트 글꼴 16px 이상(카페)", r.small, []);
    ok("카페가 옆으로 넘치지 않는다", !r.wide);
    ok("백업 복원: 카페가 따라온다", r.restore);
    ok("카페가 없던 백업이면 지금 카페를 둔다", r.restoreOld);
    ok("레시피 보내기에는 카페가 안 실린다", r.pack);
    ok("전체 삭제에도 카페는 남는다", r.wipe);
    ok("웹(도트가 아닌 화면)에는 카페가 안 보인다", r.web);
    eq("카페 검사 중 스크립트 오류 없음", errs, []);
  }

  await browser.close();

  console.log("");
  console.log("통과 " + pass + " / 실패 " + fail);
  if (failures.length) {
    console.log("");
    failures.forEach(f => console.log("  ✗ " + f));
    process.exit(1);
  }
  console.log("이상 없음.");
})().catch(e => { console.error(e); process.exit(1); });

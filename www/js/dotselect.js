/* 암기쥐 — 도트 고르기 창 (1.5.7)
   <select> 를 누르면 iOS 기본 고르기 창(휠 · 메뉴) 대신 앱과 같은 도트 목록 창을 띄운다.
   select 는 그대로 두고(숨김) 바로 뒤에 같은 모양의 버튼을 붙인다 — 값 읽기 · change 이벤트는 원래 select 그대로라
   다른 코드는 바꿀 것이 없다. 화면을 다시 그려 새로 생긴 select 도 저절로 붙는다(MutationObserver).
   도트 화면(html.dot)에서만. 웹(도트 아님)은 기본 select 그대로 */
(function(){
  let pop = null, cur = null;
  function on(){ return document.documentElement.classList.contains("dot"); }
  function label(sel){ const o = sel.options[sel.selectedIndex]; return o ? o.text : ""; }
  function sync(sel){
    const b = sel.__dsel; if(!b) return;
    const t = label(sel), name = b.__name ? b.__name + ", " + t : t;
    if(b.textContent !== t) b.textContent = t;               // 같으면 건드리지 않는다(관찰자가 다시 불려 끝없이 돌지 않게)
    if(b.getAttribute("aria-label") !== name) b.setAttribute("aria-label", name);   // VoiceOver 가 이름과 지금 고른 값을 같이 읽게
    if(b.disabled !== sel.disabled) b.disabled = sel.disabled;
    if(b.parentNode !== sel.parentNode || b.previousSibling !== sel) sel.parentNode.insertBefore(b, sel.nextSibling);
  }
  function enhance(sel){
    if(sel.__dsel || sel.multiple || sel.hasAttribute("data-native")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = (sel.className ? sel.className + " " : "") + "dsel";
    b.setAttribute("aria-haspopup", "listbox");
    const lf = sel.id && document.querySelector('label[for="' + sel.id + '"]'), fld = sel.closest && sel.closest(".fld"), fl = fld && fld.querySelector("label");
    const al = sel.getAttribute("aria-label") || (lf ? lf.textContent : fl ? fl.textContent : "");   // 이름표: aria-label → label for → 같은 칸(.fld)의 label
    b.__name = al ? String(al).trim() : "";
    sel.__dsel = b; b.__sel = sel;
    sel.classList.add("dsel-src"); sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true");
    sel.parentNode.insertBefore(b, sel.nextSibling);
    sync(sel);
    b.addEventListener("click", e=>{ e.preventDefault(); open(sel, e.detail === 0); });   // detail 0 = 키보드 · VoiceOver 로 누름
    sel.addEventListener("change", ()=>sync(sel));
  }
  function scan(root){
    if(!on()) return;
    if(root.tagName === "SELECT") enhance(root);
    else if(root.querySelectorAll) Array.prototype.forEach.call(root.querySelectorAll("select"), enhance);
  }
  /* 다른 코드가 select.value 를 바꾸고 change 를 안 보낼 수도 있어서, 열 때와 화면이 바뀔 때 글자를 다시 맞춘다 */
  function syncAll(){ Array.prototype.forEach.call(document.querySelectorAll("select.dsel-src"), sync); }

  let byKey = false;
  function close(){
    if(!pop) return;
    pop.classList.remove("on"); pop.innerHTML = "";
    const b = cur && cur.__dsel; cur = null;
    if(byKey && b && document.body.contains(b)) b.focus({preventScroll:true});   // 손가락으로 연 창이면 포커스 테두리를 남기지 않는다
  }
  function esc(t){ return String(t).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]); }
  function open(sel, key){
    if(sel.disabled) return;
    byKey = !!key;
    if(!pop){
      pop = document.createElement("div"); pop.id = "dselPop"; pop.className = "dsel-pop";
      pop.addEventListener("click", e=>{ if(e.target === pop) close(); });
      document.addEventListener("keydown", e=>{ if(e.key === "Escape" && cur) close(); });
      document.body.appendChild(pop);
    }
    cur = sel;
    const title = sel.__dsel.__name || "고르기";
    let h = '<div class="dsel-card" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><div class="dsel-h"><b>' + esc(title) + '</b><button type="button" class="dsel-x" aria-label="닫기">✕</button></div><div class="dsel-list" role="listbox">';
    Array.prototype.forEach.call(sel.children, ch=>{
      if(ch.tagName === "OPTGROUP"){
        h += '<div class="dsel-g">' + esc(ch.label) + '</div>';
        Array.prototype.forEach.call(ch.children, o=>{ h += item(sel, o); });
      } else if(ch.tagName === "OPTION") h += item(sel, ch);
    });
    pop.innerHTML = h + '</div></div>';
    pop.classList.add("on");
    pop.querySelector(".dsel-x").onclick = close;
    Array.prototype.forEach.call(pop.querySelectorAll(".dsel-o"), b=>{ b.onclick = ()=>{
      if(!document.body.contains(sel)){ close(); return; }   // 창이 떠 있는 사이 화면이 다시 그려졌으면 옛 칸에 쓰지 않는다
      const i = +b.dataset.i, changed = sel.selectedIndex !== i;
      sel.selectedIndex = i; sync(sel);
      if(typeof haptic === "function") haptic("selection");
      close();
      if(changed){ sel.dispatchEvent(new Event("input", {bubbles:true})); sel.dispatchEvent(new Event("change", {bubbles:true})); }
    }; });
    const onB = pop.querySelector(".dsel-o.on");
    if(onB) onB.scrollIntoView({block:"center"});
    (onB || pop.querySelector(".dsel-o") || pop.querySelector(".dsel-x")).focus({preventScroll:true});   // VoiceOver 가 창 안에서 시작하게(손가락이면 :focus-visible 이 아니라 테두리 없음)
  }
  function item(sel, o){
    const i = Array.prototype.indexOf.call(sel.options, o), sel1 = i === sel.selectedIndex;
    return '<button type="button" class="dsel-o' + (sel1 ? " on" : "") + '" role="option" aria-selected="' + sel1 + '" data-i="' + i + '"' + (o.disabled ? " disabled" : "") + '>' + esc(o.text) + '</button>';
  }

  new MutationObserver(ms=>{
    if(cur && !document.body.contains(cur)) close();          // 고르던 칸이 사라졌으면(화면이 바뀜) 창도 닫는다
    if(!on()) return;
    ms.forEach(m=>{ if(m.addedNodes) Array.prototype.forEach.call(m.addedNodes, n=>{ if(n.nodeType === 1) scan(n); }); });
    syncAll();
  }).observe(document.documentElement, {childList:true, subtree:true, attributes:true, attributeFilter:["disabled"]});
  /* 도트로 바뀔 때(켤 때 class 가 붙는다) 이미 있는 select 도 붙인다 */
  new MutationObserver(()=>{ if(on()) scan(document.body); }).observe(document.documentElement, {attributes:true, attributeFilter:["class"]});
  scan(document.body);
  window.dotSelectSync = syncAll;
})();

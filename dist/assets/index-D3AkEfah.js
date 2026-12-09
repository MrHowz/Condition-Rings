import{_ as e,c as t,d as n,h as r,i,l as a,m as o,o as s,p as c}from"./model-CABqVOUD.js";import{n as l,r as u,t as d}from"./style-B5_q6zk2.js";var f=document.querySelector(`#app`),p=!e.isAvailable,m=new URLSearchParams(location.search).get(`token`),h={id:`demo`,name:`นักเดินทางแห่ง Ten-Towns`,metadata:{}},g=[[`exhaustion`,2],[`poisoned`],[`concentration`]],_=e=>e.toLowerCase().replace(/[’']/g,``).trim();for(let[e,t]of g)n(h,e,!0,t);var v={token:p?h:void 0,sceneReady:p,editable:p,condition:p?`exhaustion`:void 0,pending:!1};function y(){document.body.classList.toggle(`demo`,p),f.innerHTML=`
    ${p?`<section class="demo-board" aria-label="แผนที่จำลอง">
      <div class="board-heading"><p>Icewind Dale</p><h2>เส้นทางสู่ Ten-Towns</h2></div>
      <div class="map-grid" aria-label="Token ตัวอย่าง">
        <div class="demo-ring" id="demo-ring">
          <div class="demo-token" title="ลาก Token เพื่อย้ายทั้งวงไอคอน"><span aria-hidden="true">W</span></div>
          <span class="token-caption">นักเดินทาง</span>
          <div class="markers" id="markers"></div>
        </div>
        <div class="map-help">ชี้เพื่อดูผลย่อ · คลิกเพื่ออ่านกฎ · ลากตรงกลางเพื่อขยับ Token</div>
      </div>
    </section>`:``}
    <section class="panel" aria-label="แผงสถานะ">
      <header class="panel-header">
        <img width="38" height="38" alt="" src="${r()}">
        <div><h1>Condition Rings</h1><p>${p?`เดโมแผนที่ · D&D 2024`:`สถานะบน Token · D&D 2024`}</p></div>
        ${m?`<button class="close" type="button" aria-label="ปิดแผง">×</button>`:``}
      </header>
      <div class="selection">
        <span id="token-name"></span><span id="count" class="count"></span>
      </div>
      <div class="panel-content" id="panel-content">
        <div class="search-bar" id="search-bar">
          <label class="sr-only" for="search">ค้นหาสถานะ</label>
          <input id="search" type="search" placeholder="ค้นหาสถานะ ไทย / English" autocomplete="off">
        </div>
        <div id="example-card" aria-live="polite"></div>
        <div id="conditions" class="conditions" aria-label="รายการสถานะ"></div>
      </div>
      <p id="message" class="message" role="status" hidden></p>
      <footer class="panel-footer">
        <a href="/credits.txt" target="_blank" rel="noopener noreferrer">SRD 5.2.1 · เครดิต</a>
      </footer>
    </section>`,document.querySelector(`#search`).addEventListener(`input`,x),f.addEventListener(`click`,E),p&&C(),b()}function b(){let e=document.activeElement,{read:t,toggle:n,delta:r}=e.dataset,i=e.matches(`:focus-visible`),o=a(v.token);document.querySelector(`#token-name`).textContent=v.token?.name||(v.token?`Token`:v.sceneReady?`เลือก Token หนึ่งตัวบนแผนที่`:`เปิดฉากใน Owlbear Rodeo ก่อน`);let s=document.querySelector(`#count`);s.hidden=!v.token,s.textContent=`${o.length} สถานะ`,document.querySelector(`#search-bar`).hidden=!v.token;let l=document.querySelector(`#example-card`),d=c.get(v.condition),m=o.find(({id:e})=>e===v.condition);if(l.hidden=!d||!v.token,l.innerHTML=l.hidden?``:u(d,m),m?.level&&v.editable&&l.insertAdjacentHTML(`beforeend`,`<div class="stepper" aria-label="ปรับระดับอ่อนล้า">
      <span>ระดับอ่อนล้า</span>
      <button type="button" data-delta="-1" aria-label="ลดระดับอ่อนล้า" ${m.level===1?`disabled`:``} ${v.pending?`aria-disabled="true"`:``}>−</button>
      <b>${m.level}</b>
      <button type="button" data-delta="1" aria-label="เพิ่มระดับอ่อนล้า" ${m.level===6?`disabled`:``} ${v.pending?`aria-disabled="true"`:``}>+</button>
    </div>`),x(),p&&S(o),!e.isConnected){let e=t?f.querySelector(`[data-read="${t}"]`):n?f.querySelector(`[data-toggle="${n}"]`)??f.querySelector(`[data-read="${n}"]`):r?f.querySelector(`[data-delta="${r}"]:enabled`)??f.querySelector(`[data-delta]:enabled`)??f.querySelector(`[data-read="exhaustion"]`):void 0;e&&e.focus({preventScroll:!i})}}function x(){let e=document.querySelector(`#conditions`);if(!v.token){e.replaceChildren();return}let t=_(document.querySelector(`#search`).value),n=new Map(a(v.token).map(e=>[e.id,e])),r=o.filter(e=>_(`${e.name} ${e.thai}`).includes(t));r.sort((e,t)=>Number(n.has(t.id))-Number(n.has(e.id))),e.innerHTML=r.length?r.map(e=>{let t=n.get(e.id),r=`${t?`นำออก`:`เพิ่ม`} ${e.thai}`;return`<div class="condition-row ${t?`active`:``}">
      <button type="button" class="read" data-read="${e.id}" aria-controls="example-card" aria-expanded="${v.condition===e.id}">
        ${l(e.id,t)}
        <span><strong>${e.thai}</strong><small>${e.name}</small></span>
      </button>
      ${v.editable?`<button type="button" class="toggle" data-toggle="${e.id}" aria-label="${r}" title="${r}" ${v.pending?`aria-disabled="true"`:``}>${t?`−`:`+`}</button>`:t?`<span class="active-dot" aria-label="กำลังติดสถานะ"></span>`:``}
    </div>`}).join(``):`<p class="empty">ไม่พบสถานะที่ตรงกับคำค้น</p>`}function S(e){let n=document.querySelector(`#markers`),r=t({x:0,y:0,width:112,height:112,size:21},e.length),i=[...n.children],a=new Map(i.map(e=>[e.dataset.map,e]));for(let t of i)e.some(({id:e})=>e===t.dataset.map)||t.remove();e.forEach((e,t)=>{let i=c.get(e.id),o=r[t],s=a.get(e.id);s||(s=document.createElement(`button`),s.className=`map-marker`,s.type=`button`,s.dataset.map=e.id,n.append(s));let u=v.condition===e.id,d=`${i.name}${e.level?` ${e.level}`:``} · ${i.summary}`;s.setAttribute(`aria-label`,d),s.setAttribute(`aria-pressed`,String(u)),s.style.setProperty(`--mx`,`${o.x}px`),s.style.setProperty(`--my`,`${o.y}px`),s.querySelector(`img`)&&s.dataset.level===String(e.level)||(s.innerHTML=`${l(e.id,e)}<span class="map-tooltip" aria-hidden="true">${d}</span>`,s.dataset.level=String(e.level))})}function C(){let e=document.querySelector(`.demo-token`),t=document.querySelector(`#demo-ring`),n=document.querySelector(`.map-grid`),r,i=0,a=0;e.addEventListener(`pointerdown`,t=>{t.button===0&&(r={id:t.pointerId,x:t.clientX-i,y:t.clientY-a},e.setPointerCapture(t.pointerId))}),e.addEventListener(`pointermove`,e=>{if(r?.id!==e.pointerId)return;let o=Math.max(0,n.clientWidth/2-114),s=Math.max(0,n.clientHeight/2-115);i=Math.max(-o,Math.min(o,e.clientX-r.x)),a=Math.max(-s,Math.min(s,e.clientY-r.y)),t.style.setProperty(`--tx`,`${i}px`),t.style.setProperty(`--ty`,`${a}px`)}),e.addEventListener(`lostpointercapture`,()=>{r=void 0})}function w(e){let t=document.querySelector(`#message`);t.textContent=e,t.hidden=!e}async function T(t,r,i){if(!v.token||!v.editable||v.pending)return;let a=v.token.id;if(p)n(h,t,r,i);else{v.pending=!0,b(),w(``);try{await e.scene.items.updateItems([a],e=>{for(let a of e)s(a)&&n(a,t,r,i)});let[o]=await e.scene.items.getItems([a]);v.token?.id===a&&(v.token=s(o)?o:void 0)}catch(e){console.error(`Condition Rings`,e),w(`บันทึกสถานะไม่ได้ ลองใหม่อีกครั้ง`)}finally{v.pending=!1}}v.token?.id===a&&r&&(v.condition=t),b()}function E(t){let n=t.target.closest(`button`);if(!n||n.getAttribute(`aria-disabled`)===`true`)return;let{read:r,map:o,toggle:s,delta:c}=n.dataset;if(r||o)v.condition=v.condition===r?void 0:r||o,b(),v.condition&&(o||t.detail>0)&&document.querySelector(`#example-card`).scrollIntoView({block:`nearest`});else if(s)T(s,!a(v.token).some(({id:e})=>e===s));else if(c){let e=a(v.token).find(({id:e})=>e===`exhaustion`);e&&T(e.id,!0,Math.max(1,Math.min(6,e.level+Number(c))))}else n.classList.contains(`close`)&&e.popover.close(i)}var D=[],O=0;function k(){let e=v.sceneReady?D.find(e=>e.id===m&&s(e)&&(e.visible||v.editable)):void 0;e?.id!==v.token?.id&&(v.condition=void 0),v.token=e,b()}async function A(t){let n=++O;if(v.sceneReady=t,t){let t=await e.scene.items.getItems();if(n!==O)return;D=t}else D=[];k()}async function j(){let[t,n]=await Promise.all([e.player.getRole(),e.scene.isReady()]);v.editable=t===`GM`,e.player.onChange(e=>{v.editable=e.role===`GM`,k()}),e.scene.items.onChange(e=>{D=e,k()}),e.scene.onReadyChange(e=>void A(e).catch(M)),await A(n)}function M(e){console.error(`Condition Rings`,e),w(`เชื่อมกับฉากไม่ได้ ลองเปิดแผงใหม่อีกครั้ง`)}d(),y(),p||e.onReady(()=>void j().catch(M));
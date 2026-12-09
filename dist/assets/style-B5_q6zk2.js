import{_ as e,f as t,g as n}from"./model-CABqVOUD.js";function r(e,r,i=``){return`<img class="badge ${i}" src="${r?t(r):n(e)}" alt="" draggable="false">`}function i(e,t){let n=t?.level,{label:i,url:a}=e.source;return`<article class="condition-card" style="--condition:${e.color}">
    <div class="condition-title">
      ${r(e.id,t)}
      <div><h2>${e.thai}${n?` · ระดับ ${n}`:``}</h2><p>${e.name}</p></div>
    </div>
    <ul>${e.effects.map(e=>`<li>${e}</li>`).join(``)}</ul>
    ${n?`<p class="level-result">${n===6?`ระดับ 6 · เสียชีวิต`:`ระดับ ${n} · D20 Test −${n*2} · Speed −${n*5} ฟุต`}</p>`:``}
    ${a?`<a class="rule-link" target="_blank" rel="noopener noreferrer" href="${a}">${i} ↗</a>`:`<small>${i}</small>`}
  </article>`}function a(){let t=document.documentElement,n=window.matchMedia(`(prefers-color-scheme: light)`),r=()=>{t.dataset.theme=n.matches?`light`:`dark`};r(),e.isAvailable?e.onReady(()=>{let n=e=>{t.dataset.theme=e.mode===`LIGHT`?`light`:`dark`,t.style.setProperty(`--background`,e.background.default),t.style.setProperty(`--surface`,e.background.paper),t.style.setProperty(`--text`,e.text.primary),t.style.setProperty(`--muted`,e.text.secondary),t.style.setProperty(`--primary`,e.primary.main)},r=!1;e.theme.onChange(e=>{r=!0,n(e)}),e.theme.getTheme().then(e=>{r||n(e)}).catch(e=>console.error(`Condition Rings`,e))}):n.addEventListener(`change`,r)}export{r as n,i as r,a as t};
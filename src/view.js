import { badgeImageUrl, iconUrl } from './conditions.js';

export function badge(id, status, { lazy = false } = {}) {
  const url = status ? badgeImageUrl(status) : iconUrl(id);
  return `<img class="badge" ${lazy ? 'data-src' : 'src'}="${url}" alt="" width="150" height="150" draggable="false" decoding="async">`;
}

export function conditionCard(condition, status) {
  const level = status?.level;
  const { label, url } = condition.source;
  return `<article class="condition-card" style="--condition:${condition.color}">
    <div class="condition-title">
      ${badge(condition.id, status)}
      <div><h2 lang="en">${condition.name}</h2><p>${condition.thai}${level ? ` · ระดับ ${level}` : ''}</p></div>
    </div>
    <ul>${condition.effects.map((effect) => `<li>${effect}</li>`).join('')}</ul>
    ${level ? `<p class="level-result">${level === 6 ? 'ระดับ 6 · เสียชีวิต' : `ระดับ ${level} · D20 Test −${level * 2} · Speed −${level * 5} ฟุต`}</p>` : ''}
    ${url ? `<a class="rule-link" target="_blank" rel="noopener noreferrer" href="${url}">${label} ↗</a>` : `<small>${label}</small>`}
  </article>`;
}

import { emphasize, sections } from './effect-text.js';
import { badgeImageUrl, iconUrl } from './conditions.js';
import { escapeAttr, escapeHtml } from './html.js';

export function badge(id, status, { lazy = false } = {}) {
  const url = status ? badgeImageUrl(status) : iconUrl(id);
  return `<img class="badge" ${lazy ? 'data-src' : 'src'}="${escapeAttr(url)}" alt="" width="150" height="150" draggable="false" decoding="async">`;
}

export function conditionCard(condition, status, { headingTag = 'h2' } = {}) {
  const level = status?.level;
  const tag = headingTag === 'h1' ? 'h1' : 'h2';
  const { label, url } = condition.source;
  const color = escapeAttr(condition.color);
  const name = escapeHtml(condition.name);
  const thai = escapeHtml(condition.thai);
  const safeLabel = escapeHtml(label);
  const rules = sections(condition).map(({ title, text }) =>
    `<div><dt>${escapeHtml(title)}</dt><dd>${text.map(part => `<p>${emphasize(part)}</p>`).join('')}</dd></div>`
  ).join('');
  return `<article class="condition-card" style="--condition:${color}">
    <div class="condition-title">
      ${badge(condition.id, status)}
      <div><${tag} lang="en">${name}</${tag}><p>${thai}${level ? ` · ระดับ ${level}` : ''}</p></div>
    </div>
    ${condition.legacy ? '<span class="legacy-tag">Legacy 2014</span>' : ''}
    <dl class="rule-sections">${rules}</dl>
    ${level ? `<p class="level-result">${emphasize(level === 6 ? 'ระดับ 6 · เสียชีวิต' : `ระดับ ${level} · D20 Test −${level * 2} · Speed −${level * 5} ฟุต`)}</p>` : ''}
    ${url
      ? `<a class="rule-link" target="_blank" rel="noopener noreferrer" href="${escapeAttr(url)}">${safeLabel} <span aria-hidden="true">↗</span><span class="sr-only"> (เปิดแท็บใหม่)</span></a>`
      : `<small class="rule-source">${safeLabel}</small>`}
  </article>`;
}

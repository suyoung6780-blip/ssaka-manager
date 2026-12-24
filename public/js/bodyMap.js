// 통증 부위 몸 그림 — 앞 · 뒤에서 눌러 고르기 (여러 곳). 고른 곳은 '부상 부위' 글 칸에도 그대로 이어 적어요
// 왼쪽 · 오른쪽은 선수 몸 기준: 앞 그림은 화면 왼쪽이 선수 오른쪽, 뒤 그림은 화면 왼쪽이 선수 왼쪽
import { esc } from './ui.js';

const R = '오른쪽'; const L = '왼쪽';
// [이름, 모양, 앞 그림에서 화면 왼쪽(선수 오른쪽) 좌표 · 가운데면 side 없음]
const FRONT = [
  ['머리', 'c', 60, 22, 15], ['목', 'r', 53, 38, 14, 10],
  ['어깨', 'e', 37, 55, 11, 8, 'pair'], ['가슴', 'r', 43, 50, 34, 32], ['배', 'r', 45, 83, 30, 29],
  ['사타구니', 'r', 47, 113, 26, 15], ['팔', 'r', 18, 62, 13, 56, 'pair'], ['손 · 손목', 'e', 24, 127, 8, 10, 'pair'],
  ['허벅지 앞', 'r', 43, 130, 16, 46, 'pair'], ['무릎', 'e', 51, 184, 9, 8, 'pair'], ['정강이', 'r', 44, 193, 14, 39, 'pair'],
  ['발목', 'e', 51, 238, 8, 5, 'pair'], ['발', 'e', 49, 250, 11, 6, 'pair'],
];
const BACK = [
  ['머리', 'c', 60, 22, 15], ['목', 'r', 53, 38, 14, 10],
  ['어깨', 'e', 37, 55, 11, 8, 'pair'], ['등', 'r', 43, 50, 34, 32], ['허리', 'r', 45, 83, 30, 29],
  ['엉덩이', 'r', 43, 112, 34, 20], ['팔', 'r', 18, 62, 13, 56, 'pair'], ['손 · 손목', 'e', 24, 127, 8, 10, 'pair'],
  ['허벅지 뒤', 'r', 43, 133, 16, 43, 'pair'], ['무릎 뒤', 'e', 51, 184, 9, 8, 'pair'], ['종아리', 'r', 44, 193, 14, 39, 'pair'],
  ['아킬레스건', 'e', 51, 238, 8, 5, 'pair'], ['발뒤꿈치', 'e', 49, 250, 11, 6, 'pair'],
];
// 화면 왼쪽 좌표를 오른쪽으로 뒤집기 (가운데 60 기준)
const flip = (sh, a) => (sh === 'c' || sh === 'e' ? [120 - a[0], ...a.slice(1)] : [120 - a[0] - a[2], ...a.slice(1)]);
function parts(list, view) {
  const out = [];
  list.forEach(([name, sh, ...rest]) => {
    const pair = rest[rest.length - 1] === 'pair'; const a = pair ? rest.slice(0, -1) : rest;
    if (!pair) { out.push({ name, sh, a }); return; }
    // 앞: 화면 왼쪽 = 선수 오른쪽 · 뒤: 화면 왼쪽 = 선수 왼쪽
    const leftSide = view === 'front' ? R : L; const rightSide = view === 'front' ? L : R;
    out.push({ name: `${leftSide} ${name}`, sh, a });
    out.push({ name: `${rightSide} ${name}`, sh, a: flip(sh, a) });
  });
  return out;
}
const shape = (p, on) => {
  const at = `data-bp="${esc(p.name)}" class="bp ${on ? 'on' : ''}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${esc(p.name)}"`;
  if (p.sh === 'c') return `<circle cx="${p.a[0]}" cy="${p.a[1]}" r="${p.a[2]}" ${at}><title>${esc(p.name)}</title></circle>`;
  if (p.sh === 'e') return `<ellipse cx="${p.a[0]}" cy="${p.a[1]}" rx="${p.a[2]}" ry="${p.a[3]}" ${at}><title>${esc(p.name)}</title></ellipse>`;
  return `<rect x="${p.a[0]}" y="${p.a[1]}" width="${p.a[2]}" height="${p.a[3]}" rx="${Math.min(8, p.a[2] / 2)}" ${at}><title>${esc(p.name)}</title></rect>`;
};
const fig = (list, view, sel, label) => `<figure class="bm-fig"><svg viewBox="0 0 120 262" aria-label="${label} 몸 그림">${parts(list, view).map((p) => shape(p, sel.has(p.name))).join('')}</svg><figcaption>${label}</figcaption></figure>`;

export function bodyMapHtml(selected = []) {
  const sel = new Set(selected);
  return `<div class="body-map" data-bodymap>
    <p class="bm-tip">아픈 곳을 눌러요 <small>여러 곳 · 다시 누르면 빠져요 · 왼쪽 · 오른쪽은 <b>내 몸</b> 기준</small></p>
    <div class="bm-figs">${fig(FRONT, 'front', sel, '앞')}${fig(BACK, 'back', sel, '뒤')}</div>
    <p class="bm-picked ${selected.length ? '' : 'none'}" data-bm-picked>${selected.length ? esc(selected.join(' · ')) : '아직 고르지 않았어요'}</p>
    <input type="hidden" name="injuryParts" value="${esc(selected.join('|'))}">
  </div>`;
}

// 눌러서 고르기 · 고른 것을 '부상 부위' 글 칸에도 (직접 적은 말은 뒤에 남김)
export function bindBodyMap(root, textInput) {
  const box = root.querySelector('[data-bodymap]'); if (!box) return;
  const hidden = box.querySelector('[name=injuryParts]');
  let sel = hidden.value ? hidden.value.split('|').filter(Boolean) : [];
  const all = new Set([...box.querySelectorAll('[data-bp]')].map((x) => x.dataset.bp));
  // 예전에 글로만 적은 부위(예: '왼쪽 발목')도 그림에 표시
  if (textInput) textInput.value.split(/\s*[·,]\s*/).map((x) => x.trim()).forEach((x) => { if (all.has(x) && !sel.includes(x)) sel.push(x); });
  const sync = (fire = true) => {
    box.querySelectorAll('[data-bp]').forEach((x) => { const on = sel.includes(x.dataset.bp); x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    const pk = box.querySelector('[data-bm-picked]'); pk.textContent = sel.length ? sel.join(' · ') : '아직 고르지 않았어요'; pk.classList.toggle('none', !sel.length);
    hidden.value = sel.join('|');
    if (textInput) {
      // 글 칸: 고른 부위 + 직접 적은 다른 말 (예: '삐끗함')
      const extra = textInput.value.split(/\s*[·,]\s*/).map((x) => x.trim()).filter((x) => x && !all.has(x));
      textInput.value = [...sel, ...extra].join(' · ');
    }
    if (fire) hidden.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const toggle = (name) => { sel = sel.includes(name) ? sel.filter((x) => x !== name) : [...sel, name]; sync(); };
  box.addEventListener('click', (e) => { const p = e.target.closest('[data-bp]'); if (p) toggle(p.dataset.bp); });
  box.addEventListener('keydown', (e) => { const p = e.target.closest('[data-bp]'); if (p && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(p.dataset.bp); } });
  sync(false);
}

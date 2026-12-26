// 운영자 전체 공지 배너 — 모든 화면 맨 위 (운영자 화면은 무거워서 따로, 공지 배너만 늘 불러옴)
import { db, doc, getDoc } from '../fb.js';
import { esc } from '../ui.js';

export const ref = () => doc(db, 'system', 'notice');
export const text = (s) => esc(s).replace(/\n/g, '<br>');

export const bannerHtml = (n, { preview = false } = {}) => `
  <div class="sys-notice ${n.level === 'important' ? 'important' : ''}">
    <span class="sys-tag">${n.level === 'important' ? '중요' : '공지'}</span>
    <div class="sys-body"><strong>${esc(n.title || '')}</strong>${n.body ? `<p>${text(n.body)}</p>` : ''}</div>
  </div>`;

// 화면 맨 위 배너 — [✕ 숨기기] 누르면 제목 한 줄로 접힘 (이 기기 · 이 공지에만). 운영자가 공지를 바꾸면 다시 펼쳐서 뜸
const keyOf = (n) => { let h = 0; const t = `${n.level}|${n.title}|${n.body}`; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return `ssaka-notice-hide:${h}`; };
const isHidden = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const setHidden = (k, on) => { try { if (on) localStorage.setItem(k, '1'); else localStorage.removeItem(k); } catch { /* */ } };
export async function loadBanner(box) {
  if (!box) return;
  let n = null;
  try { const s = await getDoc(ref()); n = s.exists() ? s.data() : null; } catch { /* 읽기 실패 시 배너 없음 */ }
  if (!n?.on || !n.title) { box.innerHTML = ''; return; }
  const k = keyOf(n);
  const draw = () => {
    box.innerHTML = isHidden(k)
      ? `<button type="button" class="sys-notice sys-mini ${n.level === 'important' ? 'important' : ''}" data-nshow aria-label="공지 펼치기"><span class="sys-tag">${n.level === 'important' ? '중요' : '공지'}</span><strong>${esc(n.title)}</strong><em>펼치기</em></button>`
      : bannerHtml(n).replace('</div>\n  </div>', '</div>\n    <button type="button" class="sys-x" data-nhide aria-label="공지 숨기기" title="숨기기">✕</button>\n  </div>');
    box.querySelector('[data-nhide]')?.addEventListener('click', () => { setHidden(k, true); draw(); });
    box.querySelector('[data-nshow]')?.addEventListener('click', () => { setHidden(k, false); draw(); });
  };
  draw();
}

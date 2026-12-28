// 시제품 3.0: 해가 바뀌면 (1~3월) 학년 · 등번호를 바꾸라고 알림
// 선수: 앱을 열면 창으로 한 번 (작년 학년이면 다음 학년을 미리 채움) · 홈 카드 · 지도자: 홈에 확인 현황
// 번호가 바뀌어도 지난 경기 · 영상은 그때 번호로 남음 (numbers 기록 — store.js numberAt)
import { db, doc, updateDoc, collection, getDocs, query, where } from '../fb.js';
import { state, hasFeature, inTeam, isOwner, nextNumbers, publicProfile, curSeason, spaceKind } from '../store.js';
import { setNews } from '../news.js';
import { esc, modal, toast, fail, confirmBox } from '../ui.js';
import { transferMember, removeMember } from '../pages/team.js';

// '초6으로' · '초2로' — 마지막 글자 받침 보고 (ㄹ 받침은 '로')
const ro = (w) => { const c = String(w).slice(-1); const dg = { 0: 1, 1: 0, 2: 0, 3: 1, 4: 0, 5: 0, 6: 1, 7: 0, 8: 0, 9: 0 }; const k = c.charCodeAt(0) - 0xac00;
  const b = /\d/.test(c) ? dg[c] : k >= 0 && k < 11172 ? (k % 28 && k % 28 !== 8 ? 1 : 0) : 0; return `${w}${b ? '으로' : '로'}`; };
export const GRADES = ['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3', '대학', '성인'];
// 다음 학년 짐작 (고3부터는 졸업 · 진학이 달라서 그대로 두고 직접 고르게)
export const nextGrade = (g) => { const i = GRADES.indexOf(g); return i >= 0 && i < GRADES.indexOf('고3') ? GRADES[i + 1] : g || ''; };
const force = () => new URLSearchParams(location.search).has('newseason');
// 시즌 = 팀이 정한 시즌 (코치가 '다음 시즌으로 넘기기'를 누르면 그날부터 다음 해 시즌) · 없으면 달력 연도
export const seasonYear = () => +curSeason();
// 팀이 시즌을 넘긴 날 (이번 시즌) — 없으면 ''
export const seasonStartDay = () => state.team?.seasonStarts?.[String(seasonYear())] || '';
const daysSince = (d) => (d ? (Date.now() - new Date(`${d}T00:00`).getTime()) / 864e5 : 1e9);
// 알림 기간: 1~3월, 또는 코치가 시즌을 넘긴 뒤 120일
export const inSeasonWindow = () => new Date().getMonth() < 3 || daysSince(seasonStartDay()) <= 120 || force();
// 이 선수가 올해 학년 · 등번호를 확인했는지
export const confirmed = (p) => +(p?.numYear || 0) >= seasonYear(); // 시즌을 되돌려도 새 시즌으로 이미 고친 선수는 다시 묻지 않음
export const seasonDue = () => hasFeature('proto3') && inTeam() && spaceKind() === 'team' && state.profile?.role === 'player' && inSeasonWindow() && !confirmed(state.profile);

// 올해 학년 칸에 미리 넣을 값: 작년에 적은 학년이면 한 학년 올려서
export const suggestGrade = (p) => (p?.grade && +(p.gradeYear || 0) < seasonYear() ? nextGrade(p.grade) : p?.grade || '');

export async function saveSeason({ grade, number }) {
  const yr = seasonYear(); const p = state.profile;
  const d = { grade: grade || '', gradeYear: yr, number: number || '', numYear: yr };
  if (p.grade && +(p.gradeYear || 0) < yr) d.gradePrev = p.grade; // 작년 학년 (졸업했는지 보려고)
  const h = nextNumbers(p, d.number); if (h) d.numbers = h;
  await updateDoc(doc(db, 'users', state.user.uid), d);
  Object.assign(p, d);
  await updateDoc(doc(db, 'teams', state.team.id, 'members', state.user.uid), publicProfile(p));
}

let shown = false;
export function seasonPopup({ always = false, onDone } = {}) {
  if (!always && (shown || !seasonDue())) return null;
  shown = true;
  // '나중에'를 누르면 하루 뒤에 다시 물어봄
  const LK = `ssaka.season.later.${state.user?.uid}`; const day = new Date().toDateString();
  try { if (!always && !force() && localStorage.getItem(LK) === day) return null; } catch { /* */ }
  const p = state.profile; const yr = seasonYear(); const g = suggestGrade(p);
  const m = modal(`<span class="eyebrow">NEW SEASON</span><h2>${yr} 시즌이 시작됐어요</h2>
    <p class="muted small">${seasonStartDay() ? '코치님이 다음 시즌으로 넘겼어요. ' : ''}새 시즌 <b>학년</b>과 <b>등번호</b>를 확인해 주세요. 번호가 바뀌어도 지난 경기 · 영상 기록은 그때 번호로 남아요.</p>
    <form class="ns-form">
      <div class="grid2">
        <label>학년<select name="grade"><option value="">-</option>${GRADES.map((x) => `<option ${x === g ? 'selected' : ''}>${x}</option>`).join('')}</select>
          ${p.grade && g !== p.grade ? `<small class="muted">작년 ${esc(p.grade)} → ${esc(ro(g))} 채워 뒀어요</small>` : ''}</label>
        <label>등번호<input name="number" type="number" min="0" max="99" inputmode="numeric" value="${esc(p.number || '')}">
          ${p.number ? `<small class="muted">지금 ${esc(p.number)}번</small>` : ''}</label>
      </div>
      <div class="row end ns-acts"><button type="button" class="btn ghost" data-later>나중에</button><button class="btn">${yr} 시즌으로 저장</button></div>
    </form>`);
  const f = m.el.querySelector('form');
  m.el.querySelector('[data-later]').onclick = () => { try { localStorage.setItem(LK, day); } catch { /* */ } m.close(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await saveSeason({ grade: f.grade.value, number: String(f.number.value || '').trim() });
      m.close(); document.querySelectorAll('.ph-season').forEach((x) => x.remove()); toast(`${yr} 시즌 학년 · 등번호를 저장했어요.`); refreshSeasonNews(); onDone?.();
    } catch (err) { fail(err); }
  };
  return m;
}

// 지도자 홈: 새 시즌 확인 현황 (1~3월)
export function coachSeasonCard(players) {
  // 11 · 12월: 팀 대표에게 '다음 시즌으로 넘기기' 안내 (아직 안 넘겼을 때)
  if (isOwner() && spaceKind() === 'team' && new Date().getMonth() >= 10 && seasonYear() === new Date().getFullYear() && players.length) {
    return `<section class="card hcard ns-coach"><div class="card-head"><h3>다음 시즌 준비</h3><a href="#/locker" class="more">락커룸 →</a></div>
      <p class="small">학년이 올라갈 때가 되면 락커룸에서 <b>${seasonYear() + 1} 시즌으로 넘기기</b>를 눌러 주세요. 선수에게 학년 · 등번호 확인 알림이 가고, 기록실은 새 시즌부터 보여요.</p></section>`;
  }
  // 개인 계정(보호자) · 지도자 계정은 졸업 · 다음 시즌 넘기기가 없음 — 팀 계정에만
  if (spaceKind() !== 'team' || !hasFeature('proto3') || !inSeasonWindow() || !players.length) return '';
  const yr = seasonYear(); const not = players.filter((x) => !confirmed(x));
  // 올해 확인한 선수끼리 같은 번호
  const by = {}; players.filter((x) => confirmed(x) && x.number).forEach((x) => (by[x.number] ||= []).push(x.name || ''));
  const dup = Object.entries(by).filter(([, l]) => l.length > 1);
  const grads = isOwner() ? gradList(players) : [];
  if (!not.length && !dup.length && !grads.length) return '';
  return `<section class="card hcard ns-coach"><div class="card-head"><h3>${yr} 새 시즌 학년 · 등번호</h3><a href="#/locker" class="more">락커룸 →</a></div>
    <p><b>${players.length - not.length}</b><span class="muted">/${players.length}명 확인</span></p>
    ${not.length ? `<p class="small">아직 안 한 선수: ${not.slice(0, 8).map((x) => `${x.number ? `${esc(x.number)} ` : ''}${esc(x.name || '')}`).join(' · ')}${not.length > 8 ? ` 외 ${not.length - 8}명` : ''}</p>` : ''}
    ${grads.length ? `<p class="small ns-grad" data-gradn>졸업 <b>${grads.length}명</b> (${grads.slice(0, 5).map((x) => esc(x.name || '')).join(' · ')}) <button type="button" class="btn sm" data-gradfix>졸업 정리하기</button></p>` : ''}
    ${dup.length ? `<p class="small ns-dup">같은 번호: ${dup.map(([n, l]) => `<b>${esc(n)}번</b> ${l.map(esc).join(' · ')}`).join(' / ')}</p>` : ''}
    <p class="muted small">선수가 앱을 열면 창으로 알려요 · 작년 학년은 한 학년 올려서 미리 채워 줘요</p></section>`;
}

// ───────── 졸업 정리 (팀 대표) — 초6 · 중3 · 고3이 해를 넘기면 내보내기 또는 상급학교 팀으로 이적 ─────────
const LAST = { 초6: '중학교', 중3: '고등학교', 고3: '대학 · 성인' };
// 작년 학년이 졸업 학년이면 졸업 (올해 아직 안 고쳤으면 지금 학년으로, 고쳤으면 작년 학년으로 봄)
export function gradOf(m) {
  const yr = seasonYear();
  if (m.role !== 'player' || +(m.gradKeep || 0) === yr) return null;
  const prev = +(m.gradeYear || 0) < yr ? m.grade : +(m.gradeYear || 0) === yr ? m.gradePrev : '';
  return LAST[prev] && (+(m.gradeYear || 0) < yr || m.grade !== prev) ? { from: prev, to: LAST[prev] } : null;
}
const gradList = (ms) => ms.filter((m) => m.approved !== false && gradOf(m));

let gShown = false;
export async function gradPopup({ always = false, onDone } = {}) {
  if (spaceKind() !== 'team') return null; // 개인 계정(보호자) · 지도자 계정은 졸업 정리 없음
  if (!always && (gShown || !hasFeature('proto3') || !inTeam() || !isOwner() || !inSeasonWindow())) return null;
  gShown = true;
  const LK = `ssaka.grad.later.${state.user?.uid}`; const day = new Date().toDateString();
  try { if (!always && !force() && localStorage.getItem(LK) === day) return null; } catch { /* */ }
  let list;
  try { list = gradList((await getDocs(collection(db, 'teams', state.team.id, 'members'))).docs.map((d) => ({ id: d.id, ...d.data() }))); } catch { return null; }
  if (!list.length) return null;
  const yr = seasonYear();
  const m = modal(`<span class="eyebrow">GRADUATION</span><h2>졸업한 선수가 있어요 <small class="muted" data-gcnt>${list.length}명</small></h2>
    <p class="muted small">${yr} 시즌이 되면서 학교가 바뀌는 선수예요. <b>상급학교 팀으로 이적</b>을 보내거나 <b>내보내기</b>를 해 주세요. 우리 팀에서 쓴 일지 · 기록은 우리 팀에 남아요.</p>
    <ul class="list gr-list">${list.map((x) => { const g = gradOf(x); return `<li data-gid="${esc(x.id)}"><div class="gr-who"><b>${x.number ? `${esc(x.number)} ` : ''}${esc(x.name || '')}</b><small>작년 ${esc(g.from)} → ${esc(g.to)}</small></div>
      <div class="row gr-acts"><button type="button" class="btn sm" data-gtr>상급학교로 이적</button><button type="button" class="btn ghost sm" data-gkick>내보내기</button><button type="button" class="link-btn small" data-gkeep>우리 팀에 그대로</button></div>
      <div class="gr-tbox" hidden><input type="search" placeholder="보낼 팀 이름 · 대표 이름 검색" data-gq><ul class="team-results" data-gres></ul></div></li>`; }).join('')}</ul>
    <div class="row end ns-acts"><button type="button" class="btn ghost" data-later>나중에</button></div>`, { wide: true });
  m.el.querySelector('[data-later]').onclick = () => { try { localStorage.setItem(LK, day); } catch { /* */ } m.close(); };
  const done = (li, msg) => { li.remove(); toast(msg); onDone?.(); const c = m.el.querySelectorAll('[data-gid]').length; const h = m.el.querySelector('[data-gcnt]'); if (h) h.textContent = `${c}명`; if (!m.el.querySelector('[data-gid]')) { m.close(); toast('졸업 정리를 마쳤어요.'); } };
  let teams = null;
  m.el.querySelectorAll('[data-gid]').forEach((li) => {
    const x = list.find((y) => y.id === li.dataset.gid);
    li.querySelector('[data-gtr]').onclick = () => { const b = li.querySelector('.gr-tbox'); b.hidden = !b.hidden; if (!b.hidden) b.querySelector('input').focus(); };
    li.querySelector('[data-gkick]').onclick = async () => {
      if (!(await confirmBox(`${x.name}님을 팀에서 내보낼까요? 다시 들어오려면 팀 코드로 신청해야 해요.`))) return;
      try { await removeMember(x); done(li, `${x.name}님을 내보냈어요.`); } catch (e) { fail(e); }
    };
    li.querySelector('[data-gkeep]').onclick = async () => {
      try { await updateDoc(doc(db, 'teams', state.team.id, 'members', x.id), { gradKeep: yr }); done(li, `${x.name}님은 우리 팀에 그대로 있어요.`); } catch (e) { fail(e); }
    };
    li.querySelector('[data-gq]').oninput = async (ev) => {
      const q = ev.target.value.trim().toLowerCase(); const box = li.querySelector('[data-gres]');
      if (!q) { box.innerHTML = ''; return; }
      if (!teams) {
        box.innerHTML = '<li class="muted small">불러오는 중…</li>';
        try { teams = (await getDocs(query(collection(db, 'teams'), where('status', '==', 'active')))).docs.map((d) => ({ id: d.id, ...d.data() })).filter((t) => t.id !== state.team.id && !t.hidden); } catch (e) { box.innerHTML = `<li class="muted small">${esc(e.message || e)}</li>`; return; }
      }
      const hit = teams.filter((t) => `${t.name || ''} ${t.ownerName || ''}`.toLowerCase().includes(q)).slice(0, 6);
      box.innerHTML = hit.length ? hit.map((t) => `<li class="talk"><a href="javascript:void 0"><span class="cat">${esc(t.category || '')}</span><strong>${esc(t.name)}</strong><span class="lock">${esc(t.ownerName || '')}</span></a><button type="button" class="btn sm" data-to="${esc(t.id)}">이적 보내기</button></li>`).join('') : '<li class="muted small">검색 결과가 없어요.</li>';
      box.querySelectorAll('[data-to]').forEach((b) => (b.onclick = async () => {
        const to = teams.find((t) => t.id === b.dataset.to);
        if (!(await confirmBox(`${x.name}님을 ${to.name} 팀으로 이적 보낼까요? 우리 팀에서 바로 빠지고, ${to.name} 대표가 승인하면 그 팀에 들어가요.`))) return;
        try { await transferMember(x, to); done(li, `${x.name}님을 ${to.name} 팀으로 보냈어요. 그 팀 대표가 승인하면 들어가요.`); } catch (e) { fail(e); }
      }));
    };
  });
  return m;
}
// 지도자 홈 카드의 '졸업 정리하기' 버튼
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-gradfix]')) gradPopup({ always: true, onDone: () => document.querySelector('[data-gradn]')?.remove() }); });

// ───────── 다음 시즌으로 넘기기 (락커룸 · 팀 대표) ─────────
// 날짜는 그대로 두고, 누른 날부터 기록실 · 분석실 · 첫 화면 성적이 다음 시즌으로 묶임. 지난 시즌은 고르기로 언제든 봄
const fmtD = (d) => { const [, m, dd] = String(d).split('-'); return `${+m}월 ${+dd}일`; };
export function seasonPassCard(players) {
  if (spaceKind() !== 'team') return '';
  const yr = seasonYear(); const start = seasonStartDay(); const cal = new Date().getFullYear();
  const not = players.filter((x) => !confirmed(x));
  const canNext = yr <= cal; // 한 시즌 앞까지만
  return `<section class="card sp-card" data-sp>
    <div class="card-head"><h3>시즌 <small class="muted">지금 <b>${yr} 시즌</b>${start ? ` · ${fmtD(start)}부터` : ''}</small></h3></div>
    ${start || inSeasonWindow() ? `<p class="small">선수 학년 · 등번호 확인 <b>${players.length - not.length}</b><span class="muted">/${players.length}명</span>${not.length ? ` <span class="muted">· 아직: ${not.slice(0, 6).map((x) => esc(x.name || '')).join(' · ')}${not.length > 6 ? ` 외 ${not.length - 6}명` : ''}</span>` : ''}</p>` : ''}
    <p class="muted small">시즌을 넘기면 기록실 · 득점 실점 분석 · 첫 화면 성적이 <b>${canNext ? yr + 1 : yr} 시즌</b>으로 먼저 보여요. 경기 날짜는 그대로고, 지난 시즌 기록은 시즌 고르기에서 언제든 볼 수 있어요. 선수에게는 학년 · 등번호를 고치라는 알림이 가요.</p>
    ${isOwner() ? `<div class="row">${canNext ? `<button type="button" class="btn" data-sp-next>${yr + 1} 시즌으로 넘기기</button>` : ''}${start ? `<button type="button" class="btn ghost sm" data-sp-undo>${yr - 1} 시즌으로 되돌리기</button>` : ''}</div>` : '<p class="muted small">시즌 넘기기는 팀 대표가 할 수 있어요.</p>'}
  </section>`;
}
const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function bindSeasonPass(root, redraw) {
  const t = state.team;
  const save = async (starts, msg) => {
    try { await updateDoc(doc(db, 'teams', t.id), { seasonStarts: starts }); t.seasonStarts = starts; toast(msg); redraw?.(); } catch (e) { fail(e); }
  };
  root.querySelector('[data-sp-next]')?.addEventListener('click', async () => {
    const nx = seasonYear() + 1;
    if (!(await confirmBox(`오늘부터 ${nx} 시즌으로 넘길까요?\n\n· 기록실 · 분석실 · 첫 화면 성적이 ${nx} 시즌으로 먼저 보여요\n· 경기 날짜는 바뀌지 않고, ${nx - 1} 시즌 기록은 그대로 남아요\n· 선수에게 학년 · 등번호를 확인하라는 알림이 가요`))) return;
    save({ ...(t.seasonStarts || {}), [String(nx)]: todayYmd() }, `${nx} 시즌으로 넘겼어요. 선수들이 앱을 열면 학년 · 등번호 확인 창이 떠요.`);
  });
  root.querySelector('[data-sp-undo]')?.addEventListener('click', async () => {
    const yr = seasonYear();
    if (!(await confirmBox(`${yr - 1} 시즌으로 되돌릴까요? ${fmtD(seasonStartDay())}부터의 경기가 다시 ${yr - 1} 시즌으로 묶여요. 기록은 지워지지 않아요.`))) return;
    const st = { ...(t.seasonStarts || {}) }; delete st[String(yr)];
    save(st, `${yr - 1} 시즌으로 되돌렸어요.`);
  });
}
// 선수 새 소식: 코치가 시즌을 넘겼는데 아직 학년 · 등번호를 안 고쳤으면 한 줄
export function refreshSeasonNews() {
  const st = seasonStartDay();
  setNews('/me', seasonDue() && st ? [{ t: new Date(`${st}T00:00`).getTime() + 1, text: `${seasonYear()} 시즌 시작 — 내 학년 · 등번호를 확인해 주세요`, href: '/me' }] : []);
}

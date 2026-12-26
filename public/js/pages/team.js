import {
  db, collection, doc, query, where, orderBy, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch,
} from '../fb.js';
import {
  esc, text, toast, fail, formData, modal, confirmBox, fmtDate, todayStr, pageHead, empty, options, avatar,
  ROLES, MATCH_TYPES, sortGroups, sortBar, bindSortBar, getSort, byName, kpiStrip, posGroup, POS_GROUPS } from '../ui.js';
import { state, isCoach, isOwner, hasFeature, go, seatLimit, SPACES, spaceKind, isPersonal, roleName, seasonOf, curSeason, seasonList } from '../store.js';
import * as GL from '../proto/goalLog.js';
import * as SEA from '../proto/season.js';
import { createPad, formationData, is8 } from '../tactic.js';
import { keepDraft, fillFields, draftStrip, autoDraft } from '../drafts.js';

const tcol = (...p) => collection(db, 'teams', state.team.id, ...p);
const tdoc = (...p) => doc(db, 'teams', state.team.id, ...p);

// all: 입장 승인 대기 멤버까지 (락커룸 승인 목록용)
async function members(all = false) {
  const s = await getDocs(tcol('members'));
  return s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((m) => all || m.approved !== false);
}
const nameOf = (list, id) => list.find((m) => m.id === id)?.name || '';

// ───────── 게임모델 ─────────
const PATTERN_CATS = ['빌드업', '공격', '수비', '전환', '세트피스', '기타'];
let patCat = '전체';
const MODEL_FIELDS = [
  ['philosophy', '팀 철학 · 스타일'],
  ['inPossession', '공격 원칙 (In Possession)'],
  ['outPossession', '수비 원칙 (Out of Possession)'],
  ['transition', '전환 (공격↔수비)'],
  ['setPieces', '세트피스'],
  ['rules', '팀 규칙'],
];

export async function gameModel(el) {
  const [snap, list] = await Promise.all([getDoc(tdoc('private', 'gameModel')), members()]);
  const gm = snap.data() || {};
  const players = list.filter((m) => m.role === 'player');

  const view = () => {
    el.innerHTML = `${pageHead('GAME MODEL', '게임모델', isCoach() ? '<button class="btn" data-edit>편집</button>' : '')}
    <div class="gm">
      <section class="card">
        <div class="card-head"><h3>기본 포메이션 ${esc(gm.formation || '')}${is8(gm.formation) ? ' <small class="muted">8대8</small>' : ''}</h3></div>
        <div data-pad></div>
      </section>
      <section class="card">
        <h3>주장단</h3>
        <div class="captains">
          ${[['captain', '주장', 'C'], ['viceCaptain', '부주장', 'VC'], ['viceCaptain2', '부주장', 'VC']].map(([k, l, b]) => {
            const m = list.find((x) => x.id === gm[k]);
            return `<div class="captain">${m ? avatar(m.photo, m.name, 'lg') : '<span class="avatar lg">-</span>'}<span class="badge">${b}</span><strong>${esc(m?.name || '미지정')}</strong><small>${l}</small></div>`;
          }).join('')}
        </div>
        ${MODEL_FIELDS.map(([k, l]) => gm[k] ? `<h4>${l}</h4><div class="prose">${text(gm[k])}</div>` : '').join('')}
        ${!MODEL_FIELDS.some(([k]) => gm[k]) ? empty('아직 게임모델이 작성되지 않았습니다.') : ''}
      </section>
    </div>
    <section class="gm-pats">
      <div class="card-head"><h2>패턴 · 작전판 <small class="muted">${(gm.patterns || []).length}개</small></h2>${isCoach() ? '<button class="btn sm" data-padd>+ 패턴 만들기</button>' : ''}</div>
      ${(gm.patterns || []).length ? kpiStrip([
        { l: '패턴', v: (gm.patterns || []).length, u: '개', stack: PATTERN_CATS.map((c, i) => [(gm.patterns || []).filter((x) => x.cat === c).length, ['#4ea1ff', '#39e75f', '#ff6b5a', '#ffb020', '#b48cff', '#8e8e93'][i % 6], c]), s: PATTERN_CATS.filter((c) => (gm.patterns || []).some((x) => x.cat === c)).map((c) => `${esc(c)} <b>${(gm.patterns || []).filter((x) => x.cat === c).length}</b>`).join(' · ') },
      ]) : ''}
      <div class="chips wrap">${['전체', ...PATTERN_CATS].map((c) => `<button class="chip ${c === patCat ? 'on' : ''}" data-pcat="${c}">${c}${c !== '전체' ? ` <small>${(gm.patterns || []).filter((x) => x.cat === c).length}</small>` : ''}</button>`).join('')}</div>
      ${isCoach() ? '<div data-pdrafts hidden></div>' : ''}<div class="pat-grid" data-pats></div>
    </section>`;
    createPad(el.querySelector('[data-pad]'), gm.pad || formationData(gm.formation || '4-3-3', false), { editable: false });
    el.querySelector('[data-edit]')?.addEventListener('click', edit);
    drawPats();
    el.querySelectorAll('[data-pcat]').forEach((b) => (b.onclick = () => { patCat = b.dataset.pcat; view(); }));
    el.querySelector('[data-padd]')?.addEventListener('click', () => patEditor(null));
    mountDrafts();
  };
  // 만들다 만 패턴 (새로 만들 때마다 따로 남음)
  let drawDrafts = () => {};
  const PSCOPE = () => `${state.team.id}/pattern`;
  const mountDrafts = () => {
    const box = el.querySelector('[data-pdrafts]');
    if (!box) return;
    drawDrafts = draftStrip(box, PSCOPE(), {
      label: '만들다 만 패턴',
      onResume: (d) => {
        const x = d.id.startsWith('new') ? null : (gm.patterns || []).find((p) => p.id === d.id);
        patEditor(x, d);
      },
    });
  };

  // ───────── 패턴 (세트피스 · 빌드업 등 작전판 여러 개) ─────────
  const savePats = async (patterns) => {
    await setDoc(tdoc('private', 'gameModel'), { patterns, updatedAt: serverTimestamp() }, { merge: true });
    gm.patterns = patterns;
  };
  function drawPats() {
    const box = el.querySelector('[data-pats]');
    const list = (gm.patterns || []).filter((x) => patCat === '전체' || x.cat === patCat);
    box.innerHTML = list.length ? list.map((x) => `<article class="pat-card" data-pid="${x.id}">
        <div data-pthumb></div>
        <div class="pat-body"><span class="tag">${esc(x.cat)}</span>${x.pad?.steps?.length ? ' <span class="tag">움직임</span>' : ''}<strong>${esc(x.title)}</strong></div></article>`).join('')
      : empty(isCoach() ? '아직 패턴이 없어요. [+ 패턴 만들기]로 코너킥 · 프리킥 · 빌드업 같은 약속을 작전판으로 남겨 보세요.' : '아직 등록된 패턴이 없어요.');
    box.querySelectorAll('[data-pid]').forEach((c) => {
      const x = gm.patterns.find((p) => p.id === c.dataset.pid);
      createPad(c.querySelector('[data-pthumb]'), x.pad, { editable: false, play: false });
      c.onclick = () => patView(x);
    });
  }
  function patView(x) {
    const m = modal(`<span class="eyebrow">${esc(x.cat)}</span><h2>${esc(x.title)}</h2>
      <div data-vpad></div>
      ${x.note ? `<div class="prose">${text(x.note)}</div>` : ''}
      ${isCoach() ? `<div class="row end"><button class="btn ghost sm" data-ximg>이미지로 저장</button>${(x.pad?.steps || []).length || (x.pad?.items || []).some((i) => i.k === 'arrow') ? '<button class="btn ghost sm" data-xvid>영상으로 저장</button>' : ''}<button class="btn ghost sm" data-pdel>삭제</button><button class="btn sm" data-pedit>수정</button></div>` : ''}`, { wide: true });
    const ex = async (kind, b) => (await import('./training.js')).exportPad(kind, x.pad, x.title, b);
    m.el.querySelector('[data-ximg]')?.addEventListener('click', (e) => ex('image', e.currentTarget));
    m.el.querySelector('[data-xvid]')?.addEventListener('click', (e) => ex('video', e.currentTarget));
    const vpad = createPad(m.el.querySelector('[data-vpad]'), x.pad, { editable: false });
    const onKey = (e) => {
      if (!m.el.isConnected) { document.removeEventListener('keydown', onKey); return; }
      if (!vpad.hasMotion() || e.target.closest?.('input, textarea, select')) return;
      if ([' ', 'Enter', 'ArrowRight'].includes(e.key)) { e.preventDefault(); vpad.play(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); vpad.reset(); }
    };
    document.addEventListener('keydown', onKey);
    m.el.querySelector('[data-pedit]')?.addEventListener('click', () => { m.close(); patEditor(x); });
    m.el.querySelector('[data-pdel]')?.addEventListener('click', async () => {
      if (!(await confirmBox(`'${x.title}' 패턴을 삭제할까요?`))) return;
      try { await savePats(gm.patterns.filter((p) => p.id !== x.id)); m.close(); toast('삭제했어요.'); view(); } catch (err) { fail(err); }
    });
  }
  function patEditor(x, dr = null) {
    const m = modal(`<span class="eyebrow">PATTERN</span><h2>${x ? '패턴 수정' : '패턴 만들기'}</h2>
      <form class="stack">
        <div class="grid2"><label>제목<input name="title" required maxlength="40" value="${esc(x?.title || '')}" placeholder="예) 오른쪽 코너킥 — 니어 포스트 런"></label>
          <label>종류<select name="cat">${PATTERN_CATS.map((c) => `<option ${c === (x?.cat || patCat) ? 'selected' : ''}>${c}</option>`).join('')}</select></label></div>
        <div class="pat-bar"><small class="muted">작전판</small>${padBar()}</div>
        <div data-epad></div>
        <label>설명 <small class="muted">누가 · 언제 · 어떻게 (선수들이 함께 봐요)</small><textarea name="note" rows="3" maxlength="1500">${esc(x?.note || '')}</textarea></label>
        <div class="row end"><button type="button" class="btn ghost" data-cancel>취소</button><button class="btn">저장</button></div>
      </form>`, { wide: true });
    const form = m.el.querySelector('form');
    if (dr) fillFields(form, dr.fields);
    let keep = null;
    const epBox = m.el.querySelector('[data-epad]');
    const popt = { motion: true, onChange: () => keep?.touch(), exportTitle: () => form.querySelector('[name=title]').value.trim() || '패턴' };
    let pad = createPad(epBox, dr?.pad || x?.pad || formationData('4-3-3', true), popt);
    bindPadBar(m.el, () => pad, () => { epBox.innerHTML = ''; pad = createPad(epBox, formationData('4-3-3', true), popt); keep?.touch(); }, () => form.querySelector('[name=title]').value.trim() || '패턴');
    keep = keepDraft(form, { scope: PSCOPE(), id: x?.id, key: dr?.key, getPad: () => pad.getData() });
    m.onClose = () => { keep.close(); drawDrafts(); };
    m.el.querySelector('[data-cancel]').onclick = m.close;
    m.el.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      const item = { id: x?.id || `p${Date.now().toString(36)}`, title: d.title.trim(), cat: d.cat, note: d.note.trim(), pad: pad.getData() };
      const all = gm.patterns || [];
      const next = x ? all.map((p) => (p.id === x.id ? item : p)) : [...all, item];
      try { await savePats(next); keep.clear(); pad.clearDraft(); m.close(); toast('저장했어요.'); view(); } catch (err) { fail(err); }
    };
  }

  // 전술보드와 같은 버튼 줄: 이미지로 저장 · 영상으로 저장 (지우기는 작전판의 [모두 지우기])
  const padBar = () => `<div class="tb-acts gm-acts"><button type="button" class="btn ghost sm" data-ximg>이미지로 저장</button><button type="button" class="btn ghost sm" data-xvid>영상으로 저장</button></div>`;
  const bindPadBar = (root, getPad, reset, title) => {
    root.querySelector('[data-ximg]').onclick = async (e) => (await import('./training.js')).exportPad('image', getPad().getData(), title(), e.currentTarget);
    root.querySelector('[data-xvid]').onclick = async (e) => {
      const T = await import('./training.js');
      if (!T.padMoves(getPad().getData())) { toast('영상은 움직임이 있어야 해요 — 장면을 2개 이상 만들거나 화살표를 그려 주세요.'); return; }
      T.exportPad('video', getPad().getData(), title(), e.currentTarget);
    };
  };
  const edit = () => {
    el.innerHTML = `${pageHead('GAME MODEL', '게임모델 편집')}
    <form class="stack">
      <section class="card"><div class="card-head"><h3>포메이션 · 배치</h3>${padBar()}</div><div data-pad></div></section>
      <section class="card">
        <div class="grid2">
          <label>주장<select name="captain"><option value="">-</option>${options(players.map((p) => [p.id, p.name]), gm.captain)}</select></label>
          <label>부주장 1<select name="viceCaptain"><option value="">-</option>${options(players.map((p) => [p.id, p.name]), gm.viceCaptain)}</select></label>
          <label>부주장 2<select name="viceCaptain2"><option value="">-</option>${options(players.map((p) => [p.id, p.name]), gm.viceCaptain2)}</select></label>
        </div>
        ${MODEL_FIELDS.map(([k, l]) => `<label>${l}<textarea name="${k}" rows="3">${esc(gm[k] || '')}</textarea></label>`).join('')}
        <div class="row end"><button type="button" class="btn ghost" data-cancel>취소</button><button class="btn">저장</button></div>
      </section>
    </form>`;
    const padBox = el.querySelector('[data-pad]');
    let pad = createPad(padBox, gm.pad || formationData('4-3-3', false), { motion: true, draft: `${state.team.id}/gamemodel`, exportTitle: '게임모델' });
    bindPadBar(el, () => pad, () => { padBox.innerHTML = ''; pad = createPad(padBox, formationData('4-3-3', false), { motion: true, draft: `${state.team.id}/gamemodel`, exportTitle: '게임모델' }); }, () => `게임모델 ${pad.getData().formation || ''}`.trim());
    el.querySelector('[data-cancel]').onclick = view;
    el.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(e.target);
      const padData = pad.getData();
      const next = { ...d, pad: padData, formation: padData.formation || '', patterns: gm.patterns || [], updatedAt: serverTimestamp() };
      try {
        await setDoc(tdoc('private', 'gameModel'), next);
        Object.assign(gm, next);
        pad.clearDraft();
        toast('저장했습니다.');
        view();
      } catch (err) { fail(err); }
    };
  };
  view();
}

// ───────── 락커룸 ─────────
export async function locker(el) {
  const list = await members(true);
  let code = '';
  if (isCoach()) {
    if (spaceKind() !== 'gaffer') try { code = (await getDoc(tdoc('private', 'billing'))).data()?.code || ''; } catch { /* */ } // 지도자 계정은 혼자 쓰는 계정 — 코드 안내 없음
  }
  const group = (r) => list.filter((m) => m.role === r && m.approved !== false).sort((a, b) => (+a.number || 99) - (+b.number || 99));
  const waiting = isOwner() ? list.filter((m) => m.approved === false) : []; // 팀 대표만 승인
  // 요금제 인원이 다 찼으면 승인 · 유형 바꾸기를 막고 요금 안내로
  const lim = seatLimit();
  const seatFull = async (role) => {
    if (!lim || group(role).length < lim[role]) return false;
    if (isPersonal()) { toast(`개인 계정은 보호자 1명 · 선수 1명까지예요. 지금 ${roleName(role)} 자리가 차 있어요.`); return true; }
    if (await confirmBox(`${lim.name} 요금제는 ${ROLES[role]} ${lim[role]}명까지예요. 요금제를 올리거나 다른 ${ROLES[role]}를 내보낸 뒤 승인해 주세요. 요금 안내를 볼까요?`)) go('/pricing');
    return true;
  };

  const SP = SPACES[spaceKind()];
  el.innerHTML = `${pageHead(isPersonal() ? 'CONNECT' : 'LOCKER ROOM', isPersonal() ? '선수 연결' : '락커룸', code ? `<button class="btn" data-invite>초대 메시지 보내기</button><button class="btn ghost" data-code>${SP.code} ${esc(code)} 복사</button>` : '')}
    <p class="lead">${isPersonal() ? '선수가 자기 선수 계정으로 보호자 코드를 넣어 연결을 신청하면, 보호자가 승인해서 연결해요. 보호자 1명 · 선수 1명까지예요.' : '선수 · 지도자는 팀 코드로 입장을 신청하고, 팀 대표가 승인하면 락커룸에 들어옵니다.'}</p>
    ${(() => {
      const ps = group('player'); const cs = group('coach');
      const by = (g) => ps.filter((m) => posGroup(m.position) === g).length;
      const avgOf = (k) => { const v = ps.map((m) => +m[k]).filter((x) => x > 0); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
      const hh = avgOf('height'); const ww = avgOf('weight');
      if (isPersonal()) return ''; // 개인 공간: 선수 수 · 평균 키 요약은 필요 없음
      return kpiStrip([
        { l: '선수', v: ps.length, u: '명', stack: POS_GROUPS.map(([g, n, c]) => [by(g), c, n]), s: POS_GROUPS.map(([g]) => `${g} <b>${by(g)}</b>`).join(' · ') },
        { l: '지도자', v: cs.length, u: '명', s: cs.map((m) => esc(m.coachTitle || '')).filter(Boolean).slice(0, 2).join(' · ') || '&nbsp;' },
        { l: '평균 키', v: hh ?? '-', u: hh ? 'cm' : '', s: ww ? `몸무게 평균 <b>${ww}kg</b>` : '기록 없음' },
        ...(isOwner() ? [{ l: '입장 승인 대기', v: waiting.length, u: '명', c: waiting.length ? '#ff9f0a' : '', s: waiting.length ? '아래에서 승인해 주세요' : '없음' }] : []),
      ]);
    })()}
    ${isCoach() && !isPersonal() ? SEA.seasonPassCard(group('player')) : ''}
    ${waiting.length ? `<section class="card wait-box"><h3>${isPersonal() ? '연결 승인 대기' : '입장 승인 대기'} <small>${waiting.length}명</small></h3>
      <p class="muted small">${isPersonal() ? '보호자 코드로 연결을 신청한 선수예요. 우리 아이 계정이 맞는지 확인하고 승인해 주세요.' : '팀 코드로 들어왔거나 다른 팀에서 이적해 온 사람이에요. 우리 팀 선수 · 지도자가 맞는지 확인하고 승인해 주세요. 승인 전에는 팀 내용을 볼 수 없어요.'}
        만 14세 미만은 보호자 동의 내용도 확인해 주세요.</p>
      ${lim ? `<p class="small">${esc(lim.name)}${isPersonal() ? '' : ' 요금제'} 남은 자리 — 선수 <b>${Math.max(0, lim.player - group('player').length)}명</b> · 지도자 <b>${Math.max(0, lim.coach - group('coach').length)}명</b></p>` : ''}
      <ul class="list">${waiting.map((m) => `<li><div><strong>${esc(m.name)} <span class="tag">${esc(roleName(m.role))}</span>${m.transferFrom ? ` <span class="tag solid">이적 · ${esc(m.transferFromName || '')}에서</span>` : ''}${m.under14 ? ' <span class="tag warn">만 14세 미만</span>' : ''}</strong>
        <small>${esc([m.position, m.number && `${m.number}번`, m.affiliation, m.coachTitle].filter(Boolean).join(' · ') || '')}</small>
        ${m.under14 ? `<small data-g="${esc(m.consentToken || '')}">보호자 정보 불러오는 중…</small>` : ''}</div>
        <span><button class="btn sm" data-gok="${m.id}">승인</button> <button class="link-btn small" data-grole="${m.id}">${m.role === 'coach' ? '선수로 바꾸기' : '지도자로 바꾸기'}</button> <button class="link-btn small" data-gno="${m.id}">거절</button></span></li>`).join('')}</ul></section>` : ''}
    ${['coach', 'player'].map((r) => {
      const g = group(r);
      if (!g.length) return '';
      const mode = getSort('locker');
      const card = (m) => playerCard(m);
      return `<div class="sec-row"><h2 class="sec-title">${roleName(r)} <small>${g.length}</small></h2>${r === 'player' ? sortBar('locker', mode) : ''}</div>
      ${r === 'player' ? sortGroups(g, mode).map(([t, ps]) => `${t ? `<h3 class="sort-h">${esc(t)} <small>${ps.length}명</small></h3>` : ''}<div class="roster">${ps.map(card).join('')}</div>`).join('')
        : `<div class="roster">${g.map(card).join('')}</div>`}`;
    }).join('')}`;
  bindSortBar(el, 'locker', () => locker(el));
  SEA.bindSeasonPass(el, () => locker(el)); // 다음 시즌으로 넘기기

  el.querySelector('[data-invite]')?.addEventListener('click', async () => (await import('./onboard.js')).sendInvite(state.team, code));
  el.querySelector('[data-code]')?.addEventListener('click', () => (navigator.clipboard?.writeText(code) || Promise.reject()).then(() => toast('팀 코드를 복사했습니다.'), () => toast(`복사가 안 돼요 — 팀 코드: ${code}`)));
  // 만 14세 미만: 보호자 정보(이름 · 관계 · 연락처)
  el.querySelectorAll('[data-g]').forEach(async (sm) => {
    try {
      const c = sm.dataset.g && (await getDoc(doc(db, 'consents', sm.dataset.g))).data();
      sm.textContent = c?.status === 'agreed' ? `보호자 ${c.guardianName} (${c.relation}) · ${c.phone.replace(/(\d{3})(\d{3,4})(\d{4})/, '$1-$2-$3')} · 온라인 동의함` : '보호자 온라인 동의 기록 없음 — 직접 확인해 주세요';
    } catch { sm.textContent = '보호자 정보를 불러오지 못했어요'; }
  });
  el.querySelectorAll('[data-gok]').forEach((b) => (b.onclick = async () => {
    if (await seatFull(waiting.find((m) => m.id === b.dataset.gok)?.role)) return;
    try {
      await updateDoc(tdoc('members', b.dataset.gok), { approved: true, approvedBy: state.profile.name, approvedAt: serverTimestamp() });
      toast('승인했어요. 이제 팀 내용을 볼 수 있어요.'); locker(el);
    } catch (e) {
      // 그 사이 신청을 취소했거나 다른 지도자가 이미 거절함 → 목록만 새로
      if (e?.code === 'not-found' || /No document to update/.test(String(e?.message))) { toast('신청을 취소한 사람이에요. 목록을 새로 불러왔어요.'); locker(el); return; }
      fail(e);
    }
  }));
  el.querySelectorAll('[data-grole]').forEach((b) => (b.onclick = () => changeRole(waiting.find((m) => m.id === b.dataset.grole))));
  el.querySelectorAll('[data-gno]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('입장을 거절할까요? 거절하면 팀에서 빠지고, 다시 팀 코드로 신청할 수 있어요.'))) return;
    try { await deleteDoc(tdoc('members', b.dataset.gno)); locker(el); } catch (e) { fail(e); }
  }));
  // 선수 한눈에의 '프로필 · 관리'에서 오면 그 선수 창을 바로 엶
  let force = '';
  try { force = sessionStorage.getItem('ssaka.locker.open') || ''; sessionStorage.removeItem('ssaka.locker.open'); } catch { /* */ }
  el.querySelectorAll('[data-pid]').forEach((c) => (c.onclick = (e) => {
    const m = list.find((x) => x.id === c.dataset.pid);
    // 팀 대표: 카드를 누르면 열리는 창 아래에서 계정 유형 바꾸기 · 이적 · 내보내기
    const canFix = isOwner() && m.id !== state.user.uid;
    const md = profileModal(m, canFix ? `<div class="mgr">
      <details class="role-edit"><summary>계정 유형 바꾸기</summary>
        <p class="muted small">지금은 <b>${ROLES[m.role]}</b> 계정이에요. 잘못 골라 가입했으면 바꿔 주세요. 그 사람은 새로고침하거나 다시 로그인하면 바뀐 화면을 써요.</p>
        <button type="button" class="btn sm" data-role>${m.role === 'coach' ? '선수로 바꾸기' : '지도자로 바꾸기'}</button></details>
      <details class="role-edit" data-tr><summary>다른 팀으로 이적</summary>
        <p class="muted small">보낼 팀을 찾아서 <b>이적 보내기</b>를 눌러요. 우리 팀에서 빠지고, 받는 팀 대표가 <b>승인</b>하면 그 팀에 들어가요. 우리 팀에서 쓴 일지 · 기록은 우리 팀에 남아요.</p>
        <input type="search" placeholder="팀 이름 · 대표 이름 검색" data-tq><ul class="team-results" data-tres></ul></details>
      <details class="role-edit"><summary>팀에서 내보내기</summary>
        <p class="muted small">내보내면 우리 팀에서 빠져요. 다시 들어오려면 팀 코드로 신청해야 해요.</p>
        <button type="button" class="btn ghost sm" data-kick>내보내기</button></details></div>` : '');
    // 선수 성장 기록 받기 (코치는 아무 선수 · 선수는 자기 것만)
    if (m.role === 'player' && (isCoach() || m.id === state.user.uid)) {
      md.el.querySelector('.profile-view')?.insertAdjacentHTML('afterend', '<div class="row end"><button type="button" class="btn sm" data-report>성장 기록 받기 · PDF · 엑셀</button></div>');
      md.el.querySelector('[data-report]').onclick = async () => { md.close(); (await import('../report.js')).reportModal(m.id, m.name); };
    }
    md.el.querySelector('[data-role]')?.addEventListener('click', () => { md.close(); changeRole(m); });
    md.el.querySelector('[data-kick]')?.addEventListener('click', () => { md.close(); kick(m); });
    let teams = null;
    md.el.querySelector('[data-tq]')?.addEventListener('input', async (ev) => {
      const q = ev.target.value.trim().toLowerCase();
      const box = md.el.querySelector('[data-tres]');
      if (!q) { box.innerHTML = ''; return; }
      if (!teams) {
        box.innerHTML = '<li class="muted small">불러오는 중…</li>';
        try { teams = (await getDocs(query(collection(db, 'teams'), where('status', '==', 'active')))).docs.map((d) => ({ id: d.id, ...d.data() })).filter((t) => t.id !== state.team.id && !t.hidden); } catch (err) { box.innerHTML = `<li class="muted small">${esc(err.message || err)}</li>`; return; }
      }
      const hit = teams.filter((t) => `${t.name || ''} ${t.ownerName || ''}`.toLowerCase().includes(q)).slice(0, 8);
      box.innerHTML = hit.length ? hit.map((t) => `<li class="talk"><a href="javascript:void 0"><span class="cat">${esc(t.category || '')}</span><strong>${esc(t.name)}</strong><span class="lock">${esc(t.ownerName || '')}</span></a><button type="button" class="btn sm" data-to="${t.id}">이적 보내기</button></li>`).join('') : '<li class="muted small">검색 결과가 없어요.</li>';
      box.querySelectorAll('[data-to]').forEach((b) => (b.onclick = () => transfer(m, teams.find((t) => t.id === b.dataset.to), md)));
    });
  }));

  // 계정 유형 바로잡기 (지도자가 선수로 잘못 가입했을 때 등) — 팀 대표만
  async function changeRole(m) {
    const to = m.role === 'coach' ? 'player' : 'coach';
    if (m.approved !== false && (await seatFull(to))) return;
    if (!(await confirmBox(`${m.name}님을 ${ROLES[m.role]} → ${ROLES[to]}(으)로 바꿀까요? 그 사람은 새로고침하거나 다시 로그인하면 ${ROLES[to]} 화면을 써요.`))) return;
    try {
      await updateDoc(tdoc('members', m.id), { role: to });
      await updateDoc(doc(db, 'users', m.id), { role: to });
      toast(`${m.name}님을 ${ROLES[to]}(으)로 바꿨어요.`); locker(el);
    } catch (e) { fail(e); }
  }

  // 이적: 받는 팀에 '승인 대기'로 넣고 우리 팀에서 뺌 (한 번에)
  async function transfer(m, to, md) {
    if (!(await confirmBox(`${m.name}님을 ${to.name} 팀으로 이적 보낼까요? 우리 팀에서 바로 빠지고, ${to.name} 대표가 승인하면 그 팀에 들어가요.`))) return;
    try {
      await transferMember(m, to);
      md?.close();
      toast(`${m.name}님을 ${to.name} 팀으로 보냈어요. 그 팀 대표가 승인하면 들어가요.`);
      locker(el);
    } catch (e) { fail(e); }
  }

  async function kick(m) {
    if (!(await confirmBox(`${m.name}님을 팀에서 내보낼까요?`))) return;
    try { await removeMember(m); toast('내보냈습니다.'); locker(el); } catch (e) { fail(e); }
  }
  if (force) el.querySelector(`[data-pid="${force}"]`)?.click();
}

// 이적 · 내보내기 (선수단 창 · 새 시즌 졸업 정리 창에서 같이 씀) — 팀 대표만
export async function transferMember(m, to) {
  const old = (await getDoc(tdoc('members', m.id))).data() || {};
  const nm = { ...old };
  ['approvedBy', 'approvedAt', 'code', 'transferFrom', 'transferFromName'].forEach((k) => delete nm[k]);
  const b = writeBatch(db);
  b.set(doc(db, 'transfers', m.id), {
    uid: m.id, name: m.name || '', role: m.role, fromTeam: state.team.id, fromTeamName: state.team.name,
    toTeam: to.id, toTeamName: to.name, by: state.user.uid, byName: state.profile.name, at: serverTimestamp(),
  });
  b.set(doc(db, 'teams', to.id, 'members', m.id), { ...nm, approved: false, joinedAt: serverTimestamp(), transferFrom: state.team.id, transferFromName: state.team.name });
  b.update(doc(db, 'users', m.id), { teamId: to.id });
  b.delete(tdoc('members', m.id));
  await b.commit();
}
export async function removeMember(m) { await deleteDoc(doc(db, 'teams', state.team.id, 'members', m.id)); }

export function playerCard(m, { manage = false, extra = '' } = {}) {
  const pg = m.role === 'coach' ? '' : posGroup(m.position);
  const pc = (POS_GROUPS.find(([g]) => g === pg) || [])[2];
  return `<article class="pcard ${pc ? 'has-pg' : ''}" data-pid="${m.id}" ${pc ? `style="--pg:${pc}"` : ''}>
    ${avatar(m.photo, m.name, 'card')}
    <div class="pcard-body">
      <div class="pcard-top">${m.role === 'coach'
        ? `<span class="pos">${esc(m.coachTitle || roleName('coach'))}</span>`
        : `${m.number ? `<span class="num">${esc(m.number)}</span>` : ''}<span class="pos">${esc(m.position || ROLES[m.role] || '')}</span>`}</div>
      <strong>${esc(m.name)}</strong>
      <small>${(m.role === 'coach'
        ? [m.duty, licenseText(m).split(', ')[0]]
        : [m.height && `${m.height}cm`, m.weight && `${m.weight}kg`]).filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</small>
      ${extra}
      ${manage ? '<button class="link-btn small" data-kick>내보내기</button>' : ''}
    </div>
  </article>`;
}

const licenseText = (m) => [m.licenses, m.licenseEtc].filter(Boolean).join(', ');

export function profileModal(m, actions = '') {
  const coach = m.role === 'coach';
  const kv = (k, v) => `<div class="kv"><span>${k}</span><strong>${esc(v || '-')}</strong></div>`;
  const rows = coach
    ? [kv('직책', m.coachTitle), kv('담당', m.duty), kv('자격증', licenseText(m)), kv('출신학교', m.school),
      m.career ? `<div class="kv top"><span>지도 경력</span><strong class="pre">${esc(m.career)}</strong></div>` : '']
    : [kv('소속', m.affiliation), kv('포지션', m.position), kv('키 · 몸무게', `${m.height || '-'}cm · ${m.weight || '-'}kg`),
      kv('주발', { R: '오른발', L: '왼발', B: '양발' }[m.foot]), kv('출생연도', m.birthYear)];
  return modal(`
    <div class="profile-view">
      ${avatar(m.photo, m.name, 'xl')}
      <div>
        <span class="eyebrow">${esc(m.teamName || '')} ${esc(ROLES[m.role] || '')}</span>
        <h2>${m.number && !coach ? `<span class="num">${esc(m.number)}</span> ` : ''}${esc(m.name)}</h2>
        ${rows.join('')}
      </div>
    </div>
    ${actions ? `<div class="row end">${actions}</div>` : ''}`);
}

// ───────── 기록실 ─────────
export function calcStats(ms) {
  const games = ms.length;
  const w = ms.filter((m) => +m.gf > +m.ga).length;
  const d = ms.filter((m) => +m.gf === +m.ga).length;
  const l = games - w - d;
  const gf = ms.reduce((s, m) => s + (+m.gf || 0), 0);
  const ga = ms.reduce((s, m) => s + (+m.ga || 0), 0);
  const pct = (n) => (games ? Math.round((n / games) * 1000) / 10 : 0);
  return {
    games, w, d, l, gf, ga, gd: gf - ga,
    winRate: pct(w), drawRate: pct(d), lossRate: pct(l),
    cleanSheets: ms.filter((m) => +m.ga === 0).length, csRate: pct(ms.filter((m) => +m.ga === 0).length),
    gfAvg: games ? (gf / games).toFixed(2) : '0.00', gaAvg: games ? (ga / games).toFixed(2) : '0.00',
    points: w * 3 + d,
    // 승부차기: 기록은 무승부 그대로 (공식 기록 기준) · 따로 몇 승 몇 패인지만
    pkW: ms.filter((m) => pkOf(m) && +m.pk.gf > +m.pk.ga).length, pkL: ms.filter((m) => pkOf(m) && +m.pk.gf < +m.pk.ga).length,
  };
}
// 비긴 경기의 승부차기 { gf, ga } (없으면 null)
export const pkOf = (m) => (m.pk && +m.gf === +m.ga && m.pk.gf != null && m.pk.ga != null ? m.pk : null);
const pkTag = (m) => { const p = pkOf(m); return p ? `<small class="rec-pk ${+p.gf > +p.ga ? 'w' : 'l'}">승부차기 ${+p.gf}-${+p.ga} ${+p.gf > +p.ga ? '승' : '패'}</small>` : ''; };

const result = (m) => (+m.gf > +m.ga ? 'W' : +m.gf === +m.ga ? 'D' : 'L');

// 팀 구분별 학년(연령) — 기록실에서 경기마다 고르고, 학년별로 모아 봄
export const AGE_GROUPS = { U12: ['U12', 'U11', 'U10', 'U9'], U15: ['U15', 'U14', 'U13'], U18: ['U18', 'U17', 'U16'], U22: ['U22', 'U21', 'U20', 'U19'] };

// 기록실 그림 — 승/무/패 도넛 · 최근 흐름 막대 · 순위 막대
function donut(st) {
  const R = 44; const C = 2 * Math.PI * R; let off = 0;
  const seg = (n, cls) => { if (!n || !st.games) return ''; const len = (n / st.games) * C; const g = st.games > n ? Math.min(1.5, len / 2) : 0; const out = `<circle class="${cls}" r="${R}" cx="55" cy="55" stroke-dasharray="${Math.max(0, len - g)} ${C}" stroke-dashoffset="${-off}"/>`; off += len; return out; };
  return `<svg class="rec-donut" viewBox="0 0 110 110" aria-hidden="true"><circle class="bg" r="${R}" cx="55" cy="55"/>${seg(st.w, 'w')}${seg(st.d, 'd')}${seg(st.l, 'l')}</svg>`;
}
function streak(rows) { // rows: 최신이 앞
  if (!rows.length) return '';
  const r0 = result(rows[0]); let n = 0;
  while (n < rows.length && result(rows[n]) === r0) n++;
  let un = 0; while (un < rows.length && result(rows[un]) !== 'L') un++;
  if (r0 === 'W') return `${n}연승${un > n ? ` · ${un}경기 무패` : ''}`;
  if (un >= 2) return `${un}경기 무패`;
  return r0 === 'D' ? `${n}경기 연속 무승부` : `${n}연패`;
}
function formChart(rows) {
  const last = rows.slice(0, 10).reverse();
  if (!last.length) return '';
  const max = Math.max(1, ...last.map((m) => Math.max(+m.gf || 0, +m.ga || 0)));
  return `<div class="rec-form" style="--n:${last.length}">${last.map((m) => `<div class="rf-col" title="${esc(m.date)} vs ${esc(m.opponent)} ${+m.gf}:${+m.ga}">
      <div class="rf-up"><i style="height:${((+m.gf || 0) / max) * 100}%"></i><b>${+m.gf || 0}</b></div>
      <div class="rf-dn"><i style="height:${((+m.ga || 0) / max) * 100}%"></i><b>${+m.ga || 0}</b></div>
      <span class="res ${result(m)}">${result(m)}</span><small>${esc((m.opponent || '').slice(0, 5))}</small></div>`).join('')}</div>`;
}
const rankBars = (arr, unit) => (arr.length ? `<ol class="rec-rank">${arr.map(([n, g], i) => `<li class="${i < 3 ? `top t${i + 1}` : ''}"><em>${i + 1}</em><span>${esc(n)}</span><div class="rr-bar"><i style="width:${(g / arr[0][1]) * 100}%"></i></div><strong>${g}<i>${unit}</i></strong></li>`).join('')}</ol>` : empty('기록 없음'));
const wdlMini = (x) => `<div class="wdl-mini"><i class="w" style="flex:${x.w}"></i><i class="d" style="flex:${x.d}"></i><i class="l" style="flex:${x.l}"></i></div>`;

export async function records(el) {
  if (isPersonal()) return playerRecords(el);
  const p3 = hasFeature('proto3');
  const [snap, list, lsnap] = await Promise.all([getDocs(query(tcol('matches'), orderBy('date', 'desc'))), members(),
    p3 && isCoach() ? getDocs(query(tcol('logs'), where('kind', '==', 'match'))).catch(() => null) : null]);
  const ms = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  // 시제품 3.0: 선수 경기 일지(상대 · 점수 · 골 · 실점 장면) → 확인하면 기록실로
  // 같은 날 상대 이름이 달라 나뉜 경기를 코치가 '한 경기로 합치기' 한 날짜 (이 기기에 기억)
  const MKEY = `ssaka-gl-merge:${state.team.id}`;
  const mergedDays = new Set((() => { try { return JSON.parse(localStorage.getItem(MKEY) || '[]'); } catch { return []; } })());
  const logsAll = lsnap ? lsnap.docs.map((d) => d.data()) : [];
  let gathered = lsnap ? GL.gather(logsAll, ms, mergedDays) : [];
  const DKEY = `ssaka-gl-skip:${state.team.id}`;
  const dismissed = new Set((() => { try { return JSON.parse(localStorage.getItem(DKEY) || '[]'); } catch { return []; } })());
  const players = list.filter((m) => m.role === 'player');
  const groups = AGE_GROUPS[state.team.category] || [];
  // 시즌: 날짜는 그대로, 팀이 넘긴 날부터 다음 시즌 — 처음엔 지금 시즌을 보여 줌 (지난 시즌은 고르기로)
  const years = seasonList(ms.map((m) => m.date || ''));
  const flt = { year: curSeason(), type: '전체', comp: '전체', age: '전체' };
  // 대회 · 리그 이름 (연습경기는 이름 없음) — 예: 2026 춘계 전국중등대회
  const compNames = [...new Set(ms.map((m) => (m.compName || '').trim()).filter(Boolean))].sort((a, b) => b.localeCompare(a, 'ko'));
  let anaOpen = false; let anaScorer = ''; // 득점 · 실점 분석 펼침 (기록실 안에서)
  const pass = (m, skip) => (skip === 'year' || flt.year === '전체' || seasonOf(m.date) === flt.year)
    && (skip === 'type' || flt.type === '전체' || m.matchType === flt.type)
    && (skip === 'comp' || flt.comp === '전체' || (m.compName || '').trim() === flt.comp)
    && (skip === 'age' || flt.age === '전체' || m.ageGroup === flt.age);
  const statTable = (title, label, pairs) => `<section class="card"><h3>${title}</h3>${pairs.length ? `<table class="tbl rec-tbl"><tr><th>${label}</th><th>경기</th><th>승-무-패</th><th>승률</th><th>득/실</th></tr>
    ${pairs.map(([t, x]) => `<tr><td>${esc(t)}</td><td>${x.games}</td><td>${x.w}-${x.d}-${x.l}${wdlMini(x)}</td><td><b class="wr">${x.winRate}%</b></td><td>${x.gf}/${x.ga}</td></tr>`).join('')}</table>` : empty('기록 없음')}</section>`;

  const draw = () => {
    const rows = ms.filter((m) => pass(m));
    const st = calcStats(rows);
    const scorers = {};
    const assists = {};
    rows.forEach((m) => {
      (m.scorers || []).forEach((s) => { scorers[s.name] = (scorers[s.name] || 0) + (+s.goals || 0); assists[s.name] ||= 0; });
      (m.assists || []).forEach((s) => { assists[s.name] = (assists[s.name] || 0) + (+s.goals || 0); });
    });
    const topS = Object.entries(scorers).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const topA = Object.entries(assists).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const typeList = [...MATCH_TYPES, ...new Set(ms.map((m) => m.matchType).filter((t) => t && !MATCH_TYPES.includes(t)))];
    const byType = typeList.map((t) => [t, calcStats(ms.filter((m) => pass(m, 'type') && m.matchType === t))]).filter(([, x]) => x.games);
    const byYear = years.map((y) => [`${y} 시즌`, calcStats(ms.filter((m) => pass(m, 'year') && seasonOf(m.date) === y))]).filter(([, x]) => x.games);
    const byAge = [...groups, ...(ms.some((m) => !m.ageGroup) ? ['(학년 미지정)'] : [])]
      .map((g) => [g, calcStats(ms.filter((m) => pass(m, 'age') && (g === '(학년 미지정)' ? !m.ageGroup : m.ageGroup === g)))]).filter(([, x]) => x.games);
    const byComp = compNames.map((c) => [c, calcStats(ms.filter((m) => pass(m, 'comp') && (m.compName || '').trim() === c))]).filter(([, x]) => x.games);
    const opp = {};
    rows.forEach((m) => (opp[m.opponent] ||= []).push(m));

    el.innerHTML = `${p3 ? `${pageHead('MATCH', '경기', isCoach() ? '<button class="btn" data-new>+ 경기 기록</button>' : '')}${GL.matchTabs('records')}` : pageHead('RECORDS', '경기 기록실', isCoach() ? '<button class="btn" data-new>+ 경기 기록</button>' : '')}
    ${p3 ? GL.gatherHtml(gathered, dismissed, groups, compNames, mergedDays) : ''}
    ${GL.filterBar([['year', '시즌', years.map((y) => [y, `${y} 시즌`])], ['type', '경기', MATCH_TYPES.map((t) => [t, t])], ...(compNames.length ? [['comp', '대회명', compNames.map((c) => [c, c])]] : []), ...(groups.length ? [['age', '학년', groups.map((g) => [g, g])]] : [])], flt, `${rows.length}경기`)}
    ${!rows.length && flt.year !== '전체' && years.some((y) => y < flt.year) ? `<p class="muted small season-empty">${flt.year} 시즌 경기는 아직 없어요. <button type="button" class="link-btn small" data-season-go="${years.find((y) => y < flt.year)}">${years.find((y) => y < flt.year)} 시즌 보기</button></p>` : ''}
    <section class="rec-hero">
      <div class="rec-ring">
        <div class="rec-ring-fig">${donut(st)}<div class="rec-ring-c"><strong>${st.winRate}<i>%</i></strong><small>승률</small></div></div>
        <ul class="rec-legend">
          <li class="w"><i></i><span>승</span><b>${st.w}</b><em>${st.winRate}%</em></li>
          <li class="d"><i></i><span>무</span><b>${st.d}</b><em>${st.drawRate}%</em></li>
          <li class="l"><i></i><span>패</span><b>${st.l}</b><em>${st.lossRate}%</em></li>
          <li class="g"><span>${st.games}경기</span>${st.pkW + st.pkL ? `<span class="rec-pkline">승부차기 ${st.pkW}승 ${st.pkL}패</span>` : ''}${streak(rows) ? `<b class="rec-streak">${esc(streak(rows))}</b>` : ''}</li>
        </ul>
      </div>
      <div class="rec-kpis">
        <div class="rk"><small>득점</small><strong>${st.gf}</strong><span>경기당 <b>${st.gfAvg}</b></span></div>
        <div class="rk"><small>실점</small><strong>${st.ga}</strong><span>경기당 <b>${st.gaAvg}</b></span></div>
        <div class="rk ${st.gd > 0 ? 'pos' : st.gd < 0 ? 'neg' : ''}"><small>골득실</small><strong>${st.gd > 0 ? '+' : ''}${st.gd}</strong>
          <div class="rk-split" title="득점 ${st.gf} : 실점 ${st.ga}"><i class="f" style="flex:${st.gf || (st.ga ? 0 : 1)}"></i><i class="a" style="flex:${st.ga || (st.gf ? 0 : 1)}"></i></div></div>
        <div class="rk"><small>승점</small><strong>${st.points}</strong><span>경기당 <b>${st.games ? (st.points / st.games).toFixed(2) : '0.00'}</b></span></div>
        <div class="rk"><small>최다 득점</small><strong class="rk-name">${topS[0] ? esc(topS[0][0]) : '-'}</strong><span>${topS[0] ? `<b>${topS[0][1]}골</b>${topA[0] ? ` · 도움 1위 ${esc(topA[0][0])} ${topA[0][1]}` : ''}` : '기록 없음'}</span></div>
        <div class="rk"><small>클린시트</small><strong>${st.cleanSheets}</strong><div class="rk-prog"><i style="width:${st.csRate}%"></i></div><span><b>${st.csRate}%</b> 무실점</span></div>
      </div>
    </section>
    ${rows.length ? `<section class="card rec-flow"><div class="card-head"><h3>최근 ${Math.min(10, rows.length)}경기 흐름</h3><span class="rf-key"><i class="f"></i>득점 <i class="a"></i>실점</span></div>${formChart(rows)}</section>` : ''}
    ${p3 ? `<details class="card gl-golink" data-gl-ana ${anaOpen ? 'open' : ''}><summary><b>득점 · 실점 분석</b><span>어디서 · 어떻게 · 언제 넣고 먹는지 — 지금 고른 경기로</span><em>${anaOpen ? '접기' : '펼쳐 보기'}</em></summary><div data-ana-body></div></details>` : ''}
    <div class="grid2 top">
      <section class="card"><h3>득점 순위</h3>${rankBars(topS, '골')}</section>
      <section class="card"><h3>도움 순위</h3>${rankBars(topA, '개')}</section>
    </div>
    <div class="rec-tables">
      ${statTable('시즌별', '시즌', byYear)}
      ${statTable('경기별', '형태', byType)}
      ${byComp.length ? statTable('대회 · 리그별', '대회명', byComp) : ''}
      ${groups.length ? statTable('학년별', '학년', byAge) : ''}
    </div>
    <section class="card">
      <h3>상대 전적</h3>
      ${Object.keys(opp).length ? `<div class="tbl-scroll"><table class="tbl rec-tbl"><tr><th>상대</th><th>경기</th><th>승-무-패</th><th>승률</th><th>득/실</th></tr>
        ${Object.entries(opp).sort((x, y) => y[1].length - x[1].length).map(([o, arr]) => { const s = calcStats(arr); return `<tr><td>${esc(o)}</td><td>${s.games}</td><td>${s.w}-${s.d}-${s.l}${wdlMini(s)}</td><td><b class="wr">${s.winRate}%</b></td><td>${s.gf}/${s.ga}</td></tr>`; }).join('')}</table></div>` : empty('기록 없음')}
    </section>
    <section class="card">
      <h3>경기 목록</h3>
      ${rows.length ? `<table class="tbl matches"><tr><th>날짜</th><th>형태</th>${groups.length ? '<th>학년</th>' : ''}<th>상대</th><th>스코어</th><th>득점</th><th></th></tr>
        ${rows.map((m) => `<tr data-mid="${m.id}"><td>${esc(m.date)}</td><td>${esc(m.matchType)}${m.compName ? `<small class="rec-comp">${esc(m.compName)}</small>` : ''}</td>${groups.length ? `<td>${esc(m.ageGroup || '-')}</td>` : ''}<td>${esc(m.opponent)}${m.venue ? ` <small>(${m.venue === 'home' ? '홈' : '원정'})</small>` : ''}</td>
          <td><span class="res ${result(m)}">${result(m)}</span> <strong>${+m.gf} : ${+m.ga}</strong>${pkTag(m)}</td>
          <td><small>${(m.scorers || []).map((s) => `${esc(s.name)}${+s.goals > 1 ? `(${s.goals})` : ''}`).join(', ')}</small></td>
          <td>${isCoach() ? '<button class="link-btn small" data-edit>수정</button>' : ''}</td></tr>`).join('')}</table>` : empty('경기 기록이 없습니다.')}
    </section>`;

    GL.bindFilterBar(el, flt, draw);
    el.querySelector('[data-season-go]')?.addEventListener('click', (e) => { flt.year = e.currentTarget.dataset.seasonGo; draw(); });
    el.querySelector('[data-new]')?.addEventListener('click', () => matchForm());
    el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => matchForm(ms.find((m) => m.id === b.closest('tr').dataset.mid))));
    el.querySelectorAll('[data-memo]').forEach((b) => (b.onclick = () => matchMemos(ms.find((m) => m.id === b.closest('tr').dataset.mid))));
    const skipKey = (g) => g.key + g.logIds.join(',');
    const keepScroll = (fn) => { const y = window.scrollY; fn(); requestAnimationFrame(() => window.scrollTo(0, y)); };
    GL.bindGather(el, gathered, {
      players: [...players].sort(byName),
      skip: (g) => { dismissed.add(skipKey(g)); try { localStorage.setItem(DKEY, JSON.stringify([...dismissed])); } catch { /* */ } keepScroll(draw); },
      // 한 경기로 합치기 · 다시 나누기 (그 날 기록실에 없는 일지만)
      mergeDay: (d, on) => { if (on) mergedDays.add(d); else mergedDays.delete(d); try { localStorage.setItem(MKEY, JSON.stringify([...mergedDays])); } catch { /* */ } gathered = GL.gather(logsAll, ms, mergedDays); keepScroll(draw); },
      // 자세히 고치기: 지금 고른 값 그대로 경기 기록 창에서 (홈/원정 · 메모 · 장면 위치까지)
      detail: (g, r) => {
        const t = g.target;
        const fromLogs = [...new Set([...(t?.fromLogs || []), ...g.logIds])];
        if (t) return matchForm({ ...t, ...(r.pk && !t.pk ? { pk: r.pk } : {}), ...(r.compName ? { compName: r.compName } : {}), ...(r.venue ? { venue: r.venue } : {}), ...(r.memo ? { memo: r.memo } : {}), events: GL.mergeEvents(t.events, r.events), scorers: (t.scorers || []).length ? t.scorers : r.scorers, assists: (t.assists || []).length ? t.assists : r.assists, fromLogs }, '선수 일지에서 모은 장면을 이 경기에 넣어요. 확인하고 저장해 주세요.');
        matchForm({ date: g.date, matchType: r.matchType, compName: r.compName, pk: r.pk, ageGroup: r.ageGroup, venue: r.venue, memo: r.memo, opponent: r.opponent, gf: r.gf, ga: r.ga, scorers: r.scorers, assists: r.assists, events: r.events, fromLogs }, `선수 일지 ${g.logs.length}개에서 모았어요.`);
      },
      // 이 날 경기 모두 올리기: 새 경기는 기록실에 만들고, 이미 있는 경기는 장면만 더함
      upload: async (items, btn) => {
        btn.disabled = true;
        try {
          await Promise.all(items.map(({ g, opponent, gf, ga, scorers, assists, events, matchType, compName, pk, ageGroup, venue, memo }) => {
            const t = g.target;
            const fromLogs = [...new Set([...(t?.fromLogs || []), ...g.logIds])];
            if (t) return updateDoc(tdoc('matches', t.id), { events: GL.mergeEvents(t.events, events), ...((t.scorers || []).length ? {} : { scorers }), ...((t.assists || []).length ? {} : { assists }), ...(compName ? { compName } : {}), ...(venue ? { venue } : {}), ...(memo ? { memo } : {}), fromLogs });
            // 지도자가 '경기 기록'으로 넣은 것과 같은 칸 (형태 · 학년 · 홈/원정 · 메모) — 다시 고칠 일 없게
            return addDoc(tcol('matches'), { date: g.date, matchType, compName: matchType === '연습경기' ? '' : compName, pk: pk || null, ageGroup: ageGroup || '', venue, opponent, gf, ga, scorers, assists, events, fromLogs, memo, createdAt: serverTimestamp() });
          }));
          toast(`${items.length}경기를 기록실에 올렸어요`);
          const y = window.scrollY; await records(el); window.scrollTo(0, y);
        } catch (err) { btn.disabled = false; fail(err); }
      },
    });
    // 득점 · 실점 분석: 다른 화면으로 넘어가지 않고 이 자리에서 펼쳐 보기
    const ana = el.querySelector('[data-gl-ana]');
    if (ana) {
      const body = ana.querySelector('[data-ana-body]');
      const paint = () => { body.innerHTML = `${GL.analysisHtml(rows, anaScorer)}<div class="row end"><a class="btn ghost sm" href="#/analysis/goals">분석실에서 더 자세히 →</a></div>`;
        body.querySelectorAll('[data-gl-scorer]').forEach((b) => (b.onclick = () => { anaScorer = b.dataset.glScorer; paint(); })); };
      ana.addEventListener('toggle', () => { anaOpen = ana.open; ana.querySelector('summary em').textContent = ana.open ? '접기' : '펼쳐 보기'; if (ana.open) paint(); });
      if (ana.open) paint();
    }
  };

  // 선수별 골/도움 입력 줄
  const pickRows = (label, key, arr = []) => `
    <fieldset class="picks" data-key="${key}"><legend>${label}</legend>
      <div data-rows>${arr.map((s) => pickRow(s)).join('')}</div>
      <button type="button" class="link-btn small" data-add>+ 추가</button>
    </fieldset>`;
  // 선수는 UID로 고름 (이름도 함께 저장 · 예전 기록은 이름이 같은 선수로 표시)
  const pickRow = (s = {}) => `<div class="pick"><select><option value="">선수 선택</option>${[...players].sort(byName).map((p) => `<option value="${esc(p.id)}" ${s.uid ? (s.uid === p.id ? 'selected' : '') : s.name === p.name ? 'selected' : ''}>${esc(p.number ? `${p.number} ` : '')}${esc(p.name)}</option>`).join('')}<option value="자책골" ${s.name === '자책골' ? 'selected' : ''}>상대 자책골</option></select>
    <input type="number" min="1" max="20" value="${esc(s.goals || 1)}"><button type="button" class="link-btn" data-rm>✕</button></div>`;

  // 경기 노트 메모 (지도자: 전부 · 선수: 코치님이 나에게 보여 준 메모만)
  async function matchMemos(m) {
    const coach = isCoach();
    const md = modal(`<span class="eyebrow">MATCH NOTE · ${esc(m.date)}</span><h2>vs ${esc(m.opponent || '')} <small>${+m.gf} : ${+m.ga}</small></h2><div data-mm class="muted">불러오는 중…</div>`, { wide: true });
    try {
      const { memosFor } = await import('./matchNotes.js');
      const rows = await memosFor(m.noteId, coach);
      const nm = (u) => { const p = players.find((x) => x.id === u); return p ? `${p.number ? `${p.number} ` : ''}${p.name}` : ''; };
      md.el.querySelector('[data-mm]').outerHTML = rows.length ? `<div class="mn-items read">${rows.map((x) => `<div class="mn-item"><span class="mn-t">${esc(x.label)}</span><p>${(x.uids || []).length ? `<span class="mn-who">${x.uids.map(nm).filter(Boolean).map((w) => `<b>${esc(w)}</b>`).join('')}${coach && x.shared ? '<em>선수에게 보임</em>' : ''}</span>` : ''}${text(x.text)}</p></div>`).join('')}</div>
        ${coach ? `<div class="row end"><a class="btn ghost sm" href="#/match-notes/${esc(m.noteId)}">경기 노트 열기</a></div>` : '<p class="muted small">코치님이 나에게 보여 준 메모예요.</p>'}`
        : `<p class="muted">${coach ? '이 경기 노트에 아직 메모가 없어요.' : '코치님이 나에게 보여 준 메모가 아직 없어요.'}</p>`;
      md.el.querySelector('a.btn')?.addEventListener('click', () => md.close());
    } catch (err) { md.close(); fail(err); }
  }

  function matchForm(m = {}, note = '') {
    const md = modal(`
      <span class="eyebrow">MATCH</span><h2>${m.id ? '경기 수정' : '경기 기록'}</h2>
      ${note ? `<p class="gl-note">${esc(note)}</p>` : ''}
      <form class="stack">
        <div class="grid2">
          <label>날짜<input type="date" name="date" required value="${esc(m.date || todayStr())}"></label>
          <label>경기 형태<select name="matchType">${options(MATCH_TYPES, m.matchType)}</select></label>
        </div>
        <label data-comp>대회 · 리그 이름<input name="compName" list="comp-names" maxlength="40" placeholder="예: 2026 춘계 전국중등대회" value="${esc(m.compName || '')}" autocomplete="off">
            <datalist id="comp-names">${compNames.map((c) => `<option value="${esc(c)}">`).join('')}</datalist><small class="muted">한 번 적으면 다음엔 골라 쓸 수 있어요 · 비워 둬도 돼요</small></label>
        <div class="grid2">
          ${groups.length ? `<label>학년<select name="ageGroup">${options([['', '선택'], ...groups], m.ageGroup || (flt.age !== '전체' ? flt.age : ''))}</select></label>` : ''}
          <label>상대팀<input name="opponent" required value="${esc(m.opponent || '')}"></label>
          <label>홈/원정<select name="venue">${options([['home', '홈'], ['away', '원정'], ['neutral', '중립']], m.venue)}</select></label>
          <label>득점<input type="number" name="gf" min="0" required value="${esc(m.gf ?? 0)}"></label>
          <label>실점<input type="number" name="ga" min="0" required value="${esc(m.ga ?? 0)}"></label>
        </div>
        <div class="pk-box" data-pk hidden>
          <label class="pk-on"><input type="checkbox" data-pk-on ${m.pk ? 'checked' : ''}><span>승부차기 했어요</span></label>
          <div class="pk-score" data-pk-score ${m.pk ? '' : 'hidden'}><label>우리<input type="number" name="pkgf" min="0" max="30" value="${esc(m.pk?.gf ?? '')}"></label><b>:</b><label>상대<input type="number" name="pkga" min="0" max="30" value="${esc(m.pk?.ga ?? '')}"></label></div>
          <small class="muted">기록은 무승부로 남고, 승부차기 결과가 따로 표시돼요</small>
        </div>
        ${pickRows('득점자', 'scorers', m.scorers)}
        ${pickRows('도움', 'assists', m.assists)}
        ${p3 ? '<div data-gl-ed></div>' : ''}
        <label>메모<textarea name="memo" rows="3">${esc(m.memo || '')}</textarea></label>
        <div class="row end">${m.id ? '<button type="button" class="btn ghost" data-del>삭제</button>' : ''}<button class="btn">저장</button></div>
      </form>`);
    const f = md.el.querySelector('form');
    const glEd = md.el.querySelector('[data-gl-ed]');
    // 연습경기면 대회 이름 칸 숨김
    const typeSel = f.querySelector('[name="matchType"]'); const compBox = f.querySelector('[data-comp]');
    const syncComp = () => { compBox.hidden = typeSel.value === '연습경기'; };
    typeSel.addEventListener('change', syncComp); syncComp();
    // 비기면 승부차기 칸
    const pkBox = f.querySelector('[data-pk]'); const pkOn = f.querySelector('[data-pk-on]'); const pkScore = f.querySelector('[data-pk-score]');
    const syncPk = () => { const tie = f.gf.value !== '' && +f.gf.value === +f.ga.value; pkBox.hidden = !tie; pkScore.hidden = !pkOn.checked; pkScore.querySelectorAll('input').forEach((i) => { i.required = tie && pkOn.checked; }); };
    [f.gf, f.ga].forEach((i) => i.addEventListener('input', syncPk)); pkOn.addEventListener('change', syncPk); syncPk();
    const getEv = glEd ? GL.mountEditor(glEd, m.events || [], [...players].sort(byName)) : null;
    f.querySelectorAll('.picks:not(.gl-ed) [data-add]').forEach((b) => (b.onclick = () => b.previousElementSibling.insertAdjacentHTML('beforeend', pickRow())));
    f.addEventListener('click', (e) => { if (e.target.matches('[data-rm]')) e.target.parentElement.remove(); });
    // 임시저장: 득점자 · 도움 줄까지 (골 장면 그림은 저장할 때만 남음)
    const pickNow = () => Object.fromEntries(['scorers', 'assists'].map((k) => [k, [...f.querySelectorAll(`[data-key="${k}"] .pick`)].map((r) => ({ uid: r.querySelector('select').value, goals: r.querySelector('input').value }))]));
    const ad = autoDraft(f, `${state.team.id}/match/${m.id || (note ? `g-${m.date}-${m.opponent || ''}` : 'new')}`, { extra: { get: pickNow, set: (x) => ['scorers', 'assists'].forEach((k) => { const box = f.querySelector(`[data-key="${k}"] [data-rows]`); if (box && x?.[k]) box.innerHTML = x[k].map((r) => pickRow({ uid: r.uid, goals: r.goals })).join(''); }) } });
    md.el.querySelector('[data-del]')?.addEventListener('click', async () => {
      if (!(await confirmBox('경기 기록을 삭제할까요?'))) return;
      try { await deleteDoc(tdoc('matches', m.id)); md.close(); records(el); } catch (err) { fail(err); }
    });
    f.onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(f);
      const { pkgf, pkga } = d; delete d.pkgf; delete d.pkga;
      const pk = !pkBox.hidden && pkOn.checked ? { gf: +pkgf, ga: +pkga } : null;
      if (pk && pk.gf === pk.ga) { toast('승부차기 점수가 같아요. 이긴 쪽이 더 많아야 해요'); return; }
      const read = (key) => [...f.querySelectorAll(`[data-key="${key}"] .pick`)]
        .map((r) => { const v = r.querySelector('select').value; const p = players.find((x) => x.id === v); return p ? { uid: p.id, name: p.name, goals: +r.querySelector('input').value || 1 } : { name: v, goals: +r.querySelector('input').value || 1 }; })
        .filter((s) => s.name);
      const data = { ...d, pk, compName: d.matchType === '연습경기' ? '' : (d.compName || '').trim().replace(/\s+/g, ' '), gf: +d.gf, ga: +d.ga, scorers: read('scorers'), assists: read('assists'), ...(getEv ? { events: getEv() } : {}), ...(m.fromLogs ? { fromLogs: m.fromLogs } : {}) };
      try {
        if (m.id) await updateDoc(tdoc('matches', m.id), data);
        else await addDoc(tcol('matches'), { ...data, createdAt: serverTimestamp() });
        ad.clear();
        md.close();
        records(el);
      } catch (err) { fail(err); }
    };
  }

  draw();
}


// ───────── 개인 계정 · 기록실: 그 선수가 뛴 경기 · 출전 시간 · 득점 · 도움 · 공격 포인트 ─────────
// 선수가 쓴 경기 일지(출전 시간 · 내 골 · 내 도움 · 평점) + 보호자가 직접 넣은 경기 기록을 날짜 · 상대로 합쳐서 보여 줌
async function playerRecords(el) {
  const list = await members();
  const kid = list.find((m) => m.role === 'player' && m.approved !== false);
  const uid = isCoach() ? kid?.id : state.user.uid;
  if (!uid) {
    el.innerHTML = `${pageHead('RECORDS', '기록실')}${empty('선수가 연결되면 여기에 경기 기록이 모여요. 홈 또는 선수 연결에서 보호자 코드를 확인하세요.')}`;
    return;
  }
  const [ls, ms] = await Promise.all([getDocs(query(tcol('logs'), where('uid', '==', uid))).catch(() => null), getDocs(tcol('matches')).catch(() => null)]);
  const rows = new Map(); // 날짜|상대 → 한 경기
  const key = (d, o) => `${d}|${(o || '').trim()}`;
  (ls?.docs || []).forEach((d) => {
    const l = d.data(); const m = l.match; if (!m) return;
    const goals = (m.goals || []).length; const assists = (m.assistsMine || []).length;
    if (!(m.opponent || m.minutes != null || goals || assists)) return;
    rows.set(key(l.date, m.opponent), { date: l.date, opponent: m.opponent || '', type: m.type || '', gf: m.gf, ga: m.ga, minutes: m.minutes, goals, assists, rating: m.rating, from: '선수 일지' });
  });
  (ms?.docs || []).forEach((d) => {
    const m = d.data(); const k = key(m.date, m.opponent);
    const mine = (arr) => (arr || []).filter((x) => x.uid === uid).reduce((a, x) => a + (+x.goals || 0), 0);
    const r = { id: d.id, date: m.date, opponent: m.opponent || '', type: m.matchType || '', gf: m.gf, ga: m.ga, minutes: m.minutes, goals: m.myGoals ?? mine(m.scorers), assists: m.myAssists ?? mine(m.assists), rating: m.rating, memo: m.memo, from: '보호자 기록' };
    const old = rows.get(k);
    // 같은 경기가 일지에도 있으면 빈 칸만 채움 (선수가 쓴 값이 먼저)
    rows.set(k, old ? { ...r, ...Object.fromEntries(Object.entries(old).filter(([, v]) => v != null && v !== '')), id: r.id, memo: r.memo, from: '선수 일지 · 보호자 기록' } : r);
  });
  const all = [...rows.values()].filter((r) => r.date).sort((a, b) => b.date.localeCompare(a.date));
  const years = seasonList(all.map((r) => r.date));
  let year = curSeason();
  const draw = () => {
    const rs = all.filter((r) => year === '전체' || seasonOf(r.date) === year);
    const sum = (k) => rs.reduce((a, r) => a + (+r[k] || 0), 0);
    const played = rs.filter((r) => r.minutes == null || +r.minutes > 0);
    const mins = sum('minutes'); const g = sum('goals'); const a = sum('assists');
    const rated = rs.filter((r) => r.rating != null && r.rating !== '');
    const avgR = rated.length ? (rated.reduce((x, r) => x + +r.rating, 0) / rated.length).toFixed(1) : null;
    el.innerHTML = `${pageHead('RECORDS', '기록실', isCoach() ? '<button class="btn" data-add>+ 경기 기록</button>' : '')}
      <p class="lead">${esc(kid?.name || state.profile.name)} 선수가 뛴 경기 · 출전 시간 · 득점 · 도움을 모았어요. 선수가 쓴 경기 일지가 자동으로 들어오고, 보호자가 직접 넣을 수도 있어요.</p>
      <div class="chips pr-years">${['전체', ...years].map((y) => `<button type="button" class="chip ${y === year ? 'active' : ''}" data-y="${y}">${y === '전체' ? y : `${y} 시즌`}</button>`).join('')}</div>
      ${kpiStrip([
        { l: '뛴 경기', v: played.length, u: '경기', s: `기록 ${rs.length}경기` },
        { l: '출전 시간', v: mins, u: '분', s: played.length ? `경기당 <b>${Math.round(mins / played.length)}분</b>` : '&nbsp;' },
        { l: '득점', v: g, u: '골', c: g ? 'var(--accent)' : '', s: played.length ? `경기당 <b>${(g / played.length).toFixed(2)}</b>` : '&nbsp;' },
        { l: '도움', v: a, u: '개', s: played.length ? `경기당 <b>${(a / played.length).toFixed(2)}</b>` : '&nbsp;' },
        { l: '공격 포인트', v: g + a, u: '', c: g + a ? '#ffd400' : '', s: `득점 ${g} + 도움 ${a}` },
        { l: '평균 평점', v: avgR ?? '-', u: avgR ? '점' : '', s: rated.length ? `${rated.length}경기 평균` : '평점 없음' },
      ])}
      <section class="card"><h3>경기별 기록</h3>${rs.length ? `<div class="tbl-wrap"><table class="tbl pr-tbl"><tr><th>날짜</th><th>상대</th><th>결과</th><th>출전</th><th>득점</th><th>도움</th><th>평점</th><th></th></tr>
        ${rs.map((r) => `<tr><td>${esc(r.date.slice(5).replace('-', '.'))}</td><td>${esc(r.opponent || '-')}${r.type ? ` <small class="muted">${esc(r.type)}</small>` : ''}</td>
          <td>${r.gf != null && r.ga != null ? `${+r.gf} : ${+r.ga}` : '-'}</td><td>${r.minutes != null ? `${+r.minutes}분` : '-'}</td>
          <td>${+r.goals || 0}</td><td>${+r.assists || 0}</td><td>${r.rating != null && r.rating !== '' ? +r.rating : '-'}</td>
          <td><small class="muted">${esc(r.from)}</small>${isCoach() && r.id ? ` <button class="link-btn small" data-ed="${r.id}">수정</button>` : ''}</td></tr>`).join('')}</table></div>`
        : empty('아직 경기 기록이 없어요. 선수가 오늘 기록에서 경기 일지를 쓰면 여기에 들어와요.')}</section>`;
    el.querySelectorAll('[data-y]').forEach((b) => (b.onclick = () => { year = b.dataset.y; draw(); }));
    el.querySelector('[data-add]')?.addEventListener('click', () => editor());
    el.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = () => editor(all.find((r) => r.id === b.dataset.ed))));
  };
  // 보호자가 직접 넣는 경기 기록 (선수가 일지를 못 쓴 경기도 남게)
  const editor = (r = {}) => {
    const m = modal(`<span class="eyebrow">MATCH</span><h2>${r.id ? '경기 기록 수정' : '경기 기록 추가'}</h2>
      <form class="stack">
        <div class="grid2"><label>날짜<input type="date" name="date" required value="${esc(r.date || todayStr())}"></label><label>경기 형태<select name="matchType">${options(MATCH_TYPES, r.type)}</select></label></div>
        <label>상대팀<input name="opponent" maxlength="30" required value="${esc(r.opponent || '')}"></label>
        <div class="grid2"><label>우리 득점<input type="number" min="0" name="gf" value="${esc(r.gf ?? '')}"></label><label>상대 득점<input type="number" min="0" name="ga" value="${esc(r.ga ?? '')}"></label></div>
        <div class="grid2"><label>출전 시간 (분)<input type="number" min="0" max="200" name="minutes" value="${esc(r.minutes ?? '')}"></label><label>평점 (1~10)<input type="number" min="1" max="10" step="0.5" name="rating" value="${esc(r.rating ?? '')}"></label></div>
        <div class="grid2"><label>득점<input type="number" min="0" name="myGoals" value="${esc(r.goals ?? '')}"></label><label>도움<input type="number" min="0" name="myAssists" value="${esc(r.assists ?? '')}"></label></div>
        <label>메모<textarea name="memo" rows="2" maxlength="300" placeholder="예) 후반 20분 교체 투입 · 오른쪽 윙">${esc(r.memo || '')}</textarea></label>
        <div class="row end">${r.id ? '<button type="button" class="btn ghost" data-del>삭제</button>' : ''}<button class="btn">저장</button></div>
      </form>`);
    const f = m.el.querySelector('form');
    const ad = autoDraft(f, `${state.team.id}/pmatch/${r.id || 'new'}`);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(f); const n = (v) => (v === '' || v == null ? null : +v);
      const data = { personal: true, uid, date: d.date, opponent: d.opponent.trim(), matchType: d.matchType, gf: n(d.gf), ga: n(d.ga), minutes: n(d.minutes), rating: n(d.rating), myGoals: n(d.myGoals) ?? 0, myAssists: n(d.myAssists) ?? 0, memo: d.memo.trim() };
      try {
        if (r.id) await updateDoc(tdoc('matches', r.id), data); else await addDoc(tcol('matches'), { ...data, createdAt: serverTimestamp() });
        ad.clear(); m.close(); toast('저장했어요.'); playerRecords(el);
      } catch (err) { fail(err); }
    };
    m.el.querySelector('[data-del]')?.addEventListener('click', async () => {
      if (!(await confirmBox('이 경기 기록을 지울까요?'))) return;
      try { await deleteDoc(tdoc('matches', r.id)); m.close(); playerRecords(el); } catch (err) { fail(err); }
    });
  };
  draw();
}

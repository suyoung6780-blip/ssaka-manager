// 지도자 계정 > 내 선수 — 계정 없는 선수를 이름만 넣어 관리 (레슨 · 개인 지도 · 소수 팀)
// 저장: teams/{tid}/roster/{id} (선수 정보 · 노트 수 · 마지막 노트) · teams/{tid}/rnotes/{id} (선수 노트 = 지도자가 쓰는 선수 일지)
// 이 계정 지도자만 읽고 씀 — 선수 · 보호자는 볼 수 없음 (보호자에겐 나중에 리포트로)
import {
  db, collection, doc, query, where, limit, getDoc, getDocs, addDoc, updateDoc, deleteDoc, serverTimestamp,
} from '../fb.js';
import {
  esc, text, toast, fail, modal, confirmBox, todayStr, pageHead, empty, avatar, POSITIONS, posGroup, POS_GROUPS, kpiStrip,
} from '../ui.js';
import { state, go } from '../store.js';
import { createPad, blank } from '../tactic.js';
import { keepDraft, fillFields, draftStrip } from '../drafts.js';

export const ROSTER_MAX = 20; // 이름만 넣는 선수 한도 (더 많으면 선수가 직접 쓰는 레슨 계정 — 그래스루츠)
const tcol = (...p) => collection(db, 'teams', state.team.id, ...p);
const tdoc = (...p) => doc(db, 'teams', state.team.id, ...p);
const DS = () => `rnote-${state.team.id}`; // 임시저장 칸
// 지도자가 본 컨디션 (선수 일지의 컨디션과 같은 5단계)
const CONDS = [[5, '아주 좋음', '#39e75f'], [4, '좋음', '#8be08b'], [3, '보통', '#cfd6d2'], [2, '처짐', '#ffb020'], [1, '안 좋음', '#ff6b5a']];
const COND = Object.fromEntries(CONDS.map(([v, l, c]) => [v, { l, c }]));
const ymdShort = (d) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '');

async function loadRoster() {
  const s = await getDocs(tcol('roster'));
  return s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko'));
}
async function notesOf(pid) {
  const s = await getDocs(query(tcol('rnotes'), where('pid', '==', pid), limit(300)));
  return s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.date || '').localeCompare(a.date || '') || 0);
}
// 선수 칸에 노트 수 · 마지막 날 (목록에서 노트를 다 읽지 않게)
async function syncStats(p, list) {
  const n = list.length; const last = list[0]?.date || '';
  if (p.notes === n && (p.lastNote || '') === last) return;
  try { await updateDoc(tdoc('roster', p.id), { notes: n, lastNote: last }); } catch { /* 다음에 다시 */ }
}

// ───────── 목록 ─────────
export async function page(el) {
  const list = await loadRoster();
  const groups = [...new Set(list.map((p) => (p.group || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  let pick = '';
  try { pick = localStorage.getItem(`ssaka-rg:${state.team.id}`) || ''; } catch { /* */ }
  if (pick && !groups.includes(pick)) pick = '';
  const month = todayStr().slice(0, 7);
  const thisMonth = list.filter((p) => (p.lastNote || '').startsWith(month)).length;
  const stale = list.filter((p) => !p.lastNote || (Date.now() - new Date(p.lastNote).getTime()) / 864e5 > 14);

  el.innerHTML = `${pageHead('MY PLAYERS', '내 선수', `<button class="btn" data-add ${list.length >= ROSTER_MAX ? 'disabled' : ''}>선수 추가</button>${list.length ? '<button class="btn ghost" data-quick>노트 쓰기</button>' : ''}`)}
    <p class="lead">계정이 없는 선수도 이름만 넣어 관리해요. 훈련 · 경기가 끝날 때마다 노트를 남기면 선수별 성장 기록이 쌓여요. <span class="muted">이 계정 지도자만 볼 수 있어요. 선수 · 보호자에게 기록한다고 알려 주세요.</span></p>
    ${list.length ? kpiStrip([
      { l: '내 선수', v: list.length, u: `/${ROSTER_MAX}명`, p: (list.length / ROSTER_MAX) * 100, s: POS_GROUPS.map(([g]) => `${g} <b>${list.filter((p) => posGroup(p.pos) === g).length}</b>`).join(' · ') },
      { l: '이번 달 노트 쓴 선수', v: thisMonth, u: '명', s: groups.length ? `그룹 ${groups.length}개` : '그룹 없음' },
      { l: '2주 넘게 노트 없음', v: stale.length, u: '명', c: stale.length ? '#ff9f0a' : '', s: stale.slice(0, 3).map((p) => esc(p.name)).join(' · ') || '모두 챙기고 있어요' },
    ]) : ''}
    <div data-drafts hidden></div>
    ${groups.length ? `<div class="chips rs-groups"><button type="button" class="chip ${pick ? '' : 'on'}" data-g="">전체 <small>${list.length}</small></button>${groups.map((g) => `<button type="button" class="chip ${pick === g ? 'on' : ''}" data-g="${esc(g)}">${esc(g)} <small>${list.filter((p) => p.group === g).length}</small></button>`).join('')}</div>` : ''}
    <div data-list></div>`;

  const paintList = () => {
    const ps = pick ? list.filter((p) => p.group === pick) : list;
    el.querySelector('[data-list]').innerHTML = !list.length
      ? `<section class="card rs-empty"><h3>첫 선수를 넣어 보세요</h3>
          <p class="muted">이름만 있으면 돼요. 출생연도 · 포지션 · 소속 팀 · 그룹(예: 화요일반 · U12)은 나중에 넣어도 돼요.</p>
          <ol class="rs-how"><li>선수 추가</li><li>훈련이 끝나면 <b>노트 쓰기</b> — 오늘 한 훈련 · 잘한 점 · 고칠 점 · 다음 과제</li><li>선수를 누르면 지금까지 노트가 날짜순으로 모여요</li></ol>
          <div class="row"><button class="btn" data-add2>선수 추가</button></div></section>`
      : `<div class="roster">${ps.map(card).join('')}</div>`;
    el.querySelectorAll('[data-rp]').forEach((c) => (c.onclick = () => go(`/players/${c.dataset.rp}`)));
    el.querySelector('[data-add2]')?.addEventListener('click', () => playerForm(null, () => page(el)));
  };
  paintList();
  el.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => {
    pick = b.dataset.g; try { localStorage.setItem(`ssaka-rg:${state.team.id}`, pick); } catch { /* */ }
    el.querySelectorAll('[data-g]').forEach((x) => x.classList.toggle('on', x === b)); paintList();
  }));
  el.querySelector('[data-add]')?.addEventListener('click', () => (list.length >= ROSTER_MAX ? toast(`내 선수는 ${ROSTER_MAX}명까지예요.`) : playerForm(null, () => page(el))));
  el.querySelector('[data-quick]')?.addEventListener('click', () => noteForm({ list, pids: pick ? list.filter((p) => p.group === pick).map((p) => p.id).slice(0, 1) : [] }, () => page(el)));
  draftStrip(el.querySelector('[data-drafts]'), DS(), {
    label: '쓰다 만 노트',
    titleOf: (d) => `${[].concat(d.fields.pids || []).map((id) => list.find((p) => p.id === id)?.name).filter(Boolean).join(' · ') || '선수 안 고름'} · ${ymdShort(d.fields.date)}`,
    onResume: async (d) => {
      // 고치다 만 노트: 원래 노트를 불러와 그 노트를 고치기로
      let note = null;
      if (!d.id.startsWith('new')) { try { const s = await getDoc(tdoc('rnotes', d.id)); if (s.exists()) note = { id: s.id, ...s.data() }; } catch { /* */ } }
      noteForm({ list, draft: d, note, pids: note ? [note.pid] : [] }, () => page(el));
    },
  });
}

function card(p) {
  const pg = posGroup(p.pos); const pc = (POS_GROUPS.find(([g]) => g === pg) || [])[2];
  const days = p.lastNote ? Math.floor((Date.now() - new Date(p.lastNote).getTime()) / 864e5) : null;
  return `<article class="pcard rs-card ${pc ? 'has-pg' : ''}" data-rp="${p.id}" ${pc ? `style="--pg:${pc}"` : ''} tabindex="0" role="button">
    ${avatar(null, p.name, 'card')}
    <div class="pcard-body">
      <div class="pcard-top"><span class="pos">${esc(p.pos || '선수')}</span>${p.group ? `<span class="tag">${esc(p.group)}</span>` : ''}</div>
      <strong>${esc(p.name)}</strong>
      <small>${[p.birth && `${p.birth}년생`, p.club].filter(Boolean).map(esc).join(' · ') || '&nbsp;'}</small>
      <small class="rs-last ${days == null || days > 14 ? 'old' : ''}">${p.notes ? `노트 ${p.notes} · 마지막 ${ymdShort(p.lastNote)}${days === 0 ? ' (오늘)' : ''}` : '노트 없음'}</small>
    </div>
  </article>`;
}

// ───────── 선수 추가 · 고치기 ─────────
function playerForm(p, done) {
  const y = new Date().getFullYear();
  const m = modal(`<form class="rs-form"><span class="eyebrow">MY PLAYER</span><h2>${p ? '선수 정보 고치기' : '선수 추가'}</h2>
    <label>이름<input name="name" required maxlength="20" value="${esc(p?.name || '')}" placeholder="예) 김민준"></label>
    <div class="grid2">
      <label>출생연도<select name="birth"><option value="">고르기</option>${Array.from({ length: 30 }, (_, i) => y - 5 - i).map((v) => `<option ${String(p?.birth) === String(v) ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>포지션<select name="pos"><option value="">고르기</option>${POSITIONS.map((v) => `<option ${p?.pos === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    </div>
    <div class="grid2">
      <label>소속 팀 <small class="muted">(학교 · 클럽)</small><input name="club" maxlength="30" value="${esc(p?.club || '')}" placeholder="예) OO초 축구부"></label>
      <label>그룹 <small class="muted">(같이 묶을 이름)</small><input name="group" maxlength="15" value="${esc(p?.group || '')}" placeholder="예) 화요일반 · U12 · 1:1" list="rs-glist"></label>
    </div>
    <label>메모 <small class="muted">(보호자 연락 · 주의할 점 · 목표)</small><textarea name="memo" rows="3" maxlength="500">${esc(p?.memo || '')}</textarea></label>
    <div class="row end">${p ? '<button type="button" class="btn ghost danger" data-del>선수 지우기</button>' : ''}<button class="btn">${p ? '저장' : '추가'}</button></div>
  </form>`);
  const f = m.el.querySelector('form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(['name', 'birth', 'pos', 'club', 'group', 'memo'].map((k) => [k, (f[k].value || '').trim()]));
    if (!d.name) return toast('이름을 적어 주세요.');
    const btn = f.querySelector('button.btn:not([type])'); btn.disabled = true;
    try {
      if (p) await updateDoc(tdoc('roster', p.id), { ...d, updatedAt: serverTimestamp() });
      else {
        const n = (await getDocs(tcol('roster'))).size;
        if (n >= ROSTER_MAX) { btn.disabled = false; return toast(`내 선수는 ${ROSTER_MAX}명까지예요.`); }
        await addDoc(tcol('roster'), { ...d, notes: 0, lastNote: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      m.close(); toast(p ? '저장했어요.' : `${d.name} 선수를 넣었어요.`); done?.();
    } catch (err) { fail(err); btn.disabled = false; }
  };
  f.querySelector('[data-del]')?.addEventListener('click', async () => {
    const ns = await notesOf(p.id).catch(() => []);
    if (!(await confirmBox(`${p.name} 선수를 지울까요?${ns.length ? ` 이 선수의 노트 ${ns.length}개도 함께 지워져요.` : ''} 되돌릴 수 없어요.`))) return;
    try {
      for (const n of ns) await deleteDoc(tdoc('rnotes', n.id));
      await deleteDoc(tdoc('roster', p.id));
      m.close(); toast('지웠어요.'); go('/players');
    } catch (err) { fail(err); }
  });
}

// ───────── 선수 한 명 ─────────
export async function detail(el, { id }) {
  const s = await getDoc(tdoc('roster', id));
  if (!s.exists()) { el.innerHTML = `${pageHead('MY PLAYERS', '내 선수')}${empty('선수를 찾을 수 없어요.')}<div class="row center"><a class="btn" href="#/players">내 선수로</a></div>`; return; }
  const p = { id, ...s.data() };
  const ns = await notesOf(id);
  syncStats(p, ns);
  const month = todayStr().slice(0, 7);
  const conds = ns.slice(0, 8).map((n) => +n.cond).filter((x) => x > 0);
  const avg = conds.length ? (conds.reduce((a, b) => a + b, 0) / conds.length) : null;
  const nextOpen = ns.find((n) => (n.next || '').trim());

  el.innerHTML = `<div class="rs-back"><a href="#/players" class="link-btn">← 내 선수</a></div>
    ${pageHead('PLAYER NOTE', esc(p.name), `<button class="btn" data-new>노트 쓰기</button>${ns.length ? '<button class="btn ghost" data-rep>선수 리포트</button>' : ''}<button class="btn ghost" data-edit>정보 고치기</button>`)}
    <section class="card rs-head">
      ${avatar(null, p.name, 'lg')}
      <div><p class="rs-meta">${[p.pos, p.birth && `${p.birth}년생`, p.club, p.group].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('') || '<span class="muted">정보 없음 — [정보 고치기]에서 넣어요</span>'}</p>
        ${p.memo ? `<p class="rs-memo">${text(p.memo)}</p>` : ''}</div>
    </section>
    ${kpiStrip([
      { l: '노트', v: ns.length, u: '개', s: ns[0] ? `처음 ${ymdShort(ns[ns.length - 1].date)} · 마지막 ${ymdShort(ns[0].date)}` : '아직 없어요' },
      { l: '이번 달', v: ns.filter((n) => (n.date || '').startsWith(month)).length, u: '번', s: `${+month.slice(5)}월 노트` },
      { l: '컨디션 (최근 8번)', v: avg ? avg.toFixed(1) : '-', u: avg ? '/5' : '', p: avg ? (avg / 5) * 100 : null, c: avg ? (avg >= 3.5 ? '#39e75f' : avg >= 2.5 ? 'var(--text)' : '#ff9f0a') : '', s: conds.length ? condSpark(ns.slice(0, 8).reverse()) : '지도자가 본 컨디션' },
    ])}
    ${nextOpen ? `<section class="card rs-next"><span class="eyebrow">NEXT</span><h3>다음 과제 <small class="muted">${ymdShort(nextOpen.date)} 노트에서</small></h3><p>${text(nextOpen.next)}</p></section>` : ''}
    <div class="sec-row"><h2 class="sec-title">노트 <small>${ns.length}</small></h2></div>
    <div class="rs-notes">${ns.length ? ns.map(noteCard).join('') : `<section class="card rs-empty"><p class="muted">훈련이 끝나면 노트를 남겨 보세요. 오늘 한 훈련 · 잘한 점 · 고칠 점 · 다음 과제를 적으면 다음 시간에 바로 이어갈 수 있어요.</p><div class="row"><button class="btn" data-new2>첫 노트 쓰기</button></div></section>`}</div>`;
  const refresh = () => detail(el, { id });
  const open = () => noteForm({ pids: [id] }, refresh);
  el.querySelector('[data-new]').onclick = open;
  el.querySelector('[data-new2]')?.addEventListener('click', open);
  el.querySelector('[data-edit]').onclick = () => playerForm(p, refresh);
  el.querySelector('[data-rep]')?.addEventListener('click', () => reportModal(p, ns));
  el.querySelectorAll('[data-rn]').forEach((c) => (c.onclick = () => reader(ns.find((n) => n.id === c.dataset.rn), p, refresh)));
}

const condSpark = (list) => `<span class="rs-spark">${list.map((n) => `<i style="height:${(+n.cond || 0) * 20}%;background:${COND[+n.cond]?.c || 'var(--line)'}" title="${ymdShort(n.date)} ${COND[+n.cond]?.l || ''}"></i>`).join('')}</span>`;

function noteCard(n) {
  const c = COND[+n.cond];
  const line = (k, l) => ((n[k] || '').trim() ? `<p class="rs-line"><b>${l}</b>${esc(n[k].trim().split('\n')[0]).slice(0, 80)}</p>` : '');
  return `<article class="card rs-note" data-rn="${n.id}" tabindex="0" role="button">
    <header><b>${esc(ymdShort(n.date))}</b><small class="muted">${esc(n.date || '')}</small>${c ? `<span class="rs-cond" style="--cc:${c.c}">${c.l}</span>` : ''}${n.pad ? '<span class="tag">그림</span>' : ''}</header>
    ${line('train', '오늘')}${line('good', '잘한 점')}${line('fix', '고칠 점')}${line('next', '다음 과제')}
  </article>`;
}

function reader(n, p, refresh) {
  const c = COND[+n.cond];
  const sec = (h, v) => ((v || '').trim() ? `<section class="cn-sec"><h4>${h}</h4><div class="prose">${text(v)}</div></section>` : '');
  const m = modal(`<article class="rs-read"><span class="eyebrow">PLAYER NOTE · ${esc(p.name)}</span>
    <h2>${esc(n.date || '')} 선수 노트</h2>
    ${c ? `<p><span class="rs-cond" style="--cc:${c.c}">지도자가 본 컨디션 · ${c.l}</span></p>` : ''}
    ${sec('오늘 한 것', n.train)}${n.pad ? '<section class="cn-sec"><h4>그림</h4><div data-pad></div></section>' : ''}
    ${sec('잘한 점', n.good)}${sec('고칠 점', n.fix)}${sec('다음 과제', n.next)}
    <div class="row end"><button class="btn ghost" data-del>삭제</button><button class="btn" data-edit>수정</button></div></article>`, { wide: true });
  if (n.pad) createPad(m.el.querySelector('[data-pad]'), n.pad, { editable: false });
  m.el.querySelector('[data-edit]').onclick = () => { m.close(); noteForm({ note: n, pids: [n.pid] }, refresh); };
  m.el.querySelector('[data-del]').onclick = async () => {
    if (!(await confirmBox('이 노트를 삭제할까요? 되돌릴 수 없어요.'))) return;
    try { await deleteDoc(tdoc('rnotes', n.id)); m.close(); toast('삭제했어요.'); refresh(); } catch (e) { fail(e); }
  };
}

// ───────── 노트 쓰기 (여러 선수 한 번에 · 임시저장) ─────────
async function noteForm({ note = null, pids = [], list = null, draft = null }, done) {
  list ||= await loadRoster();
  const df = draft?.fields || {};
  const sel = new Set(draft && !note ? [].concat(df.pids || []) : pids);
  const v = (k) => (draft ? df[k] : note?.[k]) ?? '';
  const ta = (k, l, ph, rows = 3) => `<label>${l}<textarea name="${k}" rows="${rows}" maxlength="1500" placeholder="${esc(ph)}">${esc(v(k))}</textarea></label>`;
  const editing = !!note;
  const m = modal(`<form class="rs-nform"><span class="eyebrow">PLAYER NOTE</span><h2>${editing ? '노트 고치기' : '선수 노트 쓰기'}</h2>
    ${editing ? `<input type="hidden" name="pids" value="${esc(note.pid)}">` : `<div class="rs-pick-h"><b>선수</b><small class="muted">같이 훈련한 선수를 모두 고르면 같은 내용으로 한 번에 남아요 · 저장한 뒤 선수마다 고칠 수 있어요</small></div>
    <div class="pick-chips rs-pick">${list.map((p) => `<label><input type="checkbox" name="pids" value="${p.id}" ${sel.has(p.id) ? 'checked' : ''}><span>${esc(p.name)}${p.group ? ` <small>${esc(p.group)}</small>` : ''}</span></label>`).join('')}</div>`}
    <label>날짜<input type="date" name="date" value="${esc(v('date') || todayStr())}" max="${todayStr()}" required></label>
    ${ta('train', '오늘 한 훈련 · 경기', '예) 1:1 돌파 · 약한 발 슈팅 30개 / 연습경기 vs OO FC 후반 20분', 3)}
    <label class="switch"><input type="checkbox" data-use-pad ${(draft ? draft.pad : note?.pad) ? 'checked' : ''}><span>작전판 그림 넣기</span></label>
    <div data-pad hidden></div>
    <div class="rs-cond-pick"><b>지도자가 본 컨디션</b><div class="pick-chips">${CONDS.map(([val, l]) => `<label><input type="radio" name="cond" value="${val}" ${String(v('cond')) === String(val) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
    ${ta('good', '잘한 점', '칭찬할 장면 · 나아진 것')}
    ${ta('fix', '고칠 점', '다음에 꼭 고칠 습관 · 동작')}
    ${ta('next', '다음 과제', '다음 시간까지 혼자 해 올 것 · 다음 시간에 할 것', 2)}
    <div class="row end"><small class="muted rs-saved" data-saved></small><button class="btn">${editing ? '저장' : '노트 저장'}</button></div>
  </form>`, { wide: true });
  const form = m.el.querySelector('form');
  let pad = null;
  const padBox = form.querySelector('[data-pad]'); const usePad = form.querySelector('[data-use-pad]');
  const syncPad = () => {
    if (usePad.checked && !pad) pad = createPad(padBox, (draft ? draft.pad : note?.pad) || { ...blank('custom'), grid: { preset: 'none', cols: 0, rows: 0 } }, { motion: true, onChange: () => kd.touch() });
    padBox.hidden = !usePad.checked;
  };
  // 임시저장: 이 기기에 · 저장하면 지움 · 창을 닫아도 남음
  const kd = keepDraft(form, { scope: DS(), id: note?.id || null, key: draft?.key || null, getPad: () => (usePad.checked && pad ? pad.getData() : null) });
  if (draft) fillFields(form, df);
  usePad.onchange = () => { syncPad(); kd.touch(); };
  syncPad();
  const obs = new MutationObserver(() => { if (!form.isConnected) { kd.close(); obs.disconnect(); } });
  obs.observe(document.body, { childList: true, subtree: true });
  form.addEventListener('input', () => { form.querySelector('[data-saved]').textContent = '쓰는 중 · 이 기기에 임시저장돼요'; });

  form.onsubmit = async (e) => {
    e.preventDefault();
    const ids = editing ? [note.pid] : [...form.querySelectorAll('[name=pids]:checked')].map((x) => x.value);
    if (!ids.length) return toast('선수를 한 명 이상 골라 주세요.');
    const g = (k) => (form[k]?.value || '').trim();
    const data = { date: g('date') || todayStr(), train: g('train'), good: g('good'), fix: g('fix'), next: g('next'),
      cond: +(form.querySelector('[name=cond]:checked')?.value || 0) || null, pad: usePad.checked && pad ? pad.getData() : null, updatedAt: serverTimestamp() };
    if (!data.train && !data.good && !data.fix && !data.next && !data.pad) return toast('한 칸 이상 적어 주세요.');
    const btn = form.querySelector('button.btn:not([type])'); btn.disabled = true;
    try {
      if (editing) await updateDoc(tdoc('rnotes', note.id), data);
      else for (const pid of ids) await addDoc(tcol('rnotes'), { ...data, pid, createdAt: serverTimestamp() });
      // 선수 칸 노트 수 · 마지막 날
      for (const pid of ids) { const p = list.find((x) => x.id === pid) || { id: pid }; await syncStats(p, await notesOf(pid)); }
      kd.clear(); obs.disconnect(); m.close();
      toast(ids.length > 1 ? `${ids.length}명에게 노트를 남겼어요.` : '노트를 저장했어요.');
      if (!editing && ids.length === 1 && location.hash !== `#/players/${ids[0]}`) go(`/players/${ids[0]}`); else done?.();
    } catch (err) { fail(err); btn.disabled = false; }
  };
}

// ───────── 보호자에게 보내는 선수 리포트 (PDF · 카톡 글) ─────────
const dot = (d) => `${d.slice(0, 4)}.${d.slice(5, 7)}.${d.slice(8, 10)}`;
const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function periodOf(k) {
  const t = new Date(); const y = t.getFullYear(); const mo = t.getMonth();
  if (k === 'this') return [ymdOf(new Date(y, mo, 1)), todayStr(), `${mo + 1}월`];
  if (k === 'last') return [ymdOf(new Date(y, mo - 1, 1)), ymdOf(new Date(y, mo, 0)), `${new Date(y, mo - 1, 1).getMonth() + 1}월`];
  return [ymdOf(new Date(y, mo - 2, 1)), todayStr(), '최근 3개월'];
}
const coachName = () => { const n = state.profile?.name || ''; return !n ? '' : /코치$|감독$|선생님$/.test(n) ? n : `${n} 코치`; };
const condWord = (v) => (v == null ? '-' : COND[Math.round(v)]?.l || '-');

function reportModal(p, all) {
  const K = `ssaka-lr:${state.team.id}/${p.id}`;
  let msg0 = ''; try { msg0 = localStorage.getItem(K) || ''; } catch { /* */ }
  let pick = all.some((n) => (n.date || '') >= periodOf('this')[0]) ? 'this' : 'last';
  const canShare = !!navigator.canShare;
  const m = modal(`<span class="eyebrow">PLAYER REPORT</span><h2>${esc(p.name)} 선수 리포트</h2>
    <p class="muted">고른 기간의 선수 노트를 한 장으로 정리해요. 보호자님께 PDF나 카톡 글로 보내세요.</p>
    <div class="chips wrap rp-per">${[['this', '이번 달'], ['last', '지난달'], ['3m', '최근 3개월'], ['custom', '직접 고르기']].map(([k, l]) => `<button type="button" class="chip ${k === pick ? 'on' : ''}" data-per="${k}">${l}</button>`).join('')}</div>
    <div class="grid2 rp-dates" data-dates hidden>
      <label>시작일<input type="date" name="from" value="${periodOf('3m')[0]}" max="${todayStr()}"></label>
      <label>종료일<input type="date" name="to" value="${todayStr()}" max="${todayStr()}"></label></div>
    <p class="small" data-cnt></p>
    <label>보호자님께 한마디 <small class="muted">(넣고 싶을 때만 · 리포트 맨 위에 들어가요)</small><textarea name="msg" rows="3" maxlength="600" placeholder="예) 이번 달 왼발 슈팅이 눈에 띄게 좋아졌어요. 집에서 벽치기를 꾸준히 하면 더 빨라질 거예요.">${esc(msg0)}</textarea></label>
    <div class="rp-btns">
      ${canShare ? '<button type="button" class="btn" data-out="share"><b>PDF 보내기</b><small>카톡 · 문자 등으로 바로 (휴대폰)</small></button>' : ''}
      <button type="button" class="btn ${canShare ? 'ghost' : ''}" data-out="pdf"><b>PDF 받기</b><small>파일로 저장</small></button>
      <button type="button" class="btn ghost" data-out="text"><b>카톡 글 복사</b><small>글로 붙여 넣기</small></button>
    </div>
    <p class="muted small" data-rpmsg></p>`);
  const $ = (q) => m.el.querySelector(q);
  const range = () => {
    if (pick !== 'custom') return periodOf(pick === '3m' ? '3m' : pick);
    let a = $('[name=from]').value; let b = $('[name=to]').value;
    if (!a || !b) return null; if (a > b) [a, b] = [b, a];
    return [a, b, `${dot(a)} ~ ${dot(b)}`];
  };
  const pickNotes = () => { const r = range(); return r ? all.filter((n) => n.date >= r[0] && n.date <= r[1]).sort((a, b) => a.date.localeCompare(b.date)) : []; };
  const count = () => { const n = pickNotes().length; $('[data-cnt]').innerHTML = n ? `이 기간 노트 <b>${n}개</b>` : '<span class="muted">이 기간에는 노트가 없어요. 기간을 바꿔 보세요.</span>'; };
  m.el.querySelectorAll('[data-per]').forEach((b) => (b.onclick = () => {
    pick = b.dataset.per; m.el.querySelectorAll('[data-per]').forEach((x) => x.classList.toggle('on', x === b));
    $('[data-dates]').hidden = pick !== 'custom'; count();
  }));
  m.el.querySelectorAll('[name=from],[name=to]').forEach((x) => (x.onchange = count));
  $('[name=msg]').oninput = () => { try { localStorage.setItem(K, $('[name=msg]').value); } catch { /* */ } };
  count();
  m.el.querySelectorAll('[data-out]').forEach((b) => (b.onclick = async () => {
    const r = range(); const list = pickNotes();
    if (!r) return toast('시작일과 종료일을 골라 주세요.');
    if (!list.length) return toast('이 기간에는 노트가 없어요.');
    const R = { p, list, from: list[0].date, to: list[list.length - 1].date, label: r[2], msg: $('[name=msg]').value.trim() };
    if (b.dataset.out === 'text') {
      const t = reportText(R);
      try { const k = `ssaka.start.${state.team.id}`; const mm = JSON.parse(localStorage.getItem(k) || '{}'); mm.rep = 1; localStorage.setItem(k, JSON.stringify(mm)); } catch { /* */ }
      try { await navigator.clipboard.writeText(t); toast('복사했어요. 카톡에 붙여 넣으세요.'); } catch { modal(`<h3>아래 글을 길게 눌러 복사하세요</h3><textarea rows="14" readonly style="width:100%">${esc(t)}</textarea>`); }
      return;
    }
    const btns = [...m.el.querySelectorAll('[data-out]')]; btns.forEach((x) => { x.disabled = true; });
    $('[data-rpmsg]').textContent = 'PDF 만드는 중… (몇 초 걸려요)';
    try {
      const { blocksToPdf } = await import('../report.js');
      const name = `${String(p.name).replace(/[\\/:*?"<>|]/g, '')}_선수리포트_${R.label.replace(/[\\/:*?"<>|~ ]/g, '')}.pdf`;
      const res = await blocksToPdf(reportBlocks(R), name, { share: b.dataset.out === 'share' });
      try { const k = `ssaka.start.${state.team.id}`; const mm = JSON.parse(localStorage.getItem(k) || '{}'); mm.rep = 1; localStorage.setItem(k, JSON.stringify(mm)); } catch { /* */ }
      if (res !== 'cancel') toast(res === 'shared' ? '보냈어요.' : '선수 리포트 PDF를 저장했어요.');
      m.close();
    } catch (err) { fail(err); $('[data-rpmsg]').textContent = ''; btns.forEach((x) => { x.disabled = false; }); }
  }));
}

function stats(R) {
  const cs = R.list.map((n) => +n.cond).filter((x) => x > 0);
  const avg = cs.length ? cs.reduce((a, b) => a + b, 0) / cs.length : null;
  const next = [...R.list].reverse().find((n) => (n.next || '').trim());
  return { avg, next };
}

function reportBlocks(R) {
  const { p, list } = R; const { avg, next } = stats(R);
  const coach = state.profile?.name || '';
  const Kp = (v, l, sub = '') => `<div class="rp-k"><small>${l}</small><strong>${v}</strong>${sub ? `<span>${sub}</span>` : ''}</div>`;
  const sec = (h, v) => ((v || '').trim() ? `<div class="lr-row"><b>${h}</b><p>${text(v.trim())}</p></div>` : '');
  const blocks = [];
  blocks.push(`<header class="rp-head"><span class="rp-brand">SSAKA MANAGER</span><span>${esc(state.team?.name || '')} · ${dot(todayStr())} 만듦</span></header>
    <section class="rp-blk rp-title"><small class="rp-eye">PLAYER REPORT</small>
      <h1>${esc(p.name)} 선수 리포트</h1><p class="rp-sub">${esc(R.label)} · ${dot(R.from)} ~ ${dot(R.to)}</p>
      <div class="rp-prof">${[['포지션', p.pos], ['출생연도', p.birth && `${p.birth}년생`], ['소속', p.club], ['그룹', p.group], ['지도자', coach]].filter(([, v]) => v).map(([k, v]) => `<div><small>${k}</small><b>${esc(String(v))}</b></div>`).join('')}</div>
    </section>`);
  blocks.push(`<section class="rp-blk"><h3>한눈에 보기</h3><div class="rp-kpis lr-kpis">
    ${Kp(`${list.length}<i>회</i>`, '훈련 · 경기 기록')}
    ${Kp(avg ? `${(Math.round(avg * 10) / 10).toFixed(1)}<i>/5</i>` : '-', '지도자가 본 컨디션', avg ? condWord(avg) : '')}
    ${Kp(`${+R.from.slice(5, 7)}/${+R.from.slice(8)}`, '첫 기록')}
    ${Kp(`${+R.to.slice(5, 7)}/${+R.to.slice(8)}`, '마지막 기록')}
  </div>${list.some((n) => +n.cond) ? `<div class="lr-cond">${list.map((n) => `<span><i style="height:${(+n.cond || 0) * 8}px;background:${+n.cond ? (+n.cond >= 4 ? '#17a34a' : +n.cond === 3 ? '#9aa39d' : '#e08a00') : '#e5e5e5'}"></i><small>${+n.date.slice(5, 7)}/${+n.date.slice(8)}</small></span>`).join('')}</div>` : ''}</section>`);
  if (R.msg) blocks.push(`<section class="rp-blk"><h3>지도자 한마디</h3><div class="rp-quote"><small>${esc(coachName())}</small><p>${text(R.msg)}</p></div></section>`);
  if (next) blocks.push(`<section class="rp-blk"><h3>다음 시간까지 <small>${dot(next.date)} 노트에서</small></h3><div class="lr-next">${text(next.next.trim())}</div></section>`);
  list.slice().reverse().forEach((n, i) => {
    const c = COND[+n.cond];
    blocks.push(`<section class="rp-blk lr-note">${i ? '' : '<h3>노트 기록 <small>최근 것부터</small></h3>'}
      <div class="lr-h"><b>${dot(n.date)}</b>${c ? `<span style="color:${+n.cond >= 4 ? '#17a34a' : +n.cond === 3 ? '#777' : '#d97706'}">컨디션 · ${c.l}</span>` : ''}${n.pad ? '<em>그림은 앱에서 볼 수 있어요</em>' : ''}</div>
      ${sec('오늘 한 것', n.train)}${sec('잘한 점', n.good)}${sec('고칠 점', n.fix)}${sec('다음 과제', n.next)}</section>`);
  });
  blocks.push('<footer class="rp-foot">싸카매니저 · 지도자가 남긴 선수 노트로 만든 리포트예요 · ssakamanager.co.kr</footer>');
  return blocks;
}

function reportText(R) {
  const { p, list } = R; const { avg, next } = stats(R);
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
  const part = (k, h) => { const xs = list.filter((n) => (n[k] || '').trim()); return xs.length ? `\n\n[${h}]\n${xs.map((n) => `- ${md(n.date)} ${n[k].trim().replace(/\n+/g, ' ')}`).join('\n')}` : ''; };
  return `[${p.name} 선수 리포트 · ${R.label}]\n기록 ${list.length}회${avg ? ` · 컨디션 ${condWord(avg)}` : ''} (${md(R.from)}~${md(R.to)})`
    + (R.msg ? `\n\n${R.msg}` : '')
    + part('good', '잘한 점') + part('fix', '고칠 점')
    + (next ? `\n\n[다음 시간까지]\n${next.next.trim()}` : '')
    + `\n\n${coachName() ? `${coachName()} · ` : ''}싸카매니저`;
}

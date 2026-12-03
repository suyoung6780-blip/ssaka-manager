// 시제품 3.0: 골 · 실점 장면 — 선수 경기 일지(분 · 위치 · 루트) → 코치 확인 → 경기 기록실 · 득점/실점 분석
// 위치는 하프 경기장 기준 미터: x = 우리 왼쪽 터치라인부터 가로(0~68), y = 그 골라인부터 거리(0~52.5)
//  득점: 상대 골대가 위 / 실점: 우리 골대가 아래 — 둘 다 '우리가 위로 공격'하는 방향이라 왼쪽 · 오른쪽이 같음
// 보안 규칙은 그대로: 선수는 자기 일지만 쓰고, 코치가 일지를 읽어 기록실에 저장
import { esc, options, MATCH_TYPES } from '../ui.js';

// 경기 › 기록실 · 분석실 머리 (두 화면 공통) — 영상 분석은 따로 '영상룸'
export const matchTabs = (cur) => `<nav class="gl-mtabs"><a href="#/records" class="${cur === 'records' ? 'on' : ''}">기록</a><a href="#/analysis/goals" class="${cur === 'analysis' ? 'on' : ''}">분석</a></nav>`;
// 고르기 한 줄 (년도 · 경기 · 학년 · 상대) — defs: [[키, 이름, [[값, 보이는 글]...]]] · '전체'면 안 거름
export function filterBar(defs, flt, extra = '') {
  const any = defs.some(([k]) => flt[k] !== '전체');
  return `<div class="gl-fbar">${defs.map(([k, l, list]) => `<label class="${flt[k] !== '전체' ? 'on' : ''}"><span>${l}</span><select data-fsel="${k}"><option value="전체">전체</option>${list.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(flt[k]) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`).join('')}
    ${any ? '<button type="button" class="link-btn small" data-freset>전체 보기</button>' : ''}${extra ? `<small class="muted">${extra}</small>` : ''}</div>`;
}
export function bindFilterBar(root, flt, redraw) {
  root.querySelectorAll('[data-fsel]').forEach((s) => (s.onchange = () => { flt[s.dataset.fsel] = s.value; redraw(); }));
  root.querySelector('[data-freset]')?.addEventListener('click', () => { Object.keys(flt).forEach((k) => { flt[k] = '전체'; }); redraw(); });
}
export const ROUTES = ['측면 크로스', '중앙 침투 패스', '개인 돌파', '코너킥', '프리킥', 'PK', '역습', '세컨볼', '기타'];
export const TIME_BINS = [[0, 15, '0–15'], [16, 30, '16–30'], [31, 45, '31–45'], [46, 60, '46–60'], [61, 75, '61–75'], [76, 999, '76+']];
const W = 68; const D = 52.5;

// 지역 이름 (우리 기준 왼쪽 · 오른쪽)
export function zoneOf(x, y) {
  if (x == null || y == null) return '';
  if (y <= 5.5 && x >= 24.84 && x <= 43.16) return '골 에어리어';
  if (y <= 16.5 && x >= 13.84 && x <= 54.16) return x >= 24.84 && x <= 43.16 ? '박스 안 중앙' : x < 34 ? '박스 안 왼쪽' : '박스 안 오른쪽';
  if (y <= 30) return x < 13.84 ? '왼쪽 측면' : x > 54.16 ? '오른쪽 측면' : '박스 밖 중앙';
  return '먼 거리';
}
export const SET_PIECES = ['코너킥', '프리킥', 'PK'];
export const binOf = (min) => TIME_BINS.findIndex(([a, b]) => +min >= a && +min <= b);
export const tally = (arr) => { const o = {}; arr.forEach((v) => { if (v !== '' && v != null) o[v] = (o[v] || 0) + 1; }); return Object.entries(o).sort((a, b) => b[1] - a[1]); };

// ───────── 하프 경기장 그림 ─────────
// side: 'for'(상대 골대 위) | 'against'(우리 골대 아래)
function lines() {
  return `<rect x="0" y="0" width="${W}" height="${D}" class="gl-ln"/>
    <rect x="13.84" y="0" width="40.32" height="16.5" class="gl-ln"/><rect x="24.84" y="0" width="18.32" height="5.5" class="gl-ln"/>
    <rect x="30.34" y="-1.6" width="7.32" height="1.6" class="gl-goal"/><circle cx="34" cy="11" r=".5" class="gl-dotln"/>
    <path d="M26.7 16.5 A9.15 9.15 0 0 0 41.3 16.5" class="gl-ln"/><path d="M24.85 ${D} A9.15 9.15 0 0 1 43.15 ${D}" class="gl-ln"/>`;
}
const py = (side, y) => (side === 'against' ? D - y : y);
export function pitchSvg(side, dots = [], { cls = '' } = {}) {
  const flip = side === 'against' ? `transform="translate(0 ${D}) scale(1 -1)"` : '';
  return `<svg class="gl-pitch ${side} ${cls}" viewBox="-2 -6 ${W + 4} ${D + 12}" preserveAspectRatio="xMidYMid meet">
    <rect x="-2" y="-2.5" width="${W + 4}" height="${D + 5}" class="gl-turf"/><g ${flip}>${lines()}</g>
    <text x="34" y="${side === 'against' ? D + 5.4 : -3.3}" class="gl-gtxt">${side === 'against' ? '우리 골대' : '상대 골대'}</text>
    <g data-dots>${dots.map((p) => dotSvg(side, p)).join('')}</g></svg>`;
}
const dotSvg = (side, p) => (p.x == null ? '' : p.n != null // 번호 점 (표의 줄 번호와 같음)
  ? `<g class="gl-ndot ${p.cls || ''}" ${p.dot ? `data-dot="${p.dot}"` : ''}><circle cx="${p.x}" cy="${py(side, p.y)}" r="3.2"/><text x="${p.x}" y="${py(side, p.y) + 1.4}">${p.n}</text><title>${esc(p.t || '')}</title></g>`
  : `<circle cx="${p.x}" cy="${py(side, p.y)}" r="${p.r || 1.6}" class="gl-dot ${p.cls || ''}"><title>${esc(p.t || '')}</title></circle>`);

// 누르면 그 자리에 점 하나 (onPick(x, y))
function bindPick(svg, side, cur, onPick) {
  const put = (p) => { svg.querySelector('[data-dots]').innerHTML = dotSvg(side, { ...p, cls: 'pick', r: 2 }); };
  if (cur?.x != null) put(cur);
  svg.addEventListener('pointerdown', (e) => {
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    const x = Math.round(Math.max(0, Math.min(W, q.x)) * 10) / 10;
    const yy = Math.max(0, Math.min(D, q.y));
    const y = Math.round((side === 'against' ? D - yy : yy) * 10) / 10;
    put({ x, y }); onPick(x, y);
  });
}

// ───────── 한 줄 입력 (분 · 루트 · 선수 · 위치) ─────────
// kind: goal(내 골) | assist(내 도움) | conceded(실점) | fgoal(기록실: 득점 장면) | fconc(기록실: 실점 장면)
const playerOpts = (players, sel, blank = '선택 안 함') => `<option value="">${blank}</option>${players.map((p) => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.number ? `${p.number} ` : '')}${esc(p.name)}</option>`).join('')}`;
function rowHtml(kind, v, players) {
  const side = kind === 'conceded' || kind === 'fconc' ? 'against' : 'for';
  const hasPos = kind !== 'assist';
  return `<div class="gl-row" data-kind="${kind}">
    <div class="gl-f">
      <label class="gl-min">분<input type="number" min="0" max="130" inputmode="numeric" data-g="min" value="${esc(v.min ?? '')}" placeholder="23"></label>
      ${kind === 'fgoal' ? `<label>득점<select data-g="uid">${playerOpts(players, v.uid, '선수 선택')}<option value="og" ${v.uid === 'og' ? 'selected' : ''}>상대 자책골</option></select></label>` : ''}
      ${kind === 'assist' ? `<label>골 넣은 선수<select data-g="scorerUid">${playerOpts(players, v.scorerUid, '선수 선택')}</select></label>` : ''}
      ${kind === 'goal' || kind === 'fgoal' ? `<label>도움<select data-g="assistUid">${playerOpts(players, v.assistUid)}</select></label>` : ''}
      ${hasPos ? `<label>어떻게<select data-g="route">${options([['', '고르기'], ...ROUTES], v.route)}</select></label>` : ''}
      ${hasPos ? `<button type="button" class="btn ghost sm gl-posbtn ${v.x != null ? 'set' : ''}" data-pos>${v.x != null ? `위치 · ${esc(zoneOf(v.x, v.y))}` : '위치 찍기'}</button>` : ''}
      <button type="button" class="link-btn" data-rm aria-label="빼기">✕</button>
    </div>
    ${hasPos ? `<div class="gl-pickbox" hidden><p class="muted small">${side === 'for' ? '슈팅한 곳' : '상대가 슈팅한 곳'}을 눌러요 · 위로 공격하는 방향이에요</p>${pitchSvg(side)}</div>` : ''}
  </div>`;
}
function bindRow(row) {
  const kind = row.dataset.kind;
  const side = kind === 'conceded' || kind === 'fconc' ? 'against' : 'for';
  row.querySelector('[data-rm]').onclick = () => row.remove();
  const btn = row.querySelector('[data-pos]');
  if (!btn) return;
  const box = row.querySelector('.gl-pickbox');
  const cur = row._pos || null;
  bindPick(box.querySelector('svg'), side, cur, (x, y) => { row._pos = { x, y }; btn.classList.add('set'); btn.textContent = `위치 · ${zoneOf(x, y)}`; });
  btn.onclick = () => { box.hidden = !box.hidden; };
}
function readRow(row, players) {
  const g = Object.fromEntries([...row.querySelectorAll('[data-g]')].map((f) => [f.dataset.g, f.value]));
  const nm = (id) => players.find((p) => p.id === id)?.name || '';
  const o = { min: g.min === '' ? null : +g.min };
  if (g.route != null) o.route = g.route;
  if (row._pos) Object.assign(o, row._pos);
  if (row._by) o.by = row._by; // 실점: 일지에 적은 선수들
  if (g.uid != null) Object.assign(o, g.uid === 'og' ? { uid: 'og', name: '상대 자책골' } : { uid: g.uid, name: nm(g.uid) });
  if (g.assistUid) Object.assign(o, { assistUid: g.assistUid, assistName: nm(g.assistUid) });
  if (g.scorerUid != null) Object.assign(o, { scorerUid: g.scorerUid, scorerName: nm(g.scorerUid) });
  return o;
}
const filled = (o) => o.min != null || o.route || o.x != null || o.uid || o.scorerUid || o.assistUid;
function listBlock(box, kind, items, players, addLabel) {
  const wrap = box.querySelector(`[data-list="${kind}"]`);
  const add = (v = {}) => { wrap.insertAdjacentHTML('beforeend', rowHtml(kind, v, players)); const r = wrap.lastElementChild; if (v.x != null) r._pos = { x: v.x, y: v.y }; if (v.by) r._by = v.by; bindRow(r); return r; };
  items.forEach((v) => add(v));
  box.querySelector(`[data-add="${kind}"]`).onclick = () => { const r = add(); r.querySelector('[data-g=min]').focus(); };
  return () => [...wrap.querySelectorAll('.gl-row')].map((r) => readRow(r, players)).filter(filled);
}

// ───────── 선수 경기 일지 칸 ─────────
// games: 이 날 기록실 경기 · groups: 학년 목록 · mj: 저장된 경기 일지
export function mountJournal(box, { mj = {}, players = [], games = [], groups = [], me = '' }) {
  const mates = players.filter((p) => p.id !== me);
  box.innerHTML = `<section class="gl-card">
    <div class="gl-ch"><h4>골 · 도움 · 실점</h4><p class="muted small">넣었거나 도왔거나 먹은 골이 있으면 눌러서 적어요 — 코치님 확인 뒤 기록실 · 분석실에 모여요</p></div>
    <div class="gl-big">
      <button type="button" data-add="goal"><b>+ 내 골</b><span data-cnt="goal"></span></button>
      <button type="button" data-add="assist"><b>+ 내 도움</b><span data-cnt="assist"></span></button>
      <button type="button" data-add="conceded" class="a"><b>+ 실점 장면</b><small>골키퍼 · 수비수</small><span data-cnt="conceded"></span></button>
    </div>
    ${games.length > 1 ? `<label class="gl-which">어느 경기였나요?<select data-gl-game>${games.map((g) => `<option value="${esc(g.id)}" ${g.id === mj.gameId ? 'selected' : ''}>${esc([g.ageGroup, g.matchType, `vs ${g.opponent}`].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>`
      : !games.length && groups.length ? `<label class="gl-which">학년<select data-gl-age>${options([['', '고르기'], ...groups], mj.ageGroup)}</select><small class="muted">같은 날 학년마다 경기가 따로 있으면 꼭 골라 주세요</small></label>` : ''}
    <div class="gl-part" data-part-of="goal"><div class="gl-ph"><b>내 골</b></div><div data-list="goal"></div></div>
    <div class="gl-part" data-part-of="assist"><div class="gl-ph"><b>내 도움</b><small class="muted">골 넣은 선수가 일지를 안 써도 남아요</small></div><div data-list="assist"></div></div>
    <div class="gl-part" data-part-of="conceded"><div class="gl-ph"><b>실점 장면</b><small class="muted">같은 실점은 몇 분인지로 하나로 합쳐요</small></div><div data-list="conceded"></div></div>
  </section>`;
  // 개수 표시 · 빈 칸은 숨김
  const sync = () => ['goal', 'assist', 'conceded'].forEach((k) => { const n = box.querySelectorAll(`[data-list="${k}"] .gl-row`).length; box.querySelector(`[data-cnt="${k}"]`).textContent = n ? `${n}개` : ''; box.querySelector(`[data-part-of="${k}"]`).hidden = !n; box.querySelector(`[data-add="${k}"]`).classList.toggle('has', n > 0); });
  const mo = new MutationObserver(sync); box.querySelectorAll('[data-list]').forEach((x) => mo.observe(x, { childList: true })); // 목록만 지켜봄 (개수 글자를 바꿔도 다시 안 불림)
  const get = {
    goals: listBlock(box, 'goal', mj.goals || [], mates),
    assistsMine: listBlock(box, 'assist', mj.assistsMine || [], mates),
    conceded: listBlock(box, 'conceded', mj.conceded || [], mates),
  };
  sync();
  return () => {
    const out = { goals: get.goals(), assistsMine: get.assistsMine().filter((a) => a.scorerUid), conceded: get.conceded() };
    const g = box.querySelector('[data-gl-game]'); if (g) out.gameId = g.value; else if (games.length === 1) out.gameId = games[0].id;
    const a = box.querySelector('[data-gl-age]'); if (a) out.ageGroup = a.value;
    return out;
  };
}
// 코치가 일지 읽을 때 한 줄 요약
export function journalSummary(m = {}) {
  const parts = [];
  (m.goals || []).forEach((g) => parts.push(`골 ${g.min != null ? `${g.min}분` : ''}${g.route ? ` · ${g.route}` : ''}${g.x != null ? ` · ${zoneOf(g.x, g.y)}` : ''}${g.assistName ? ` (도움 ${g.assistName})` : ''}`));
  (m.assistsMine || []).forEach((a) => parts.push(`도움 ${a.min != null ? `${a.min}분 ` : ''}→ ${a.scorerName || ''}`));
  (m.conceded || []).forEach((c) => parts.push(`실점 ${c.min != null ? `${c.min}분` : ''}${c.route ? ` · ${c.route}` : ''}${c.x != null ? ` · ${zoneOf(c.x, c.y)}` : ''}`));
  return parts.length ? `<ul class="gl-sum">${parts.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
}

// ───────── 일지 모으기 (코치) ─────────
const normName = (s) => String(s || '').toLowerCase().replace(/[\s·.\-_()]/g, '').replace(/^(fc)|(fc)$/g, '');
const near = (a, b, d) => a != null && b != null && Math.abs(a - b) <= d;
// logs: 경기 일지가 있는 선수 일지 · matches: 기록실 경기 → 경기마다 제안 하나
// 상대 이름이 같은 팀인지: 띄어쓰기 · FC · 학년(U12 등) · 중/고/클럽 같은 꼬리만 다르면 같은 팀 (광주FC = 광주 = 광주 U14)
const oppKey = (s) => { let k = normName(s).replace(/u\d{1,2}/g, '').replace(/^fc/, ''); let prev; do { prev = k; k = k.replace(/(fc|sc|유소년|축구단|축구클럽|클럽|아카데미|중학교|고등학교|초등학교|중|고|초)$/, ''); } while (k !== prev && k.length > 1); return k; }; // 끝에 붙은 꼬리만 (고양 · 중앙 같은 이름은 그대로)
export function sameOpp(a, b) {
  const x = oppKey(a); const y = oppKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if ((x.length >= 2 && y.includes(x)) || (y.length >= 2 && x.includes(y))) return true;
  // 한 글자만 틀린 오타 (3글자 이상)
  if (Math.min(x.length, y.length) >= 3 && Math.abs(x.length - y.length) <= 1) {
    let i = 0; while (i < x.length && x[i] === y[i]) i++;
    let j = 0; while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
    if (Math.max(x.length, y.length) - i - j <= 1) return true;
  }
  return false;
}
// logs: 경기 일지가 있는 선수 일지 · matches: 기록실 경기 → 경기마다 제안 하나
// merged: 코치가 '한 경기로 합치기'를 누른 날짜들 (그 날은 기록실에 없는 일지를 모두 한 경기로)
export function gather(logs, matches, merged = new Set()) {
  const ml = logs.filter((l) => l.kind === 'match' && l.match && l.submitted);
  const groups = new Map();
  const add = (key, date, target, l) => { if (!groups.has(key)) groups.set(key, { key, date, target, logs: [] }); groups.get(key).logs.push(l); };
  const loose = []; // 기록실 경기를 못 찾은 일지
  ml.forEach((l) => {
    const m = l.match;
    const sameDay = matches.filter((x) => x.date === l.date);
    const target = (m.gameId && matches.find((x) => x.id === m.gameId))
      || (sameDay.length === 1 && (!m.ageGroup || !sameDay[0].ageGroup || sameDay[0].ageGroup === m.ageGroup) ? sameDay[0] : null)
      || (m.opponent ? sameDay.find((x) => x.opponent && sameOpp(x.opponent, m.opponent) && (!m.ageGroup || !x.ageGroup || x.ageGroup === m.ageGroup)) : null) // 그 날 경기가 여럿이면 상대 이름으로
      || (m.ageGroup ? sameDay.find((x) => x.ageGroup === m.ageGroup) : null);
    if (target) add(`id:${target.id}`, l.date, target, l); else loose.push(l);
  });
  // 기록실에 없는 일지: 날짜마다 상대 이름으로 묶음 (학년이 다르면 따로) · 상대를 안 적은 일지는 그 날 가장 큰 묶음에
  const days = [...new Set(loose.map((l) => l.date))];
  days.forEach((d) => {
    const ls = loose.filter((l) => l.date === d);
    if (merged.has(d)) { ls.forEach((l) => add(`${d}|*`, d, null, l)); return; }
    const cl = [];
    ls.filter((l) => (l.match.opponent || '').trim()).forEach((l) => {
      const o = l.match.opponent.trim(); const a = l.match.ageGroup || '';
      const c = cl.find((x) => x.opps.some((y) => sameOpp(y, o)) && (!a || !x.age || x.age === a));
      if (c) { c.logs.push(l); c.opps.push(o); if (!c.age) c.age = a; } else cl.push({ logs: [l], opps: [o], age: a });
    });
    ls.filter((l) => !(l.match.opponent || '').trim()).forEach((l) => {
      const a = l.match.ageGroup || '';
      const c = cl.filter((x) => !a || !x.age || x.age === a).sort((p, q) => q.logs.length - p.logs.length)[0];
      if (c) c.logs.push(l); else cl.push({ logs: [l], opps: [], age: a });
    });
    cl.forEach((c, i) => c.logs.forEach((l) => add(`${d}|${i}`, d, null, l)));
  });
  // 이미 기록실에 있는 경기는 새로 적힌 골 · 도움 · 실점 장면이 있을 때만
  const hasScene = (l) => ['goals', 'assistsMine', 'conceded'].some((k) => (l.match[k] || []).length);
  const out = [...groups.values()].map((g) => merge(g)).filter((g) => g.pending.length && (!g.target || g.pending.some(hasScene)))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  // 같은 날 기록실에 없는 경기가 둘 이상이면: 상대 이름이 달라서 나눈 것 — 날짜 줄에 알리고 '한 경기로 합치기'
  out.forEach((g) => { g.split = !g.target && out.filter((x) => x.date === g.date && !x.target).length > 1; });
  return out;
}
function merge(g) {
  const used = new Set(g.target?.fromLogs || []);
  const logId = (l) => `${l.uid}_${l.date}`;
  g.pending = g.logs.filter((l) => !used.has(logId(l)));
  const L = g.logs;
  const pick = (f) => { const t = tally(L.map(f).filter((v) => v !== '' && v != null).map(String)); return { v: t[0]?.[0] ?? '', all: t, conflict: t.length > 1 }; };
  // 상대팀: 띄어쓰기 · FC 차이는 같은 팀으로
  const opp = {}; L.forEach((l) => { const o = (l.match.opponent || '').trim(); if (!o) return; const k = Object.keys(opp).find((kk) => sameOpp(kk, o)) || o; (opp[k] ||= []).push(o); });
  const oppT = Object.values(opp).sort((a, b) => b.length - a.length);
  const allOpp = tally(L.map((l) => (l.match.opponent || '').trim()).filter(Boolean));
  g.opponent = { v: oppT[0] ? tally(oppT[0])[0][0] : '', all: allOpp, conflict: allOpp.length > 1, otherTeam: oppT.length > 1 };
  g.gf = pick((l) => l.match.gf); g.ga = pick((l) => l.match.ga);
  g.type = pick((l) => l.match.type); g.age = pick((l) => l.match.ageGroup);
  // 득점 장면: 골 넣은 선수가 적은 골 + 도움 준 선수가 적은 도움(같은 선수 · 3분 안이면 같은 골)
  const goals = [];
  L.forEach((l) => (l.match.goals || []).forEach((x) => goals.push({ ...x, uid: l.uid, name: l.name, by: [l.name] })));
  L.forEach((l) => (l.match.assistsMine || []).forEach((a) => {
    const hit = goals.find((x) => x.uid === a.scorerUid && (x.min == null || a.min == null || near(x.min, a.min, 3)) && (!x.assistUid || x.assistUid === l.uid));
    if (hit) { Object.assign(hit, { assistUid: l.uid, assistName: l.name }); if (hit.min == null) hit.min = a.min; hit.by.push(l.name); } else goals.push({ min: a.min, uid: a.scorerUid, name: a.scorerName, assistUid: l.uid, assistName: l.name, by: [l.name] });
  }));
  goals.sort((a, b) => (a.min ?? 999) - (b.min ?? 999));
  // 실점: 몇 분이 2분 안이면 같은 실점 · 위치는 평균 · 루트는 많이 고른 것
  const cs = [];
  L.forEach((l) => (l.match.conceded || []).forEach((c) => {
    const hit = c.min != null && cs.find((x) => near(x.min, c.min, 2));
    if (hit) hit.items.push({ ...c, by: l.name }); else cs.push({ min: c.min, items: [{ ...c, by: l.name }] });
  }));
  const conceded = cs.map((c) => { const p = c.items.filter((i) => i.x != null); return { min: c.min, route: tally(c.items.map((i) => i.route).filter(Boolean))[0]?.[0] || '', ...(p.length ? { x: Math.round((p.reduce((s, i) => s + i.x, 0) / p.length) * 10) / 10, y: Math.round((p.reduce((s, i) => s + i.y, 0) / p.length) * 10) / 10 } : {}), by: c.items.map((i) => i.by) }; })
    .sort((a, b) => (a.min ?? 999) - (b.min ?? 999));
  g.goals = goals; g.conceded = conceded;
  const cnt = (arr, k, nk) => { const o = {}; arr.forEach((x) => { if (!x[k] || x[k] === 'og') return; (o[x[k]] ||= { uid: x[k], name: x[nk], goals: 0 }).goals += 1; }); return Object.values(o); };
  g.scorers = cnt(goals, 'uid', 'name'); g.assists = cnt(goals, 'assistUid', 'assistName');
  // 확인할 것
  const warn = [];
  const gf = +(g.target?.gf ?? g.gf.v); const ga = +(g.target?.ga ?? g.ga.v);
  if (g.goals.length && gf !== g.goals.length) warn.push(`적힌 골 ${g.goals.length}개 · 점수는 ${gf}골`);
  if (g.conceded.length && ga !== g.conceded.length) warn.push(`적힌 실점 ${g.conceded.length}개 · 점수는 ${ga}실점`);
  g.warn = warn;
  g.events = [...goals.map((x) => ({ side: 'for', min: x.min ?? null, route: x.route || '', ...(x.x != null ? { x: x.x, y: x.y } : {}), uid: x.uid || '', name: x.name || '', ...(x.assistUid ? { assistUid: x.assistUid, assistName: x.assistName } : {}) })),
    ...conceded.map((x) => ({ side: 'against', min: x.min ?? null, route: x.route || '', ...(x.x != null ? { x: x.x, y: x.y } : {}), by: x.by }))];
  g.logIds = g.logs.map(logId);
  return g;
}

// 기록실 경기에 이미 장면이 있으면: 같은 쪽 · 2분 안이면 같은 장면으로 보고 새것만 더함
export function mergeEvents(old = [], add = []) {
  const out = [...old];
  add.forEach((e) => { if (!out.some((o) => o.side === e.side && (o.min == null || e.min == null ? false : Math.abs(o.min - e.min) <= 2))) out.push(e); });
  return out.sort((a, b) => (a.side === b.side ? (a.min ?? 999) - (b.min ?? 999) : a.side === 'for' ? -1 : 1));
}

// 제안 카드 (경기 기록실 맨 위) — 날짜마다 한 장: 그날 경기들을 줄줄이, 점수는 −/+, 장면은 체크 → 한 번에 올리기
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const dayLabel = (d) => { const t = new Date(`${d}T00:00:00`); return isNaN(t) ? d : `${t.getMonth() + 1}월 ${t.getDate()}일 (${DOW[t.getDay()]})`; };
const CIRC = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨'];
const tdS = (v) => (v ? esc(v) : '<span class="muted">-</span>');
function sceneTables(g) {
  // 골 넣은 곳 · 실점한 곳: 경기장 그림에 번호 점 (표의 번호와 같음)
  const fd = g.goals.map((x, i) => ({ x: x.x, y: x.y, n: i + 1, cls: 'f', dot: `f${i}`, t: `${x.min ?? ''}′ ${x.name || ''}` })).filter((d) => d.x != null);
  const ad = g.conceded.map((x, i) => ({ x: x.x, y: x.y, n: i + 1, cls: 'a', dot: `a${i}`, t: `${x.min ?? ''}′ ${x.route || ''}` })).filter((d) => d.x != null);
  const maps = fd.length || ad.length ? `<div class="gl-maps">${g.goals.length ? `<figure><figcaption>골 넣은 곳</figcaption>${pitchSvg('for', fd)}${fd.length < g.goals.length ? `<small class="muted">위치 안 적은 골 ${g.goals.length - fd.length}개</small>` : ''}</figure>` : ''}
    ${g.conceded.length ? `<figure><figcaption>실점한 곳</figcaption>${pitchSvg('against', ad)}${ad.length < g.conceded.length ? `<small class="muted">위치 안 적은 실점 ${g.conceded.length - ad.length}개</small>` : ''}</figure>` : ''}</div>` : '';
  const no = (side, i) => `<i class="gl-n ${side}">${i + 1}</i>`;
  const fr = g.goals.map((x, i) => `<tr><td><input type="checkbox" checked data-gf-ev="${i}" aria-label="이 골 넣기">${no('f', i)}</td><td class="gl-min">${x.min != null ? `${x.min}′` : '-'}</td><td><b>${esc(x.name || '?')}</b></td><td>${tdS(x.assistName)}</td><td>${tdS(x.route)}</td><td>${tdS(x.x != null ? zoneOf(x.x, x.y) : '')}</td></tr>`).join('');
  const ar = g.conceded.map((x, i) => `<tr><td><input type="checkbox" checked data-ga-ev="${i}" aria-label="이 실점 넣기">${no('a', i)}</td><td class="gl-min">${x.min != null ? `${x.min}′` : '-'}</td><td>${tdS(x.route)}</td><td>${tdS(x.x != null ? zoneOf(x.x, x.y) : '')}</td><td class="muted">${esc(x.by.join(' · '))}</td></tr>`).join('');
  if (!fr && !ar) return '<p class="muted small gl-none">골 · 실점 장면은 안 적혔어요 — 점수만 올라가요</p>';
  return `${maps}${fr ? `<div class="tbl-scroll"><table class="gl-scene"><caption>득점 <b>${g.goals.length}</b></caption><tr><th></th><th>분</th><th>골</th><th>도움</th><th>상황</th><th>위치</th></tr>${fr}</table></div>` : ''}
    ${ar ? `<div class="tbl-scroll"><table class="gl-scene against"><caption>실점 <b>${g.conceded.length}</b></caption><tr><th></th><th>분</th><th>상황</th><th>위치</th><th>적은 선수</th></tr>${ar}</table></div>` : ''}`;
}
export function gatherHtml(list, dismissed, groups = [], compNames = [], merged = new Set()) {
  const show = list.filter((g) => !dismissed.has(g.key + g.logIds.join(',')));
  if (!show.length) return '';
  const days = [...new Set(show.map((g) => g.date))].sort().reverse();
  const chips = (k, x) => (x.conflict ? x.all.map(([v, n], i) => `<button type="button" class="gl-pick ${i ? '' : 'top'}" data-set-${k}="${esc(v)}">${esc(v)} <i>${n}명</i></button>`).join('') : '');
  const stepper = (k, v) => `<span class="gl-step"><button type="button" data-step="${k}" data-d="-1" aria-label="빼기">−</button><b data-v="${k}">${+v || 0}</b><button type="button" data-step="${k}" data-d="1" aria-label="더하기">+</button></span>`;
  const sumOf = (g, i) => { const t = g.target; const lb = t ? `${t.matchType || ''}${t.ageGroup ? ` · ${t.ageGroup}` : ''} vs ${t.opponent || ''}` : `${g.type.v || '경기'}${g.age.v ? ` · ${g.age.v}` : ''} vs ${g.opponent.v || '상대 미정'}`;
    return `<summary class="gl-sum"><span class="gl-no">${CIRC[i] || i + 1}</span><span class="gl-kind ${t ? 'add' : 'new'}">${t ? '기록실 경기에 장면 더하기' : '새 경기'}</span><b class="gl-sum-t">${esc(lb)}</b><span class="gl-sum-sc" data-sum-sc>${t ? `${+t.gf} : ${+t.ga}` : `${+g.gf.v || 0} : ${+g.ga.v || 0}`}</span>
      <small class="gl-sum-n">골 ${g.goals.length} · 실점 ${g.conceded.length} · 일지 ${g.logs.length}명</small>${t?.venue ? '' : `<span class="gl-sum-ven" role="group" aria-label="홈/원정">${[['home', '홈'], ['away', '원정'], ['neutral', '중립']].map(([v, l]) => `<button type="button" data-sumven="${v}">${l}</button>`).join('')}</span>`}<em class="gl-sum-v" data-sum-v hidden></em><i class="gl-sum-open">확인 · 고치기</i><span class="gl-sum-acts"><button type="button" class="btn sm" data-gl-one>올리기</button><button type="button" class="btn ghost sm gl-del" data-gl-del>삭제</button></span></summary>`; };
  const dayHtml = (d) => { const gs = show.filter((g) => g.date === d); const sp = gs.filter((g) => g.split); return `<section class="gl-day" data-day="${esc(d)}">
      <div class="gl-dayrow"><h4>${dayLabel(d)} <small class="muted">경기 ${gs.length}개 · 경기마다 따로 올려요</small></h4></div>
      ${sp.length > 1 ? `<p class="gl-split">이 날 경기가 <b>${sp.length}개</b>로 보여요 — ${sp.every((g) => sameOpp(g.opponent.v, sp[0].opponent.v)) ? '학년이 달라서' : '선수들이 적은 상대가 달라서'} 나눴어요 (${sp.map((g) => `${esc(g.opponent.v || '상대 안 적음')}${g.age.v && !String(g.opponent.v || '').includes(g.age.v) ? ` ${esc(g.age.v)}` : ''} ${g.logs.length}명`).join(' · ')}). 같은 경기면 <button type="button" class="link-btn" data-gl-merge="${esc(d)}">한 경기로 합치기</button></p>` : ''}
      ${merged.has(d) ? `<p class="gl-split ok">이 날은 한 경기로 합쳐 두었어요. <button type="button" class="link-btn" data-gl-unmerge="${esc(d)}">다시 나누기</button></p>` : ''}
      ${gs.map((g, i) => { const t = g.target; return `<details class="gl-fold">${sumOf(g, i)}<article class="gl-prop" data-gi="${list.indexOf(g)}">
        <header><span class="gl-no">${CIRC[i] || i + 1}</span>
          ${t ? `<strong>${esc(t.matchType || '')}${t.compName ? ` · ${esc(t.compName)}` : ''}${t.ageGroup ? ` · ${esc(t.ageGroup)}` : ''} vs ${esc(t.opponent)}</strong><small class="gl-in">기록실에 있는 경기 · 장면만 더해요</small>`
            : `<strong>${esc(g.type.v || '')}${g.age.v ? ` · ${esc(g.age.v)}` : ''} vs</strong><input class="gl-opp" data-opp value="${esc(g.opponent.v)}" placeholder="상대팀" aria-label="상대팀">`}
          <small class="muted">일지 ${g.logs.length}명</small></header>
        ${t ? `<p class="gl-score">우리 <b>${+t.gf}</b> : <b>${+t.ga}</b> 상대</p>`
          : `<div class="gl-score">우리 ${stepper('gf', g.gf.v)} : ${stepper('ga', g.ga.v)} 상대</div>
          <div class="gl-pk" data-pk ${+g.gf.v === +g.ga.v ? '' : 'hidden'}><label><input type="checkbox" data-pk-on><span>승부차기</span></label><span class="gl-pk-sc" data-pk-sc hidden>우리 ${stepper('pkgf', 0)} : ${stepper('pkga', 0)} 상대</span></div>`}
        <div class="gl-meta">${t ? '' : `<label><span>경기</span><select data-mt>${options(MATCH_TYPES, g.type.v || MATCH_TYPES[0])}</select></label>
          ${groups.length ? `<label><span>학년</span><select data-age>${options([['', '선택'], ...groups], g.age.v)}</select></label>` : ''}`}
          ${(t ? t.matchType : g.type.v || MATCH_TYPES[0]) === '연습경기' && t ? '' : `<label class="gl-comp" data-comp ${(t ? t.matchType : g.type.v || MATCH_TYPES[0]) === '연습경기' ? 'hidden' : ''}><span>대회명</span><input data-comp-in list="gl-comp-names" maxlength="40" autocomplete="off" placeholder="예: 2026 춘계 전국중등대회" value="${esc(t?.compName || '')}"></label>`}
          <div class="gl-venue" role="group" aria-label="홈/원정"><span>홈/원정</span>${[['home', '홈'], ['away', '원정'], ['neutral', '중립']].map(([v, l]) => `<button type="button" data-venue="${v}" class="${(t?.venue || '') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        ${!t && (g.opponent.conflict || g.gf.conflict || g.ga.conflict) ? `<div class="gl-diff"><b>선수마다 다르게 적었어요</b> <small class="muted">누르면 그 값으로 바뀌어요${g.opponent.otherTeam ? ' · <b class="gl-warn">다른 팀 이름이 섞여 있어요 — 맞는지 확인해 주세요</b>' : ''}</small>
          ${g.opponent.conflict ? `<div><span>상대</span>${chips('opp', g.opponent)}</div>` : ''}${g.gf.conflict ? `<div><span>득점</span>${chips('gf', g.gf)}</div>` : ''}${g.ga.conflict ? `<div><span>실점</span>${chips('ga', g.ga)}</div>` : ''}</div>` : ''}
        ${sceneTables(g)}
        <div class="gl-extra" data-extra hidden></div>
        <button type="button" class="link-btn small gl-extra-open" data-extra-open>+ 선수가 안 적은 골 · 실점 넣기</button>
        <input class="gl-memo" data-memo maxlength="300" placeholder="메모 (선택)" value="${esc(t?.memo || '')}" aria-label="메모">
        <p class="gl-note" data-warn hidden></p>
        <div class="row end gl-acts"><button type="button" class="btn ghost sm" data-gl-skip>이 경기 빼기</button><button type="button" class="btn ghost sm" data-gl-detail>자세히 고치기</button></div>
      </article></details>`; }).join('')}
    </section>`; };
  const SHOWN = 3; // 최근 3일만 펼쳐 두고 나머지는 접기 (아래 기록이 가려지지 않게)
  return `<details class="card gl-gather" open><summary><b>선수 일지에서 모은 경기</b><span class="gl-cnt">${show.length}</span><small class="muted">경기마다 한 줄 — 눌러서 확인하고 [올리기]</small></summary>
    <datalist id="gl-comp-names">${compNames.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
    ${days.slice(0, SHOWN).map(dayHtml).join('')}
    ${days.length > SHOWN ? `<details class="gl-more"><summary>지난 날짜 ${days.length - SHOWN}개 더 보기</summary>${days.slice(SHOWN).map(dayHtml).join('')}</details>` : ''}</details>`;
}
// 날짜 카드 조작: 점수 −/+ · 선수마다 다른 값 고르기 · 장면 체크 · 빼기 → read(card) 로 지금 값 읽기
export function readProp(card, g) {
  const on = (sel) => [...card.querySelectorAll(sel)].filter((c) => c.checked).map((c) => +Object.values(c.dataset)[0]);
  const ex = card._extra ? card._extra() : []; // 코치가 직접 넣은 장면
  const goals = [...on('[data-gf-ev]').map((i) => g.goals[i]), ...ex.filter((e) => e.side === 'for')];
  const conceded = [...on('[data-ga-ev]').map((i) => g.conceded[i]), ...ex.filter((e) => e.side === 'against').map((e) => ({ ...e, by: [] }))];
  const num = (k) => +(card.querySelector(`[data-v="${k}"]`)?.textContent ?? 0);
  const cnt = (arr, k, nk) => { const o = {}; arr.forEach((x) => { if (!x[k] || x[k] === 'og') return; (o[x[k]] ||= { uid: x[k], name: x[nk], goals: 0 }).goals += 1; }); return Object.values(o); };
  return {
    opponent: (card.querySelector('[data-opp]')?.value || '').trim(), gf: num('gf'), ga: num('ga'),
    matchType: card.querySelector('[data-mt]')?.value || g.target?.matchType || g.type.v || MATCH_TYPES[0],
    pk: (() => { const box = card.querySelector('[data-pk]'); return box && !box.hidden && box.querySelector('[data-pk-on]').checked ? { gf: num('pkgf'), ga: num('pkga') } : null; })(),
    compName: (() => { const box = card.querySelector('[data-comp]'); return box && !box.hidden ? (box.querySelector('input').value || '').trim().replace(/\s+/g, ' ') : (g.target?.compName || ''); })(),
    ageGroup: card.querySelector('[data-age]') ? card.querySelector('[data-age]').value : (g.target?.ageGroup ?? g.age.v ?? ''),
    venue: card.querySelector('[data-venue].on')?.dataset.venue || '', memo: (card.querySelector('[data-memo]')?.value || '').trim(),
    scorers: cnt(goals, 'uid', 'name'), assists: cnt(goals, 'assistUid', 'assistName'),
    events: [...goals.map((x) => ({ side: 'for', min: x.min ?? null, route: x.route || '', ...(x.x != null ? { x: x.x, y: x.y } : {}), uid: x.uid || '', name: x.name || '', ...(x.assistUid ? { assistUid: x.assistUid, assistName: x.assistName } : {}) })),
      ...conceded.map((x) => ({ side: 'against', min: x.min ?? null, route: x.route || '', ...(x.x != null ? { x: x.x, y: x.y } : {}), by: x.by }))],
    nGoals: goals.length, nConc: conceded.length,
  };
}
export function bindGather(root, list, { skip, detail, upload, players = [], mergeDay = null }) {
  root.querySelectorAll('[data-gl-merge]').forEach((b) => (b.onclick = () => mergeDay?.(b.dataset.glMerge, true)));
  root.querySelectorAll('[data-gl-unmerge]').forEach((b) => (b.onclick = () => mergeDay?.(b.dataset.glUnmerge, false)));
  root.querySelectorAll('.gl-prop').forEach((card) => {
    const g = list[+card.dataset.gi];
    const warn = () => {
      const r = readProp(card, g); const w = [];
      if (!g.target && r.nGoals && r.gf !== r.nGoals) w.push(`체크한 골 ${r.nGoals}개 · 점수는 ${r.gf}골`);
      if (!g.target && r.nConc && r.ga !== r.nConc) w.push(`체크한 실점 ${r.nConc}개 · 점수는 ${r.ga}실점`);
      const pkBox = card.querySelector('[data-pk]');
      if (pkBox) { pkBox.hidden = r.gf !== r.ga; pkBox.querySelector('[data-pk-sc]').hidden = !pkBox.querySelector('[data-pk-on]').checked; }
      if (r.pk && r.pk.gf === r.pk.ga) w.push('승부차기 점수가 같아요');
      const p = card.querySelector('[data-warn]'); p.hidden = !w.length; p.textContent = w.join(' · ');
      const fold = card.closest('.gl-fold');
      if (fold) {
        if (!g.target) fold.querySelector('[data-sum-sc]').textContent = `${r.gf} : ${r.ga}${r.pk ? ` (승부차기 ${r.pk.gf}:${r.pk.ga})` : ''}`;
        fold.querySelectorAll('[data-sumven]').forEach((x) => x.classList.toggle('on', x.dataset.sumven === r.venue));
      }
    };
    card.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => { const v = card.querySelector(`[data-v="${b.dataset.step}"]`); v.textContent = Math.max(0, Math.min(99, +v.textContent + +b.dataset.d)); warn(); }));
    card.querySelectorAll('[data-set-opp]').forEach((b) => (b.onclick = () => { card.querySelector('[data-opp]').value = b.dataset.setOpp; }));
    ['gf', 'ga'].forEach((k) => card.querySelectorAll(`[data-set-${k}]`).forEach((b) => (b.onclick = () => { card.querySelector(`[data-v="${k}"]`).textContent = +b.dataset[`set${k[0].toUpperCase()}${k[1]}`] || 0; warn(); })));
    card.querySelectorAll('input[type=checkbox]:not([data-pk-on])').forEach((c) => (c.onchange = () => { c.closest('tr').classList.toggle('off', !c.checked); card.querySelector(`[data-dot="${c.dataset.gfEv != null ? `f${c.dataset.gfEv}` : `a${c.dataset.gaEv}`}"]`)?.classList.toggle('off', !c.checked); warn(); }));
    card.querySelectorAll('[data-venue]').forEach((b) => (b.onclick = () => { card.querySelectorAll('[data-venue]').forEach((x) => x.classList.toggle('on', x === b)); b.parentElement.classList.remove('err'); warn(); }));
    // 연습경기면 대회명 칸 숨김
    card.querySelector('[data-mt]')?.addEventListener('change', (e) => { const c = card.querySelector('[data-comp]'); if (c) c.hidden = e.target.value === '연습경기'; });
    card.querySelector('[data-opp]')?.addEventListener('input', (e) => e.target.classList.remove('err'));
    card.querySelector('[data-pk-on]')?.addEventListener('change', warn);
    // 선수가 안 적은 장면: 경기 기록 창과 같은 칸(분 · 선수 · 도움 · 상황 · 위치)을 이 자리에서
    card.querySelector('[data-extra-open]').onclick = (e) => {
      const box = card.querySelector('[data-extra]'); box.hidden = false; e.currentTarget.hidden = true;
      const get = mountEditor(box, [], players); card._extra = () => get();
      box.addEventListener('input', warn); box.addEventListener('click', () => setTimeout(warn, 0));
    };
    // 접힌 한 줄에서 홈/원정 바로 고르기 (펼치지 않고)
    card.closest('.gl-fold')?.querySelectorAll('[data-sumven]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); card.querySelector(`[data-venue="${b.dataset.sumven}"]`)?.click(); }));
    card.querySelector('[data-gl-skip]').onclick = () => skip(g);
    const fold = card.closest('.gl-fold');
    fold?.querySelector('[data-gl-del]')?.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (window.confirm('이 경기를 목록에서 지울까요?\n선수들이 쓴 일지는 그대로 남아요.')) skip(g);
    });
    fold?.querySelector('[data-gl-one]')?.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const it = { g, ...readProp(card, g) };
      const reveal = () => { fold.setAttribute('open', ''); fold.closest('.gl-more')?.setAttribute('open', ''); };
      // 꼭 필요한 칸: 상대 · 홈/원정 · (승부차기면 점수가 달라야) — 비었으면 펼쳐서 그 칸으로
      if (!g.target && !it.opponent) { reveal(); const inp = card.querySelector('[data-opp]'); inp.focus(); inp.classList.add('err'); return; }
      if (it.pk && it.pk.gf === it.pk.ga) { reveal(); card.querySelector('[data-pk]').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      if (!it.venue && !g.target?.venue) { reveal(); const v = card.querySelector('.gl-venue'); v.classList.add('err'); fold.querySelector('.gl-sum-ven')?.classList.add('err'); v.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      upload([it], e.currentTarget);
    });
    card.querySelector('[data-gl-detail]').onclick = () => detail(g, readProp(card, g));
    warn();
  });
  root.querySelectorAll('[data-gl-day]').forEach((b) => (b.onclick = () => {
    const cards = [...b.closest('.gl-day').querySelectorAll('.gl-prop')];
    const reveal = (c) => { c.closest('.gl-fold')?.setAttribute('open', ''); c.closest('.gl-more')?.setAttribute('open', ''); }; // 고칠 곳이 접혀 있으면 펼쳐서 보여 줌
    const items = cards.map((c) => { const g = list[+c.dataset.gi]; return { g, ...readProp(c, g) }; });
    // 꼭 필요한 칸: 상대 · 홈/원정 (나중에 다시 고치지 않게)
    const noOpp = items.find((x) => !x.g.target && !x.opponent);
    if (noOpp) { const c = cards[items.indexOf(noOpp)]; reveal(c); const inp = c.querySelector('[data-opp]'); inp.focus(); inp.classList.add('err'); return; }
    const pkSame = items.find((x) => x.pk && x.pk.gf === x.pk.ga);
    if (pkSame) { const c = cards[items.indexOf(pkSame)]; reveal(c); c.querySelector('[data-pk]').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const noVen = items.find((x) => !x.venue && !x.g.target?.venue);
    if (noVen) { const c = cards[items.indexOf(noVen)]; reveal(c); const v = c.querySelector('.gl-venue'); v.classList.add('err'); v.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    upload(items, b);
  }));
}

// ───────── 기록실 입력 창: 득점 · 실점 장면 ─────────
export function mountEditor(box, events = [], players = []) {
  box.innerHTML = `<fieldset class="picks gl-ed"><legend>득점 · 실점 장면 <small class="muted">분 · 위치 · 루트 — 아래 분석에 쓰여요</small></legend>
    <div class="gl-part"><div class="gl-ph"><b>득점</b><button type="button" class="link-btn small" data-add="fgoal">+ 득점 장면</button></div><div data-list="fgoal"></div></div>
    <div class="gl-part"><div class="gl-ph"><b>실점</b><button type="button" class="link-btn small" data-add="fconc">+ 실점 장면</button></div><div data-list="fconc"></div></div></fieldset>`;
  const a = listBlock(box, 'fgoal', events.filter((e) => e.side === 'for'), players);
  const b = listBlock(box, 'fconc', events.filter((e) => e.side === 'against'), players);
  return () => [...a().map((e) => ({ side: 'for', route: '', uid: '', name: '', ...e })), ...b().map((e) => ({ side: 'against', route: '', ...e }))];
}

// ───────── 득점 · 실점 분석 ─────────
export function analysisHtml(rows, scorer = '') {
  const ev = rows.flatMap((m) => (m.events || []).map((e) => ({ ...e, m })));
  if (!ev.length) return `<section class="card gl-ana"><h3>득점 · 실점 분석</h3><p class="muted small">골 · 실점 장면(분 · 위치 · 루트)이 쌓이면 여기에 지역 · 루트 · 시간대가 보여요. 선수들이 경기 일지에 적거나, 경기 기록에서 직접 넣을 수 있어요.</p></section>`;
  const F = ev.filter((e) => e.side === 'for'); const A = ev.filter((e) => e.side === 'against');
  const Fs = scorer ? F.filter((e) => e.uid === scorer || e.name === scorer) : F;
  const who = tally(F.filter((e) => e.name && e.uid !== 'og').map((e) => e.uid || e.name)).map(([k, n]) => [k, F.find((e) => (e.uid || e.name) === k)?.name || k, n]);
  const zoneList = (arr) => { const t = tally(arr.filter((e) => e.x != null).map((e) => zoneOf(e.x, e.y))); const n = arr.filter((e) => e.x != null).length; return t.length ? `<ol class="gl-zl">${t.slice(0, 4).map(([z, c]) => `<li><span>${esc(z)}</span><b>${c}</b><small>${Math.round((c / n) * 100)}%</small></li>`).join('')}</ol>` : '<p class="muted small">위치가 적힌 장면이 없어요</p>'; };
  const routeBars = (arr, cls) => { const t = tally(arr.map((e) => e.route).filter(Boolean)); const n = t.reduce((s, x) => s + x[1], 0); return t.length ? `<ul class="gl-bars ${cls}">${t.map(([r, c]) => `<li><span>${esc(r)}</span><div><i style="width:${(c / t[0][1]) * 100}%"></i></div><b>${c}</b><small>${Math.round((c / n) * 100)}%</small></li>`).join('')}</ul>` : '<p class="muted small">루트가 적힌 장면이 없어요</p>'; };
  const tb = (arr) => TIME_BINS.map((_, i) => arr.filter((e) => e.min != null && binOf(e.min) === i).length);
  const tf = tb(Fs); const ta = tb(A); const tmax = Math.max(1, ...tf, ...ta);
  const top = (arr) => tally(arr).slice(0, 1)[0];
  const lines2 = [];
  const fr = top(Fs.map((e) => e.route).filter(Boolean)); const ar = top(A.map((e) => e.route).filter(Boolean));
  const fz = top(Fs.filter((e) => e.x != null).map((e) => zoneOf(e.x, e.y))); const az = top(A.filter((e) => e.x != null).map((e) => zoneOf(e.x, e.y)));
  const at = ta.indexOf(Math.max(...ta)); const ft = tf.indexOf(Math.max(...tf));
  const ga_ = (w) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '이' : '가'; }; // 이/가
  const tl = (i) => (i === TIME_BINS.length - 1 ? '76분 이후' : `${TIME_BINS[i][2]}분`);
  const say = (label, r, z, tArr, ti, n, verb) => `<b>${label}</b> ${r ? `${esc(r[0])}${ga_(r[0])} 가장 많아요(${Math.round((r[1] / n) * 100)}%)` : ''}${z ? ` · 주로 ${esc(z[0])}` : ''}${Math.max(...tArr) ? ` · ${tl(ti)}에 가장 많이 ${verb}` : ''}`;
  if (Fs.length) lines2.push(say('득점', fr, fz, tf, ft, Fs.filter((e) => e.route).length || 1, '넣어요'));
  if (A.length) lines2.push(say('실점', ar, az, ta, at, A.filter((e) => e.route).length || 1, '먹어요'));
  return `<section class="card gl-ana">
    <div class="card-head"><h3>한눈에 보기 <small class="muted">장면 ${ev.length}개</small></h3></div>
    ${lines2.length ? `<p class="gl-line">${lines2.join('<br>')}</p>` : ''}
    ${who.length ? `<div class="chips gl-who"><span class="chip-label">득점 선수</span><button type="button" class="chip ${scorer ? '' : 'active'}" data-gl-scorer="">전체</button>${who.map(([k, n, c]) => `<button type="button" class="chip ${scorer === k ? 'active' : ''}" data-gl-scorer="${esc(k)}">${esc(n)} ${c}</button>`).join('')}</div>` : ''}
    <div class="grid2 top gl-maps">
      <div><h4>득점 지역 <small class="muted">${Fs.length}골${scorer ? ` · ${esc(who.find((w) => w[0] === scorer)?.[1] || '')}` : ''}</small></h4>${pitchSvg('for', Fs.map((e) => ({ x: e.x, y: e.y, cls: 'f', t: `${e.m.date} vs ${e.m.opponent} ${e.min ?? ''}′ ${e.name || ''} ${e.route || ''}` })))}${zoneList(Fs)}</div>
      <div><h4>실점 지역 <small class="muted">${A.length}실점</small></h4>${pitchSvg('against', A.map((e) => ({ x: e.x, y: e.y, cls: 'a', t: `${e.m.date} vs ${e.m.opponent} ${e.min ?? ''}′ ${e.route || ''}` })))}${zoneList(A)}</div>
    </div>
    <div class="grid2 top"><div><h4>득점 루트</h4>${routeBars(Fs, 'f')}</div><div><h4>실점 루트</h4>${routeBars(A, 'a')}</div></div>
    <h4>시간대 <small class="muted">분 · <i class="gl-k f"></i>득점 <i class="gl-k a"></i>실점</small></h4>
    <div class="gl-time">${TIME_BINS.map(([, , l], i) => `<div class="gl-tc"><div class="gl-tf"><i style="height:${(tf[i] / tmax) * 100}%"></i><b>${tf[i] || ''}</b></div><div class="gl-ta"><i style="height:${(ta[i] / tmax) * 100}%"></i><b>${ta[i] || ''}</b></div><small>${l}</small></div>`).join('')}</div>
  </section>`;
}

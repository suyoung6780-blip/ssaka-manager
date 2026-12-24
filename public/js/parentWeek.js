// 개인 계정 · 보호자 홈: '우리 아이 이번 주' 리포트 + 체험 안내
// 돈 드는 AI 없이 숫자 흐름을 규칙으로 정리 (브라우저 안에서만) · 읽기는 선수 기록 최근 62장 + 목표 1장
import { db, collection, query, where, orderBy, limit, getDocs } from './fb.js';
import { esc } from './ui.js';
import { state, teamPlan, leftDays } from './store.js';
import { sleepOf } from './sleep.js';
import { WONDERKID } from './config.js';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const back = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return ymd(d); };
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const f1 = (v) => (v == null ? '-' : (Math.round(v * 10) / 10).toFixed(1));
const hm = (m) => (m == null ? '-' : `${Math.floor(m / 60)}시간${Math.round(m % 60) ? ` ${Math.round(m % 60)}분` : ''}`);
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } } };

// 기간 하나 정리: from ≤ date ≤ to
function sum(logs, from, to) {
  const L = logs.filter((l) => l.date >= from && l.date <= to);
  const on = (f) => L.map(f).map(num).filter((v) => v != null);
  const played = L.filter((l) => l.match && l.match.played !== false && (l.kind === 'match' || l.match.minutes != null));
  const loadOf = (l) => (num(l.rpe) != null && num(l.trainMin) != null ? l.rpe * l.trainMin : null);
  return {
    days: L.length,
    cond: avg(on((l) => l.condition)),
    sleep: avg(on((l) => sleepOf(l))),
    rpe: avg(on((l) => l.rpe)),
    mins: on((l) => (l.absent ? 0 : l.trainMin)).reduce((a, v) => a + v, 0),
    load: on(loadOf).reduce((a, v) => a + v, 0),
    sore: L.filter((l) => (+l.injury || 0) > 0 || l.hurt),
    games: played.length,
    gmins: played.map((l) => num(l.match.minutes) || 0).reduce((a, v) => a + v, 0),
    goals: played.map((l) => (l.match.goals || []).length).reduce((a, v) => a + v, 0),
    assists: played.map((l) => (l.match.assistsMine || []).length).reduce((a, v) => a + v, 0),
    rating: avg(played.map((l) => num(l.match.rating)).filter((v) => v != null)),
    shared: L.filter((l) => l.shared).length,
  };
}
// 지난 기간과 비교 화살표
const delta = (a, b, { f = f1, good = 1, unit = '' } = {}) => {
  if (a == null || b == null) return '';
  const d = a - b; if (Math.abs(d) < 0.05) return '<em class="pw-d">지난번과 같음</em>';
  const up = d > 0; const cls = (up ? good : -good) > 0 ? 'up' : good === 0 ? '' : 'down';
  return `<em class="pw-d ${cls}">${up ? '▲' : '▼'} ${f(Math.abs(d))}${unit}</em>`;
};

// 규칙으로 쓰는 한 줄 (잘한 점 · 살펴볼 점)
function notes(c, p, len) {
  const good = []; const watch = [];
  const n = len === 7 ? '이번 주' : '이번 달';
  if (c.days >= Math.ceil(len * 0.7)) good.push(`${n} <b>${c.days}일</b>이나 스스로 기록했어요. 꾸준함이 가장 큰 힘이에요.`);
  else if (c.days && c.days < Math.ceil(len * 0.4)) watch.push(`${n} 기록한 날이 <b>${c.days}일</b>이에요. 짧게라도 매일 적으면 흐름이 더 정확해져요.`);
  if (c.sleep != null) {
    if (c.sleep < 480) watch.push(`평균 수면이 <b>${hm(c.sleep)}</b>이에요. 성장기 선수는 하루 <b>8~10시간</b>을 권해요.`);
    else good.push(`평균 <b>${hm(c.sleep)}</b> 잤어요. 회복에 충분한 수면이에요.`);
  }
  if (c.load && p.load && c.load > p.load * 1.3 && len === 7) watch.push(`운동량(자각도×시간)이 지난주보다 <b>${Math.round((c.load / p.load - 1) * 100)}%</b> 늘었어요. 갑자기 많이 늘면 다치기 쉬워요 — 이번 주는 회복도 챙겨 주세요.`);
  if (c.cond != null && p.cond != null && c.cond - p.cond <= -0.5) watch.push(`컨디션이 지난번보다 <b>${f1(p.cond - c.cond)}점</b> 떨어졌어요. 피곤하거나 아픈 곳이 있는지 물어봐 주세요.`);
  if (c.cond != null && p.cond != null && c.cond - p.cond >= 0.5) good.push(`컨디션이 지난번보다 <b>${f1(c.cond - p.cond)}점</b> 좋아졌어요.`);
  if (c.sore.length) {
    const parts = [...new Set(c.sore.map((l) => (l.injuryPart || '').trim()).filter(Boolean))].slice(0, 3);
    const hi = Math.max(...c.sore.map((l) => +l.injury || 0));
    (c.sore.length >= 3 || hi >= 5 ? watch : good).push(c.sore.length >= 3 || hi >= 5
      ? `아프다고 적은 날이 <b>${c.sore.length}일</b>${parts.length ? ` (${esc(parts.join(' · '))})` : ''}이에요${hi >= 5 ? ` · 가장 아플 때 ${hi}/10` : ''}. 계속되면 병원 진료를 권해요.`
      : `가볍게 아픈 날이 ${c.sore.length}일 있었어요${parts.length ? ` (${esc(parts.join(' · '))})` : ''}. 내일도 괜찮은지 봐 주세요.`);
  }
  if (c.games) good.push(`경기 <b>${c.games}번</b> · ${c.gmins}분 뛰었어요${c.goals || c.assists ? ` · 골 ${c.goals} · 도움 ${c.assists}` : ''}${c.rating != null ? ` · 스스로 매긴 평점 ${f1(c.rating)}` : ''}.`);
  return { good: good.slice(0, 3), watch: watch.slice(0, 3) };
}

// 보호자 홈 카드
export async function parentWeekCard(box, { kid, onPdf }) {
  if (!box) return;
  const tid = state.team.id;
  let logs = [];
  try {
    const s = await getDocs(query(collection(db, 'teams', tid, 'logs'), where('uid', '==', kid.id), orderBy('date', 'desc'), limit(62))); // 이번 달 + 지난달 비교까지
    logs = s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => l.date);
  } catch { logs = []; }
  let len = +(LS.get('ssaka-pw-len') || 7) === 30 ? 30 : 7;
  const draw = () => {
    const to = back(0); const from = back(len - 1); const pto = back(len); const pfrom = back(len * 2 - 1);
    const c = sum(logs, from, to); const p = sum(logs, pfrom, pto);
    const nt = notes(c, p, len);
    const tile = (label, val, d = '', cls = '') => `<div class="pw-k ${cls}"><small>${label}</small><b>${val}</b>${d}</div>`;
    box.innerHTML = `<section class="card pw">
      <div class="pw-head"><div><span class="eyebrow">OUR PLAYER · ${len === 7 ? 'THIS WEEK' : 'THIS MONTH'}</span><h3>${esc(kid.name)} ${len === 7 ? '이번 주' : '이번 달'}</h3>
        <p class="muted small">${from.slice(5).replace('-', '.')} ~ ${to.slice(5).replace('-', '.')} · 선수가 적은 기록으로 저절로 정리돼요</p></div>
        <div class="seg pw-seg" role="radiogroup"><button type="button" role="radio" class="${len === 7 ? 'on' : ''}" aria-checked="${len === 7}" data-len="7">이번 주</button><button type="button" role="radio" class="${len === 30 ? 'on' : ''}" aria-checked="${len === 30}" data-len="30">이번 달</button></div></div>
      ${c.days ? `<div class="pw-grid">
        ${tile('기록한 날', `${c.days}<i>/${len}일</i>`, delta(c.days, p.days, { f: (v) => v.toFixed(0), unit: '일' }))}
        ${tile('평균 컨디션', c.cond != null ? `${f1(c.cond)}<i>/5</i>` : '-', delta(c.cond, p.cond))}
        ${tile('평균 수면', hm(c.sleep), delta(c.sleep, p.sleep, { f: (v) => `${Math.round(v)}`, unit: '분' }), c.sleep != null && c.sleep < 480 ? 'warn' : '')}
        ${tile('평균 자각도', c.rpe != null ? `${f1(c.rpe)}<i>/10</i>` : '-', delta(c.rpe, p.rpe, { good: 0 }))}
        ${tile('운동 시간', c.mins ? `${c.mins}<i>분</i>` : '-', delta(c.mins || null, p.mins || null, { f: (v) => `${Math.round(v)}`, unit: '분', good: 0 }))}
        ${tile('아픈 날', `${c.sore.length}<i>일</i>`, '', c.sore.length >= 3 ? 'warn' : '')}
        ${tile('경기', c.games ? `${c.games}<i>경기 · ${c.gmins}분</i>` : '-')}
        ${tile('골 · 도움', c.games ? `${c.goals} · ${c.assists}` : '-')}
      </div>
      <div class="pw-notes">
        ${nt.good.length ? `<div class="pw-n good"><h4>잘한 점</h4><ul>${nt.good.map((x) => `<li>${x}</li>`).join('')}</ul></div>` : ''}
        ${nt.watch.length ? `<div class="pw-n watch"><h4>살펴볼 점</h4><ul>${nt.watch.map((x) => `<li>${x}</li>`).join('')}</ul></div>` : ''}
      </div>` : `<p class="pw-empty">${len === 7 ? '이번 주' : '이번 달'}에 적은 기록이 아직 없어요. 선수가 <b>오늘 기록</b>을 쓰면 컨디션 · 수면 · 운동량 · 경기가 여기에 저절로 정리돼요.</p>`}
      <div class="pw-foot"><a class="btn ghost sm" href="#/data">데이터실에서 자세히</a><button type="button" class="btn sm" data-pwpdf>성장 리포트 PDF 받기</button></div>
    </section>`;
    box.querySelectorAll('[data-len]').forEach((b) => (b.onclick = () => { len = +b.dataset.len; LS.set('ssaka-pw-len', String(len)); draw(); }));
    box.querySelector('[data-pwpdf]').onclick = () => { LS.set(`ssaka-pw-pdf:${tid}`, '1'); onPdf?.(); };
  };
  draw();
  return logs;
}

// 체험 안내: 처음 14일 동안 해 볼 것 (다 하거나 닫으면 숨김)
export async function trialGuide(box, { kid, logs = [] }) {
  if (!box) return;
  const tid = state.team.id;
  if (LS.get(`ssaka-trial-hide:${tid}`) === '1') { box.innerHTML = ''; return; }
  const plan = teamPlan();
  let goal = false;
  try { goal = !(await getDocs(query(collection(db, 'teams', tid, 'goals'), limit(1)))).empty; } catch { /* */ }
  const steps = [
    ['선수와 연결하기', '선수가 보호자 코드로 들어오면 승인', !!kid, '#/locker'],
    ['선수가 오늘 기록 쓰기', '컨디션 · 수면 · 운동 강도 · 일지 (1분)', logs.length > 0, null],
    ['경기 기록 남기기', '선수 경기 일지가 저절로 들어와요 · 직접 넣어도 돼요', logs.some((l) => l.match && (l.kind === 'match' || l.match.minutes != null)), '#/records'],
    ['목표 하나 함께 정하기', '예) 약한 발 패스 매일 50번', goal, '#/goals'],
    ['성장 리포트 PDF 받아 보기', '기간을 골라 한 장으로', LS.get(`ssaka-pw-pdf:${tid}`) === '1', null],
  ];
  const done = steps.filter((s) => s[2]).length;
  if (done === steps.length && plan.kind !== 'trial') { box.innerHTML = ''; return; }
  const left = plan.kind === 'trial' && Number.isFinite(plan.until) ? Math.max(0, leftDays(plan.until)) : null;
  const price = WONDERKID.month;
  box.innerHTML = `<section class="card tg">
    <div class="tg-head"><div><span class="eyebrow">${left != null ? `FREE TRIAL · ${left}일 남음` : 'GETTING STARTED'}</span><h3>${left != null ? `무료 체험 ${left}일 남았어요` : '처음 시작하기'}</h3>
      <p class="muted small">아래 다섯 가지를 해 보면 싸카매니저가 우리 아이에게 무엇을 해 주는지 바로 보여요</p></div>
      <div class="tg-pct"><b>${done}</b><i>/${steps.length}</i></div></div>
    <div class="tg-bar"><i style="width:${Math.round((done / steps.length) * 100)}%"></i></div>
    <ol class="tg-list">${steps.map(([t, s, ok, href], i) => `<li class="${ok ? 'ok' : ''}"><span class="tg-n">${ok ? '✓' : i + 1}</span><div><b>${t}</b><small>${s}</small></div>${!ok && href ? `<a class="link-btn small" href="${href}">하러 가기 ›</a>` : ''}</li>`).join('')}</ol>
    <div class="tg-foot">${left != null ? `<p class="small">체험이 끝나면 <b>원더키드 월 ${price.toLocaleString()}원</b> (출시 기념가 · 정식 ${WONDERKID.list.toLocaleString()}원). 체험 중 쌓은 기록은 그대로 남아요.</p><a class="btn sm" href="#/pay">요금 보기</a>` : '<span></span>'}<button type="button" class="link-btn small" data-tghide>이 안내 닫기</button></div>
  </section>`;
  box.querySelector('[data-tghide]').onclick = () => { LS.set(`ssaka-trial-hide:${tid}`, '1'); box.innerHTML = ''; };
}

import { homeIdpCard, teamStatus, playerIdpCta } from '../proto/idpStatus.js';
import { seasonDue, seasonPopup } from '../proto/season.js';
import * as GL from '../proto/goalLog.js'; // 시제품 3.0: 홈에 성장 평가 현황 (팀 기능 proto3일 때만)
import { homePlayerHero } from '../proto/homeHero.js'; // 시제품 3.0: 선수 홈 맨 위 내 선수 카드
import { FREE_MODE, ALL_PLANS } from '../config.js';
import { viewScene, viewSess } from '../gk3d.js';
import {
  db, collection, query, where, orderBy, limit, getDocs, doc, getDoc, addDoc, updateDoc, deleteDoc, serverTimestamp,
} from '../fb.js';
import { esc, fmtDate, todayStr, fail, toast, modal } from '../ui.js';
import { createPad } from '../tactic.js';
import { state, inTeam, isSquad, isCoach, isOwner, teamActive, teamPlan, leftDays, leftText, role, freeMode, hasFeature, isPersonal, spaceKind, seasonOf, curSeason } from '../store.js';
import { feed, onFeed, markAllSeen } from '../news.js';

// 듀얼: 클럽 팀 선수 홈 맨 위 — 개인 계정 연결 상태 (연결됐으면 늘 보이게)
function parentBand() {
  if (role() !== 'player' || isPersonal()) return '';
  const L = state.parentLink;
  if (L?.approved) return `<a class="pl-band on" href="#/me"><b>개인 계정 연결됨 · ${esc(L.owner)}</b><span>컨디션 · 수면 · 자각도 · 경기 기록(숫자)이 개인 계정에도 올라가요. 일지에 쓴 글은 올라가지 않아요</span></a>`;
  if (L) return `<a class="pl-band wait" href="#/me"><b>개인 계정 연결 대기 · ${esc(L.owner)}</b><span>보호자님이 승인하면 연결돼요</span></a>`;
  return '';
}
import { calcStats } from './team.js';
import { coachDesk, answersCard, recentLogs, teamMembers, deskSkeleton, nowCard } from './homeCoach.js';
import { sleepOf } from '../sleep.js';

const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];

// 인사말: 날마다 한 줄씩 바뀜 (같은 날엔 같은 문장) — 코치 · 선수 각 60개, 두 달마다 한 바퀴
const HELLO_COACH = [
  '코치님, 오늘 훈련장에서 나올 좋은 장면을 기대합니다.',
  '코치님, 오늘의 한마디가 선수의 내일을 바꿉니다.',
  '코치님, 좋은 팀은 매일의 작은 약속에서 만들어집니다.',
  '코치님, 오늘도 휘슬 하나에 팀이 하나로 움직이길.',
  '코치님, 준비한 만큼 경기장에서 보입니다. 오늘도 좋은 준비를.',
  '코치님, 선수들은 코치님의 열정을 보고 자랍니다.',
  '코치님, 오늘도 한 경기 한 훈련, 차근차근 쌓아가요.',
  '코치님, 오늘 훈련의 목표 하나만 분명하면 충분합니다.',
  '코치님, 선수의 눈빛이 달라지는 순간을 놓치지 마세요.',
  '코치님, 오늘도 운동장에서 가장 먼저 웃는 사람이 되어 주세요.',
  '코치님, 작은 칭찬 하나가 선수의 하루를 바꿉니다.',
  '코치님, 좋은 질문이 좋은 선수를 만듭니다.',
  '코치님, 오늘 훈련이 경기와 닮을수록 경기가 쉬워집니다.',
  '코치님, 선수들은 코치님의 말보다 행동을 기억합니다.',
  '코치님, 실수를 허락하는 팀이 결국 도전하는 팀이 됩니다.',
  '코치님, 오늘도 공 하나로 선수들의 꿈을 키워 주세요.',
  '코치님, 완벽한 훈련보다 꾸준한 훈련이 강합니다.',
  '코치님, 이기는 법과 함께 성장하는 법도 가르치고 계십니다.',
  '코치님, 오늘 한 명의 선수에게 특별한 한마디를 건네 보세요.',
  '코치님, 좋은 팀 분위기는 코치님의 첫인사에서 시작됩니다.',
  '코치님, 휴식도 계획입니다. 선수들의 몸 상태를 살펴 주세요.',
  '코치님, 오늘 그린 작전 하나가 주말 경기의 골이 됩니다.',
  '코치님, 선수가 스스로 답을 찾게 기다려 주는 것도 코칭입니다.',
  '코치님, 어제의 경기는 오늘 훈련의 가장 좋은 교과서입니다.',
  '코치님, 오늘도 선수들의 이름을 한 번씩 불러 주세요.',
  '코치님, 강한 팀은 힘든 순간에 서로를 봅니다.',
  '코치님, 훈련장의 공기는 코치님이 만듭니다.',
  '코치님, 오늘의 기록이 내일의 계획이 됩니다.',
  '코치님, 공 없는 움직임까지 보는 하루 되세요.',
  '코치님, 결과보다 과정을 칭찬하면 과정이 좋아집니다.',
  '코치님, 오늘 훈련 끝에 선수들이 웃으며 돌아가길.',
  '코치님, 하나를 가르쳐도 끝까지 가르치는 하루 되세요.',
  '코치님, 선수의 성장은 매일 보이지 않아도 매일 일어납니다.',
  '코치님, 좋은 수비는 좋은 습관에서 나옵니다.',
  '코치님, 빠른 판단은 많은 경험에서 나옵니다. 오늘도 경험을 선물해 주세요.',
  '코치님, 선수들에게 오늘의 한 문장을 남겨 주세요.',
  '코치님, 지는 날에도 배우는 팀이 결국 이깁니다.',
  '코치님, 오늘도 축구를 사랑하게 만드는 하루 되세요.',
  '코치님, 기본기는 화려하지 않지만 배신하지 않습니다.',
  '코치님, 선수들의 컨디션 기록에 오늘의 답이 있습니다.',
  '코치님, 오늘 경기장에서 가장 많이 뛰는 건 코치님의 마음입니다.',
  '코치님, 팀의 약속을 지키는 선수를 꼭 알아봐 주세요.',
  '코치님, 오늘 훈련은 짧고 강하게, 그리고 즐겁게.',
  '코치님, 좋은 패스처럼 좋은 피드백도 타이밍이 중요합니다.',
  '코치님, 한 걸음 물러서서 보면 경기가 더 잘 보입니다.',
  '코치님, 선수들은 믿어 주는 만큼 자랍니다.',
  '코치님, 오늘의 땀이 시즌 끝의 웃음이 됩니다.',
  '코치님, 전술은 선수가 이해할 때 비로소 완성됩니다.',
  '코치님, 오늘도 휘슬을 불 수 있음에 감사하는 하루 되세요.',
  '코치님, 작은 공간에서의 자신감이 큰 경기의 침착함이 됩니다.',
  '코치님, 선수 한 명 한 명의 이야기에 귀 기울여 주세요.',
  '코치님, 반복은 지루하지 않게, 변화는 어렵지 않게.',
  '코치님, 팀은 경기장 밖에서도 만들어집니다.',
  '코치님, 오늘 훈련이 끝나면 코치님도 꼭 쉬어 가세요.',
  '코치님, 준비된 코치 뒤에 준비된 팀이 있습니다.',
  '코치님, 오늘의 작은 변화가 한 달 뒤 큰 차이가 됩니다.',
  '코치님, 공을 뺏긴 뒤의 5초, 오늘 한 번 더 강조해 볼까요?',
  '코치님, 경기의 흐름을 읽는 눈을 선수들에게 나눠 주세요.',
  '코치님, 오늘도 우리 팀만의 축구를 한 장면 더 만들어 가요.',
  '코치님, 좋은 지도자는 매일 배우는 사람입니다.',
];
const HELLO_PLAYER = [
  '{n} 선수, 오늘 터치 하나가 내일의 무기가 됩니다.',
  '{n} 선수, 어제보다 한 발 더 뛰는 하루로 만들어 봐요.',
  '{n} 선수, 좋은 선수는 공이 없을 때도 생각합니다.',
  '{n} 선수, 오늘 기록 한 줄이 성장의 증거예요.',
  '{n} 선수, 실수는 괜찮아요. 다시 시도하는 게 실력입니다.',
  '{n} 선수, 오늘도 즐겁게, 그리고 끝까지.',
  '{n} 선수, 몸 관리도 훈련이에요. 오늘 컨디션 기록 잊지 마세요.',
  '{n} 선수, 오늘 첫 터치는 다음 패스 방향으로!',
  '{n} 선수, 공 받기 전에 어깨 너머 한 번 더 보기.',
  '{n} 선수, 잘하는 것은 더 잘하게, 못하는 것은 조금씩.',
  '{n} 선수, 오늘 훈련에서 하나만 배워 와도 성공이에요.',
  '{n} 선수, 동료를 부르는 목소리도 실력이에요.',
  '{n} 선수, 힘들 때 한 번 더 뛰는 사람이 경기를 바꿉니다.',
  '{n} 선수, 오늘은 약한 발로 한 번 더 차 봐요.',
  '{n} 선수, 잘 먹고 잘 자는 것도 훈련이에요.',
  '{n} 선수, 공을 뺏기면 바로 다시 뺏으러 가기!',
  '{n} 선수, 코치님 말씀 중 오늘 기억할 한 문장을 적어 봐요.',
  '{n} 선수, 패스 하나에도 마음을 담아 보세요.',
  '{n} 선수, 오늘의 땀은 거짓말하지 않아요.',
  '{n} 선수, 자신 있게 시도하는 모습이 가장 멋져요.',
  '{n} 선수, 경기는 90분, 집중은 끝까지!',
  '{n} 선수, 동료가 실수하면 먼저 괜찮다고 말해 주세요.',
  '{n} 선수, 좋은 선수는 쉬운 것을 정확하게 합니다.',
  '{n} 선수, 오늘도 축구를 즐기는 하루 되세요.',
  '{n} 선수, 몸이 아프면 숨기지 말고 코치님께 꼭 말해요.',
  '{n} 선수, 스트레칭 5분이 부상을 막아 줘요.',
  '{n} 선수, 오늘 목표 하나를 정하고 운동장에 들어가요.',
  '{n} 선수, 상대보다 한 발 먼저 생각하기!',
  '{n} 선수, 넘어져도 바로 일어나는 게 진짜 실력이에요.',
  '{n} 선수, 물 자주 마시는 것 잊지 마세요.',
  '{n} 선수, 오늘 배운 것을 일지에 꼭 남겨 봐요.',
  '{n} 선수, 꿈은 크게, 오늘 할 일은 작게 하나씩.',
  '{n} 선수, 공이 없을 때 어디에 서 있는지가 중요해요.',
  '{n} 선수, 오늘은 어제의 나와 경쟁해 봐요.',
  '{n} 선수, 패스를 받으면 고맙다고, 주면 잘 받으라고!',
  '{n} 선수, 좋은 습관이 좋은 선수를 만들어요.',
  '{n} 선수, 오늘 컨디션은 몇 점인가요? 기록해 두면 도움이 돼요.',
  '{n} 선수, 슈팅은 자신 있게, 패스는 정확하게.',
  '{n} 선수, 훈련 끝나고 공 정리도 팀워크예요.',
  '{n} 선수, 오늘 하루도 최선을 다한 나를 칭찬해 주세요.',
  '{n} 선수, 수비는 발보다 눈이 먼저예요.',
  '{n} 선수, 질문하는 선수가 빨리 성장해요.',
  '{n} 선수, 오늘도 한 번 더 웃으며 뛰어요.',
  '{n} 선수, 작은 성공을 쌓으면 큰 자신감이 돼요.',
  '{n} 선수, 동료의 좋은 플레이에 박수를 보내 주세요.',
  '{n} 선수, 오늘 연습한 것이 경기에서 나와요.',
  '{n} 선수, 일찍 자면 내일 더 빨라져요.',
  '{n} 선수, 포기하지 않는 마음이 가장 강한 무기예요.',
  '{n} 선수, 경기 전에는 긴장해도 괜찮아요. 준비한 대로만!',
  '{n} 선수, 오늘 가장 많이 한 터치는 몇 번일까요?',
  '{n} 선수, 팀을 위해 뛰는 선수가 결국 빛나요.',
  '{n} 선수, 오늘의 실수는 내일의 연습 과제예요.',
  '{n} 선수, 고개를 들고 플레이하는 하루!',
  '{n} 선수, 좋아하는 선수의 장면을 따라 해 봐요.',
  '{n} 선수, 오늘도 끝까지 해낸 나에게 박수!',
  '{n} 선수, 훈련은 진지하게, 축구는 즐겁게.',
  '{n} 선수, 오늘 기록이 쌓이면 내 성장이 보여요.',
  '{n} 선수, 한 번 더 시도한 사람이 결국 성공해요.',
  '{n} 선수, 공을 사랑하는 만큼 실력이 늘어요.',
  '{n} 선수, 오늘도 멋진 하루 만들어 봐요.',
];
function greeting() {
  const d = new Date();
  const day = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000);
  if (role() === 'player') return HELLO_PLAYER[day % HELLO_PLAYER.length].replace('{n}', esc(state.profile.name));
  if (state.profile?.parent) return `${esc(state.profile.name)}님, 오늘 경기 · 훈련 영상이 있으면 영상룸에서 정리해 보세요.`;
  return HELLO_COACH[day % HELLO_COACH.length];
}

// 맨 위 요약 칸 아이콘 (선 그림)
const SI = {
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M12 14h2M16 14h0"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  chart: '<path d="M4 20h16M7 17v-5M12 17V7M17 17v-8"/>',
};
const statIcon = (label) => `<svg class="m-ic" viewBox="0 0 24 24" aria-hidden="true">${SI[label.includes('일정') ? 'cal' : label.includes('일지') ? 'doc' : 'chart']}</svg>`;

// '코치님,' · '박선수 선수,' 는 윗줄, 나머지는 아랫줄
const helloLines = (t) => { const i = t.indexOf(', '); return i > 0 && i < 16 ? `<span class="m-who">${t.slice(0, i + 1)}</span><span class="m-msg">${t.slice(i + 2)}</span>` : t; };

// 맨 위 사진: 시간대별 (아침 5~10시 · 낮 10~16시 · 노을 16~19시 · 밤)
const timeOfDay = (d) => { const h = d.getHours(); return h >= 5 && h < 10 ? 'morning' : h < 16 && h >= 10 ? 'day' : h >= 16 && h < 19 ? 'dusk' : 'night'; };

// 팀 대표에게: 체험 · 무료 기간 · 결제 기간이 곧 끝나면 알림 (7일 전부터)
// 남은 날 안내 띠 — 얇게 · [✕] 누르면 오늘은 그만 (내일 다시) · 끝나기 2일 안이면 진하게
const BN_K = (k) => `ssaka-bn:${state.team?.id}:${k}`;
function slimBanner(k, html, href, strong = false) {
  try { if (localStorage.getItem(BN_K(k)) === todayStr()) return ''; } catch { /* */ }
  return `<div class="bn ${strong ? 'strong' : ''}" data-bn="${k}"><a class="bn-a" href="${href}">${html}</a><button type="button" class="bn-x" aria-label="오늘은 그만 보기" title="오늘은 그만 보기">✕</button></div>`;
}
document.addEventListener('click', (e) => {
  const x = e.target.closest?.('.bn-x'); if (!x) return;
  const b = x.closest('[data-bn]'); try { localStorage.setItem(BN_K(b.dataset.bn), todayStr()); } catch { /* */ }
  b.remove();
});
const daysLeft = (until) => leftDays(until);
// 체험 · 무료 제공 · 12개월 결제가 7일 안에 끝날 때 (무료 기간 1/7 · 1개월 정기결제는 subNotice 가 따로)
function planBanner() {
  if (freeMode() || !isOwner()) return '';
  const pl = teamPlan(); const t = state.team;
  if (!['trial', 'paid', 'comp'].includes(pl.kind) || pl.until === Infinity) return '';
  if (pl.kind === 'paid' && pl.cycle === 'month') return '';
  // 체험: 처음 시작하기 카드가 보이면 거기에 남은 날이 있으니 띠는 안 띄움
  if (pl.kind === 'trial') {
    let guide = false;
    try { guide = isPersonal() ? localStorage.getItem(`ssaka-trial-hide:${t.id}`) !== '1' : !JSON.parse(localStorage.getItem(`ssaka.start.${t.id}`) || '{}').off; } catch { /* */ }
    if (guide) return '';
  }
  const d = daysLeft(pl.until);
  if (d > 7) return '';
  const what = pl.kind === 'trial' ? '무료 체험' : pl.kind === 'comp' ? '무료 제공 기간' : '이용기간';
  return slimBanner(`plan-${pl.kind}`, `${what}이 <b>${d <= 0 ? '오늘' : d === 1 ? '내일' : `${d}일 뒤`}</b> 끝나요 (${fmtDate(new Date(pl.until - 1))}까지) · ${pl.kind === 'paid' ? '연장' : '결제'}하면 기록이 끊김 없이 이어져요 →`, '#/pay', d <= 2);
}

function morningHead(stats = []) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `
  <header class="morning m-hero t-${timeOfDay(d)}${role() === 'player' ? ' pl' : ''}">
    <div class="m-date">
      <span class="eyebrow">${d.getFullYear()} · ${DOW[d.getDay()]}</span>
      <strong>${p(d.getMonth() + 1)}.${p(d.getDate())} <small>${DOW_KO[d.getDay()]}요일</small></strong>
    </div>
    <div class="m-hello">
      <span class="m-clock" data-clock>${p(d.getHours())}:${p(d.getMinutes())}</span>
      <h1>${helloLines(greeting())}</h1>
      ${state.team ? `<p>${esc(state.team.category)} · ${esc(state.team.name)}</p>` : ''}
    </div>
    ${stats.length ? `<div class="m-stats">${stats.map(([label, value, href]) => `
      <a href="#${href}">${statIcon(label)}<span><small>${label}</small><strong>${value}</strong></span></a>`).join('')}</div>` : ''}
  </header>`;
}

// 첫 화면 A안: 큰 사진 대신 한 줄 머리 (날짜 · 팀 · 숫자 칸) — 선수는 인사 한 줄
function compactHead(stats = []) {
  const d = new Date();
  return `<header class="hm-head"><div class="hm-title"><span class="eyebrow">HOME</span>
      <h1>${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW_KO[d.getDay()]})${state.team ? ` · ${esc(state.team.name)}` : ''}</h1>
      ${role() === 'player' ? `<p class="hm-hello">${greeting()}</p>` : ''}</div>
    ${stats.length ? `<div class="hm-stats">${stats.map(([label, value, href]) => `<a href="#${href}"><small>${label}</small><b>${value}</b></a>`).join('')}</div>` : ''}</header>`;
}

function startClock(el) {
  const t = setInterval(() => {
    const c = el.querySelector('[data-clock]');
    if (!c) return clearInterval(t);
    const d = new Date();
    c.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }, 15000);
  state.cleanup.push(() => clearInterval(t));
}

// 할 일 메모장 — users/{uid}/todos (나만 보임)
async function todoPad(box) {
  const col = collection(db, 'users', state.user.uid, 'todos');
  let items = [];
  const draw = () => {
    const left = items.filter((t) => !t.done).length;
    box.innerHTML = `
      <section class="todo">
        <header class="todo-head">
          <div><span class="eyebrow">TO DO</span><h3>오늘 할 일</h3></div>
          <span class="count">${items.length ? `${left}개 남음` : ''}</span>
        </header>
        <form class="todo-add"><input name="text" maxlength="120" autocomplete="off" placeholder="할 일을 적고 Enter — 예) 오후 훈련 콘 세팅, 원정 버스 예약"><button class="btn sm">추가</button></form>
        <ul class="todo-list">${items.map((t) => `
          <li class="${t.done ? 'done' : ''}" data-id="${t.id}">
            <button class="check" data-toggle aria-label="완료">${t.done ? '✓' : ''}</button>
            <span>${esc(t.text)}</span>
            <button class="todo-x" data-del aria-label="삭제">✕</button>
          </li>`).join('')}</ul>
        ${items.some((t) => t.done) ? '<button class="link-btn small" data-clear>완료한 일 지우기</button>' : ''}
      </section>`;
    const form = box.querySelector('form');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const text = form.text.value.trim();
      if (!text) return;
      form.text.value = '';
      try {
        const ref = await addDoc(col, { text, done: false, createdAt: serverTimestamp() });
        items.push({ id: ref.id, text, done: false });
        draw();
        box.querySelector('.todo-add input').focus();
      } catch (err) { fail(err); }
    };
    box.querySelectorAll('[data-id]').forEach((li) => {
      const t = items.find((x) => x.id === li.dataset.id);
      li.querySelector('[data-toggle]').onclick = async () => {
        try { await updateDoc(doc(col, t.id), { done: !t.done }); t.done = !t.done; draw(); } catch (err) { fail(err); }
      };
      li.querySelector('[data-del]').onclick = async () => {
        try { await deleteDoc(doc(col, t.id)); items = items.filter((x) => x !== t); draw(); } catch (err) { fail(err); }
      };
    });
    box.querySelector('[data-clear]')?.addEventListener('click', async () => {
      try {
        await Promise.all(items.filter((t) => t.done).map((t) => deleteDoc(doc(col, t.id))));
        items = items.filter((t) => !t.done);
        draw();
      } catch (err) { fail(err); }
    });
  };
  try {
    const snap = await getDocs(query(col, orderBy('createdAt')));
    items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) { fail(err); }
  draw();
}

// 처음 시작하기 3단계 (팀 계정 대표만): 선수 초대 → 일정 · 훈련 → 첫 일지. 한 번 된 단계는 기억 · 다 되거나 닫으면 다시 안 나옴
// 처음 시작하기 · 체험 안내 (대표만) — 팀 계정 · 지도자 계정. 보호자(개인 계정)는 parentWeek.js trialGuide
// 한 번 한 단계는 이 기기에 기억 (ssaka.start.{tid}) · 다 하고 체험도 아니면 사라짐 · [이 안내 닫기]
const START_K = (t) => `ssaka.start.${t.id}`;
function startMem(t) { try { return JSON.parse(localStorage.getItem(START_K(t)) || '{}'); } catch { return {}; } }
function startCard(t) {
  if (!t || !isOwner() || !['team', 'gaffer'].includes(spaceKind(t)) || startMem(t).off) return '';
  return '<div data-start></div>';
}
async function fillStart(el, { players = 0, sched = 0, plans = 0, logs = [] } = {}) {
  const box = el.querySelector('[data-start]'); const t = state.team;
  if (!box || !t) return;
  const gaffer = spaceKind(t) === 'gaffer';
  const one = (c, ...w) => getDocs(query(collection(db, 'teams', t.id, c), ...w, limit(1))).then((s) => !s.empty).catch(() => false);
  const mem = startMem(t);
  let steps;
  if (gaffer) {
    const [roster, notes, prog] = await Promise.all([
      mem[1] ? true : one('roster'), mem[2] ? true : one('rnotes'), mem[3] ? true : one('posts', where('type', '==', 'training')),
    ]);
    steps = [
      [1, '내 선수 넣기', '계정 없는 선수도 이름만 넣으면 돼요', roster, '<a class="link-btn small" href="#/players">하러 가기 ›</a>'],
      [2, '선수 노트 하나 쓰기', '오늘 한 훈련 · 잘한 점 · 고칠 점 · 다음 과제', notes, '<a class="link-btn small" href="#/players">하러 가기 ›</a>'],
      [3, '전술보드 그림 · 훈련 프로그램 저장', '그린 훈련은 훈련 프로그램에 모여요', prog, '<a class="link-btn small" href="#/tactics">하러 가기 ›</a>'],
      [4, '스케줄에 일정 올리기', '훈련 · 경기 날짜를 달력에', sched + plans > 0, '<a class="link-btn small" href="#/schedule">하러 가기 ›</a>'],
      [5, '선수 리포트 받아 보기', '선수 화면 → [선수 리포트] · 보호자에게 PDF로', !!mem.rep, '<a class="link-btn small" href="#/players">하러 가기 ›</a>'],
    ];
  } else {
    const [prog, checked] = await Promise.all([
      mem[4] ? true : one('posts', where('type', '==', 'training')),
      Promise.resolve(mem[5] || logs.some((l) => l.checked || l.coachComment)),
    ]);
    steps = [
      [1, '선수 · 코치 초대하기', '초대 메시지를 카톡방에 보내면 코드로 들어와요 → 락커룸에서 승인', players > 0, '<button type="button" class="link-btn small" data-startinv>초대 메시지 ›</button>'],
      [2, '이번 주 일정 · 훈련 올리기', '스케줄에 날짜를, 훈련장에 그날 훈련을', sched + plans > 0, '<a class="link-btn small" href="#/schedule">하러 가기 ›</a>'],
      [3, '선수 일지 받아 보기', '선수가 휴대폰으로 오늘 기록을 쓰면 일지검사에 모여요', logs.length > 0, '<a class="link-btn small" href="#/journal-check">하러 가기 ›</a>'],
      [4, '전술보드 그림 · 훈련 프로그램 저장', '그린 훈련은 훈련 프로그램에 모여요', prog, '<a class="link-btn small" href="#/tactics">하러 가기 ›</a>'],
      [5, '일지 검사하고 한마디 남기기', '선수에게 바로 알림이 가요', checked, '<a class="link-btn small" href="#/journal-check">하러 가기 ›</a>'],
    ];
  }
  steps.forEach((x) => { if (x[3]) mem[x[0]] = 1; else if (mem[x[0]]) x[3] = true; });
  const pl = teamPlan();
  const trial = pl.kind === 'trial' && Number.isFinite(pl.until);
  const done = steps.filter((x) => x[3]).length;
  if (done === steps.length && !trial) mem.off = 1;
  try { localStorage.setItem(START_K(t), JSON.stringify(mem)); } catch { /* */ }
  if (mem.off || !box.isConnected) { box.innerHTML = ''; return; }
  const left = trial ? Math.max(0, leftDays(pl.until)) : null;
  const price = gaffer ? `<b>가퍼 월 ${ALL_PLANS.find((x) => x.id === 'gaffer').month.toLocaleString()}원</b>` : `선수 수에 맞는 요금제 <b>월 ${ALL_PLANS.find((x) => x.id === 'grassroots').month.toLocaleString()}원부터</b>`;
  box.innerHTML = `<section class="card tg">
    <div class="tg-head"><div><span class="eyebrow">${left != null ? `FREE TRIAL · ${left}일 남음` : 'GETTING STARTED'}</span><h3>${left != null ? `무료 체험 ${left}일 남았어요` : '처음 시작하기'}</h3>
      <p class="muted small">${gaffer ? '아래 다섯 가지를 해 보면 지도자 계정을 어떻게 쓰는지 바로 보여요' : '아래 다섯 가지를 해 보면 팀이 싸카매니저로 어떻게 돌아가는지 바로 보여요'}</p></div>
      <div class="tg-pct"><b>${done}</b><i>/${steps.length}</i></div></div>
    <div class="tg-bar"><i style="width:${Math.round((done / steps.length) * 100)}%"></i></div>
    <ol class="tg-list">${steps.map(([, a, b, ok, act], i) => `<li class="${ok ? 'ok' : ''}"><span class="tg-n">${ok ? '✓' : i + 1}</span><div><b>${a}</b><small>${b}</small></div>${ok ? '' : act || ''}</li>`).join('')}</ol>
    <div class="tg-foot">${left != null ? `<p class="small">체험이 끝나면 ${price} (출시 기념가). 체험 중 쌓은 기록은 그대로 남아요.</p><a class="btn sm" href="#/pricing">요금 보기</a>` : '<span></span>'}<button type="button" class="link-btn small" data-startx>이 안내 닫기</button></div>
  </section>`;
  bindStart(el);
}
function bindStart(el) {
  el.querySelector('[data-startinv]')?.addEventListener('click', async () => (await import('./onboard.js')).sendInvite());
  el.querySelector('[data-startx]')?.addEventListener('click', () => {
    try { const m = startMem(state.team); m.off = 1; localStorage.setItem(START_K(state.team), JSON.stringify(m)); } catch { /* */ }
    el.querySelector('[data-start]')?.replaceChildren();
  });
}

// 이번 주 한 줄(휴대폰): 오늘이 맨 앞에 보이게
function scrollWeek(el) { const w = el.querySelector('.week-card .wk'); const d = w?.querySelector('.wk-day.today'); if (w && d && w.scrollWidth > w.clientWidth) w.scrollLeft = d.offsetLeft - w.offsetLeft - 4; }
// 새 소식 (선수: 나에 대한 것 · 공지 · 일정 … / 지도자: 선수들이 올린 것 · 다른 지도자 글 …) — 안 본 것만, 보면 사라짐
function mountFeed(el) {
  const box = el.querySelector('[data-feed]');
  if (!box) return;
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`; };
  let open = false;
  const draw = () => {
    if (!box.isConnected) { off(); return; }
    const f = feed();
    if (!f.length) { box.innerHTML = ''; return; }
    const show = open ? f.slice(0, 30) : f.slice(0, 5);
    box.innerHTML = `<section class="card hf"><div class="hf-head"><h3>새 소식 <b class="cd-badge">${f.length}</b></h3><button type="button" class="link-btn small" data-hfall>모두 읽음</button></div>
      <ul class="hf-list">${show.map((x) => `<li class="${x.me ? 'me' : ''}"><a href="${esc(x.href)}"><span class="hf-k">${esc(KIND[x.sec] || '')}</span><span class="hf-t">${esc(x.text)}</span><small>${ago(x.t)}</small></a></li>`).join('')}</ul>
      ${f.length > 5 ? `<button type="button" class="link-btn small hf-more" data-hfmore>${open ? '접기' : `${f.length - 5}개 더 보기`}</button>` : ''}</section>`;
    box.querySelector('[data-hfall]').onclick = () => markAllSeen();
    box.querySelector('[data-hfmore]')?.addEventListener('click', () => { open = !open; draw(); });
  };
  const off = onFeed(draw);
  state.cleanup.push(off);
  draw();
}
const KIND = { '/idp': '성장 평가', '/me': '새 시즌', '/notice': '공지', '/schedule': '일정', '/meeting': '미팅', '/training': '훈련', '/analysis': '영상', '/goals': '목표', '/journal-check': '일지', '/daily': '일지', '/gamemodel': '게임모델', '/chat': '대화', '/match-notes': '경기' };

// 정기결제 알림 (팀 대표만): 자동 결제 3일 전 · 결제 실패 · 예약 확인 필요
async function subNotice(el) {
  const box = el.querySelector('[data-subnote]');
  if (!box || !state.team) return;
  // 베타 때 만든 무료 팀: 1월 7일까지 무료 · 그 안에 결제하면 끊김 없이
  const pl = teamPlan();
  if (pl.kind === 'free' && Number.isFinite(pl.until)) {
    const last = new Date(pl.until - 1); const left = Math.max(0, leftDays(pl.until));
    box.outerHTML = slimBanner('free', `<b>${last.getMonth() + 1}월 ${last.getDate()}일까지 무료</b>예요 (${leftText(pl.until)}) · 미리 결제해도 남은 무료 날은 그대로 · 출시 기념가 30% →`, '#/pay', left <= 2) || '';
    return;
  }
  try {
    const d = await getDoc(doc(db, 'subs', state.team.id)); const s = d.exists() ? d.data() : null;
    if (!box.isConnected) return;
    // 1개월 결제인데 정기결제를 해지했으면 (또는 없으면) 끝나기 7일 전부터 알림
    if (pl.kind === 'paid' && pl.cycle === 'month' && (!s || s.status === 'off') && daysLeft(pl.until) <= 7) {
      const d = daysLeft(pl.until);
      box.outerHTML = slimBanner('plan-end', `이용기간이 <b>${d <= 0 ? '오늘' : d === 1 ? '내일' : `${d}일 뒤`}</b> 끝나요 (${fmtDate(new Date(pl.until - 1))}까지 · 정기결제 해지됨) · 다시 결제하면 이어서 써요 →`, '#/pay', d <= 2) || '';
      return;
    }
    if (!s) return;
    const at = s.nextAt?.toMillis ? s.nextAt.toMillis() : 0;
    const won = (n) => `${(+n || 0).toLocaleString('ko-KR')}원`;
    if (s.status === 'failed') box.outerHTML = `<a class="banner" href="#/pay">정기결제 카드 결제가 안 됐어요 — 카드를 바꾸거나 다시 결제해 주세요 →</a>`;
    else if (s.over && s.status === 'on') box.outerHTML = `<a class="banner" href="#/pay">승인된 인원(선수 ${+s.players || 0}명)이 지금 요금제보다 많아요 — 다음 결제 전에 요금제를 올려 주세요 →</a>`;
    else if (s.status === 'error') box.outerHTML = `<a class="banner" href="#/pay">정기결제 다음 결제 예약을 확인해 주세요 →</a>`;
    else if (s.status === 'on' && at && at - Date.now() < 3 * 864e5 && at > Date.now()) box.outerHTML = slimBanner('sub-soon', `<b>${fmtDate(new Date(at))}</b>에 정기결제 ${won(s.price)}이 자동 결제돼요 · 해지 · 카드 바꾸기는 결제 화면에서 →`, '#/pay') || '';
  } catch { /* 못 읽으면 안 보여 줌 */ }
}

export async function render(el) {
  const t = state.team;

  // 팀 없음 / 결제 대기
  if (!inTeam()) {
    const pending = t && isOwner();
    el.innerHTML = `${morningHead()}
      <div class="tiles">
        ${pending ? `<a class="tile" href="#/pay"><span class="eyebrow">PENDING</span><h3>${esc(t.name)} 결제하기</h3><p>결제가 완료되면 팀 코드가 발급되고 락커룸이 열립니다.</p></a>` : `
        ${role() === 'coach' ? (state.profile?.parent
    ? `<a class="tile" href="#/team/new"><span class="eyebrow">CREATE</span><h3>개인 계정 만들기</h3><p>선수 이름 입력 → 바로 보호자 코드 발급${FREE_MODE ? ' (무료)' : ' · 14일 무료 체험 (한 아이디당 한 번)'}</p></a>`
    : `<a class="tile" href="#/team/new"><span class="eyebrow">CREATE</span><h3>새로 만들기</h3><p>팀 계정 · 지도자 계정 중에서 골라요${FREE_MODE ? ' (무료)' : ' · 14일 무료 체험 (한 아이디당 한 번)'}</p></a>`) : ''}
        ${state.profile?.parent ? '' : `<a class="tile" href="#/team/join"><span class="eyebrow">JOIN</span><h3>코드로 입장</h3><p>팀 코드 · 보호자 코드를 넣고 들어가요.</p></a>`}`}
        <a class="tile" href="#/me"><span class="eyebrow">PROFILE</span><h3>내 프로필</h3><p>사진 · 키 · 몸무게 · 포지션</p></a>
      </div>
      <div data-todo></div>`;
    startClock(el);
    todoPad(el.querySelector('[data-todo]'));
    return;
  }

  if (isPersonal() && isCoach()) return parentHome(el);
  const base = ['teams', t.id];
  const today = todayStr();
  const posts = collection(db, ...base, 'posts');
  // 이번 주 (월요일 시작)
  const wd = new Date(`${today}T00:00`); wd.setDate(wd.getDate() - ((wd.getDay() + 6) % 7));
  const weekDays = Array.from({ length: 7 }, (_, i) => { const x = new Date(wd); x.setDate(wd.getDate() + i); return todayStr(x); });
  const coach = isCoach();
  // 읽기 아끼기: 겹치는 것은 한 번만 (이번 주 + 앞으로의 일정 한 번 · 이번 주 훈련 안내 한 번 · 최근 경기 40개까지)
  // 코치: 최근 7일 일지 · 팀원 목록은 이 기기에 몇 분 보관해서 다시 씀
  const [n, sc, wkPlans, m, myLog, members, logs7] = await Promise.all([
    getDocs(query(posts, where('type', '==', 'notice'), orderBy('createdAt', 'desc'), limit(3))),
    getDocs(query(posts, where('type', '==', 'schedule'), where('date', '>=', weekDays[0]), orderBy('date'), limit(30))).catch(() => null),
    isSquad() ? getDocs(query(posts, where('type', '==', 'daily'), where('date', '>=', weekDays[0]), where('date', '<=', weekDays[6]), orderBy('date'))).catch(() => null) : null,
    isSquad() ? getDocs(query(collection(db, ...base, 'matches'), orderBy('date', 'desc'), limit(40))).catch(() => null) : null,
    isSquad() && !coach ? getDoc(doc(db, ...base, 'logs', `${state.user.uid}_${today}`)).catch(() => null) : null,
    coach ? teamMembers(t.id) : null,
    coach ? recentLogs(t.id) : null,
  ]);

  const year = curSeason(); // 시즌 (코치가 다음 시즌으로 넘겼으면 그 시즌)
  const allMatches = m ? m.docs.map((d) => d.data()) : [];
  const st = allMatches.length ? calcStats(allMatches.filter((x) => seasonOf(x.date) === year)) : null;
  const schedAll = sc ? sc.docs.map((d) => d.data()).filter((x) => !x.isNote) : [];
  const todays = schedAll.filter((x) => x.date === today).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const wPlans = wkPlans ? wkPlans.docs.map((d) => d.data()) : [];
  const plans = wPlans.filter((x) => x.date === today);
  const allMembers = members || [];
  const waitingN = isOwner() ? allMembers.filter((x) => x.approved === false).length : 0; // 입장 승인 대기
  const players = allMembers.filter((x) => x.role === 'player' && x.approved !== false);
  const logsToday = (logs7 || []).filter((l) => l.date === today);
  const submitted = logsToday.filter((l) => l.submitted);

  const stats = [
    ['오늘 일정', todays.length + plans.length ? `${todays.length + plans.length}건` : '없음', '/schedule'],
    ...(coach && spaceKind() !== 'gaffer' ? [['일지 제출', `${submitted.length}/${players.length}`, '/journal-check']] : []),
    ...(st && st.games ? [[`${year} 시즌`, `${st.w}승 ${st.d}무 ${st.l}패`, '/records']] : []),
  ];

  // ── 이번 주 한눈에 ──
  const KC = { 경기: 'k-match', 훈련: 'k-train' };
  const wSched = schedAll.filter((x) => x.date <= weekDays[6]);
  const weekCard = `<section class="card week-card">
    <div class="card-head"><h3>이번 주 <small class="muted">${weekDays[0].slice(5).replace('-', '.')} ~ ${weekDays[6].slice(5).replace('-', '.')}</small></h3><a href="#/schedule" class="more">스케줄 →</a></div>
    <div class="wk">${weekDays.map((d, i) => {
      const its = [...wSched.filter((x) => x.date === d).map((x) => ({ t: x.time || '', title: x.title, c: KC[x.kind] || 'k-etc' })),
        ...wPlans.filter((x) => x.date === d).map((x) => ({ t: x.time || '', title: x.title || '훈련', c: 'k-plan' }))]
        .sort((a, b) => a.t.localeCompare(b.t));
      return `<a class="wk-day ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}" href="#${d === today ? '/training' : '/schedule'}">
        <div class="wk-h"><b>${DOW_KO[(i + 1) % 7]}</b><span>${+d.slice(8)}</span></div>
        ${its.length ? its.map((x) => `<div class="wk-it ${x.c}"><small>${esc(x.t)}</small><span>${esc(x.title)}</span></div>`).join('') : '<div class="wk-none">-</div>'}
      </a>`;
    }).join('')}</div>
    <div class="wk-legend"><span class="k-match">경기</span><span class="k-train">훈련 일정</span><span class="k-plan">훈련장 안내</span><span class="k-etc">그 외</span></div>
  </section>`;

  // 공지 (작게)
  const noticeCard = `<section class="card hcard">
    <div class="card-head"><h3>공지사항</h3><a href="#/notice" class="more">전체 →</a></div>
    ${n.empty ? '<p class="muted small">공지가 없어요.</p>' : `<ul class="list">${n.docs.map((d) => { const x = d.data(); return `
      <li><div><strong>${x.pinned ? '<span class="tag">고정</span> ' : ''}${esc(x.title)}</strong><small>${fmtDate(x.createdAt)}</small></div></li>`; }).join('')}</ul>`}
  </section>`;

  // 선수: 내 오늘 기록 + 오늘 일정 · 훈련
  const l = myLog?.exists?.() ? myLog.data() : null;
  const todayCard = `<section class="card hcard">
    <div class="card-head"><h3>오늘</h3><a href="#/training" class="more">훈련장 →</a></div>
    ${todays.length || plans.length ? `<ul class="list">
      ${todays.map((x) => `<li><span class="date-badge">${esc(x.time || '종일')}</span><div><strong>${esc(x.title)}</strong><small>${esc([x.kind, x.place].filter(Boolean).join(' · '))}</small></div>${x.kind === '경기' ? '<span class="tag solid">경기</span>' : ''}</li>`).join('')}
      ${plans.map((p) => `<li><span class="date-badge">${esc(p.time || '훈련')}</span><div><strong>${esc(p.title || '훈련')}</strong><small>${esc(p.goal ? `목표 · ${p.goal}` : `${(p.blocks || []).length}개 훈련`)}</small></div></li>`).join('')}
    </ul>` : '<p class="muted small">오늘은 일정이 없어요.</p>'}
  </section>`;
  const myCard = `<section class="card hcard">
    <div class="card-head"><h3>내 오늘 기록</h3></div>
    ${l ? `<div class="hbig"><strong>${l.checked ? '검사 완료' : l.submitted ? '제출함' : '작성 중'}</strong><small>컨디션 ${'●'.repeat(l.condition || 0)}${'○'.repeat(5 - (l.condition || 0))} · 수면 ${sleepOf(l) ?? '-'}분</small></div>
      ${l.coachComment ? `<div class="coach-note"><span class="tag solid">코치 한마디</span><p>${esc(l.coachComment)}</p></div>` : ''}`
      : '<p class="muted">아직 오늘 기록을 쓰지 않았어요.</p>'}
    <a href="#/daily" class="btn full">${l ? '오늘 기록 열기' : '오늘 기록 쓰기'}</a>
  </section>`;

  // 선수: 오늘 기록 — 안 썼거나 작성 중이면 맨 위에 크게, 냈으면 한 줄로
  const matchDay = todays.some((x) => x.kind === '경기') || allMatches.some((x) => x.date === today);
  const lst = !l ? 'none' : l.checked ? 'done' : l.submitted ? 'sent' : 'draft';
  const dailyCta = lst === 'none' || lst === 'draft' ? `<a class="dcta ${lst === 'none' ? 'todo' : lst}" href="#/daily">
      <div><span class="eyebrow">${lst === 'none' ? 'TODAY' : 'DRAFT'}</span>
        <strong>${lst === 'none' ? '오늘 기록을 아직 안 썼어요' : '오늘 기록 작성 중 — 아직 제출 안 했어요'}</strong>
        <small>${matchDay ? '오늘은 경기 날 · 몸 상태 → 경기 일지(골 · 도움 · 실점) → 제출' : '몸 상태 → 훈련 일지 → 제출 · 3분이면 돼요'}</small></div>
      <em>${lst === 'none' ? '오늘 기록 쓰기' : '이어서 쓰기'} →</em></a>`
    : `<a class="dcta-mini ${lst}" href="#/daily"><b>${lst === 'done' ? '오늘 기록 검사 완료' : '오늘 기록 제출함'}</b><span>${lst === 'done' ? (l.coachComment ? '코치님 한마디가 있어요' : '코치님이 확인했어요') : '코치님 검사를 기다리는 중'}</span><em>열기 →</em></a>`;
  const head = `${compactHead(stats)}
  ${!teamActive() ? `<div class="banner">팀 이용기간이 만료되었습니다. ${isOwner() ? '<a href="#/pay">연장 결제 →</a>' : '팀 관리자에게 문의하세요.'}</div>` : ''}
  ${planBanner()}
  ${coach ? startCard(t) : ''}
  ${isOwner() ? '<div data-subnote></div>' : ''}
  ${!coach && waitingN ? `<a class="banner wait-banner" href="#/locker">입장 승인 대기 <b>${waitingN}명</b> — 락커룸에서 승인해 주세요 →</a>` : ''}`;
  const bottom = `<div class="home-grid two">${inTeam() ? '<div data-feed></div>' : '<div></div>'}${noticeCard}</div>
  <details class="card todo-fold"><summary>내 할 일 메모</summary><div data-todo></div></details>`;

  if (coach) {
    // 코치: 빠른 실행 → 오늘 할 것 4칸 (오늘 훈련 · 준비물 / 선수 상태 · 일지 / 답 안 한 질문 / 다음 경기) → 이번 주 → 할 일 · 공지
    // A안: 지금 할 일(급한 것부터 한 칸) → 오늘 · 다음 경기 → 이번 주 → 소식 · 공지 → 할 일 메모(접기)
    el.innerHTML = `${head}
    <div data-now><section class="card now-card cd-skel"></section></div>
    <div class="home-grid two cd-grid" data-desk>${deskSkeleton().split('</section>').slice(0, 2).join('</section>')}</section></div>
    ${weekCard}
    ${bottom}`;
    subNotice(el); mountFeed(el); scrollWeek(el);
    fillStart(el, { players: players.length, sched: schedAll.length, plans: wPlans.length, logs: logs7 || [] });
    todoPad(el.querySelector('[data-todo]'));
    // 모은 경기: 최근 7일 경기 일지 중 아직 기록실에 안 올린 것 (기록실에서 뺀 것은 빼고)
    let gathered = 0;
    try {
      const skip = new Set(JSON.parse(localStorage.getItem(`ssaka-gl-skip:${t.id}`) || '[]'));
      const mergedDays = new Set(JSON.parse(localStorage.getItem(`ssaka-gl-merge:${t.id}`) || '[]'));
      gathered = GL.gather((logs7 || []).filter((x) => x.gm).map((x) => ({ ...x, match: x.gm })), allMatches.map((x, i) => ({ id: m.docs[i].id, ...x })), mergedDays).filter((g) => !skip.has(g.key + g.logIds.join(','))).length;
    } catch { gathered = 0; }
    const [desk, idp] = await Promise.all([
      coachDesk(el.querySelector('[data-desk]'), { sched: schedAll, matches: allMatches, plans, players, logs: logs7 || [], todaySubmitted: submitted.length, compact: true }),
      hasFeature('proto3') ? teamStatus().catch(() => null) : null,
    ]);
    nowCard(el.querySelector('[data-now]'), { desk, players: players.length, todaySubmitted: submitted.length, waitingN, idp, gathered });
    return;
  }
  // 선수: 오늘 · 내 오늘 기록 · 코치님 답변 → 이번 주 → 할 일 · 공지
  const hero = isSquad() && hasFeature('proto3'); // 선수 카드 (시제품)
  // A안: 오늘 기록 쓰기(크게) → 코치님 피드백 → 오늘 · 성장 평가 → 바로가기 → 이번 주 → 소식 · 공지 → 할 일 메모(접기)
  void myCard; void hero;
  el.innerHTML = `${head}
  ${isSquad() ? dailyCta : ''}
  ${isSquad() && seasonDue() ? `<button type="button" class="dcta todo idp-cta ns-cta" data-seasoncta><div><span class="eyebrow">NEW SEASON</span>
    <strong>${curSeason()} 시즌 학년 · 등번호를 확인해 주세요</strong><small>지금 ${esc(state.profile?.grade || '학년 없음')} · ${state.profile?.number ? `${esc(state.profile.number)}번` : '등번호 없음'} · 바뀌어도 지난 기록은 그때 번호로 남아요</small></div><em>확인하기 →</em></button>` : ''}
  ${isSquad() ? '<div data-idpcta></div>' : ''}
  ${parentBand()}
  <div data-answers></div>
  <div class="home-grid two">${todayCard}<div data-idp></div></div>
  ${isSquad() ? `<nav class="hm-links" aria-label="바로 가기">${hasFeature('proto3') ? '<a href="#/idp">내 성장 카드</a>' : ''}<a href="#/journal">내 일지</a><a href="#/goals">내 목표</a></nav>` : ''}
  ${weekCard}
  ${bottom}`;
  mountFeed(el); scrollWeek(el);
  playerIdpCta(el.querySelector('[data-idpcta]'));
  el.querySelector('[data-seasoncta]')?.addEventListener('click', (e) => seasonPopup({ always: true, onDone: () => e.target.closest('[data-seasoncta]')?.remove() }));
  todoPad(el.querySelector('[data-todo]'));
  homeIdpCard(el.querySelector('[data-idp]'));
  el.querySelector('[data-plink]')?.addEventListener('click', () => import('./onboard.js').then((m) => m.parentCodeModal()));
  if (isSquad()) await answersCard(el.querySelector('[data-answers]'));
}

// ───────── 개인 계정 · 보호자 홈: 아이 연결 상태 + 자주 쓰는 곳 ─────────
async function parentHome(el) {
  const t = state.team;
  el.innerHTML = `${morningHead()}${planBanner()}${isOwner() ? '<div data-subnote></div>' : ''}<div data-feed></div><div data-pbody class="muted small">불러오는 중…</div>`;
  startClock(el);
  subNotice(el); mountFeed(el);
  let kids = []; let code = ''; let shared = [];
  try {
    const [ms, bill, sh] = await Promise.all([getDocs(collection(db, 'teams', t.id, 'members')), getDoc(doc(db, 'teams', t.id, 'private', 'billing')),
      getDocs(query(collection(db, 'teams', t.id, 'logs'), where('shared', '==', true))).catch(() => null)]);
    kids = ms.docs.map((d) => ({ id: d.id, ...d.data() })).filter((m) => m.role === 'player');
    code = bill.data()?.code || '';
    shared = (sh?.docs || []).map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  } catch (e) { fail(e); }
  const kid = kids.find((m) => m.approved !== false); const wait = kids.find((m) => m.approved === false);
  const child = esc(t.childName || t.name);
  const link = kid
    ? `<section class="card p-link ok"><div><span class="eyebrow">CONNECTED</span><h3>${esc(kid.name)} 연결됨</h3><p class="muted small">${esc([kid.position, kid.number && `${kid.number}번`, kid.affiliation].filter(Boolean).join(' · ') || '선수 계정')}</p></div><a class="btn ghost sm" href="#/locker">선수 연결 보기</a></section>`
    : wait
      ? `<section class="card p-link warn"><div><span class="eyebrow">WAITING</span><h3>${esc(wait.name)} 연결 신청이 왔어요</h3><p class="muted small">우리 선수가 맞는지 확인하고 승인해 주세요.</p></div><a class="btn sm" href="#/locker">승인하러 가기</a></section>`
      : `<section class="card p-link"><div><span class="eyebrow">CONNECT</span><h3>${child} 선수와 연결하기</h3>
          <ol class="p-steps"><li>선수가 <b>선수 계정</b>으로 가입해요</li><li>아래 <b>보호자 코드</b>를 넣어요</li><li>보호자가 <b>선수 연결</b>에서 승인하면 끝</li></ol></div>
          ${code ? `<div class="p-code"><small>보호자 코드</small><b data-pcode>${esc(code)}</b><button type="button" class="btn sm" data-pcopy>복사</button></div>` : ''}</section>`;
  const v = hasFeature('proto3');
  const go2 = [
    ...(v ? [['/analysis', 'VIDEO', '영상룸', '선수 영상에 화살표 · 링 · 멈춤을 넣어 mp4로 만들어요']] : []),
    ['/tactics', 'BOARD', '전술보드', '포지션 · 움직임을 그려서 선수에게 설명해요'],
    ['/records', 'RECORD', '기록실', '뛴 경기 · 출전 시간 · 득점 · 도움 · 공격 포인트'],
    ['/data', 'DATA', '데이터실', '컨디션 · 수면 · 기록 흐름'],
    ...(v ? [['/idp', 'GROWTH', '성장 평가', '능력치 · 성장 기록']] : []),
    ['/goals', 'GOAL', '목표', '선수와 함께 정하는 목표'],
  ];
  // 선수가 '보호자님께 보여주기'를 켠 일지만 (나머지 일지 글은 선수만 봐요)
  const sharedCard = `<section class="card p-shared"><div class="card-head"><h3>선수가 보여 준 일지 <small class="muted">${shared.length}</small></h3></div>
    ${shared.length ? `<ul class="list">${shared.map((x) => `<li data-sj="${esc(x.id)}"><div><strong>${esc(x.date.slice(5).replace('-', '.'))} · ${x.kind === 'match' ? `경기${x.match?.opponent ? ` vs ${esc(x.match.opponent)}` : ''}` : '훈련'}</strong><small>${x.coachComment ? `내 한마디: ${esc(x.coachComment.slice(0, 40))}` : '읽고 한마디 남기기'}</small></div><span class="muted small">열기 ›</span></li>`).join('')}</ul>`
      : '<p class="muted small">일지 글은 선수만 봐요. 선수가 일지마다 <b>보호자님께 보여주기</b>를 켜면 여기에 보여요. 컨디션 · 수면 · 경기 기록 같은 숫자는 데이터실 · 기록실에서 늘 볼 수 있어요.</p>'}</section>`;
  el.querySelector('[data-pbody]').outerHTML = `<div data-tg></div>${link}${kid ? '<div data-pw></div>' : ''}${kid ? sharedCard : ''}
    <div class="tiles">${go2.map(([h, e, n, d]) => `<a class="tile" href="#${h}"><span class="eyebrow">${e}</span><h3>${n}</h3><p>${d}</p></a>`).join('')}</div>`;
  el.querySelectorAll('[data-sj]').forEach((li) => (li.onclick = async () => {
    const x = shared.find((y) => y.id === li.dataset.sj); if (!x) return;
    const P = await import('./personal.js');
    const m = modal(`<span class="eyebrow">SHARED JOURNAL · ${esc(x.date)}</span><h2>${esc(kid?.name || '')} 선수 일지</h2>
      ${P.journalHtml(x) ? `<h4>훈련 일지</h4>${P.journalHtml(x)}` : ''}${P.matchHtml(x)}
      <label>보호자 한마디<textarea rows="2" maxlength="300" data-cc placeholder="예) 오늘 끝까지 뛴 거 멋졌어!">${esc(x.coachComment || '')}</textarea></label>
      <div class="row end"><button class="btn" data-ccsave>한마디 남기기</button></div>`, { wide: true });
    m.el.querySelectorAll('[data-view-pad]').forEach((box) => { const sc = x.match?.scenes?.[+box.dataset.viewPad]; viewScene(box, sc); });
    m.el.querySelectorAll('[data-view-spad]').forEach((box) => { viewSess(box, x.sessions?.[box.dataset.viewSpad]); });
    m.el.querySelector('[data-ccsave]').onclick = async () => {
      try { await updateDoc(doc(db, 'teams', t.id, 'logs', x.id), { coachComment: m.el.querySelector('[data-cc]').value.trim() }); m.close(); toast('한마디를 남겼어요. 선수 일지에 보여요.'); parentHome(el); } catch (e) { fail(e); }
    };
  }));
  // 우리 아이 이번 주 · 이번 달 (선수 기록으로 저절로) + 처음 14일 체험 안내
  import('../parentWeek.js').then(async (W) => {
    const logs = kid ? await W.parentWeekCard(el.querySelector('[data-pw]'), { kid, onPdf: () => import('../report.js').then((r) => r.reportModal(kid.id, kid.name)) }) : [];
    await W.trialGuide(el.querySelector('[data-tg]'), { kid, logs: logs || [] });
  }).catch(() => {});
  el.querySelector('[data-pcopy]')?.addEventListener('click', () => (navigator.clipboard?.writeText(code) || Promise.reject()).then(() => toast('보호자 코드를 복사했어요.'), () => toast(`보호자 코드: ${code}`)));
}

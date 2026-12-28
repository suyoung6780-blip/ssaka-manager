import { PRIVACY, isConfigured, FREE_MODE, ALL_PLANS } from './config.js';
import { installButton, bindInstall } from './install.js';
import { attachHelp } from './help.js';
import { logError } from './errlog.js';
import { versionLabel, CHANGELOG, VERSION } from './version.js';
import { privacyNotice } from './pages/privacy.js';
import { seasonPopup, gradPopup, refreshSeasonNews } from './proto/season.js';
import { startNews, stopNews, markSeen, paint } from './news.js';
import { auth, onAuthStateChanged, signOut } from './fb.js';
import { $, $$, esc, avatar, ROLES, pageHead, toast, modal, isQuota, quotaNotice, quotaHooks, empty } from './ui.js';
import {
  state, hooks, go, loadContext, leftDays, leftText, role, inTeam, isCoach, isSquad, isOwner, isAdmin, isAdminEmail, teamActive, teamPlan, freeMode, waitApproval, teamRestricted, hasFeature, SPACES, spaceKind, isPersonal,
} from './store.js';
import * as authPages from './pages/auth.js';
import { loadBanner } from './pages/banner.js';
import * as privacy from './pages/privacy.js';
import * as home from './pages/home.js';
import * as onboard from './pages/onboard.js';
import * as team from './pages/team.js';
import * as board from './pages/board.js';
import * as training from './pages/training.js';
import * as data from './pages/data.js';
import * as trainingDaily from './pages/trainingDaily.js';
import * as goals from './pages/goals.js';
import * as idp from './pages/idp.js'; // 시제품 3.0 (팀 기능 proto3)
import { refreshIdpFlag, homeIdpCard } from './proto/idpStatus.js';
import * as personal from './pages/personal.js';
import * as social from './pages/social.js';
import * as terms from './pages/terms.js';
import { kakaoReturn } from './social.js';

const app = $('#app');
const PLAYER_DEMO = /[?&]as=player/.test(location.search); // 체험 모드: 선수로 보는 중
const PERSONAL_DEMO = /[?&]space=personal/.test(location.search); // 체험 모드: 개인 계정(보호자)으로 보는 중
// 체험 모드 위 띠: 지금 보는 것 말고 다른 두 화면으로 바로 가기
const demoLinks = () => [['demo.html', '지도자 화면', !PLAYER_DEMO && !PERSONAL_DEMO], ['demo.html?as=player', '선수 화면', PLAYER_DEMO], ['demo.html?space=personal', '개인 계정(보호자) 화면', PERSONAL_DEMO]]
  .filter(([, , on]) => !on).map(([h, l]) => `<a href="${h}">${l}으로</a>`).join('');
const RESTRICT_OK = ['/', '/settings', '/support', '/support/qna', '/support/guide', '/me', '/privacy', '/terms', '/pay', '/pricing', '/refund'];
// 결제 전 · 이용기간이 끝난 팀에서도 열 수 있는 곳
const PAY_OK = ['/settings', '/support', '/support/qna', '/support/guide', '/me', '/privacy', '/terms', '/pay', '/pricing', '/refund'];

// guard: auth(기본) / squad(팀원: 코치·선수) / coach / member / owner
// 무겁거나 가끔 여는 화면은 그 화면을 열 때 불러옴 (첫 화면을 빠르게 · 영상룸 편집기만 600KB)
// 불러오기 실패(인터넷이 잠깐 끊김 · 그 사이 새 버전이 올라옴): 빈 화면 대신 다시 불러오기 안내
const lazy = (load, name) => async (el, params) => {
  let m;
  try { m = await load(); } catch {
    el.innerHTML = `${empty('화면을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 불러와 주세요.')}<div class="row center"><button class="btn" data-reload>다시 불러오기</button></div>`;
    el.querySelector('[data-reload]').onclick = () => location.reload();
    return;
  }
  return m[name](el, params);
};
const L = {
  admin: () => import('./pages/admin.js'), support: () => import('./pages/support.js'), guide: () => import('./pages/guide.js'),
  community: () => import('./pages/community.js'), analysis: () => import('./pages/analysis.js'), goalAna: () => import('./proto/goalAna.js'),
  roster: () => import('./pages/roster.js'), // 지도자 계정 > 내 선수
  notes: () => import('./pages/notes.js'), refund: () => import('./pages/refund.js'), matchNotes: () => import('./pages/matchNotes.js'),
};
// 정리한 기능 (2026-11-13): 예전 주소 · 즐겨찾기로 오면 안내만 (저장된 기록은 그대로 남아 있음)
const gone = (name) => (el) => { el.innerHTML = `${pageHead('NOTICE', name)}<section class="card"><p><b>${esc(name)}</b> 기능은 정리했어요. 더 많이 쓰는 기능에 집중하려고 메뉴에서 뺐어요.</p><p class="muted small">적어 둔 내용은 지워지지 않고 남아 있어요. 다시 필요하시면 운영자 문의로 알려 주세요.</p><div class="row"><a class="btn" href="#/">홈으로</a><a class="btn ghost" href="#/support">운영자 문의</a></div></section>`; };
const GAFFER_OFF = ['/gamemodel', '/training', '/meeting']; // 지도자 계정에서 뺀 메뉴
const routes = [
  ['/login', authPages.login, 'public'],
  ['/signup', authPages.signup, 'public'],
  ['/', home.render],
  ['/team/new', onboard.createTeam, 'coachRole'],
  ['/team/join', onboard.joinTeam],
  ['/pay', onboard.pay, 'owner'],
  ['/settings', onboard.settings, 'owner'],
  ['/gamemodel', team.gameModel, 'squad'],
  ['/locker', team.locker, 'squad'],
  ['/goals', goals.page, 'squad'],
  ['/idp', idp.page, 'squad'],
  ['/idp/:uid', idp.page, 'squad'],
  ['/records', team.records, 'squad'],
  ['/match-notes', gone('경기 노트'), 'squad'], // 경기 노트는 정리함 (2026-11-13 · 메모는 남아 있음)
  ['/match-notes/:id', gone('경기 노트'), 'coach'],
  ['/data', data.page, 'squad'],
  ['/training', trainingDaily.daily, 'squad'],
  ['/training/notes', trainingDaily.notes, 'coach'],
  ['/training/library', () => go('/tactics/programs'), 'coach'], // 예전 주소 → 전술보드
  ['/tactics', training.board, 'coach'],
  ['/tactics/programs', training.library, 'coach'],
  ['/notes', gone('코치 노트'), 'coach'],
  ['/players', lazy(L.roster, 'page'), 'coach'], // 지도자 계정: 계정 없는 선수 이름만 넣어 관리
  ['/players/:id', lazy(L.roster, 'detail'), 'coach'],
  ['/meeting', board.page('meeting'), 'squad'],
  ['/analysis', lazy(L.analysis, 'list'), 'squad'],
  ['/analysis/goals', lazy(L.goalAna, 'page'), 'squad'], // 시제품 3.0: 득점 · 실점 분석
  ['/analysis/:id', lazy(L.analysis, 'studio'), 'squad'],
  ['/analysis/:id/edit', lazy(L.analysis, 'studioEdit'), 'squad'],
  ['/notice', board.page('notice'), 'member'],
  ['/schedule', board.page('schedule'), 'member'],
  ['/me', personal.profile],
  ['/daily', personal.daily, 'player'], // 오늘 기록은 선수만
  ['/journal', personal.journalPage, 'player'], // 내 일지 모아보기 (책처럼)
  ['/journal-check', personal.journalCheck, 'coach'],
  ['/journal-roll', personal.journalRoll, 'coach'], // 일지 몰아보기 (날짜별 · 선수별)
  ['/journal-check/:uid', personal.journalPage, 'coach'], // 선수 한 명의 역대 일지
  ['/scout', gone('스카웃 노트'), 'coach'],
  ['/teams/:id', social.teamView],
  ['/chat', gone('팀 대화'), 'coach'],
  ['/chat/:id', gone('팀 대화'), 'coach'],
  ['/admin', lazy(L.admin, 'page'), 'admin'],
  ['/admin/teams', lazy(L.admin, 'teams'), 'admin'],
  ['/admin/users', lazy(L.admin, 'users'), 'admin'],
  ['/admin/verify', lazy(L.admin, 'verify'), 'adminEmail'],
  ['/admin/inbox', lazy(L.support, 'inbox'), 'admin'],
  ['/admin/inbox/qna', lazy(L.support, 'inbox'), 'admin'],
  ['/admin/inbox/:id', lazy(L.support, 'inbox'), 'admin'],
  ['/privacy', privacy.page, 'any'],
  ['/terms', terms.page, 'any'],
  ['/refund', lazy(L.refund, 'page'), 'any'],
  ['/pricing', onboard.pricing, 'any'],
  ['/consent/:token', privacy.consentPage, 'any'],
  ['/community', gone('커뮤니티'), 'coach'],
  ['/community/:cat', gone('커뮤니티'), 'coach'],
  ['/support', lazy(L.support, 'page')],
  ['/support/qna', lazy(L.support, 'qna')],
  ['/support/guide', lazy(L.guide, 'guide')],
];

// 지도자에게: 이 화면을 선수도 보는지 한 줄로 (코치진이 헷갈리지 않게) — all 선수도 봐요 · coach 코치만 · part 일부만
const VIS = {
  '/notice': ['all', '공지는 팀 선수 모두에게 보여요.'],
  '/schedule': ['all', '일정은 선수에게도 보여요. 선수 홈 · 이번 주에도 나와요.'],
  '/training': ['all', '오늘 훈련 안내는 선수에게 보여요 — 선수가 일지를 쓸 때 훈련을 고르는 목록에도 나와요.'],
  '/meeting': ['all', '미팅 자료는 선수에게도 보여요.'],
  '/gamemodel': ['all', '게임모델 · 세트피스는 선수에게도 보여요.'],
  '/records': ['all', '경기 기록 · 전적은 선수에게도 보여요. 선수 일지에서 모은 경기 칸은 코치만 봐요.'],
  '/goals': ['all', '목표는 선수에게도 보여요 — 선수는 자기 목표를 적고, 코치는 모두를 봐요.'],
  '/locker': ['part', '선수 명단은 선수에게도 보여요. 승인 · 번호 · 역할 바꾸기는 코치만 할 수 있어요.'],
  '/data': ['part', '선수는 자기 몸 기록만 봐요. 팀 전체 · 다른 선수 기록은 코치만 봐요.'],
  '/idp': ['part', '선수는 자기 성장 카드만 봐요. 코치가 확정한 평가가 선수 카드에 반영돼요.'],
  '/idp/:uid': ['part', '이 선수는 자기 카드만 봐요. 확정하면 선수 카드에 반영돼요.'],
  '/analysis': ['part', '선수도 이 목록을 봐요 — 경기 영상(기록)은 선수도 열어 봐요. 내 컴퓨터 영상은 [선수에게 공유]를 해야 선수가 볼 수 있어요. 편집 · 저장은 코치만.'],
  '/analysis/goals': ['all', '득점 · 실점 분석은 선수에게도 보여요.'],
  '/analysis/:id': ['part', '경기 영상은 선수도 열어 봐요. 내 컴퓨터 영상은 [선수에게 공유]를 해야 선수가 볼 수 있어요. 편집 · 저장은 코치만.'],
  '/analysis/:id/edit': ['coach', '편집 · 저장은 코치만 해요. 선수는 저장된 결과만 봐요.'],
  '/tactics': ['coach', '전술보드는 코치만 봐요. [훈련 프로그램으로 저장] 후 훈련장에 넣으면 선수에게 보여요.'],
  '/tactics/programs': ['coach', '훈련 프로그램은 코치만 봐요. 훈련장(오늘 훈련)에 넣은 것만 선수에게 보여요.'],
  '/training/notes': ['coach', '코치만 봐요.'],
  '/journal-check': ['coach', '일지검사는 코치만 봐요. 코치 코멘트 · 질문 답변은 그 선수에게 보여요.'],
  '/journal-roll': ['coach', '코치만 봐요.'],
  '/journal-check/:uid': ['coach', '코치만 봐요. 코치 코멘트 · 질문 답변은 그 선수에게 보여요.'],
  '/settings': ['coach', '팀 설정은 팀 대표만 봐요.'],
};
const VIS_LB = { all: '선수도 봐요', part: '일부만 선수에게', coach: '코치만 봐요' };
function visNote(view, pattern) {
  const v = isCoach() && spaceKind() !== 'gaffer' && !(isPersonal() && pattern === '/locker') && VIS[pattern]; // 지도자 계정은 선수가 없음
  if (!v || !view.isConnected) return;
  view.querySelector(':scope > .vis-note')?.remove();
  const n = document.createElement('p'); n.className = `vis-note vis-${v[0]}`;
  n.innerHTML = `<b>${VIS_LB[v[0]]}</b><span>${v[1]}</span>`;
  const head = view.querySelector(':scope > .page-head');
  if (head) head.after(n); else view.prepend(n);
}

function match(path) {
  for (const [pattern, fn, guard] of routes) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    const m = path.match(re);
    if (m) return { pattern, fn, guard, params: Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

function allowed(guard) {
  switch (guard) {
    case 'squad': return isSquad();
    case 'player': return isSquad() && !isCoach();
    case 'coach': return isCoach();
    case 'member': return inTeam();
    case 'coachRole': return role() === 'coach';
    case 'owner': return isOwner();
    case 'any': return true;
    case 'admin': return isAdmin();
    case 'adminEmail': return isAdminEmail();
    default: return true;
  }
}

// 맨 밑 회사 정보 (결제사 · 카드사 심사에서 보는 항목 · 통신판매업 신고번호 2026-11-23 받음)
const FOOTER = `
<footer class="site-foot">
  <div class="sf-top">
    <div class="sf-brand">
      <strong>SSAKA MANAGER</strong>
      <span>축구팀을 위한 매니지먼트 플랫폼</span>
    </div>
    <nav class="sf-links">
      <a href="#/pricing">요금 안내</a>
      <a href="#/terms">이용약관</a>
      <a href="#/refund">환불정책</a>
      <a href="#/privacy"><b>개인정보처리방침</b>${privacyNotice() ? ' <small class="sf-new">개정 예정</small>' : ''}</a>
      <a href="#/support/guide">사용 설명서</a>
      <a href="#/support">운영자 문의</a>
    </nav>
  </div>
  <div class="sf-info2">
    <div class="sf-biz">
      <p class="sf-name">싸카매니저</p>
      <p><span><em>대표 · 개인정보 보호책임자</em>유수영</span><span><em>사업자등록번호</em>451-15-03077 (간이과세자)</span></p>
      <p><span><em>통신판매업 신고</em>제2026-경기안산-2252호</span><span><em>이메일</em><a href="mailto:${PRIVACY.email}">${PRIVACY.email}</a></span></p>
      <p><span><em>주소</em>경기도 안산시 단원구 사세충열로4길 6</span></p>
    </div>
    <div class="sf-cs">
      <span class="sf-cs-h">CS CENTER</span>
      <a class="sf-tel" href="tel:05068858701">050-6885-8701</a>
      <dl class="sf-hours"><div><dt>상담 시간</dt><dd>평일 오전 10시 - 오후 7시</dd></div><div><dt>점심 시간</dt><dd>오후 12시 - 1시</dd></div><div><dd>주말 · 공휴일 휴무</dd></div></dl>
    </div>
  </div>
  <div class="sf-bottom">
    <span>© ${new Date().getFullYear()} 싸카매니저. All rights reserved. <button type="button" class="sf-ver" data-ver title="업데이트 내역">${versionLabel()}</button></span>
    <span class="sf-mark">SSAKA MANAGER</span>
  </div>
</footer>`;

// 화면 맨 위 진행 막대: 화면을 옮길 때 '불러오는 중'이 바로 보이게 (0.15초 안에 끝나면 안 보임)
let progN = 0;
function progStart() {
  const my = ++progN;
  let bar = document.getElementById('nprog');
  if (!bar) { bar = document.createElement('div'); bar.id = 'nprog'; bar.setAttribute('aria-hidden', 'true'); document.body.appendChild(bar); }
  bar.className = ''; bar.style.width = '0';
  setTimeout(() => { if (my === progN && bar.className !== 'done') { bar.className = 'on'; requestAnimationFrame(() => { bar.style.width = '70%'; }); } }, 150);
  return () => { if (my !== progN) return; bar.className = bar.className === 'on' ? 'on done' : 'done'; bar.style.width = '100%'; setTimeout(() => { if (my === progN) { bar.className = ''; bar.style.width = '0'; } }, 350); };
}

async function route() {
  const progEnd = progStart();
  try { await routeInner(); } finally { progEnd(); }
}
async function routeInner() {
  state.cleanup.forEach((f) => f());
  state.cleanup = [];
  document.querySelectorAll('.modal-wrap').forEach((m) => m.remove()); // 이전 화면에서 열린 창은 닫기
  document.documentElement.classList.remove('pad-locked'); // 작전판 전체화면 중에 뒤로가기 → 화면 스크롤 풀기
  document.querySelectorAll('.pad-loupe, .pad-mini').forEach((m) => m.remove());
  const path = location.hash.slice(1) || '/';
  const r = match(path) || match('/');

  if (r.guard === 'public') {
    if (state.user) return go('/');
    app.innerHTML = '<div class="bare" id="view"></div>' + FOOTER;
    return r.fn($('#view'), r.params);
  }
  // 로그인 없이도 보는 화면 (처리방침 · 보호자 동의 링크)
  if (r.guard === 'any' && (!state.user || !state.profile || privacy.needGuardian())) {
    app.innerHTML = '<div class="bare" id="view"></div>' + FOOTER;
    return r.fn($('#view'), r.params);
  }
  if (!state.user) return go('/login');
  // 새 가입자: 이메일 인증 먼저
  if (authPages.needVerify() && r.guard !== 'any') {
    app.innerHTML = '<div class="bare" id="view"></div>' + FOOTER;
    return authPages.verifyGate($('#view'));
  }
  if (!state.profile) {
    app.innerHTML = '<div class="bare" id="view"></div>' + FOOTER;
    return authPages.completeProfile($('#view'));
  }
  // 처리방침이 생기기 전에 가입한 회원: 한 번 동의 받기
  if (privacy.needAgree() && r.guard !== 'any') {
    app.innerHTML = '<div class="bare" id="view"></div>' + FOOTER;
    return privacy.agreeGate($('#view'));
  }
  // 만 14세 미만: 보호자 동의 전에는 동의 안내 화면만
  if (privacy.needGuardian()) {
    app.innerHTML = '<div class="bare" id="view"></div>' + FOOTER;
    return privacy.guardianWait($('#view'));
  }
  // 팀 코드로 들어온 뒤 팀 대표 승인 전
  if (waitApproval() && r.guard !== 'any') {
    app.innerHTML = '<div class="bare" id="view"></div>' + FOOTER;
    return privacy.approvalWait($('#view'));
  }
  if (!allowed(r.guard)) return go('/');
  // 지도자 계정: 선수에게 보여 주는 메뉴(게임모델 · 훈련장 · 미팅룸)는 없음 — 주소로 바로 와도 홈으로
  if (inTeam() && spaceKind() === 'gaffer' && GAFFER_OFF.includes(r.pattern)) return go('/');

  if (!$('.shell')) renderShell();
  startNews();
  refreshIdpFlag(); // 시제품: 성장 평가 메뉴 점
  refreshSeasonNews(); // 코치가 시즌을 넘겼으면 선수 새 소식에 한 줄
  document.documentElement.toggleAttribute('data-p3', hasFeature('proto3')); // 시제품: 작전판 새 도구 · 3D
  markSeen(path);
  updateShell(path);
  const view = $('#view');
  // 운영자가 기능을 제한한 팀: 홈 · 팀 설정 · 운영자 문의 · 내 프로필만
  if (teamRestricted() && !isAdmin() && !RESTRICT_OK.includes(path)) {
    view.innerHTML = `${pageHead('LIMITED', '기능이 제한된 팀이에요')}<section class="card"><p>운영자가 이 팀의 기능을 제한했어요. 운영자에게 문의해 주세요.</p>
      <div class="row"><a class="btn" href="#/support">운영자에게 문의하기</a></div></section>`;
    window.scrollTo(0, 0);
    return;
  }
  // 결제 전 · 이용기간이 끝난 팀: 결제 · 설정 · 문의 · 내 프로필만 (기록은 그대로 남아 있음)
  if (!freeMode() && state.team && state.member && state.member.approved !== false && !teamActive() && !isAdmin() && !PAY_OK.includes(path)) {
    view.innerHTML = `${pageHead('PAYMENT', '이용기간이 끝났어요')}<section class="card pay-gate">
      <p><b>${esc(state.team.name)}</b>의 ${state.team.comp ? '무료 제공 기간' : state.team.trial ? '무료 체험' : state.team.free ? '무료 기간' : '이용기간'}이 끝났어요. ${isOwner() ? '요금제를 골라 결제하면 바로 다시 쓸 수 있어요.' : `${isPersonal() ? '보호자가' : '팀 대표 지도자가'} 결제하면 다시 쓸 수 있어요.`}</p>
      <p class="muted small">팀 기록(일지 · 분석 · 작전판 등)은 지워지지 않고 그대로 남아 있어요.</p>
      <div class="row">${isOwner() ? '<a class="btn" href="#/pay">요금제 고르기 · 결제</a>' : ''}<a class="btn ghost" href="#/pricing">요금 안내</a><a class="btn ghost" href="#/support">운영자 문의</a></div></section>`;
    window.scrollTo(0, 0);
    return;
  }
  view.innerHTML = '<div class="loading">LOADING</div>';
  $('.shell').classList.remove('nav-open', 'search-open');
  const sub = $('#sub-tabs'); // 성장 묶음 탭
  // 위쪽 탭: 성장 묶음 · (시제품 3.0 이 아닌 팀의) 경기 묶음 — 3.0 경기 화면은 안에 기록 · 분석 탭이 따로 있음
  const tabs = isSquad() ? [growthTabs(), ...(hasFeature('proto3') ? [] : [matchTabs()])].find((x) => x.some(([h]) => h === path)) : null;
  if (sub) sub.innerHTML = tabs ? `<nav class="tabs sub-tabs">${tabs.map(([h, l]) => `<a href="#${h}" class="${h === path ? 'on' : ''}">${l}</a>`).join('')}</nav>` : '';
  try {
    await r.fn(view, r.params);
    if (view.isConnected) attachHelp(view, path);
    visNote(view, r.pattern); // 지도자: 선수도 보는 화면인지 한 줄
  } catch (e) {
    console.error(e);
    if (isQuota(e)) { quotaNotice(); view.innerHTML = `<div class="empty">${isAdmin() ? 'Firebase 무료 사용량이 다 차서 불러올 수 없어요 (맨 위 안내 참고).' : '지금 연결이 원활하지 않아요.<br><small>잠시 후 다시 시도해 주세요.</small>'}</div>`; }
    else {
      view.innerHTML = `<div class="empty">페이지를 불러오지 못했습니다.<br><small>${esc(e.message)}</small></div>`;
      logError('page', e, { info: `${path} · ${innerWidth}px · ${String(e?.stack || '').split('\n').slice(0, 3).join(' | ')}` }); // 운영자 오류 기록에 남김 (어느 화면 · 어느 줄)
    }
  }
  window.scrollTo(0, 0);
}

// 관리 · 결제: 대표 계정만 (팀 대표 · 지도자 계정 대표 · 개인 계정은 보호자) — 공간마다 결제할 수 있는 요금제가 정해져 있음
const manage = () => (inTeam() && isOwner() ? [['/settings', `${({ team: '팀', gaffer: '지도자 계정', personal: '개인 계정' })[spaceKind()]} 관리`], ['/pay', '결제']] : []);
// 성장 묶음: 성장 평가 · 목표 · 데이터실을 메뉴 하나로 (위쪽 탭으로 오감)
const growthTabs = () => [...(hasFeature('proto3') ? [['/idp', '성장 평가']] : []), ['/goals', '목표'], ['/data', '데이터실']];
const GROWTH_PATHS = ['/idp', '/goals', '/data'];
// 경기 묶음: 기록실 · 분석실을 메뉴 하나로 ('기록 · 분석', 위쪽 탭)
const matchTabs = () => [['/records', '기록'], hasFeature('proto3') ? ['/analysis/goals', '분석'] : ['/analysis', '분석']];
const SUB_TABS = () => [growthTabs(), matchTabs()];
function navItems() {
  const items = [];
  const sec = (title, list, more = false) => list.length && items.push({ title, list, more }); // more: '더 보기' 안에
  const coach = isCoach(); const squad = isSquad(); const player = squad && !coach;
  // 개인 계정: 보호자 · 아이 둘만 쓰는 공간 — 팀 운영 메뉴(공지 · 스케줄 · 팀 대화 · 훈련 · 커뮤니티)는 빼고 영상 · 기록 · 성장만
  if (inTeam() && isPersonal()) {
    const v = hasFeature('proto3');
    sec('HOME', [['/', '홈'], ...(player ? [['/daily', '오늘 기록'], ['/journal', '내 일지']] : []), ...(isOwner() ? [['/locker', '선수 연결']] : [])]);
    sec('ANALYSIS', squad ? [...(v ? [['/analysis', '영상룸']] : []), ...(coach ? [['/tactics', '전술보드']] : [])] : []);
    sec('RECORD', squad ? [['/records', '기록실']] : []);
    sec('GROWTH', squad ? [[growthTabs()[0][0], '성장']] : []);
    sec('MY', [['/me', '프로필']]);
    sec('MANAGE', manage());
    sec('SUPPORT', [['/support/guide', '사용 설명서'], ['/support', '운영자 문의']]);
    if (isAdmin()) sec('ADMIN', [['/admin', '전체 공지'], ['/admin/teams', '전체 팀'], ['/admin/users', '전체 인원'], ['/admin/inbox', '소통']]);
    return items;
  }
  // 메뉴 묶음 (영어 이름으로 통일) — 일하는 순서: 팀 운영 → 훈련 → 경기 → 성장 · 선수는 오늘 기록을 맨 위에
  sec('HOME', [['/', '홈'], ...(player ? [['/daily', '오늘 기록'], ['/journal', '내 일지']] : [])]);
  const solo = inTeam() && spaceKind() === 'gaffer'; // 지도자 계정: 혼자 쓰니까 선수 · 팀 메뉴는 빼고
  sec('TEAM', inTeam() ? (solo ? [['/schedule', '스케줄']] : [['/notice', '공지사항'], ['/schedule', '스케줄'], ...(squad ? [['/locker', '락커룸']] : [])]) : []);
  sec('PLAYERS', solo && coach ? [['/players', '내 선수']] : []); // 지도자 계정: 이름만 넣은 선수 · 레슨 노트
  sec('TRAINING', squad ? [['/gamemodel', '게임모델'], ['/training', '훈련장'], ...(coach ? [['/tactics', '전술보드']] : []), ...(hasFeature('proto3') ? [['/analysis', '영상룸']] : []), ['/meeting', '미팅룸']].filter(([h]) => !(solo && GAFFER_OFF.includes(h))) : []); // 지도자 계정: 전술보드 · 영상룸만
  sec('MATCH', squad ? [['/records', '기록 · 분석']] : []);
  sec('GROWTH', squad && !solo ? [[growthTabs()[0][0], '성장'], ...(coach ? [['/journal-check', '일지검사']] : [])] : []);
  sec('MY', [['/me', '프로필']]);
  sec('MANAGE', manage());
  sec('SUPPORT', [['/support/guide', '사용 설명서'], ['/support', '운영자 문의']]);
  if (isAdmin()) sec('ADMIN', [['/admin', '전체 공지'], ['/admin/teams', '전체 팀'], ['/admin/users', '전체 인원'], ['/admin/inbox', '소통']]);
  else if (isAdminEmail()) sec('ADMIN', [['/admin/verify', '운영자 인증']]);
  return items;
}

function renderShell() {
  app.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <button class="icon-btn" data-toggle="nav-open" aria-label="메뉴">☰</button>
      <a href="#/" class="logo-sm"><img src="icons/logo-h.png" alt="SSAKA MANAGER"></a>
      <button class="icon-btn" data-toggle="search-open" aria-label="팀 검색">⌕</button>
    </header>
    <aside class="nav">
      <a href="#/" class="logo"><img src="icons/logo-h.png" alt="SSAKA MANAGER"><small>싸카매니저</small></a>
      <div class="team-chip"></div>
      <nav class="nav-list"></nav>
      <div class="me-box"></div>
    </aside>
    <main class="main-col">${auth.demo ? `<div class="demo-bar"><b>체험 모드</b><span>${PERSONAL_DEMO ? '예시 개인 계정 · 가짜 데이터예요' : '예시 팀 · 가짜 데이터예요'}. 바꾼 내용은 이 창을 닫으면 사라져요.</span>${demoLinks()}<a class="btn sm" href="./#/signup">실제로 시작하기</a></div>` : ''}<div id="sys-notice"></div><div id="team-notice"></div><div id="sub-tabs"></div><div id="view"></div>${FOOTER}</main>
    <aside class="search-panel" id="search-panel"></aside>
    <div class="scrim"></div>
  </div>`;
  const loadTeams = social.searchPanel($('#search-panel')); // 팀 목록은 돋보기를 눌렀을 때만 읽음
  $$('[data-toggle]').forEach((b) => (b.onclick = () => { $('.shell').classList.toggle(b.dataset.toggle); if (b.dataset.toggle === 'search-open' && $('.shell').classList.contains('search-open')) loadTeams(); }));
  $('.scrim').onclick = () => $('.shell').classList.remove('nav-open', 'search-open');
  loadBanner($('#sys-notice')); // 운영자 전체 공지
}

// 팀 칸 아래 한 줄 (대표만): 결제 · 무료 제공 · 체험이면 요금제와 남은 날
function planChip() {
  if (!isOwner()) return '';
  const pl = teamPlan();
  if (!['paid', 'comp', 'trial', 'free'].includes(pl.kind) || (pl.kind === 'free' && pl.until === Infinity)) return ''; // free: 1/7까지 무료인 팀만 (베타 중엔 안 보임)
  const nm = (ALL_PLANS.find((p) => p.id === pl.plan) || {}).name || (pl.plan === 'legend' ? '인빈시블' : '');
  const what = pl.kind === 'paid' ? nm || '결제' : pl.kind === 'comp' ? `무료 제공${nm ? ` · ${nm}` : ''}` : pl.kind === 'free' ? '무료 기간' : '무료 체험';
  const d = leftDays(pl.until);
  return `<a class="plan-chip${pl.until !== Infinity && d <= 7 ? ' soon' : ''}" href="#/pay">${esc(what)} · ${pl.until === Infinity ? '평생' : `${new Date(pl.until - 1).getMonth() + 1}/${new Date(pl.until - 1).getDate()}까지 · ${leftText(pl.until)}`}</a>`;
}
function updateShell(path = location.hash.slice(1) || '/') {
  if (!$('.shell')) return;
  const t = state.team;
  $('.team-chip').innerHTML = inTeam()
    ? `<span class="cat">${esc(spaceKind() === 'team' ? t.category : SPACES[spaceKind()].name)}</span><strong>${esc(t.name)}</strong>${teamActive() ? planChip() : '<em>이용기간 만료</em>'}${state.parentLink ? `<small class="pl-chip ${state.parentLink.approved ? 'on' : 'wait'}">${state.parentLink.approved ? '개인 계정 연결됨' : '개인 계정 연결 대기'} · ${esc(state.parentLink.owner)}</small>` : ''}`
    : '<span class="cat">NO TEAM</span><strong>소속 팀 없음</strong>';
  const items = navItems();
  for (const tabs of SUB_TABS()) if (tabs.some(([h]) => h === path)) path = tabs[0][0]; // 묶은 메뉴(성장 · 기록 · 분석)는 그 메뉴 하나로
  // 지금 주소에 가장 길게 맞는 메뉴 하나만 선택 (예: /admin/teams 면 '전체 팀'만, '전체 공지'는 아님)
  const cur = items.flatMap((s) => s.list.map(([h]) => h))
    .filter((h) => path === h || (h !== '/' && path.startsWith(h + '/')))
    .sort((a, b) => b.length - a.length)[0]
    // 메뉴가 하위 주소만 가리킬 때 (분석실 → /analysis/goals): 그 위 주소에서도 선택
    || items.flatMap((s) => s.list.map(([h]) => h)).find((h) => path !== '/' && h.startsWith(path + '/'));
  const secHtml = (s) => `
    <div class="nav-sec"><span>${s.title}</span>
      ${s.list.map(([href, label]) => `<a href="#${href}" class="${href === cur ? 'active' : ''}">${label}</a>`).join('')}
    </div>`;
  const more = items.filter((s) => s.more);
  let open = more.some((s) => s.list.some(([h]) => h === cur));
  try { open ||= localStorage.getItem('ssaka.nav.more') === '1'; } catch { /* */ }
  $('.nav-list').innerHTML = items.filter((s) => !s.more && !['MANAGE', 'SUPPORT', 'ADMIN'].includes(s.title)).map(secHtml).join('')
    + (more.length ? `<div class="nav-more${open ? ' open' : ''}"><button type="button" class="nav-more-btn" data-navmore>${open ? '접기' : '더 보기'}</button><div class="nav-more-in">${more.map((s) => s.list.map(([href, label]) => `<a href="#${href}" class="${href === cur ? 'active' : ''}">${label}</a>`).join('')).join('')}</div></div>` : '')
    + items.filter((s) => !s.more && ['MANAGE', 'SUPPORT', 'ADMIN'].includes(s.title)).map(secHtml).join('');
  $('[data-navmore]')?.addEventListener('click', () => {
    const box = $('.nav-more'); const on = !box.classList.contains('open');
    box.classList.toggle('open', on); $('[data-navmore]').textContent = on ? '접기' : '더 보기';
    try { localStorage.setItem('ssaka.nav.more', on ? '1' : '0'); } catch { /* */ }
  });
  const p = state.profile;
  $('.me-box').innerHTML = `
    <a href="#/me" class="me">${avatar(p.photo, p.name)}<span><strong>${esc(p.name)}</strong><small>${p.parent ? '보호자' : ROLES[p.role]}</small></span></a>
    <span class="me-acts">${installButton('link-btn')}<button class="link-btn" data-logout>로그아웃</button></span>`;
  $('[data-logout]').onclick = () => signOut(auth);
  bindInstall($('.me-box'));
  // 팀 알림 띠: 기능 제한 · 팀 이름 주의
  $('#team-notice').innerHTML = inTeam() && teamRestricted()
    ? '<div class="banner danger">운영자가 이 팀의 기능을 제한했어요. <a href="#/support">운영자에게 문의하기 →</a></div>' : '';
  paint();
}

// 맨 아래 버전을 누르면 업데이트 내역
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-ver]')) return;
  modal(`<span class="eyebrow">UPDATES</span><h2>업데이트 내역 <small class="muted">${versionLabel()}</small></h2>
    <p class="muted small">${FREE_MODE ? '지금은 무료로 시험 운영하는 <b>베타</b>예요. 2027년 1월 1일 정식 출시 때 1.0이 돼요.' : '2027년 1월 1일 정식 서비스를 시작했어요.'}</p>
    <div class="ver-list">${CHANGELOG.map((c) => `<section><div class="ver-h"><b>v${esc(c.ver)}</b><small>${esc(c.date.replace(/-/g, '.'))}</small></div>
      <ul>${c.items.map((x) => (Array.isArray(x) ? `<li class="ver-it"><b>${esc(x[0])}</b><span>${esc(x[1])}</span></li>` : `<li>${esc(x)}</li>`)).join('')}</ul></section>`).join('')}</div>`);
});

// 새 버전이 올라간 뒤 처음 열면 '업데이트 되었어요' 창 (버전마다 한 번 · 처음 온 사람에겐 안 띄움)
let verChecked = false;
function updatePopup() {
  if (verChecked) return null; verChecked = true;
  const K = 'ssaka-seen-ver'; const force = new URLSearchParams(location.search).has('verpop');
  let seen = null; try { seen = localStorage.getItem(K); localStorage.setItem(K, VERSION.no); } catch { return null; }
  if (!force && (!seen || seen === VERSION.no)) return null;
  const cmp = (a, b) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
  const fresh = CHANGELOG.filter((c) => force || cmp(c.ver, seen) > 0).slice(0, force ? 1 : 3);
  if (!fresh.length) return null;
  const m = modal(`<span class="eyebrow">UPDATE</span><h2>업데이트 되었어요 <small class="muted">${versionLabel()}</small></h2>
    <p class="muted small">${seen && !force ? `지난번(v${esc(seen)}) 이후 바뀐 점이에요.` : '새로 바뀐 점이에요.'}</p>
    <div class="ver-list ver-pop">${fresh.map((c) => `<section><div class="ver-h"><b>v${esc(c.ver)}</b><small>${esc(c.date.replace(/-/g, '.'))}</small></div>
      <ul>${c.items.map((x) => (Array.isArray(x) ? `<li class="ver-it"><b>${esc(x[0])}</b><span>${esc(x[1])}</span></li>` : `<li>${esc(x)}</li>`)).join('')}</ul></section>`).join('')}</div>
    <div class="row end ver-acts"><button type="button" class="btn ghost" data-ver>전체 내역</button><button type="button" class="btn" data-ok>확인</button></div>`);
  m.el.querySelector('[data-ok]').onclick = () => m.close();
  m.el.querySelector('[data-ver]').addEventListener('click', () => m.close());
  return m;
}

hooks.route = route;
hooks.updateShell = updateShell;

async function handlePaymentReturn() {
  // 휴대폰: 포트원 결제 화면에서 ?pay=portone&paymentId=…(&code=…&message=…) 로 돌아옴
  const q = new URLSearchParams(location.search);
  if (!q.has('pay')) return;
  history.replaceState(null, '', location.pathname + location.hash);
  // 정기결제 카드 등록: ?pay=billing&billingKey=…(&code=…&message=…)
  if (q.get('pay') === 'billing') {
    if (q.get('code') || !q.get('billingKey')) { toast(`카드 등록이 취소되었거나 실패했습니다. ${q.get('message') || ''}`); return; }
    if (auth.demo) { toast('체험 모드라 카드 등록창까지만 확인했어요.'); return; }
    await onboard.confirmBilling({ billingKey: q.get('billingKey') });
    return;
  }
  if (q.get('code') || !q.get('paymentId')) {
    toast(`결제가 취소되었거나 실패했습니다. ${q.get('message') || ''}`);
    return;
  }
  if (auth.demo) { toast('체험 모드라 결제창까지만 확인했어요 (기간 연장은 실제 사이트에서).'); return; }
  await onboard.confirmPayment({ paymentId: q.get('paymentId') });
}

if (!isConfigured) {
  app.innerHTML = `<div class="setup">
    <h1>SSAKA MANAGER</h1>
    <p>Firebase 설정이 아직 없습니다.</p>
    <p><code>public/js/config.js</code> 의 <code>firebaseConfig</code> 를 Firebase 콘솔 값으로 바꾼 뒤 새로고침하세요.<br>자세한 순서는 <code>README.md</code> 를 참고하세요.</p>
  </div>`;
} else if (['resetPassword', 'verifyEmail'].includes(new URLSearchParams(location.search).get('mode'))) {
  // 인증 메일의 링크로 들어온 경우 — 비밀번호 재설정 / 이메일 인증
  const q = new URLSearchParams(location.search);
  app.innerHTML = '<div class="bare" id="view"></div>' + FOOTER;
  (q.get('mode') === 'resetPassword' ? authPages.resetPage : authPages.verifyEmailPage)($('#view'), q.get('oobCode') || '');
} else {
  let first = true;
  kakaoReturn(); // 카카오에서 돌아왔으면 그 열쇠로 로그인 (주소에서 바로 지움)
  onAuthStateChanged(auth, async (u) => {
    state.user = u;
    if (!u) stopNews();
    await loadContext();
    app.innerHTML = '';
    await route();
    // 결제창에서 돌아왔으면: 화면을 그린 뒤에 승인 (화면이 바뀔 때 창이 닫히지 않게)
    if (first && u) { first = false; await handlePaymentReturn(); }
    const um = updatePopup();
    const next = () => seasonPopup() || gradPopup(); // 새 시즌: 선수는 학년 · 등번호, 팀 대표는 졸업 정리
    if (um) um.onClose = next; else next();
  });
  quotaHooks.isAdmin = isAdmin;
  // 어디서 났든 무료 사용량 초과 오류면 위에 안내 (운영자에게만)
  window.addEventListener('unhandledrejection', (e) => { if (isQuota(e.reason)) quotaNotice(); });
  // 화면 이동(뒤로가기 포함) 전에, 저장 안 한 수정이 있는 화면이면 한 번 물어봄
  let lastHash = location.hash;
  let skipNext = false;
  window.addEventListener('hashchange', () => {
    if (skipNext) { skipNext = false; lastHash = location.hash; return; }
    if (state.leaveGuard?.() && !window.confirm('저장하지 않은 수정 내용이 있어요. 이 화면을 나갈까요?\n\n(나가도 이 컴퓨터에 임시로 보관돼서, 다시 열면 이어서 할 수 있어요)')) {
      skipNext = true;
      location.hash = lastHash; // 원래 화면으로 되돌림
      return;
    }
    lastHash = location.hash;
    route();
  });
}

import { auth, db, doc, getDoc } from './fb.js';
import { ADMIN_EMAILS, FREE_MODE, FREE_UNTIL, TRIAL_DAYS, ALL_PLANS as PLANS } from './config.js';

// 전역 상태: 로그인 사용자, 내 프로필, 소속 팀, 팀 내 내 멤버 문서
export const state = { user: null, profile: null, team: null, member: null, features: {}, cleanup: [], parentLink: null };

export const role = () => state.profile?.role;
export const inTeam = () => !!(state.team && state.member);
export const isCoach = () => inTeam() && state.member.role === 'coach';
// 팀원 = 코치 · 선수 (팀 코드로 들어온 사람은 팀 대표가 승인한 뒤부터)
export const isSquad = () => inTeam() && state.member.approved !== false;
export const waitApproval = () => inTeam() && state.member.approved === false;
// 서비스 운영자 — 운영자 이메일 + 이메일 인증 완료
export const isAdminEmail = () => ADMIN_EMAILS.includes((state.user?.email || '').toLowerCase());
export const isAdmin = () => isAdminEmail() && !!state.user?.emailVerified;
export const isOwner = () => !!(state.team && state.user && state.team.ownerUid === state.user.uid);
// 운영자 무료 제공: compUntil 이 없으면 평생
// 운영자가 기능을 막은 팀 (운영자가 풀 때까지)
export const teamRestricted = () => state.team?.restricted === true;
export const compActive = (t) => t?.comp === true && (!t.compUntil || t.compUntil.toMillis() > Date.now());
// 체험 모드에서 주소 끝에 ?expired=1 → '이용기간이 끝난 팀'으로 미리 보기 (실제 사이트엔 영향 없음)
export const previewExpired = () => !!auth.demo && /[?&]expired=1/.test(location.search);
// 지금 결제 없이 모두 무료인지 (미리 보기 중엔 아님)
export const previewTrial = () => !!auth.demo && /[?&]trial=1/.test(location.search); // 체험 모드: 무료 체험 중 화면 미리 보기
export const freeMode = () => FREE_MODE && !previewExpired() && !previewTrial();
const ms = (v) => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : v ? +new Date(v) : 0);
// 이 팀이 지금 무엇으로 쓰는지 · 언제까지 (until: 밀리초, 평생이면 Infinity)
//  paid 결제 · comp 운영자 무료 제공 · trial 새 팀 무료 체험 · free 유료 전환 전에 만든 팀 · none 결제 필요
export function teamPlan(t = state.team) {
  if (!t) return { kind: 'none', until: 0 };
  if (previewExpired()) return { kind: 'none', until: Date.now() - 3 * 864e5, plan: 'rising' };
  if (previewTrial()) return { kind: 'trial', until: Date.now() + 10 * 864e5 };
  const now = Date.now();
  const paid = ms(t.paidUntil);
  if (paid > now) return { kind: 'paid', until: paid, plan: t.plan || '', cycle: t.planCycle || '' };
  if (compActive(t)) return { kind: 'comp', until: t.compUntil ? ms(t.compUntil) : Infinity, plan: t.compPlan || '' }; // compPlan: 운영자가 고른 요금제 (그 인원으로 무료)
  if (freeMode()) return { kind: 'free', until: Infinity }; // 베타: 모든 팀 무료
  if (t.free === true) { const u = +new Date(FREE_UNTIL); if (u > now) return { kind: 'free', until: u }; }
  if (t.trial === true) { const u = trialEnd(t); if (u > now || !t.createdAt) return { kind: 'trial', until: t.createdAt ? u : now + TRIAL_DAYS * 864e5 }; }
  return { kind: 'none', until: paid || 0, plan: t.plan || '' };
}
// 남은 날 (달력 기준 · 모든 화면 같은 계산): 마지막 날이 오늘이면 0, 내일이면 1 … · 지났으면 음수
export function leftDays(until) {
  if (!Number.isFinite(until)) return Infinity;
  return Math.round((kstDayStart(until - 1) - kstDayStart(Date.now())) / 864e5);
}
export const leftText = (until) => { const n = leftDays(until); return n === Infinity ? '평생' : n < 0 ? '끝남' : n === 0 ? '오늘까지' : `${n}일 남음`; };
// 지금 결제하면 이용기간이 시작되는 때 — 남은 결제 기간 · 무료 기간(1/7까지) · 체험 뒤에 이어서 (api/pay.py 와 같게)
// 한국 시간 기준 날짜 계산 (기기 시간대가 달라도 같게) — api/pay.py _start_of_day · _add_months 와 같은 계산
const KST = 9 * 3600e3;
export const kstDayStart = (x) => { const d = new Date(x + KST); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - KST; };
export function addMonthsKst(x, months) {
  const d = new Date(x + KST); const y = d.getUTCFullYear(); const m0 = d.getUTCMonth() + months; const day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
  return day > last ? Date.UTC(y, m0, last) - KST + 864e5 : Date.UTC(y, m0, day) - KST;
}
const trialEnd = (t) => kstDayStart(ms(t.createdAt)) + TRIAL_DAYS * 864e5; // 만든 날 포함 14일 (그 다음 날 0시에 끝)
export function payStart(t = state.team) {
  const now = Date.now(); let b = Math.max(now, ms(t?.paidUntil));
  if (t?.free === true && now < +new Date(FREE_UNTIL)) b = Math.max(b, +new Date(FREE_UNTIL));
  if (t?.trial === true && t.createdAt) b = Math.max(b, trialEnd(t));
  return b <= now ? kstDayStart(now) : kstDayStart(b - 1) + 864e5; // 오늘부터 · 또는 남은 기간이 끝난 다음 날 0시부터
}
// 결제하면 이용기간 [시작, 끝) — 끝은 그 다음 날 0시 (화면엔 끝 - 1 의 날짜까지로)
export const payPeriod = (t, months) => { const a = payStart(t); return [a, addMonthsKst(a, months)]; };
// 요금제 인원 (승인된 팀원 기준) — 결제한 팀만 제한 · 베타 무료 · 체험 · 운영자 무료 제공은 제한 없음
// 공간 종류: 팀(기본) · 지도자 계정(gaffer · 지도자 혼자, 가퍼 요금제) · 개인 계정(personal · 보호자 1 + 선수 1)
// 지도자 계정 · 개인은 팀 검색 · 팀 대화 목록에 안 나옴 (만들 때 hidden). 속 구조는 팀과 같음 (규칙 · 결제 그대로)
export const SPACES = {
  team: { name: '팀', code: '팀 코드', owner: '팀 대표' },
  gaffer: { name: '지도자 계정', code: '지도자 코드', owner: '지도자' },
  personal: { name: '개인 계정', code: '보호자 코드', owner: '보호자' },
};
export const spaceKind = (t = state.team) => (t?.kind && SPACES[t.kind] ? t.kind : 'team');
export const isPersonal = (t = state.team) => spaceKind(t) === 'personal';
// 역할 이름: 개인 공간에선 지도자 자리 = 보호자
export const roleName = (r, t = state.team) => (r === 'coach' ? (isPersonal(t) ? '보호자' : '코치') : '선수');
export function seatLimit(t = state.team) {
  if (isPersonal(t)) return { player: 1, coach: 1, name: SPACES.personal.name };
  const p = teamPlan(t);
  const pl = (p.kind === 'paid' || p.kind === 'comp') && PLANS.find((x) => x.id === p.plan);
  return pl ? { player: pl.players, coach: pl.coaches, name: pl.name } : null;
}
// 이용 가능: 결제 기간 안 · 운영자 무료 제공 · 새 팀 체험 14일 · 예전 팀 무료 기간
export const teamActive = () => !!state.team && teamPlan().kind !== 'none';
export const teamPath = (...p) => ['teams', state.team.id, ...p].join('/');

// app.js 가 채워 넣는 훅 (순환 import 방지)
export const hooks = { route: () => {}, updateShell: () => {} };

export const go = (path) => {
  if (location.hash === '#' + path) hooks.route();
  else location.hash = '#' + path;
};

export async function loadContext() {
  const u = state.user;
  state.profile = state.team = state.member = state.parentLink = null;
  state.features = {};
  if (!u) return;
  const p = await getDoc(doc(db, 'users', u.uid));
  state.profile = p.exists() ? { id: p.id, ...p.data() } : null;
  const teamId = state.profile?.teamId;
  if (!teamId) return;
  // 팀 · 내 멤버 정보 · 추가 기능 · 보호자 연결을 한꺼번에 (하나씩 기다리지 않게 — 첫 화면이 빨리 뜸)
  const [t, m, f] = await Promise.all([
    getDoc(doc(db, 'teams', teamId)),
    getDoc(doc(db, 'teams', teamId, 'members', u.uid)).catch(() => null),
    getDoc(doc(db, 'system', 'features')).catch(() => null), // 운영자가 이 팀에만 켜 준 추가 기능
    loadParentLink(),
  ]);
  if (!t.exists()) { state.parentLink = null; return; }
  state.team = { id: t.id, ...t.data() };
  state.member = m?.exists() ? { id: m.id, ...m.data() } : null;
  try { state.features = f?.data()?.teams?.[teamId] || {}; } catch { state.features = {}; }
}
// 듀얼: 클럽 팀 선수가 보호자 코드로 '개인 계정'에도 연결 (소속 팀은 그대로) — users.parentSpace = 보호자 공간 id
//  { id, name(공간 이름), owner(보호자 이름), approved } · 승인되면 내가 쓴 일지가 보호자 공간에도 같이 저장됨
export async function loadParentLink() {
  state.parentLink = null;
  const sp = state.profile?.parentSpace;
  if (!sp || sp === state.profile?.teamId || !state.user) return;
  try {
    const [t, m] = await Promise.all([getDoc(doc(db, 'teams', sp)), getDoc(doc(db, 'teams', sp, 'members', state.user.uid))]);
    if (t.exists() && m.exists()) state.parentLink = { id: sp, name: t.data().name || '', owner: t.data().ownerName || '보호자', approved: m.data().approved !== false };
  } catch { /* 연결 정보를 못 읽어도 팀은 그대로 */ }
}
export const parentLinked = () => (state.parentLink?.approved ? state.parentLink : null);
// 3.0 기능(proto3)은 2026-10-29부터 모든 팀에 켬 — 다른 기능 스위치는 그대로 팀마다
export const hasFeature = (k) => k === 'proto3' || !!state.features?.[k];
// 운영자가 방금 켠 기능도 바로 보이도록 (오늘 기록 · 일지검사 들어갈 때 다시 읽음)
export async function refreshFeatures() {
  if (!state.team) return;
  try { state.features = (await getDoc(doc(db, 'system', 'features'))).data()?.teams?.[state.team.id] || {}; } catch { /* 그대로 */ }
}

// 등번호는 해(시즌)마다 바뀔 수 있음 — 바뀔 때마다 numbers: [{ no, from: 'YYYY-MM-DD' }] 로 남겨서
// 지난 경기 · 영상은 그 날짜의 번호로 봄 (기록은 모두 UID로 이어져 있어 번호가 바뀌어도 기록은 그대로)
const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function numberAt(m, date) {
  const h = m?.numbers || [];
  if (!date || !h.length) return m?.number || '';
  const x = h.filter((e) => (e.from || '') <= String(date)).pop();
  return x ? x.no : '';
}
export function nextNumbers(prev, no) {
  const h = [...(prev?.numbers || [])];
  const old = h.length ? h[h.length - 1].no : prev?.number || '';
  if (String(old || '') === String(no || '')) return h.length ? h : null;
  if (!h.length && old) h.push({ no: String(old), from: '' }); // 처음 바꿀 때: 그 전 번호는 처음부터 쓰던 것
  const today = ymd();
  if (h.length && h[h.length - 1].from === today) h.pop(); // 같은 날 여러 번 바꾸면 마지막 것만
  h.push({ no: String(no || ''), from: today });
  return h;
}

// 프로필 변경 시 팀 멤버 문서(공개 프로필)에도 반영할 필드
export const publicProfile = (p) => ({
  name: p.name || '', photo: p.photo || '', position: p.position || '', number: p.number || '', ...(p.numbers ? { numbers: p.numbers } : {}), ...(p.numYear ? { numYear: p.numYear } : {}),
  grade: p.grade || '', ...(p.gradeYear ? { gradeYear: p.gradeYear } : {}),
  height: p.height || '', weight: p.weight || '', foot: p.foot || '', birthYear: p.birthYear || '', affiliation: p.affiliation || '',
  // 지도자
  coachTitle: p.coachTitle || '', duty: p.duty || '', licenses: p.licenses || '', licenseEtc: p.licenseEtc || '',
  school: p.school || '', career: p.career || '',
});

// ───────── 시즌 — 날짜는 그대로, '몇 시즌'만 팀이 정함 ─────────
// team.seasonStarts = { '2027': '2026-12-03' } : 코치가 [다음 시즌으로 넘기기]를 누른 날부터 2027 시즌
// 그런 기록이 없으면 그 해 달력 연도가 시즌 (예전과 같음)
export function seasonOf(date, t = state.team) {
  const d = String(date || '').slice(0, 10); if (!/^\d{4}/.test(d)) return '';
  let y = +d.slice(0, 4);
  Object.entries(t?.seasonStarts || {}).forEach(([k, v]) => { if (v && String(v) <= d && +k > y) y = +k; });
  return String(y);
}
export const curSeason = (t = state.team) => seasonOf(ymd(), t);
// 고르기 목록: 기록에 있는 시즌 + 지금 시즌 (새 시즌은 기록이 없어도 맨 앞에)
export const seasonList = (dates, t = state.team) => [...new Set([curSeason(t), ...dates.map((d) => seasonOf(d, t))].filter(Boolean))].sort().reverse();
// 한 시즌의 첫날 · 끝날 (YYYY-MM-DD)
export function seasonSpan(y, t = state.team) {
  const st = t?.seasonStarts || {}; y = +y;
  const prevDay = (d) => { const x = new Date(`${d}T00:00`); x.setDate(x.getDate() - 1); return ymd(x); };
  return [st[y] || `${y}-01-01`, st[y + 1] ? prevDay(st[y + 1]) : `${y}-12-31`];
}

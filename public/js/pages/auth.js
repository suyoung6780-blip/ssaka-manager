import {
  auth, db, doc, setDoc, getDoc, deleteDoc, serverTimestamp, writeBatch,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, signOut,
  verifyPasswordResetCode, confirmPasswordReset, applyActionCode, sendEmailVerification,
} from '../fb.js';
import { esc, toast, fail, formData, options, POSITIONS, ROLES, resizeImage, avatar, modal, emailKey, fmtDate } from '../ui.js';
import { state, loadContext, go, hooks } from '../store.js';
import { FREE_MODE, EMAIL_VERIFY_FROM } from '../config.js';
import { agreeFields, bindAgree, agreeData } from './privacy.js';
import { installButton, bindInstall } from '../install.js';
import { socialButtons, bindSocial } from '../social.js';

// 회원가입 안내: 계정 유형 · 팀이 만들어지는 방식 · 역할별 권한
const Y = '<span class="ok">✔</span>', N = '<span class="no">—</span>';
const GUIDE_ROWS = [
  [FREE_MODE ? '팀 만들기 · 팀 코드 · 팀 설정 · 팀원 관리' : '팀 만들기 · 결제 · 팀 설정 · 팀원 관리', Y, N, N],
  ['게임모델 · 훈련장 · 영상룸 · 미팅룸 · 기록실 · 분석실', '작성', '작성', '보기'],
  ['공지사항 · 스케줄 · 비고', '작성', '작성', '보기'],
  ['훈련 노트 (코치 전용)', Y, Y, N],
  ['오늘 기록 · 개인 목표 · 일지 질문', Y, Y, '본인 것'],
  ['팀 목표 · 일지검사 · 질문 답변', Y, Y, N],
];

export function accountGuide() {
  const m = modal(`
    <div class="guide">
      <span class="eyebrow">ACCOUNT GUIDE</span>
      <h2>계정은 이렇게 이루어져요</h2>
      <p class="muted">회원가입 때 <strong>지도자</strong> · <strong>선수</strong> · <strong>보호자</strong> 중 하나를 고릅니다. 팀은 지도자가, 개인 계정은 보호자가 만들어요.</p>
      <ol class="guide-steps">
        <li><strong>지도자</strong>가 가입 → <b>팀 만들기</b>${FREE_MODE ? '' : ' → 결제'}<small>10자리 팀 코드가 바로 발급되고, 만든 지도자가 <b>팀 대표</b>가 됩니다.</small></li>
        <li><strong>지도자 혼자</strong> 쓰려면 → <b>지도자 계정</b> 만들기<small>선수 없이 나 혼자 작전판 · 훈련 프로그램 · 영상룸을 써요. 다른 사람은 들어올 수 없어요.</small></li>
        <li><strong>다른 지도자 · 선수</strong>가 가입 → <b>팀 코드 입력</b><small>팀 대표에게 받은 코드로 팀에 들어옵니다.</small></li>
        <li><strong>보호자</strong>가 가입 → <b>개인 계정</b> 만들기<small>보호자 코드가 나와요. 선수는 선수 계정으로 가입해서 그 코드를 넣으면 연결돼요. (팀 검색에는 안 나와요)</small></li>
      </ol>
      <h3>역할별 권한</h3>
      <div class="guide-table"><table class="tbl">
        <thead><tr><th></th><th>팀 대표</th><th>지도자</th><th>선수</th></tr></thead>
        <tbody>${GUIDE_ROWS.map(([k, ...v]) => `<tr><td>${k}</td>${v.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>
      <p class="muted small">다른 팀에는 팀 이름 · 대표 지도자 이름만 보이고, 선수단과 팀 안의 내용은 볼 수 없습니다.</p>
      <div class="row end"><button class="btn" data-ok>확인했어요</button></div>
    </div>`, { wide: true });
  m.el.querySelector('[data-ok]').onclick = m.close;
  return m;
}

// 가입 전에 둘러보기: 가짜 데이터로 도는 체험 페이지 (실제 데이터는 안 건드림)
const tryDemo = () => (auth.demo ? '' : `<div class="card try-demo"><div><b>가입 전에 먼저 둘러보세요</b><small>예시 팀으로 모든 기능을 써 볼 수 있어요 · 실제 데이터는 저장되지 않아요</small></div>
  <div class="row"><a class="btn" href="demo.html">지도자로 체험해 보기</a><a class="btn ghost" href="demo.html?as=player">선수로 체험해 보기</a><a class="btn ghost" href="demo.html?space=personal">개인 계정(보호자)으로 체험해 보기</a></div></div>`);
const brand = `<div class="brand"><img src="icons/logo-full.png" alt="SSAKA MANAGER · FOOTBALL TEAM MANAGEMENT PLATFORM"><small>축구팀을 위한 매니지먼트 플랫폼</small></div>`;

export function login(el) {
  el.innerHTML = `${brand}
  <form class="card auth-card">
    <h2>로그인</h2>
    ${socialButtons('login')}
    ${auth.demo ? '<p class="muted small">데모 계정: 코치 <b>c@x.com</b> / <b>coach123</b> · 선수 <b>p@x.com</b> / <b>player123</b> — 직접 가입한 계정도 됩니다.</p>' : ''}
    <label>이메일 (아이디)<input name="email" type="email" required autocomplete="email"></label>
    <label>비밀번호<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn full">로그인</button>
    <div class="expel-note" data-expel hidden></div>
    <div class="row between small">
      <span><button type="button" class="link-btn" data-findid>아이디 찾기</button> <span class="muted">·</span> <button type="button" class="link-btn" data-reset>비밀번호 찾기</button></span>
      <a href="#/signup">회원가입 →</a>
    </div>
    <p class="center small"><a href="#/terms" class="muted">이용약관</a> <span class="muted">·</span> <a href="#/privacy" class="muted">개인정보 처리방침</a></p>
  </form>
  ${tryDemo()}
  <p class="center install-line">${installButton('btn ghost sm')}</p>`;
  bindInstall(el);
  bindSocial(el);
  const form = el.querySelector('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const { email, password } = formData(form);
    const note = el.querySelector('[data-expel]');
    note.hidden = true;
    try { await signInWithEmailAndPassword(auth, email, password); } catch (err) {
      // 운영자가 내보낸 계정이면: 이유와 함께 '다시 회원가입' 안내
      if (['auth/user-not-found', 'auth/invalid-credential', 'auth/invalid-login-credentials', 'auth/wrong-password'].includes(err?.code)) {
        try {
          const x = await getDoc(doc(db, 'expelled', await emailKey(email)));
          if (x.exists()) {
            const d = x.data();
            note.innerHTML = `<b>이 계정은 운영자가 정리했어요</b>
              <p>${d.at ? `${esc(fmtDate(d.at))}에 ` : ''}운영자가 이 이메일의 계정을 지웠어요. 그래서 지금은 로그인할 수 없어요.</p>
              ${d.reason ? `<div class="expel-why"><span>이유</span><p>${esc(d.reason).replace(/\n/g, '<br>')}</p></div>` : ''}
              <p>같은 이메일로 <b>다시 회원가입</b>하면 처음부터 이용할 수 있어요. ${d.reason ? '위 이유를 확인하고 바르게 가입해 주세요.' : ''}</p>
              <a class="btn full" href="#/signup">다시 회원가입하기</a>`;
            note.hidden = false;
            return;
          }
        } catch { /* 안내를 못 읽으면 보통 오류로 */ }
      }
      fail(err);
    }
  };
  el.querySelector('[data-findid]').onclick = () => findId((email) => { if (email) form.email.value = email; });
  el.querySelector('[data-reset]').onclick = async () => {
    const email = form.email.value.trim();
    if (!email) { form.email.focus(); return toast('위에 가입한 이메일을 먼저 입력하세요.'); }
    await sendReset(email);
  };
}

export function signup(el) {
  el.innerHTML = `${brand}
  <form class="card auth-card">
    <h2>회원가입</h2>
    <div class="signup-rule"><b>가입 전에 꼭 확인해 주세요</b>
      <ul><li><b>성명</b>은 실명(성과 이름)으로 정확하게</li><li><b>팀 이름</b>은 실제 팀 이름 그대로 (예: 블랙 FC U15, 한빛초 축구부)</li></ul>
      <p>별명 · 줄임말 · 알아볼 수 없는 이름으로 가입하면 운영자 확인 뒤 <b>이용이 제한될 수 있어요.</b></p></div>
    ${socialButtons('signup')}
    <label>이메일 <small class="muted">(로그인 아이디로 쓰여요)</small><input name="email" type="email" required autocomplete="email" placeholder="example@naver.com"></label>
    <p class="muted small field-hint">이메일이 없는 선수는 부모님 이메일로 가입해도 돼요. 비밀번호를 잊으면 이 이메일로 재설정 링크가 갑니다.</p>
    <div class="field-error" data-dup hidden>이미 가입된 이메일이에요. 이 이메일로 로그인하거나, 비밀번호가 기억나지 않으면 재설정 메일을 받으세요.
      <div class="row"><a class="btn sm" href="#/login">로그인하기</a><button type="button" class="btn ghost sm" data-reset>비밀번호 재설정 메일 받기</button></div></div>
    <label>비밀번호 (6자 이상)<input name="password" type="password" minlength="6" required autocomplete="new-password"></label>
    <label>비밀번호 확인<input name="password2" type="password" minlength="6" required autocomplete="new-password"></label>
    <button class="btn full">다음 — 내 정보 적기</button>
    <div class="row between small"><button type="button" class="link-btn" data-guide>계정 유형 · 권한 안내</button><a href="#/login">이미 계정이 있어요</a></div>
    <p class="center small"><a href="#/terms" class="muted">이용약관</a> <span class="muted">·</span> <a href="#/privacy" class="muted">개인정보 처리방침</a></p>
  </form>
  ${tryDemo()}
  <p class="center install-line">${installButton('btn ghost sm')}</p>`;
  bindInstall(el);
  bindSocial(el);
  const form = el.querySelector('form');
  el.querySelector('[data-guide]').onclick = accountGuide;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const { email, password, password2 } = formData(form);
    if (password !== password2) return toast('비밀번호가 일치하지 않습니다.');
    dup.hidden = true;
    try {
      await createUserWithEmailAndPassword(auth, email, password);
      // 예전에 내보낸 계정이면 안내 기록은 지움 (다시 가입했으니)
      emailKey(email).then((k) => deleteDoc(doc(db, 'expelled', k))).catch(() => {});
      sendVerify(true);
    } catch (err) {
      // 같은 이메일로 이미 가입된 경우: 칸 바로 아래에 안내 + 로그인 / 재설정 바로가기
      if (err?.code === 'auth/email-already-in-use') { dup.hidden = false; form.email.focus(); return; }
      fail(err);
    }
  };
  const dup = form.querySelector('[data-dup]');
  form.email.oninput = () => { dup.hidden = true; };
  dup.querySelector('[data-reset]').onclick = async () => {
    await sendReset(form.email.value.trim());
  };
}

// 개인계정 — 공통(사진 · 이름 · 계정 유형) + 선수용 / 지도자용 항목
export const COACH_TITLES = ['감독', '수석코치', '코치', '골키퍼 코치', '피지컬 코치', '전력분석관', '트레이너'];
export const LICENSES = ['KFA P급', 'KFA A급', 'KFA B급', 'KFA C급', 'KFA D급', 'GK 1급', 'GK 2급', 'GK 3급'];

const playerFields = (p) => `
    <div class="grid2">
      <label>키 (cm)<input name="height" type="number" min="80" max="230" value="${esc(p.height || '')}"></label>
      <label>몸무게 (kg)<input name="weight" type="number" min="15" max="150" value="${esc(p.weight || '')}"></label>
      <label>포지션<select name="position"><option value="">-</option>${options(POSITIONS, p.position)}</select></label>
      <label>등번호<input name="number" type="number" min="0" max="99" value="${esc(p.number || '')}"></label>
      <label>주발<select name="foot">${options([['', '-'], ['R', '오른발'], ['L', '왼발'], ['B', '양발']], p.foot)}</select></label>
      <label>학년<select name="grade"><option value="">-</option>${['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3', '대학', '성인'].map((g) => `<option ${g === p.grade ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
      <label>출생연도<input name="birthYear" type="number" min="1940" max="2025" value="${esc(p.birthYear || '')}"></label>
    </div>
    <label>소속 <small class="muted">(학교 · 학년 · 클럽)</small><input name="affiliation" maxlength="40" placeholder="예) OO초등학교 6학년, OO중 축구부" value="${esc(p.affiliation || '')}"></label>
    <label>소개<textarea name="bio" rows="2" maxlength="200">${esc(p.bio || '')}</textarea></label>`;

const coachFields = (p) => {
  const has = new Set((p.licenses || '').split(',').map((x) => x.trim()).filter(Boolean));
  return `
    <div class="grid2">
      <label>직책<select name="coachTitle">${options([['', '선택'], ...COACH_TITLES], p.coachTitle)}</select></label>
      <label>담당 <small class="muted">(학년 · 파트)</small><input name="duty" maxlength="30" placeholder="예) U12 담당, 공격 파트" value="${esc(p.duty || '')}"></label>
    </div>
    <fieldset><legend>자격증</legend>
      <div class="pick-chips">${LICENSES.map((l) => `<label><input type="checkbox" name="licenses" value="${l}" ${has.has(l) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <input name="licenseEtc" maxlength="60" placeholder="그 외 자격증 — 예) 생활스포츠지도사 2급, AFC 피트니스" value="${esc(p.licenseEtc || '')}">
    </fieldset>
    <label>출신학교<input name="school" maxlength="60" placeholder="예) OO중 - OO고 - OO대" value="${esc(p.school || '')}"></label>
    <label>지도 경력<textarea name="career" rows="2" maxlength="300" placeholder="예) 2019~2022 OO FC U12 코치&#10;2023~ OO FC U15 수석코치">${esc(p.career || '')}</textarea></label>`;
};

export function profileFields(p = {}, { withRole = false } = {}) {
  const r = p.parent ? 'parent' : p.role || 'player';
  return `
    <div class="photo-pick">
      <span data-preview>${avatar(p.photo, p.name || '?', 'xl')}</span>
      <label class="btn ghost sm">사진 선택<input type="file" accept="image/*" hidden data-photo></label>
      <button type="button" class="link-btn small" data-nophoto ${p.photo ? '' : 'hidden'}>기본 이미지로</button>
      <input type="hidden" name="photo" value="${esc(p.photo || '')}">
    </div>
    ${withRole ? `
    <fieldset class="role-pick"><legend>계정 유형</legend>
      ${Object.entries(ROLES).map(([k, v]) => `
        <label class="radio-card"><input type="radio" name="role" value="${k}" ${k === r ? 'checked' : ''}>
          <strong>${k === 'coach' ? '지도자 (코치)' : v}</strong><small>${{ coach: '팀 만들기(또는 혼자 쓰는 지도자 계정) · 훈련 · 공지 작성 · 일지검사 · 영상룸', player: '팀 코드로 입장 · 오늘 기록 · 개인 목표' }[k]}</small>
        </label>`).join('')}
        <label class="radio-card"><input type="radio" name="role" value="parent" ${r === 'parent' ? 'checked' : ''}>
          <strong>보호자</strong><small>개인 계정 만들기 · 선수 영상 편집 · 선수 기록 관리 (선수는 자기 선수 계정으로 보호자 코드를 넣어 연결 · 클럽 팀이 있어도 그대로)</small>
        </label>
      <button type="button" class="link-btn small guide-link" data-guide>어떤 계정을 골라야 하나요? 권한 보기</button>
    </fieldset>` : ''}
    <label>이름 ${withRole ? '<small class="muted">(실명)</small>' : ''}<input name="name" required maxlength="20" value="${esc(p.name || '')}" ${withRole ? 'placeholder="예) 홍길동 — 별명 · 이니셜 말고 실명"' : ''}></label>
    ${withRole ? '<p class="name-note real">실명(성과 이름)을 정확하게 적어 주세요. <b>별명 · 이니셜 · 알아볼 수 없는 이름</b>은 팀 승인이 안 되거나 <b>이용이 제한될 수 있어요.</b></p>' : ''}
    ${withRole
      ? `<div data-for="player" ${r === 'player' ? '' : 'hidden'}>${playerFields(p)}</div><div data-for="coach" ${r === 'coach' ? '' : 'hidden'}>${coachFields(p)}</div><div data-for="parent" ${r === 'parent' ? '' : 'hidden'}><p class="muted small">가입한 뒤 <b>개인 계정</b>을 만들면 보호자 코드가 나와요. 선수는 선수 계정으로 가입해서 그 코드를 넣으면 연결돼요.</p></div>`
      : r === 'parent' ? '' : r === 'coach' ? coachFields(p) : playerFields(p)}`;
}

// 계정 유형을 바꾸면 해당 항목만 보이게 (숨긴 칸은 제출되지 않음)
export function bindRoleFields(form) {
  const sync = () => {
    const r = form.querySelector('[name=role]:checked')?.value;
    form.querySelectorAll('[data-for]').forEach((box) => {
      box.hidden = box.dataset.for !== r;
      box.querySelectorAll('input, select, textarea').forEach((i) => (i.disabled = box.hidden));
    });
  };
  form.querySelectorAll('[name=role]').forEach((i) => (i.onchange = sync));
  sync();
}

// 폼 → 프로필 데이터 (자격증 체크박스는 여러 개라 따로 모음)
export function profileData(form) {
  const d = formData(form);
  if (form.querySelector('[name=licenses]:not(:disabled)')) {
    d.licenses = new FormData(form).getAll('licenses').join(', ');
  }
  return d;
}

export function bindPhoto(form) {
  form.querySelector('[data-photo]').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const url = await resizeImage(f);
    form.photo.value = url;
    form.querySelector('[data-preview]').innerHTML = avatar(url, '', 'xl');
    form.querySelector('[data-nophoto]').hidden = false;
    e.target.value = '';
  };
  // 사진 지우고 기본 이미지(이름 첫 글자)로 — 저장을 눌러야 반영
  form.querySelector('[data-nophoto]').onclick = (e) => {
    form.photo.value = '';
    form.querySelector('[data-preview]').innerHTML = avatar('', form.name?.value || state.profile?.name || '?', 'xl');
    e.target.hidden = true;
  };
}

export function completeProfile(el) {
  el.innerHTML = `${brand}
  <form class="card auth-card wide">
    <h2>개인계정 만들기</h2>
    <p class="muted small">${esc(state.user.email)}</p>
    ${profileFields({ name: state.user.displayName || '' }, { withRole: true })}
    ${agreeFields()}
    <button class="btn full">시작하기</button>
    <button type="button" class="link-btn small" data-out>다른 계정으로 로그인</button>
  </form>`;
  const form = el.querySelector('form');
  bindPhoto(form);
  bindAgree(form);
  bindRoleFields(form);
  el.querySelector('[data-out]').onclick = () => signOut(auth);
  el.querySelector('[data-guide]').onclick = accountGuide;
  accountGuide(); // 계정 유형을 고르기 전에 한 번 보여주기
  form.onsubmit = async (e) => {
    e.preventDefault();
    const d = agreeData(profileData(form));
    if (d.role === 'parent') { d.role = 'coach'; d.parent = true; } // 보호자 = 지도자 자리 (개인 공간의 주인) · 화면에서는 '보호자'로
    try {
      const b = writeBatch(db);
      b.set(doc(db, 'users', state.user.uid), { ...d, email: state.user.email, teamId: null, createdAt: serverTimestamp() });
      // 만 14세 미만: 보호자 동의 링크용 기록 (보호자가 링크에서 동의하면 status = agreed)
      if (d.under14) b.set(doc(db, 'consents', d.consentToken), { uid: state.user.uid, childName: d.name, status: 'pending', createdAt: serverTimestamp() });
      await b.commit();
      await loadContext();
      go(d.under14 ? '/' : d.role === 'player' ? '/team/join' : d.parent ? '/team/new' : '/');
    } catch (err) { fail(err); }
  };
}

// ───────── 아이디(가입 이메일) 찾기 ─────────
// 이름 + 팀 코드(10자리) → 서버가 맞는 사람의 이메일을 일부 가려서 + 가입 방법(이메일 · 카카오 · 구글) (api/find_id.py)
const HOW = { kakao: ['카카오로 가입했어요', '로그인 화면의 [카카오로 시작하기]를 눌러요'], google: ['구글로 가입했어요', '로그인 화면의 [Google로 시작하기]를 눌러요'], email: ['이메일로 가입했어요', '아래 이메일로 로그인해요 · 비밀번호를 잊었으면 [비밀번호 찾기]'] };
export function findId(done) {
  const m = modal(`<span class="eyebrow">FIND ID</span><h2>아이디 찾기</h2>
    <p class="muted small">싸카매니저는 <b>가입한 이메일이 아이디</b>예요. 팀에 들어갈 때 쓴 <b>이름</b>과 <b>팀 코드</b>를 넣으면 가입한 이메일을 알려 드려요.</p>
    <form class="stack" data-fid>
      <label>이름 <small class="muted">(팀에서 쓰는 이름 그대로)</small><input name="name" required maxlength="20" autocomplete="name"></label>
      <label>팀 코드 <small class="muted">(10자리 · 처음 팀에 들어갈 때 받은 코드)</small><input name="code" required maxlength="10" autocapitalize="off" autocomplete="off" placeholder="예) Xk7mQ2pR9a"></label>
      <button class="btn full">찾기</button>
    </form>
    <div data-fid-out></div>
    <details class="fid-help"><summary>팀 코드를 모르면?</summary>
      <ol class="guide-steps">
        <li><b>팀 코치님께 물어보세요</b><small>코치님 화면 › <b>락커룸</b> 위에 [팀 코드 복사] 버튼이 있어요. 처음 받은 <b>초대 메시지</b>(카톡 등)에도 적혀 있어요.</small></li>
        <li><b>그래도 안 되면 운영자에게</b><small><a href="mailto:suyoung6780@gmail.com?subject=${encodeURIComponent('[싸카매니저] 아이디 찾기')}">suyoung6780@gmail.com</a> 으로 이름 · 팀 이름 · 가입한 때를 보내 주시면 확인해서 알려 드려요.</small></li>
        <li><b>아직 팀에 안 들어갔다면</b><small>쓰던 이메일들로 [비밀번호 찾기]를 해 보세요 — 가입한 이메일이면 재설정 메일이 와요.</small></li>
      </ol></details>`);
  const f = m.el.querySelector('[data-fid]'); const out = m.el.querySelector('[data-fid-out]');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const name = f.name.value.trim(); const code = f.code.value.trim();
    if (!/^[A-Za-z0-9]{10}$/.test(code)) { f.code.focus(); return toast('팀 코드 10자리(영문 · 숫자)를 확인해 주세요.'); }
    const b = f.querySelector('.btn'); b.disabled = true; b.textContent = '찾는 중…';
    try {
      const r = await fetch('/api/find_id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, code }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.message || '지금은 찾을 수 없어요. 잠시 후 다시 해 주세요.');
      out.innerHTML = j.found.length ? `<div class="fid-res">${j.found.map((x) => `<div class="fid-row"><b>${esc(x.email || '이메일 없음')}</b><span>${esc((HOW[x.how] || ['', ''])[0])}</span><small class="muted">${esc((HOW[x.how] || ['', '로그인 화면에서 같은 방법으로 로그인해요'])[1])}</small></div>`).join('')}</div>
          <p class="muted small">개인정보 보호를 위해 이메일 일부를 가렸어요.</p>`
        : '<p class="plan-alert">맞는 계정을 찾지 못했어요. 이름(띄어쓰기까지)과 팀 코드를 다시 확인해 주세요. 계속 안 되면 아래 [팀 코드를 모르면?]을 봐 주세요.</p>';
    } catch (err) { fail(err); } finally { b.disabled = false; b.textContent = '찾기'; }
  };
  done?.();
  return m;
}

// ───────── 비밀번호 재설정 ─────────
// 1) 메일 보내기: Firebase 가 그 이메일로 재설정 링크를 보냄 (무료)
export async function sendReset(email) {
  try {
    await sendPasswordResetEmail(auth, email, { url: location.origin + location.pathname });
  } catch (err) { fail(err); return false; }
  const m = modal(`<span class="eyebrow">PASSWORD RESET</span><h2>메일을 보냈어요</h2>
    <p><strong>${esc(email)}</strong> 로 비밀번호 재설정 링크를 보냈습니다.</p>
    <ol class="guide-steps">
      <li>메일함에서 <b>싸카매니저 비밀번호 재설정</b> 메일을 여세요<small>몇 분 안에 오지 않으면 <b>스팸함 · 프로모션함</b>도 확인해 주세요.</small></li>
      <li>메일 속 링크를 누르면 새 비밀번호를 정하는 화면이 열려요<small>링크는 한 번만 쓸 수 있고 약 1시간 뒤 만료돼요.</small></li>
      <li>새 비밀번호로 로그인하면 끝!</li>
    </ol>
    <div class="row end"><button class="btn" data-ok>확인</button></div>`);
  m.el.querySelector('[data-ok]').onclick = m.close;
  return true;
}

// 2) 메일 속 링크로 열리는 화면 (?mode=resetPassword&oobCode=…) — 새 비밀번호 정하기
export async function resetPage(el, code) {
  el.innerHTML = `${brand}<div class="card auth-card"><p class="muted center">링크 확인 중…</p></div>`;
  // 재설정 링크의 ?mode=…&oobCode=… 는 지우고 로그인 화면으로 (데모 ?out 은 유지)
  const toLogin = () => { location.replace(location.pathname + (new URLSearchParams(location.search).has('out') ? '?out' : '') + '#/login'); };
  let email;
  try {
    email = await verifyPasswordResetCode(auth, code);
  } catch (err) {
    // 만료 · 이미 사용한 링크 → 메일 다시 받기
    el.innerHTML = `${brand}<form class="card auth-card">
      <h2>링크를 쓸 수 없어요</h2>
      <p class="muted">${err?.code === 'auth/expired-action-code' ? '재설정 링크가 만료되었습니다.' : '이미 사용했거나 잘못된 링크입니다.'} 메일을 다시 받아주세요.</p>
      <label>가입한 이메일<input name="email" type="email" required autocomplete="email"></label>
      <button class="btn full">재설정 메일 다시 받기</button>
      <div class="row end small"><button type="button" class="link-btn" data-login>로그인으로 →</button></div>
    </form>`;
    const f = el.querySelector('form');
    f.onsubmit = (e) => { e.preventDefault(); sendReset(f.email.value.trim()); };
    el.querySelector('[data-login]').onclick = toLogin;
    return;
  }
  el.innerHTML = `${brand}<form class="card auth-card">
    <h2>새 비밀번호 정하기</h2>
    <p class="muted small">${esc(email)}</p>
    <label>새 비밀번호 (6자 이상)<input name="password" type="password" minlength="6" required autocomplete="new-password"></label>
    <label>새 비밀번호 확인<input name="password2" type="password" minlength="6" required autocomplete="new-password"></label>
    <button class="btn full">비밀번호 바꾸기</button>
  </form>`;
  const form = el.querySelector('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const { password, password2 } = formData(form);
    if (password !== password2) return toast('비밀번호가 일치하지 않습니다.');
    try {
      await confirmPasswordReset(auth, code, password);
      el.innerHTML = `${brand}<div class="card auth-card center">
        <h2>비밀번호를 바꿨어요</h2>
        <p class="muted">${esc(email)}<br>새 비밀번호로 로그인하세요.</p>
        <button class="btn full" data-login>로그인하러 가기</button></div>`;
      el.querySelector('[data-login]').onclick = toLogin;
    } catch (err) { fail(err); }
  };
}

// ───────── 가입 이메일 인증 ─────────
// 새로 가입한 계정(또는 아직 개인계정을 안 만든 계정)은 메일의 링크를 눌러 인증해야 시작
export function needVerify() {
  const u = state.user;
  if (!u || u.emailVerified) return false;
  if (!state.profile) return true;
  const made = Date.parse(u.metadata?.creationTime || '');
  return !Number.isNaN(made) && made >= Date.parse(EMAIL_VERIFY_FROM);
}
let lastSent = 0;
async function sendVerify(silent = false) {
  if (Date.now() - lastSent < 60000) { if (!silent) toast('잠시 후(1분 뒤) 다시 보낼 수 있어요.'); return; }
  try {
    await sendEmailVerification(auth.currentUser, { url: location.origin + location.pathname });
    lastSent = Date.now();
    if (!silent) toast('인증 메일을 다시 보냈어요.');
  } catch (err) {
    if (err?.code === 'auth/too-many-requests') toast('메일을 너무 자주 보냈어요. 몇 분 뒤에 다시 해 주세요.');
    else if (!silent) fail(err);
  }
}
async function checkVerified(show = true) {
  const u = auth.currentUser;
  if (!u) return;
  try { await u.reload(); } catch { /* */ }
  if (u.emailVerified) {
    try { await u.getIdToken(true); } catch { /* */ } // 서버 권한에도 '인증됨'이 바로 반영되게
    state.user = u;
    toast('이메일 인증 완료!');
    hooks.route();
  } else if (show) toast('아직 인증되지 않았어요. 메일의 링크를 먼저 눌러 주세요.');
}
export function verifyGate(el) {
  const email = state.user?.email || '';
  el.innerHTML = `${brand}<div class="card auth-card center verify-card">
    <div class="verify-ic"><svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6.5L20.5 7"/></svg></div>
    <h2>이메일을 인증해 주세요</h2>
    <p><b>${esc(email)}</b> 로 인증 메일을 보냈어요.</p>
    <ol class="guide-steps left"><li>메일함에서 <b>싸카매니저 이메일 인증</b> 메일을 열어요 (안 보이면 <b>스팸함</b>도 확인)</li>
      <li>메일 안의 <b>링크</b>를 눌러요</li><li>이 화면으로 돌아와 <b>인증했어요</b>를 눌러요</li></ol>
    <button class="btn full" data-check>인증했어요</button>
    <button type="button" class="btn ghost full" data-resend>인증 메일 다시 보내기</button>
    <div class="row between small"><span class="muted">이메일을 잘못 적었나요?</span><button type="button" class="link-btn" data-out>다른 이메일로 가입하기</button></div>
  </div>`;
  el.querySelector('[data-check]').onclick = () => checkVerified(true);
  el.querySelector('[data-resend]').onclick = () => sendVerify(false);
  el.querySelector('[data-out]').onclick = () => signOut(auth);
  // 메일 링크를 누르고 이 탭으로 돌아오면 자동으로 확인
  const onBack = () => { if (!el.isConnected) { window.removeEventListener('focus', onBack); return; } if (document.visibilityState === 'visible') checkVerified(false); };
  window.addEventListener('focus', onBack);
}

// 3) 이메일 인증 메일의 링크 (?mode=verifyEmail&oobCode=…)
export async function verifyEmailPage(el, code) {
  const back = location.pathname + (new URLSearchParams(location.search).has('out') ? '?out' : '');
  let ok = true;
  try { await applyActionCode(auth, code); } catch { ok = false; }
  el.innerHTML = `${brand}<div class="card auth-card center">
    <h2>${ok ? '이메일 인증 완료' : '링크를 쓸 수 없어요'}</h2>
    <p class="muted">${ok ? '이제 앱으로 돌아가 로그인하면 됩니다.' : '이미 인증했거나 만료된 링크입니다. 앱에서 인증 메일을 다시 받아주세요.'}</p>
    <a class="btn full" href="${back}#/">앱으로 가기</a></div>`;
}

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator,
  getDocs as getDocsNet, getDocsFromCache, queryEqual,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js';
import { getFunctions } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js';
import { firebaseConfig, FUNCTIONS_REGION } from './config.js';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = 'ko'; // 비밀번호 재설정 메일 · 재설정 화면을 한국어로

// 빠르게 열리게:
// · 기기에 저장해 두는 캐시 (탭 여러 개도 같이)
// · 연결 방식 자동 고르기 — 사파리 · 학교 · 회사 망처럼 실시간 연결이 막히거나 느린 곳은 알아서 다른 방식으로
// 캐시를 못 쓰는 브라우저(사생활 보호 창 등)는 예전처럼
function makeDb() {
  try {
    return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }), experimentalAutoDetectLongPolling: true });
  } catch {
    try { return initializeFirestore(app, { experimentalAutoDetectLongPolling: true }); } catch { return getFirestore(app); }
  }
}
export const db = makeDb();
// 시험용: 내 컴퓨터(localhost)에서 ?emu 를 붙였을 때만 로컬 에뮬레이터로 (실제 사이트에는 영향 없음)
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('emu')) connectFirestoreEmulator(db, '127.0.0.1', 8085);
export const storage = getStorage(app);
export const functions = getFunctions(app, FUNCTIONS_REGION);

// 목록 읽기: 방금(30초 안) 서버에서 받은 것과 같은 목록이면 기기 캐시에서 바로 꺼냄
// (화면을 왔다 갔다 할 때 기다리지 않게). 내가 쓴 것은 캐시에 바로 들어가서 그대로 보이고,
// 30초가 지나면 다시 서버에서. 캐시에 없거나 오류면 서버에서. 문서 하나 읽기(getDoc)는 늘 서버에서 (결제 · 승인 같은 확인)
const FRESH_MS = 30000;
const recent = []; // [{ q, at }]
const same = (a, b) => { try { return queryEqual(a, b); } catch { return false; } };
const fresh = (q) => {
  const now = Date.now();
  for (let i = recent.length - 1; i >= 0; i--) {
    if (now - recent[i].at > FRESH_MS) { recent.splice(i, 1); continue; }
    if (same(recent[i].q, q)) return true;
  }
  return false;
};
const remember = (q) => {
  for (let i = recent.length - 1; i >= 0; i--) if (same(recent[i].q, q)) recent.splice(i, 1);
  recent.push({ q, at: Date.now() });
  if (recent.length > 80) recent.shift();
};
export const readStats = { cache: 0, net: 0 };
export async function getDocs(q) {
  if (fresh(q)) {
    try { const s = await getDocsFromCache(q); readStats.cache++; return s; } catch { /* 캐시에 없으면 서버 */ }
  }
  const s = await getDocsNet(q); readStats.net++;
  if (!s.metadata?.fromCache) remember(q);
  return s;
}

export {
  onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, sendPasswordResetEmail, updateProfile, verifyPasswordResetCode, confirmPasswordReset, sendEmailVerification, applyActionCode, reauthenticateWithCredential, EmailAuthProvider, deleteUser,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, signInWithCustomToken,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

export {
  collection, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, onSnapshot, serverTimestamp, Timestamp, writeBatch,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

export { ref as storageRef, uploadBytes, uploadBytesResumable, getDownloadURL } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js';
export { httpsCallable } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js';

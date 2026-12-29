# Vercel 서버 함수: /api/find_id — 아이디(가입 이메일) 찾기 (로그인 없이)
# 이름 + 팀 코드(10자리)가 맞는 사람만 → 이메일 일부를 가려서 + 가입 방법(이메일 · 카카오 · 구글)
# 다른 사람 이메일을 통째로 알 수 없게: 가려서만 보여 주고, 팀 코드를 정확히 알아야 함 (목록 · 검색 없음)
# 필요한 설정: GOOGLE_SA_JSON (pay.py 와 같은 서비스 계정 · Firestore 읽기 · 로그인 방법 조회는 Firebase 인증 관리자 권한이 있으면)
import json
import os
import re
from http.server import BaseHTTPRequestHandler

PROJECT = 'ssaka-manager'
FS = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents'
CODE = re.compile(r'^[A-Za-z0-9]{10}$')


def _session(scope):
    raw = os.environ.get('GOOGLE_SA_JSON')
    if not raw:
        return None
    from google.oauth2 import service_account
    from google.auth.transport.requests import AuthorizedSession
    cred = service_account.Credentials.from_service_account_info(json.loads(raw), scopes=[scope])
    return AuthorizedSession(cred)


def _str(f, k):
    return (f.get(k) or {}).get('stringValue', '')


def mask(email):
    # su****@gmail.com · 앞 두 글자만 (한 글자 아이디는 한 글자)
    if not email or '@' not in email:
        return ''
    name, dom = email.split('@', 1)
    keep = 1 if len(name) <= 2 else 2
    return f"{name[:keep]}{'*' * max(3, len(name) - keep)}@{dom}"


def how(uid, ses_auth):
    # 가입 방법: 카카오(uid 가 kakao_ 로 시작) · 구글 · 이메일
    if uid.startswith('kakao_'):
        return 'kakao'
    if ses_auth is None:
        return ''
    try:
        r = ses_auth.post(f'https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:lookup', json={'localId': [uid]}, timeout=10)
        if r.status_code != 200:
            return ''
        users = r.json().get('users') or []
        prov = [p.get('providerId') for p in (users[0].get('providerUserInfo') or [])] if users else []
        return 'google' if 'google.com' in prov else 'email' if 'password' in prov else ''
    except Exception:  # noqa: BLE001
        return ''


class handler(BaseHTTPRequestHandler):
    def send(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
            q = json.loads(self.rfile.read(min(n, 2048)) or b'{}')
        except Exception:  # noqa: BLE001
            return self.send(400, {'ok': False, 'message': '요청이 올바르지 않아요.'})
        name = str(q.get('name') or '').strip()[:20]
        code = str(q.get('code') or '').strip()
        if not name or not CODE.match(code):
            return self.send(400, {'ok': False, 'message': '이름과 팀 코드(10자리)를 확인해 주세요.'})
        ses = _session('https://www.googleapis.com/auth/datastore')
        if not ses:
            return self.send(500, {'ok': False, 'message': '지금은 아이디 찾기를 할 수 없어요. 운영자에게 문의해 주세요.'})
        none = {'ok': True, 'found': []}  # 팀 코드가 없거나 이름이 없을 때 똑같이 (어느 쪽이 틀렸는지 알려 주지 않음)
        r = ses.get(f'{FS}/teamCodes/{code}', timeout=10)
        if r.status_code != 200:
            return self.send(200, none)
        tid = _str(r.json().get('fields', {}), 'teamId')
        if not tid or not tid.replace('_', '').isalnum():
            return self.send(200, none)
        r = ses.post(f'{FS}/teams/{tid}:runQuery', json={'structuredQuery': {
            'from': [{'collectionId': 'members'}],
            'where': {'fieldFilter': {'field': {'fieldPath': 'name'}, 'op': 'EQUAL', 'value': {'stringValue': name}}},
            'limit': 5}}, timeout=10)
        if r.status_code != 200:
            return self.send(200, none)
        uids = [d['document']['name'].rsplit('/', 1)[1] for d in r.json() if d.get('document')]
        if not uids:
            return self.send(200, none)
        try:
            ses_auth = _session('https://www.googleapis.com/auth/cloud-platform')
        except Exception:  # noqa: BLE001
            ses_auth = None
        found = []
        for uid in uids[:3]:
            u = ses.get(f'{FS}/users/{uid}', timeout=10)
            email = _str(u.json().get('fields', {}), 'email') if u.status_code == 200 else ''
            way = how(uid, ses_auth)
            if email or way:
                found.append({'email': mask(email), 'how': way})
        return self.send(200, {'ok': True, 'found': found})

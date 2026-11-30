# 뮤직치직 (`ytm-chzzk`)

별도 치지직 API 등록이나 봇 계정 없이, 스트리머 본인의 크롬 브라우저에서 YouTube Music 재생 정보(`!노래`)와 커스텀 `!명령어`를 치지직 채팅창에 자동 응답하는 Manifest V3 확장프로그램입니다.

## 미리보기

### 작동 화면
![치지직 채팅 자동 응답 작동 화면](https://azestkingscrown.com/uploads/1796028040398-31e9-SmartSelect_20261130_171610.jpg)

### 설정 화면
![확장프로그램 팝업 설정 화면](https://azestkingscrown.com/uploads/1796036524612-01e1-SmartSelect_20261130_200031_RVNC_Viewer.jpg)

## 주요 기능

- **`!노래` 실시간 응답**: 현재 크롬 YouTube Music 탭에서 재생 중인 곡의 제목·아티스트·일시정지 상태를 응답합니다. 백그라운드/최소화 상태에서도 온디맨드 조회(`GET_NOW_PLAYING`)로 최신 곡을 가져옵니다.
- **`!신청곡 <곡명>` FIFO 대기열**: 시청자가 `!신청곡`으로 신청한 곡을 YouTube Music에서 곡명 검색으로 찾아 **FIFO 대기열**에 등록하고, 현재 곡이 끝날 때마다 순서대로 다음 곡에 자동 투입합니다. (`02 queue` 탭에서 목록 확인·즉시 재생·삭제·초기화, URL 신청 차단, 최대 곡 수/길이/중복 방지 설정 지원)
- **커스텀 명령어 스튜디오 (`01 commands` 탭)**: `!디스코드`, `!song` 등 원하는 명령어를 추가·인라인 수정(`edit`)·삭제(`del`)·개별 ON/OFF·필터링·테스트 전송할 수 있습니다.
  - 지원 변수: `{title}`, `{artist}`, `{status}`, `{args}`
- **`!명령어` 자동 안내**: 현재 활성화된 명령어 목록을 자동으로 안내합니다.
- **백그라운드/최소화 대응**: 치지직 탭이 다른 창에 가려지거나 최소화되어도 채팅 DOM 렌더링이 멈추지 않도록 `keep_visible.js`가 페이지 가시성을 유지합니다.
- **자동 DOM 자가진단 · 원격 선택자 · GitHub 릴리스 알림**: 팝업 상단에서 치지직 DOM 및 YouTube Music 브리지 상태를 실시간으로 진단하고, 치지직 CSS 선택자 변경 시 `selectors.json` 원격 동기화로 즉시 대응하며, GitHub Releases 새 버전 출시 시 업데이트 배너를 안내합니다.
- **TUI 팝업 UI**: `400×576` 고정 모노스페이스 다크 UI (`01 commands` / `02 queue` / `03 settings` 탭, DOM 자가진단·원격 동기화·고급 선택자 설정 지원).

## 설치 방법

1. [Releases](../../releases) 페이지에서 최신 `chzzk-ytm-chatbot-extension.zip`을 내려받아 압축을 풉니다.
2. 크롬 주소창에 `chrome://extensions` 를 입력해 접속합니다.
3. 우측 상단의 **개발자 모드**를 켭니다.
4. **압축해제된 확장 프로그램을 로드합니다**를 클릭하고 `chzzk-ytm-chatbot` 폴더를 선택합니다.
5. **YouTube Music (`https://music.youtube.com`)** 탭과 **치지직 채팅창 (`chzzk.naver.com` 또는 `studio.chzzk.naver.com`)** 탭을 열어 사용합니다.

## 권장 설정 · 문제 해결

### 1. 크롬 메모리 세이버 예외 설정 (장시간 방송 시 필수 권장)
백그라운드/창 최소화 상태에서도 치지직 DOM 감지와 YouTube Music 온디맨드 조회가 동작하지만, 장시간 백그라운드에 둔 탭을 크롬 **메모리 세이버**가 절전 해제(discard)하면 확장프로그램 연결이 끊길 수 있습니다.

1. 크롬 주소창에 `chrome://settings/performance` 를 입력합니다. (또는 설정 → **성능**)
2. **다음 사이트를 항상 활성 상태로 유지** 옆 **추가** 버튼을 누릅니다.
3. 아래 도메인을 추가합니다:
   - `music.youtube.com`
   - `chzzk.naver.com`
   - `studio.chzzk.naver.com`

### 2. 치지직 UI 개편으로 감지/전송이 안 될 때
- 팝업 상단 상태 바의 **`CHZZK` / `YTM`** 진단 배지로 어느 요소가 깨졌는지 확인할 수 있습니다.
- **`03 settings`** 탭 → **`[04] health_and_updates`** 또는 **`[03] chzzk_dom_selectors`**에서 **`[sync_remote]` / `선택자 동기화`**를 누르면 레포의 `selectors.json`을 받아 재설치 없이 선택자를 갱신할 수 있으며, 직접 수정하거나 **`[reset_defaults]`** 로 기본값을 복구할 수도 있습니다.

## 프로젝트 구조

```text
.
├── .github/workflows/
│   └── dom-healthcheck.yml   # GitHub Actions 정기 DOM/API 헬스체크 (장애 시 Issue 알림)
├── scripts/
│   └── dom_healthcheck.py    # 정적/실시간 Chzzk·YTM DOM & 검색 API 점검 스크립트
├── selectors.json            # 치지직 DOM 원격 동기화용 순수 데이터 JSON
└── chzzk-ytm-chatbot/        # 크롬 확장프로그램 소스 (Manifest V3)
    ├── manifest.json
    ├── background.js         # 설정 저장, 명령어 매칭, FIFO 신청곡 큐, 헬스체크 & GitHub 동기화
    ├── ytm_bridge.js         # YouTube Music MAIN 월드 검색 및 대기열 제어 브리지
    ├── keep_visible.js       # 치지직 탭 백그라운드/최소화 시 DOM 갱신 유지
    ├── content_chzzk.js      # 치지직 채팅 감시·닉네임 추출 및 2단계 입력창 자동 전송 큐
    ├── content_ytm.js        # YouTube Music MediaSession/DOM 트랙 감지 및 브리지 중계
    ├── popup.html / .css / .js
    └── README.md
```

## 문의

- **디스코드 익명 문의 서버**: https://discord.gg/5kGXA7TqeC
- **문의 이메일**: [chzzk@azestkingscrown.com](mailto:chzzk@azestkingscrown.com)

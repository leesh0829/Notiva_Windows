# Windows Embedded Architecture

## 목표

- 사용자는 서버 IP를 입력하지 않는다.
- `Notiva.exe` 하나를 실행하면 프런트와 백엔드가 함께 올라온다.
- 데이터는 사용자 PC 내부에만 저장한다.

## 실행 구조

1. Tauri 앱 시작
2. Tauri 또는 외부 런처가 내장 Python 백엔드를 로컬 포트에서 실행
3. 프런트는 `http://127.0.0.1:8765` 같은 루프백 주소만 호출
4. SQLite DB, 로컬 스토리지, 로그 파일은 사용자 데이터 디렉터리에 저장

## 포함 요소

- 프런트: `apps-web`
- 데스크톱 셸: `apps-web/src-tauri`
- 내장 백엔드 후보: 기존 `Notiva/backend`
- 런타임 포장 디렉터리 예시:
  - `runtime/backend/python`
  - `runtime/backend/app`
  - `runtime/backend/storage`
  - `runtime/backend/data/app.db`

## 백엔드 내장 원칙

- DB는 SQLite 사용
- 파일 저장은 로컬 디스크 사용
- Redis/Celery는 끈다
- 작업 큐는 인프로세스 또는 단순 백그라운드 스레드로 대체
- OpenAI 키는 앱 설정에서 저장하고 백엔드가 읽는다

## 필요한 백엔드 수정

1. `.env` 의존 대신 JSON 또는 런타임 설정 파일도 읽도록 확장
2. Celery/Redis 없는 단일 프로세스 모드 추가
3. 사용자 데이터 디렉터리 기준 상대 경로 저장
4. 백엔드 헬스 체크와 종료 훅 추가

## 패키징 전략

- 현재 구현:
  - `windows-runtime/.venv` 를 Python 런타임으로 함께 번들
  - `windows-runtime/backend_launcher.py`
  - `windows-runtime/backend.runtime.json`
  - `Notiva/backend/app`
  - 위 리소스를 Tauri `bundle.resources` 로 installer 안에 포함
- 앱 시작 시:
  - 번들 리소스를 사용자 writable 디렉터리로 복사
  - `runtime-data` 는 사용자 데이터로 유지
  - 복사된 런타임에서 내장 백엔드를 실행
- 추후 최적화 후보:
  - 용량 절감을 위해 embeddable Python 또는 단일 실행 바이너리화 검토

## 현재 골격 파일

- `windows-runtime/launch_notiva_desktop.ps1`
- `windows-runtime/backend_launcher.py`
- `windows-runtime/backend.runtime.json`
- `apps-web/src-tauri/src/lib.rs`
- `apps-web/src-tauri/tauri.conf.json`

위 파일들이 현재 installer 빌드까지 연결되는 런타임 골격이다.

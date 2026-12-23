<p align="center">
  <img src="assets/branding/app-icon-v1/icon-256.png" alt="Notiva icon" width="128" height="128" />
</p>

# Notiva_Windows

`Notiva_Windows`는 Windows 독립 실행용으로 분리한 워크스페이스입니다.

## 포함 구성

- `apps-web`: Vite + React Router 기반 프런트엔드와 `src-tauri` Windows 셸
- `windows-runtime`: 내장 Python 백엔드 런타임
- `backend`: Windows 번들에 포함할 백엔드 소스
- `docs/windows-embedded-architecture.md`: Windows 내장 백엔드 구조 문서

## 작업 폴더

`C:\Users\adelie\Desktop\Hygino\1_PROJECT\22_Notiva\1_PROJECT_FILE\Notiva_Windows\apps-web`

## 실행과 빌드

1. `npm install`
2. `npm run tauri:dev`
3. `npm run tauri:build`

## 참고

- Android 독립형 프로젝트는 sibling 폴더 `Notiva_Android`로 분리되어 있다.
- `src-tauri/tauri.conf.json`은 현재 `../../backend/`와 `../../windows-runtime/`를 기준으로 번들 경로가 맞춰져 있다.

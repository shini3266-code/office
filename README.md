# 나만의 Office

AI 직원들이 출근하고, 자리에서 일하고, 회의실에 모이고, 대표실로 보고하러 오는 **픽셀 사무실 UI 껍데기**입니다.
원본 "나의 AI 회사 (AI Office)" UI를 그대로 옮기고, 서버·외부 연동은 걷어낸 **순수 프론트엔드(Vite + React)** 버전이에요.

## 실행

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # dist/ 에 정적 파일 생성 (어디든 올리면 됨)
```

화면 위쪽 **"오늘 업무 시작하기"** 를 누르면 직원들이 출근합니다.

## 내 회사로 바꾸기

`company.config.ts` 한 파일만 고치면 됩니다 (회사 이름, 대표, 부서 12개, 직원, 연동 대기 팀, 보관함 링크).

- 부서 `id`는 바꾸지 마세요 (시뮬레이션 엔진이 참조합니다). `name`·`icon`·`short`·`task`·`report`만 변경.
- 부서는 12개 유지 (4열 × 3행 고정 배치).
- 한 팀에 `rank: "lead"` 는 1명.

## 구조

| 경로 | 내용 |
|---|---|
| `company.config.ts` | 회사·부서·직원 설정 |
| `src/App.tsx` | 메인 화면 (라이브 오피스 / 대시보드 / 패널들) |
| `src/game/` | 시뮬레이션 엔진 (`sim.ts`, `world.ts`, `pathfinding.ts`, `OfficeWorld.tsx` …) |
| `src/game/report.ts` | 일일 보고서 생성 + **발행 스텁** |
| `src/globals.css`, `src/office.css` | 스타일 |

## 껍데기 모드에서 달라진 점

- Cloudflare Worker / D1 / ChatGPT 로그인 / Notion·Discord 발행 코드는 제거했습니다.
- "보고 발행"은 보고서를 **브라우저 localStorage(`office.reports`)에 최근 30개까지 저장**만 하고, 연동 항목은 정직하게 "미설정"으로 표시합니다.
- 나중에 진짜 백엔드를 붙이려면 `src/game/report.ts` 의 `publish()` · `fetchIntegrations()` 두 함수만 서버 호출로 바꾸면 됩니다.

## 크레딧

원본 UI: 갓생맘 🎀 [@godseng.mom](https://www.instagram.com/godseng.mom/) — 화면 하단 크레딧은 유지합니다. 자유롭게 쓰고 고치되 무단 재판매 금지.

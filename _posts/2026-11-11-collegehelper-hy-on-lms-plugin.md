---
title: "CollegeHelper 개발일지 — HY-ON 강의자료 자동 학습 플러그인"
date: 2026-11-11 20:00:00 +0900
categories: [프로젝트, CollegeHelper]
tags: [mcp, chatgpt, canvas-lms, typescript, playwright, docker, home-server]
description: ChatGPT에서 학교 LMS(HY-ON)의 과제·공지·강의자료를 읽기 전용으로 가져오고, 강의자료 PDF를 텍스트로 추출해 영구 캐시하는 MCP 플러그인 개발 기록.
---

> **핵심 요약**
>
> ChatGPT에서 CollegeHelper 플러그인을 선택하면 HY-ON(Canvas LMS)의 과목·과제·공지·강의자료를 홈서버가 읽기 전용으로 가져옵니다. 강의자료 PDF는 자동으로 텍스트화하여 영구 캐시하므로 채팅마다 파일을 다시 첨부하지 않고 요약, 개념 설명, 예상문제 생성에 활용할 수 있습니다.
>
> **결과**: 객체지향개발론 note05를 업로드 없이 불러와 24,230자를 추출하고 캐시에 저장하는 전체 흐름을 검증했습니다.
{: .prompt-info }

- 개발 기간: 2026-11-06 ~ 2026-11-11
- 저장소: [GitHub - CollegeHelper](https://github.com/Joinjun001/CollegeHelper)
- 배포 환경: 개인 홈서버, Docker Compose
- 외부 연결: OpenAI Secure MCP Tunnel
- 현재 상태: 실제 강의자료실 원본 PDF 조회, 텍스트 추출, 영구 캐시 및 ChatGPT 호출 검증 완료

## 1. 문제 정의와 핵심 아이디어

기존에는 강의자료를 공부하려면 PDF를 채팅마다 직접 업로드해야 했습니다. 새 채팅을 열거나 다른 자료를 확인할 때마다 같은 작업을 반복해야 했고, 과제와 공지 역시 LMS 화면을 직접 찾아다녀야 했습니다.

CollegeHelper의 목표는 다음 요청을 자연어 한 줄로 처리하는 것입니다.

```text
@CollegeHelper 객체지향개발론 note05를 직접 불러와
핵심 내용을 요약하고 예상문제를 만들어줘.
```

핵심 아이디어는 ChatGPT가 자료를 영구 암기하게 만드는 것이 아닙니다. **홈서버가 LMS에서 자료를 읽어 안전하게 캐시하고, CollegeHelper가 매 대화에서 필요한 원문을 다시 제공**하는 구조입니다.

### 목표 기능

- 오늘 및 향후 과제와 본인 제출 상태 조회
- 최근 공지와 과제 설명 조회
- 과목별 모듈과 학습 항목 조회
- HY-ON 강의자료실의 자료 목록 조회
- 원본 PDF 자동 수집 및 텍스트 추출
- 다음 채팅에서도 동일한 자료를 재업로드하지 않고 재사용
- 예약 작업에서 오늘 할 일 자동 확인
- LMS의 제출, 성적, 진도 상태는 변경하지 않는 읽기 전용 동작

## 2. 시스템 구조

```text
ChatGPT + CollegeHelper 플러그인
                │
                ▼
      OpenAI Secure MCP Tunnel
                │
                ▼
  홈서버 CollegeHelper MCP 서버
        │                  │
        ▼                  ▼
 Canvas 공식 API     강의자료 브라우저 워커
                           │
                           ▼
           HY-ON 외부도구 → HY-CMS original.pdf
                           │
                           ▼
                 pdftotext 텍스트 추출
                           │
                           ▼
             Docker 영구 볼륨 캐시
```

| 구성 요소 | 역할 |
| --- | --- |
| ChatGPT 플러그인 | 자연어 요청을 MCP 도구 호출로 변환 |
| Secure MCP Tunnel | 홈서버에 공개 인바운드 포트를 열지 않고 ChatGPT와 연결 |
| CollegeHelper MCP | 입력 검증, Canvas 데이터 정규화, 결과 반환 |
| Canvas API Client | 과목·과제·공지·모듈 등 공식 API를 GET으로 조회 |
| Playwright 워커 | JavaScript와 LTI 기반의 강의자료실 동작 처리 |
| Poppler pdftotext | 원본 PDF에서 UTF-8 텍스트 추출 |
| Docker Volume | 추출 텍스트를 컨테이너 재시작 후에도 보존 |

## 3. 기술 스택

| 구분 | 기술 | 사용 이유 |
| --- | --- | --- |
| 언어 | TypeScript, Node.js 22 | 비동기 HTTP 및 MCP 서버를 타입 안전하게 구현 |
| 프로토콜 | Model Context Protocol | ChatGPT가 호출할 읽기 도구 제공 |
| 검증 | Zod | 환경변수, 도구 입력, 외부 응답 구조 검증 |
| 브라우저 | Playwright 1.64.1 | JavaScript 및 LTI 외부도구 감사와 실행 |
| PDF | Poppler pdftotext | 디지털 PDF 원문 텍스트 추출 |
| 배포 | Docker, Docker Compose | MCP 서버와 브라우저 워커 격리 |
| 테스트 | Vitest | 서비스, HTTP, 설정, 클라이언트 단위 테스트 |
| 품질 | TypeScript, ESLint | 타입 오류와 품질 문제를 배포 전 차단 |
| 연결 | OpenAI Secure MCP Tunnel | 홈서버를 공개하지 않고 비공개 연결 |
| 형상 관리 | GitHub | 변경 이력과 배포 기준 관리 |

### tsconfig가 필요했던 이유

`tsconfig.json`은 플러그인 사용자가 직접 다루는 설정이 아니라 개발 안전장치입니다. 외부 API 필드 누락, 잘못된 함수 인자, nullable 값 처리 실수를 빌드 전에 발견합니다. 배포 환경에서는 TypeScript 원본이 아니라 빌드된 JavaScript가 실행됩니다.

## 4. Canvas API 감사

학교 LMS가 Canvas 기반이어도 모든 화면이 Canvas 기본 API에 연결되는 것은 아닙니다. HY-ON의 강의자료실은 학교가 별도로 붙인 외부 학습도구였습니다. 따라서 추측으로 구현하지 않고 Canvas 공식 문서와 비식별 API 감사 결과를 기준으로 기능을 추가했습니다.

### 공식 Canvas API로 확인한 기능

- 활성 수강 과목 목록
- 과목별 과제와 본인 제출 상태
- 최근 공지
- 모듈 및 모듈 항목
- 과제 설명
- 과목 Navigation Tab
- 외부도구 Sessionless Launch

### 초기에 실패한 접근

- Canvas Files API: 학교 환경에서 접근 불가
- Canvas Pages API: 강의자료가 존재하지 않음
- 주차별 모듈: 강의자료실의 실제 PDF를 반환하지 않음
- 자료 목록의 `view_url`: 런타임에서는 비어 있어 직접 다운로드 불가

이 결과를 통해 강의자료실이 Canvas 파일 저장소가 아니라 별도의 External Tool이라는 사실을 확인했습니다.

## 5. 원본 PDF 경로를 찾은 과정

1. 과목별 Tabs API에서 `강의자료실` 탭을 확인했습니다.
2. 공식 Sessionless Launch GET API로 외부도구 실행 URL을 발급받았습니다.
3. LTI 로그인 핸드셰이크 이후 JavaScript 앱의 자료 목록 요청을 관찰했습니다.
4. `resources_db` GET 응답에서 제목, 위치, 공개 상태, 자료 식별자의 스키마를 비식별 방식으로 확인했습니다.
5. 첫 자료를 클릭하면서 진도 기록 등 모든 비-GET 요청을 브라우저 라우팅에서 차단했습니다.
6. HY-CMS 뷰어가 최종적으로 다음 원본을 GET으로 요청하는 것을 확인했습니다.

   ```text
   .../contents/web_files/original.pdf
   ```

7. 응답의 MIME 타입이 `application/pdf`이고 상태 코드가 200 또는 206임을 확인했습니다.
8. 화면 캡처 OCR 대신 원본 PDF를 직접 텍스트화하는 방향으로 구현했습니다.

### 중요한 관찰

- HY-ON 자료 목록은 별도 `resources_db` 응답으로 제공됩니다.
- 자료를 열면 HY-CMS가 `original.pdf`를 가져옵니다.
- 자료 클릭 과정에서 진도 기록 POST가 발생하지만 CollegeHelper는 이를 차단합니다.
- 디지털 PDF는 OCR 없이 더 정확한 텍스트를 얻을 수 있습니다.

## 6. 구현한 MCP 도구

### Canvas 기본 조회

- `list_courses`: 현재 수강 과목
- `get_today_tasks`: 오늘 마감 과제와 제출 여부
- `get_upcoming_tasks`: 지정 기간의 예정 과제
- `get_announcements`: 최근 공지
- `get_course_modules`: 과목 모듈
- `get_course_module_items`: 모듈 학습 항목
- `get_assignment_context`: 과제 설명과 제출 상태

### 강의자료 자동 학습

- `list_course_learning_resources`: 강의자료실 목록 및 캐시 상태
- `get_learning_resource_text`: 원본 PDF 수집, 텍스트 추출, 구간별 반환

긴 자료가 한 번에 모델 컨텍스트를 차지하지 않도록 최대 20,000자씩 반환하고 `offset`으로 다음 부분을 이어 읽습니다.

## 7. 영구 캐시 구현

### 최초 요청

1. 강의자료 목록 조회
2. 선택 자료의 원본 PDF GET
3. 임시 디렉터리에 PDF 저장
4. `pdftotext -layout -enc UTF-8` 실행
5. 추출 텍스트와 최소 메타데이터를 Docker Volume에 저장
6. 임시 원본 PDF 삭제

### 재요청

같은 과목 ID와 자료 ID의 캐시가 있으면 브라우저 실행과 PDF 다운로드를 건너뜁니다. Docker named volume을 사용하므로 컨테이너를 재시작해도 캐시가 유지됩니다.

브라우저 워커를 MCP 서버와 분리한 이유는 Chromium과 Poppler 같은 무거운 의존성을 격리하고, 강의자료 처리 장애가 기본 과제·공지 조회에 영향을 주지 않도록 하기 위해서입니다.

## 8. 보안 원칙

- Canvas 토큰은 홈서버 `.env`에만 저장
- 토큰을 채팅, Git, 테스트 fixture, 로그에 기록하지 않음
- 보안 입력 스크립트로 토큰을 받고 파일 권한을 600으로 설정
- Canvas API 요청은 GET만 허용
- LTI 로그인 핸드셰이크 이후 모든 비-GET 요청 차단
- 진도 완료 기록 POST 차단
- 원본 PDF는 텍스트 추출 후 삭제
- 텍스트 캐시는 Git이 아닌 Docker Volume에만 보관
- 외부 응답은 `untrustedContent: true`로 표시
- 감사 출력의 숫자 ID, UUID와 토큰 형태 경로 비식별 처리
- MCP 포트는 홈서버 루프백에만 노출
- 외부 연결은 Tunnels Read + Use 권한의 Runtime Key 사용
- Secure MCP Tunnel은 사용자 systemd 서비스로 실행

감사 과정에서 식별자 마스킹이 충분하지 않은 사례를 발견한 뒤 정규식을 보강했고, 실제 강의자료나 사용자 응답이 Git 이력에 포함되지 않았는지 다시 검사했습니다.

## 9. 배포 과정

처음에는 Oracle Cloud VM을 사용하려 했지만 인스턴스가 기본 인프라 문제 상태로 고정되고 재부팅도 진행되지 않았습니다. 서비스 상태와 실제 OS 접근 가능 상태가 일치하지 않아 개인 홈서버로 배포 대상을 변경했습니다.

### 최종 Docker 구성

- `college-helper`: MCP 서버
- `learning-resource-worker`: Playwright + Poppler 워커
- `learning-resource-cache`: 영구 캐시 볼륨
- `college-helper-tunnel.service`: Secure MCP Tunnel 사용자 서비스

```bash
docker compose up -d --build college-helper learning-resource-worker
docker compose ps
```

## 10. 검증 결과

### 코드 품질 검증

```bash
npm run check
npm run build
git diff --check
```

- TypeScript 타입 검사 통과
- ESLint 통과
- Vitest 9개 파일, 총 20개 테스트 통과
- 프로덕션 빌드 통과
- 민감정보 패턴 검사 통과

### 실제 LMS 검증

| 항목 | 결과 |
| --- | --- |
| 객체지향개발론 강의자료 목록 | 11개 |
| 첫 PDF 원문 요청 | 성공 |
| 최초 테스트 자료 텍스트 | 2,892자 |
| 구간 반환과 next offset | 정상 |
| 최초 호출 후 캐시 생성 | 정상 |
| 워커 재시작 후 캐시 유지 | 정상 |
| 캐시 응답 시간 | 약 4ms |
| MCP 도구 목록 | 7개에서 9개로 갱신 |
| Secure MCP Tunnel | active |

### note05 최종 사용자 흐름 검증

ChatGPT의 CollegeHelper 관리 화면에서 `Refresh tools`를 실행한 뒤 새 대화에서 직접 시험했습니다.

| 항목 | 결과 |
| --- | --- |
| 자료 제목 | note05 |
| 파일명 | note05.pdf |
| 원본 PDF 조회 | 성공 |
| 텍스트 추출 | 성공 |
| 추출 텍스트 | 24,230자 |
| 서버 캐시 | 저장 확인 |
| 사용자 파일 업로드 | 불필요 |

최종 핵심 커밋:

```text
89f2898 Add persistent learning resource PDF cache
```

## 11. 시행착오와 배운 점

### UI에 파일이 보여도 Canvas File API에 있다는 뜻은 아니다

Canvas 본체, 학교 커스텀 앱, LTI 외부도구, 별도 CMS가 함께 사용될 수 있습니다. UI 이름만 보고 API를 추측하지 말고 공식 문서와 실제 네트워크 요청을 함께 확인해야 합니다.

### 동작 확인과 사용자 데이터 저장을 분리할 수 있다

실제 응답 본문을 저장하지 않아도 필드명, 타입, 상태 코드, MIME 타입, 항목 수만으로 API 지원 여부를 판단할 수 있습니다.

### 읽기 화면도 POST 요청을 발생시킬 수 있다

자료 클릭만으로 진도 기록 요청이 발생했습니다. “버튼을 조심해서 누른다”가 아니라 네트워크 계층에서 비-GET을 차단해야 안전합니다.

### 캐시는 ChatGPT의 기억과 다르다

자료가 홈서버에 남고 플러그인이 필요할 때 다시 가져오는 구조입니다. 모델이 영구적으로 자료를 학습하거나 파인튜닝되는 것은 아닙니다.

### 서버 배포와 ChatGPT 도구 갱신은 별도 단계다

MCP 서버에 도구를 추가해도 기존 ChatGPT 연결에는 이전 도구 목록이 남을 수 있습니다. 서버 배포 후 다음 과정이 필요했습니다.

1. CollegeHelper 관리 화면 열기
2. `Refresh tools` 실행
3. 도구 개수가 9개인지 확인
4. 새 대화에서 실제 프롬프트 테스트

## 12. 현재 제한과 다음 단계

- [ ] 이미지로만 구성된 스캔 PDF용 한국어·영어 OCR
- [ ] 캐시 전체의 키워드 및 관련 문단 검색
- [ ] 과목 단위 전체 자료 사전 동기화
- [ ] 원본 변경 감지를 위한 해시와 캐시 무효화
- [ ] 주차, 게시일, 파일 형식을 활용한 검색
- [ ] 여러 PDF를 비교하는 시험 범위 통합 요약
- [ ] 예상문제, 오답노트, 복습 주기 워크플로
- [ ] 캐시 용량 제한과 지난 학기 정리 정책
- [ ] 홈서버 백업 및 장애 복구 자동화
- [ ] CollegeHelper 앱 설명과 기본 프롬프트 갱신

현재 디지털 텍스트를 포함한 PDF는 정상 처리합니다. 텍스트가 없는 스캔 PDF는 OCR을 추가하기 전까지 처리할 수 없습니다.

## 13. 사용 예시

```text
@CollegeHelper 오늘 마감 과제와 아직 제출하지 않은 과제를 알려줘.

@CollegeHelper 객체지향개발론 강의자료실 목록을 확인해줘.

@CollegeHelper note05 원문을 직접 불러와 핵심 개념을 설명해줘.

@CollegeHelper note01부터 note09까지 시험 범위로 보고 예상문제를 만들어줘.

매일 오전 8시에 @CollegeHelper를 사용해서 오늘 마감 과제와
미제출 과제를 확인하고, 확인할 내용이 있을 때만 알려줘.
```

## 14. 프로젝트 결과

CollegeHelper는 단순한 과제 조회 플러그인에서 다음 흐름을 지원하는 개인 학습 도구로 확장됐습니다.

1. ChatGPT에서 과목과 자료 이름을 자연어로 요청
2. 플러그인이 실제 HY-ON 강의자료 목록 조회
3. 원본 PDF를 홈서버가 읽기 전용으로 수집
4. PDF 텍스트 추출 및 영구 캐시
5. ChatGPT가 실제 강의자료를 근거로 요약·설명·문제 생성
6. 다음 채팅에서도 동일 자료를 다시 업로드하지 않고 사용

> **최종 확인**
>
> 객체지향개발론의 note05를 별도 업로드 없이 CollegeHelper로 직접 불러와 24,230자의 텍스트를 추출하고 캐시에 저장하는 전체 흐름을 검증했습니다.
{: .prompt-tip }

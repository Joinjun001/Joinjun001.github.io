---
# the default layout is 'page'
icon: fas fa-info-circle
order: 4
---

## 안녕하세요, 조인준입니다

클라우드와 백엔드를 공부하는 컴퓨터공학 전공 대학생입니다.
직접 서버를 띄우고, 문제가 생기면 한 겹씩 내려가며 원인을 찾고, 그 과정을 기록하는 것을 좋아합니다.

이 블로그에는 만든 것, 고친 것, 배운 것을 남깁니다.

## 관심 분야

- **클라우드·인프라**: Oracle Cloud, 홈서버 운영, Docker, nginx 리버스 프록시, Linux
- **백엔드·데이터베이스**: API 서버, PostgreSQL, 데이터 파이프라인
- **AI 도구 연동**: MCP(Model Context Protocol)로 LLM과 실제 시스템을 연결하는 플러그인

## 프로젝트

### CollegeHelper

학교 LMS(Canvas 기반 HY-ON)의 과제·공지·강의자료를 ChatGPT에서 바로 쓸 수 있게 만든 MCP 플러그인입니다.
강의자료 PDF를 홈서버가 읽기 전용으로 가져와 텍스트로 추출하고 영구 캐시합니다.

- TypeScript, Node.js, MCP, Playwright, Docker Compose
- [GitHub](https://github.com/Joinjun001/CollegeHelper)

### 곰국 서버 복원

인스턴스가 사라진 팀 프로젝트(논문 요약 서비스 곰국)를 새 OCI ARM 서버에 처음부터 복원했습니다.
문서와 백업이 없는 상태에서 코드를 읽어 누락된 DB 스키마를 역으로 복원하고, 방화벽·API 한도·OAuth 문제를 해결했습니다.

- OCI, Docker, PostgreSQL, Airflow, nginx
- [GitHub (BE)](https://github.com/Gomguk-paper/Gomguk-BE)

### SSalMuk 플러그인

ChatGPT 웹 대화에서 홈서버 작업 공간을 직접 다룰 수 있게 연결한 플러그인입니다.
컨테이너 안에 좀비 프로세스가 쌓이는 문제를 Docker의 PID 1 동작에서 찾아 해결했습니다.

- MCP, Docker, Ubuntu 홈서버

## 링크

- GitHub: [Joinjun001](https://github.com/Joinjun001)

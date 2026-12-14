# 정부 API 연결 안내 · 2026-12-14

## 현재 상태

공공데이터포털에서 기업마당·K-Startup·국세청 활용승인을 확인했습니다. 기업마당은 공식 미리보기에서 실제 공고 JSON 응답을 확인했습니다. 운영 서버 설치와 관리자 화면 검증, 공고 저장·정기 수집은 별도로 확인해야 합니다. 신청 승인만으로 홈페이지 연결 완료를 뜻하지 않습니다.

## 활용 신청

- 기업마당 공고 API: https://www.data.go.kr/data/15157820/openapi.do → 활용신청 (승인 완료)
- K-Startup 조회서비스: https://www.data.go.kr/data/15125364/openapi.do → 활용신청
- 국세청 사업자등록정보 진위확인 및 상태조회: https://www.data.go.kr/data/15081808/openapi.do → 활용신청

공공데이터포털 키가 같아도 각 서비스 활용승인이 필요합니다. 서버에는 디코딩된 일반 인증키를 입력합니다. 키는 채팅·GitHub·공개 프런트엔드에 넣지 않습니다.

기업마당 호출 주소는 `https://apis.data.go.kr/1421000/bizinfo/pblancBsnsService`입니다. `serviceKey`, `dataType=json`, `pageNo`, `numOfRows`를 사용합니다. 기존 기업마당 자체 발급 키(`crtfcKey`)와 혼용하지 않습니다. 새 응답은 `response.header.resultCode=00`, `response.body.items.item` 형식입니다. 날짜의 하이픈, `hashtags` 필드, 만료되는 첨부파일 서명을 처리합니다.

## 서버 설정

기존 파일을 덮어쓰지 말고 `D:\bareunfund\site\.env.integrations.local`에 `.env.integrations.example`의 항목을 추가합니다. 발급 후에만 각 ENABLED를 true로 설정합니다.

| 기관 | 인증키 | 활성 설정 |
|---|---|---|
| 기업마당 | BIZINFO_API_KEY | BAREUN_BIZINFO_ENABLED |
| K-Startup | KSTARTUP_API_KEY | BAREUN_KSTARTUP_ENABLED |
| 국세청 | NTS_API_KEY | BAREUN_NTS_ENABLED |

공고 저장에는 기존 BAREUN_SUPABASE_URL 및 BAREUN_SUPABASE_SERVICE_KEY도 필요합니다. 기존 승인된 프로젝트에 bareunfund_notices 테이블이 있어야 합니다. 서비스키는 서버 전용이며 공개 키로 대체하면 안 됩니다. production.ps1은 실행할 때 해당 설정 파일을 읽습니다. 설정 변경 후 기존 운영 절차로 재시작해야 합니다.

## 확인 및 수집

1. 비공개 Next.js 관리 화면 → 연결·백업 → 관리자 인증 → 정부 API 연결 확인.
2. 기업마당·K-Startup의 공고 연결 테스트로 응답 확인. 테스트는 저장하지 않습니다.
3. 권한 있는 사업자번호에 대해 전송 동의 후 국세청 상태 조회. 원문 번호는 응답·로그·DB에 보관하지 않습니다.
4. 서버에서 아래 명령으로 공고를 저장합니다. 모두 검토 대기 상태로 들어가며 변경 시 기존 검증이 해제됩니다.

```powershell
& 'D:\bareunfund\site\scripts\windows\collect-notices.ps1' -Provider bizinfo
& 'D:\bareunfund\site\scripts\windows\collect-notices.ps1' -Provider kstartup
```

K-Startup은 모집 중·마감 공고를 모두 조회합니다. 실패·시간초과·응답 형식 오류는 성공이나 빈 데이터로 처리하지 않습니다. 페이지 상한 도달 시 미완료로 종료합니다. 삭제된 공고는 자동 삭제하지 않으며 원문 확인이 필요합니다. 정기 실행 작업은 키 승인 및 첫 수집 성공 후 등록합니다.

국세청 기능 범위는 휴·폐업 및 과세유형 등 **사업자 상태 조회**입니다. 대표자 본인인증, 등록증 진위확인, 매출·재무·세금 체납 조회는 구현했다고 표시하지 않습니다. 공개 방문자에게 관리자 조회 API를 개방하지 않습니다.

## 검증 범위

자동 테스트는 인증·동의 차단, 키 비노출, 공식 경로, 응답 정규화, 공고 변경 감지, 잘못된 응답 차단을 점검합니다. 테스트용 응답을 실제 기관 조회 성공으로 취급하지 않습니다.

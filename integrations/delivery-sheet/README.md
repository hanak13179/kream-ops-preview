# 딜리버리 데이터 시트 연결

'배달 끝'을 누르면 구글 시트 **딜리버리 데이터 › Delivery Log** 탭에 한 줄이 추가돼요:
날짜 · 기사 · 출발 · 도착 · 걸린 시간(분) · km · 기록 ID. **월별 합계 Monthly** 탭은 자동으로 월·기사별 합계를 보여줘요.

## 처음 한 번만

1. 시트 열기 → **확장 프로그램 › Apps Script**
2. `Code.gs` 내용을 전부 지우고 이 폴더의 `Code.gs`를 붙여 넣고 저장
3. 왼쪽 ⚙️ **프로젝트 설정 › 스크립트 속성**에 `DELIVERY_KEY` = `kream-delivery-log` 추가
4. 오른쪽 위 **배포 › 새 배포 › 유형: 웹 앱**
   - 실행 사용자: **나**
   - 액세스 권한: **모든 사용자**
5. 나온 웹 앱 URL(`https://script.google.com/macros/s/…/exec`)을 `staff/delivery-tracker.mjs`의
   `DELIVERY_SHEET_URL = ''` 따옴표 안에 붙여 넣기

URL을 넣기 전에도 배달 기록(km·시간)은 앱 데이터베이스에 저장돼요.
URL을 넣으면 기사가 다음에 배달 화면을 열 때 지난 배달도 시트로 보내요 (같은 배달은 두 번 안 적어요).

## 데이터베이스

Supabase SQL Editor에서 `supabase/changes/delivery-runs.sql` 실행 (테스트: `supabase/tests/delivery-security.sql`).

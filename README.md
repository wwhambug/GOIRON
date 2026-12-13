# 폐차장 고철 게임

핀셋 하나로 시작해 폐차 부품을 뜯어 고철로 팔고, 왕고철 영감님 빚 1억을 갚아
'고철왕'이 되는 Three.js 3D 게임. 빚을 다 갚으면 프레스티지로 무한 루프.

## 스토리

전설의 폐차장 주인 '왕고철' 영감님의 애마 범퍼를 긁어먹은 주인공이 빚 1억을
갚으려고 취직했는데, 짠돌이 영감님이 "초보는 구리선 끊어먹는다"며 달랑 핀셋
하나만 쥐여준다. 도구 진화: 핀셋 → 렌치 → 그라인더 → 유압가위 → 크레인 → 파쇄기.

## 구조와 분담

```
src/
  scene/    찰떡 담당 — Three.js 씬, 폐차 3D 모델, 파괴 연출
  game/     뮤즈 담당 — 로직, 경제, 무한 스킬맵, 저장, 차종·자동화·NPC
  ui/       뮤즈 담당 — HUD·시세 패널·스킬맵 캔버스 (뷰모델 순수 함수 분리)
  shared/   공통 — 이벤트 버스, 상수(부품/재료/도구), 타입
tests/      node:test 단위 테스트
```

## 인터페이스 (씬 ↔ 게임)

씬은 부품이 떨어질 때 공유 버스로 알린다:

```js
import { bus } from './src/shared/events.js';

bus.emit('part:detached', {
  partId: 'wiring', material: 'copper', weightKg: 0.8,
  rarity: 'common', screenPos: { x, y },
});
```

게임 엔진 직접 호출: `engine.spawnCar(tier)`, `engine.setTool(toolId)`,
`engine.onPartDetached(payload)`, `engine.sellAll()`, `engine.buyNextTool()`,
`engine.repayDebt(amount)`, `engine.prestige()`, `engine.buyNode(id)`,
`engine.respec()`, `engine.skillNodes(maxRing)`.

게임 → 씬/UI 이벤트: `money:changed`, `scrap:changed`, `tool:changed`,
`car:spawned`, `debt:paid`, `prestige`. payload는 `src/shared/events.js` 참조.

## 핵심 시스템

- **경제**: 고철 기본가(철/구리/알루미늄/촉매) × 재료별 일일 시세 배율
  0.7~1.8 (시드+날짜로 결정적). 창고 용량 제한으로 존버 방지.
- **무한 스킬맵**: 방사형 4섹터(파괴/시세/자동화/희귀) + 짝수 링의 육각
  크로스브릿지(융합 시너지) + 안개(Fog of War). 노드는 시드 기반 절차생성이라
  링이 끝없이 뻗는다. 리스펙은 최근 노드 1개씩, 왕고철 수수료 30%부터 상승.
- **저장**: localStorage, 버전 마이그레이션 골격 포함 (`src/game/save.js`).
- **프레스티지**: 빚 완납 시 초기화 + 영구 배율 증가.

## 실행

```bash
npm install
npm run dev     # Vite 개발 서버
npm test        # node:test 단위 테스트 (설치 없이도 동작)
```

## 2단계 구현 (뮤즈)

- 게임 UI: HUD(돈·빚 진행바·창고·도구), 재료별 시세 배율 판매 패널,
  도구 구매, 빚 상환(절반/전액), 스킬맵 캔버스(방사형 4섹터+크로스브릿지+안개,
  줌·팬, 노드 클릭 구매/최근 노드 회수)
- 차종 진행: 경차→세단→SUV→트럭→버스. 도구 힘 + 완파 대수로 해금,
  티어별 부품 구성·무게·내구도·보상 스케일, 완파 시 다음 차 자동 입고
- 자동화: 자동화 섹터 노드 기반 초당 고철 생산(창고 초과분 반값 자동 판매),
  오프라인 수익 최대 8시간·효율 50%
- 희귀차: 시세 폭등일에 낮은 확률로 올드카/탱크 등장, 티타늄·백금 전용 부품
- 프레스티지: 배율 + 공장 섹터 해금 플래그
- 왕고철 NPC: 튜토리얼 안내, 폭등 예고/당일 대사

## 3D 씬 (src/scene)

폐차장은 해질녘 조명 + 콘크리트 패드 + 작업등으로 꾸며지고, 차량 1대가
`shared/constants.js`의 부품으로 조립된다. 부품은 PBR 녹 질감, 호버 발광,
약점(Weakpoint) 글로우, 내구도 변색/흔들림을 갖는다.

- 조작: 빈 곳 드래그 = 시점 회전, 휠 = 줌, 부품 드래그/홀드 = 작업
- 도구별 손맛(하이브리드)
  - 핀셋: 잡고 버티기 · 렌치: 볼트 원형 드래그 · 그라인더: 절단선 따라 긋기
  - 유압가위: 물고 버티기 · 크레인/파쇄기: 한 방(충격파 + 카메라 셰이크)
- 도구 힘이 부품 `requiredPower`보다 낮으면 거의 안 뚫리고, 6배 이상이면
  같은 계열(패널/기계/패스너)이 한 번에 우수수 뜯긴다.
- 부품 탈거 시: 스파크/불꽃 → 중력·회전 포물선으로 바닥에 튕기는 파편 물리
  → `part:detached` 이벤트(플로팅 "부품명·무게" 라벨).

씬 단독 검증(WebGL 없이 Node에서 실행):

```bash
node scripts/scene-smoke.mjs
```

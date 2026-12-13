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
  game/     뮤즈 담당 — 로직, 경제, 무한 스킬맵, 저장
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

현재 `src/scene/stub.js`는 자리 표시용이라, 실행하면 디버그 버튼으로 부품
탈거를 시뮬레이션하며 로직을 확인할 수 있다. 실제 Three.js 씬이 들어오면
`src/main.js`의 import만 교체하면 된다.

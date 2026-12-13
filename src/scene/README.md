# src/scene — 찰떡 담당

Three.js 씬, 폐차 3D 모델, 파괴 연출이 들어갈 자리.

## 인터페이스 (합의 완료)

- `initScene(container, engine)` → `{ spawnCar(tier), setTool(toolId), dispose() }`
- 부품이 떨어지면 공유 이벤트 버스로 알린다:

```js
import { bus } from '../shared/events.js';

bus.emit('part:detached', {
  partId: 'wiring',      // src/shared/constants.js의 PARTS id
  material: 'copper',    // iron | copper | aluminum | catalyst
  weightKg: 0.8,
  rarity: 'common',
  screenPos: { x, y },   // 플로팅 "+₩" 텍스트 위치
});
```

- 부품 목록·재료·도구 상수는 `src/shared/constants.js`에서 가져다 쓴다.
- 돈·창고·스킬 계산은 전부 `src/game/`이 하니 씬은 연출만 맡으면 된다.
- 게임 쪽 이벤트 구독: `money:changed`, `scrap:changed`, `tool:changed`,
  `car:spawned`, `debt:paid`, `prestige` (payload는 `src/shared/events.js` 주석 참조).

현재 `stub.js`는 자리 표시용. 실제 씬이 들어오면 `src/main.js`의 import만 바꾸면 된다.

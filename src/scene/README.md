# src/scene — 찰떡 담당 (구현 완료)

Three.js 폐차장 씬·폐차 3D 모델·파괴 연출.

| 파일 | 역할 |
|---|---|
| `index.js` | 게임 엔진과 잇는 어댑터. `initScene(container, engine)` |
| `ScrapScene.js` | 렌더러/카메라/OrbitControls/조명, 콘크리트 패드, Raycaster 조작, 도구별 제스처, 이벤트 발행 |
| `CarModel.js` | 차량 1대 = 고정 차체 + 해당 등급 `partIds` 부품 (PBR 녹, 호버 발광, 약점, 내구도 변색) |
| `DestructionFX.js` | 스파크·절단 불꽃·충격파·카메라 셰이크·파편 물리·플로팅 라벨 |

## 인터페이스

```js
import { initScene } from './scene/index.js';

const handle = initScene(document.querySelector('#scene'), engine);
handle.spawnCar(0);        // 엔진 spawnCar(tier) 호출 + 3D 차 배치 (0 경차 ~ 4 버스)
// 희귀차는 엔진의 currentCar.rareKind('oldcar'|'tank')를 읽어 자동 반영
handle.setTool('wrench');  // 도구 교체 (보통은 engine.buyNextTool → bus 'tool:changed'로 자동)
handle.dispose();
```

부품이 떨어지면 씬이 공유 버스로 알린다 (엔진이 돈·창고 계산):

```js
bus.emit('part:detached', {
  partId: 'wiring',      // shared/constants.js PARTS id
  material: 'copper',    // iron | copper | aluminum | catalyst
  weightKg: 0.8,
  rarity: 'common',
  screenPos: { x, y },   // 캔버스 기준 CSS px (플로팅 "+₩" 위치)
  // 부가: name, isCrit, toolId, power, at
});
```

## 조작 (도구별 하이브리드)

| 도구 id | 제스처 | 비고 |
|---|---|---|
| `tweezers` (힘 1) | 홀드 | 배선 뜯기 |
| `wrench` (힘 3) | 원형 드래그 | 볼트 세트 |
| `grinder` (힘 8) | 절단선 따라 긋기 | 도어 |
| `hydraulic` (힘 20) | 홀드 | 강한 충격 |
| `crane` (힘 50) | 탭 | 충격파 + 셰이크 |
| `shredder` (힘 150) | 탭 | 한 방 |

- 부품의 `requiredPower`보다 도구 힘이 낮으면 거의 데미지가 안 들어가고 안내 문구가 뜬다.
- 힘이 `requiredPower × 6` 이상이면 같은 계열(패널/기계/패스너)이 한 번에 우수수 뜯긴다.
- 부품 약점(Weakpoint)을 맞히면 크리티컬(×2.6).

## 차종 · 희귀차

`CAR_TIERS[tier].partIds`에 있는 부품만 조립하고, 등급이 오르면 차체가 커진다
(경차 1.0 → 버스 1.85배). 희귀차는 `RARE_CARS`의 `partIds`를 그대로 쓴다
(올드카: 크롬 장식·V8 엔진 / 탱크: 장갑판·주포).

## 씬 내부 밸런싱 값

부품 체력·계열·기본 제스처·약점 위치는 `CarModel.js`의 `PART_HP`, `PART_FAMILY`,
`PART_GESTURE`, `WEAKPOINT_LOCAL`에 있고, 손맛 수치는 `ScrapScene.js`의 `TUNING`에 모여 있다.
돈·창고·스킬은 건드리지 않는다.

## 검증

```bash
npm run build                  # Vite 프로덕션 빌드
node scripts/scene-smoke.mjs   # WebGL 없이 도는 씬 스모크 테스트
```

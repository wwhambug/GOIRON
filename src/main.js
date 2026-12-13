/**
 * 1인칭 노가다 모드 진입점.
 * 클릭커 씬(src/scene/ScrapScene)은 보존하되, 기본 플레이는 FP로 전환.
 * CarModel(찰떡 부품 모델)은 FP에서도 그대로 재활용한다.
 */
import { startFpGame } from './fp/app.js';

startFpGame();

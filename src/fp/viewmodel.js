/**
 * 1인칭 도구/손 뷰모델 — 카메라에 두 손(좌/우)을 붙이고 각 손에 도구를 장착한다.
 *
 * 새 스펙(좌클릭=왼손, 우클릭=오른손)을 바로 받을 수 있게 HandRig 두 개를 두고,
 * 손마다 도구·자세(stance)를 따로 준다. 기존 호출(viewmodel.setTool(id),
 * setStance({...}), kick(), update())은 오른손 기준으로 동작하므로 하위 호환된다.
 *
 *   viewmodel.setTool('wrench', 'left')
 *   viewmodel.setStance({ working: true, kind: 'pull' }, 'left')
 *   viewmodel.setDual({ left: { tool: 'wrench', stance: {...} }, right: {...} })
 *   viewmodel.handVisible('left', true)
 *
 * DOM/WebAudio 없음 → Node에서도 import·업데이트 검증 가능.
 */

import * as THREE from 'three';
import { HandRig, TOOL_VIEW_META, TOOL_BUILDERS } from './handRig.js';

export { TOOL_VIEW_META, TOOL_BUILDERS };

export class ToolViewmodel {
  /**
   * @param {THREE.Camera} camera
   * @param {{ hands?: ('left'|'right')[] }} options 두 손을 다 보일지
   */
  constructor(camera, { hands = ['right'] } = {}) {
    this.camera = camera;
    this.root = new THREE.Group();
    this.root.name = 'ToolViewmodel';
    camera.add(this.root);

    this.hands = {};
    for (const side of ['left', 'right']) {
      const rig = new HandRig(side);
      this.root.add(rig.root);
      this.hands[side] = rig;
    }
    this.primary = 'right';
    this.walkPhase = 0;
    // 기본: 오른손에 현재 도구, 왼손은 맨손으로 대기(필요할 때 켠다)
    this.hands.left.setTool(null);
    this.hands.left.root.visible = hands.includes('left');
    this.hands.right.root.visible = hands.includes('right');
  }

  /** 특정 손의 리그. */
  hand(side = this.primary) {
    return this.hands[side === 'left' ? 'left' : 'right'];
  }

  handVisible(side, visible = true) {
    this.hand(side).root.visible = Boolean(visible);
  }

  /**
   * 도구 교체. side를 생략하면 주 손(오른손).
   * @returns {string} 장착된 도구 id
   */
  setTool(toolId, side = this.primary) {
    return this.hand(side).setTool(toolId);
  }

  setStance(stance = {}, side = this.primary) {
    this.hand(side).setStance(stance);
  }

  /** 양손을 한 번에 설정. { left: {tool, stance, visible}, right: {...} } */
  setDual({ left, right } = {}) {
    for (const [side, spec] of Object.entries({ left, right })) {
      if (!spec) continue;
      if (spec.tool !== undefined) this.setTool(spec.tool, side);
      if (spec.stance) this.setStance(spec.stance, side);
      if (spec.visible !== undefined) this.handVisible(side, spec.visible);
    }
  }

  kick(amount = 0.04, side = this.primary) {
    this.hand(side).kick(amount);
  }

  update(dt, elapsed = 0) {
    const step = Math.min(Math.max(dt, 0), 0.05);
    const any = this.hands.left.stance.moving || this.hands.right.stance.moving;
    const running = this.hands.left.stance.running || this.hands.right.stance.running;
    this.walkPhase += step * (any ? (running ? 12 : 8.2) : 1.6);
    for (const rig of Object.values(this.hands)) {
      if (!rig.root.visible) continue;
      rig.update(step, elapsed, this.walkPhase);
    }
  }
}

import { neighborsOf } from '../game/skillmap.js';

/**
 * Canvas skill-map renderer: radial 4 sectors + cross-bridges + fog.
 * View transform helpers are pure for unit tests.
 */

export const SECTOR_COLORS = ['#e4572e', '#f2b705', '#2e9e6b', '#8b5cf6'];

export function worldToScreen(point, view) {
  return {
    x: point.x * view.scale + view.offsetX,
    y: point.y * view.scale + view.offsetY,
  };
}

export function screenToWorld(point, view) {
  return {
    x: (point.x - view.offsetX) / view.scale,
    y: (point.y - view.offsetY) / view.scale,
  };
}

export function nodeRadius(node) {
  if (node.kind === 'core') return 1.6;
  if (node.kind === 'bridge') return 1.1;
  return 0.9;
}

/** Nearest visible node within its radius of a world point, or null. */
/**
 * 포인터 이벤트 좌표를 캔버스 내부 픽셀 좌표로 변환한다.
 * 캔버스는 CSS width:100%로 표시 크기가 내부 해상도(720×520)와 다르므로
 * offsetX를 그대로 쓰면 클릭 위치가 어긋난다 (스킬맵 클릭 버그의 원인).
 */
export function canvasPoint(clientX, clientY, rect, canvasWidth, canvasHeight) {
  return {
    x: ((clientX - rect.left) / rect.width) * canvasWidth,
    y: ((clientY - rect.top) / rect.height) * canvasHeight,
  };
}

export function pickNode(nodes, worldPoint) {
  let best = null;
  let bestDist = Infinity;
  for (const node of nodes) {
    if (!node.visible && !node.unlocked) continue;
    const dx = node.position.x - worldPoint.x;
    const dy = node.position.y - worldPoint.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= nodeRadius(node) + 0.8 && dist < bestDist) {
      best = node;
      bestDist = dist;
    }
  }
  return best;
}

function nodeColor(node) {
  if (node.kind === 'core') return '#ffd166';
  if (node.kind === 'bridge') return '#e0e0e0';
  return SECTOR_COLORS[node.sector];
}

export function drawSkillmap(ctx, nodes, view, { width, height, selectedId = null, time = 0 } = {}) {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#171512';
  ctx.fillRect(0, 0, width, height);

  const byId = new Map(nodes.map((n) => [n.id, n]));

  // Edges between visible neighbours.
  ctx.lineWidth = 1.5;
  for (const node of nodes) {
    if (!node.visible && !node.unlocked) continue;
    const a = worldToScreen(node.position, view);
    for (const nid of neighborsOf(node.id)) {
      const other = byId.get(nid);
      if (!other || (!other.visible && !other.unlocked)) continue;
      if (node.id > nid) continue; // draw each edge once
      const b = worldToScreen(other.position, view);
      ctx.strokeStyle = node.unlocked && other.unlocked
        ? 'rgba(255,209,102,0.8)'
        : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  // Fog dots for hidden nodes.
  for (const node of nodes) {
    if (node.visible || node.unlocked) continue;
    const p = worldToScreen(node.position, view);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nodes.
  for (const node of nodes) {
    if (!node.visible && !node.unlocked) continue;
    const p = worldToScreen(node.position, view);
    const r = Math.max(7, nodeRadius(node) * view.scale * 0.62);
    const color = nodeColor(node);

    if (node.state === 'adjacent') {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 1.45, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (node.state === 'purchasable') {
      const pulse = 1 + Math.sin(time / 300) * 0.15;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 1.5 * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = node.unlocked ? color : '#2b2822';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (node.kind === 'bridge') {
      ctx.moveTo(p.x, p.y - r);
      ctx.lineTo(p.x + r, p.y);
      ctx.lineTo(p.x, p.y + r);
      ctx.lineTo(p.x - r, p.y);
      ctx.closePath();
    } else {
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();

    if (node.id === selectedId) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (node.kind !== 'core' && !node.unlocked) {
      ctx.fillStyle = '#eee';
      ctx.font = `${Math.max(10, r)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(node.cost), p.x, p.y);
    }
  }
}

/**
 * Interactive canvas: drag to pan, wheel to zoom, click a node.
 * onNodeClick(node) fires for clicks that were not drags.
 */
export function attachSkillmap(canvas, getNodes, onNodeClick, onHover = () => {}) {
  const view = { scale: 13, offsetX: canvas.width / 2, offsetY: canvas.height / 2 };
  let selectedId = null;
  let hoverId = null;
  let drag = null;

  function frame(time) {
    // 장부가 닫혀 캔버스가 안 보이면 그리지 않는다 (상시 RAF 낭비 방지)
    if (canvas.offsetParent !== null) {
      const ctx = canvas.getContext('2d');
      drawSkillmap(ctx, getNodes(), view, {
        width: canvas.width,
        height: canvas.height,
        selectedId: hoverId ?? selectedId,
        time,
      });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  const point = (e) => canvasPoint(
    e.clientX, e.clientY, canvas.getBoundingClientRect(), canvas.width, canvas.height,
  );

  canvas.addEventListener('pointerdown', (e) => {
    const p = point(e);
    drag = { x: p.x, y: p.y, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = point(e);
    if (!drag) {
      const node = pickNode(getNodes(), screenToWorld(p, view));
      hoverId = node?.id ?? null;
      canvas.style.cursor = node ? 'pointer' : 'grab';
      onHover(node);
      return;
    }
    const dx = p.x - drag.x;
    const dy = p.y - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
    if (drag.moved) {
      view.offsetX += dx;
      view.offsetY += dy;
      drag.x = p.x;
      drag.y = p.y;
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) {
      const node = pickNode(getNodes(), screenToWorld(point(e), view));
      selectedId = node?.id ?? null;
      if (node) onNodeClick(node);
    }
    drag = null;
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = point(e);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const before = screenToWorld(p, view);
    view.scale = Math.min(30, Math.max(4, view.scale * factor));
    const after = worldToScreen(before, view);
    view.offsetX += p.x - after.x;
    view.offsetY += p.y - after.y;
  }, { passive: false });

  return { view };
}

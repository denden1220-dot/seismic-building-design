/* 3D 視圖（three.js）。座標單位 mm、Z 向上。按需繪製，滑鼠與觸控由 OrbitControls 處理。
   vis.mode：struct（材料顏色＋規則標示）、force（拉紅壓藍、線寬∝|N|）、util（利用率綠→黃→紅，>1 閃爍）、deform（變形疊圖）。 */
import * as THREE from 'three';
import { OrbitControls } from '../../lib/OrbitControls.js';
import { MATERIALS } from '../config/materials.js';
import { ANALYSIS } from '../config/analysis.js';
import { faceFrame } from '../core/generator.js';

const COLORS = {
  wood: { column: 0x7a4f2b, beam: 0xb98a55, brace: 0x3f6f9f },
  pasta: { column: 0xc9a227, beam: 0xe0c25a, brace: 0x4aa3a0 }
};
const HL = 0xe0302a, TENSION = 0xd32f2f, COMPRESS = 0x1f5fbf, ZERO = 0xc4c9ce, OVER = 0xd32f2f, OVER_ALT = 0xffd9d9;

export const utilColor = u => {
  if (u > 1) return OVER;
  const c = new THREE.Color();
  c.setHSL((120 * (1 - Math.min(Math.max(u, 0), 1))) / 360, 0.72, 0.42);
  return c.getHex();
};

export function createView3D(container, { onPick } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0xeef1f3);
  container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', '3D 結構視圖，可用滑鼠或觸控旋轉與縮放；點構件看受力');
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x808890, 1.7));
  const dir = new THREE.DirectionalLight(0xffffff, 1.4);
  dir.position.set(300, -400, 600);
  scene.add(dir);
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 8000);
  camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, renderer.domElement);
  let dirty = false, group = new THREE.Group(), last = null, framed = false;
  let overMeshes = [];
  scene.add(group);
  const draw = () => { dirty = false; renderer.render(scene, camera); };
  const mark = () => { if (!dirty) { dirty = true; requestAnimationFrame(draw); } };
  orbit.addEventListener('change', mark);

  const mats = new Map();
  const matOf = (color, opacity = 1) => {
    const key = color + '|' + opacity;
    if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }));
    return mats.get(key);
  };

  function clear() {
    scene.remove(group);
    group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    group = new THREE.Group(); scene.add(group); overMeshes = [];
  }

  const inHighlight = (m, hl) => hl.some(l => (l.type === 'storey' && l.k === m.storey) || (l.type === 'face' && l.k === m.storey && m.group === 'brace' && l.face === m.face));

  function setStructure(structure, highlight = [], vis = {}, materials = MATERIALS) {
    last = structure;
    clear();
    const mode = vis.mode || 'struct', res = vis.result || null;
    const byId = res ? new Map(res.members.map(r => [r.id, r])) : null;
    const nodes = new Map(structure.model.nodes.map(n => [n.id, n]));
    const mag = mode === 'deform' && res ? (vis.mag || 1) : 0;
    const pos = id => {
      const n = nodes.get(id), d = mag && res ? res.disp.get(id) : null;
      return new THREE.Vector3(n.x + (d ? d.ux * mag : 0), n.y + (d ? d.uy * mag : 0), n.z + (d ? d.uz * mag : 0));
    };
    const Nmax = res ? Math.max(1e-9, ...res.members.map(r => Math.abs(r.N))) : 1;
    for (const m of structure.model.members) {
      const A = pos(m.n1), B = pos(m.n2);
      const len = A.distanceTo(B);
      const sec = materials[m.material].section;
      const r = byId?.get(m.id);
      let color = COLORS[m.material][m.group], scale = 1, over = false;
      if (mode === 'struct') { if (inHighlight(m, highlight)) color = HL; }
      else if (r && mode === 'force') {
        const f = Math.abs(r.N) / Nmax;
        color = f < (vis.nearZero ?? ANALYSIS.nearZero) ? ZERO : r.N > 0 ? TENSION : COMPRESS;
        scale = 0.55 + 1.9 * f;
      } else if (r && (mode === 'util' || mode === 'deform')) {
        color = utilColor(r.util); over = r.util > 1;
        if (mode === 'deform' && r.util <= 1) color = utilColor(r.util);
      }
      const geo = sec.type === 'round'
        ? new THREE.CylinderGeometry(Math.max(sec.d / 2, 0.6), Math.max(sec.d / 2, 0.6), len, 10)
        : new THREE.BoxGeometry(sec.w, len, sec.t);
      const mesh = new THREE.Mesh(geo, matOf(color));
      mesh.scale.set(scale, 1, scale);
      mesh.position.copy(A).add(B).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
      mesh.userData.memberId = m.id;
      group.add(mesh);
      if (over) overMeshes.push(mesh);
      if (vis.selectedId === m.id || (res && vis.markWorst && res.worst.id === m.id && res.worst.util > 0)) {
        const ring = new THREE.Mesh(geo.clone(), matOf(vis.selectedId === m.id ? 0xc2185b : 0xff9800, 0.55));
        ring.scale.set(scale + 1.1, 1.02, scale + 1.1);
        ring.position.copy(mesh.position); ring.quaternion.copy(mesh.quaternion);
        group.add(ring);
      }
    }
    if (mode === 'deform' && res) {
      const pts = [];
      for (const m of structure.model.members) { const a = nodes.get(m.n1), b = nodes.get(m.n2); pts.push(a.x, a.y, a.z, b.x, b.y, b.z); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x8a949c })));
    }
    /* 接點破壞：把破壞的桿件兩端節點標上橘色球 */
    if (res && vis.markWorst && res.worst.mode === 'joint' && res.worst.util > 1) {
      for (const id of [res.worst.member.n1, res.worst.member.n2]) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(4.5, 14, 10), matOf(0xff9800, 0.85));
        s.position.copy(pos(id)); group.add(s);
      }
    }
    /* 樓板（示意）與底板 */
    for (const s of structure.layout.storeys) {
      const o = s.outer, hl = mode === 'struct' && highlight.some(l => l.type === 'storey' && l.k === s.k);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(o.x1 - o.x0, o.y1 - o.y0, 1.2), matOf(hl ? HL : 0x6c7a89, hl ? 0.28 : 0.14));
      slab.position.set((o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, s.z1 + (mag && res ? 0 : 0));
      if (mag && res) {
        const d = res.disp.get(structure.model.nodes.find(n => Math.abs(n.z - s.z1) < 1e-6)?.id);
        if (d) slab.position.add(new THREE.Vector3(d.ux * mag, d.uy * mag, d.uz * mag));
      }
      group.add(slab);
    }
    const o1 = structure.layout.storeys[0].outer;
    const base = new THREE.Mesh(new THREE.BoxGeometry(o1.x1 - o1.x0 + 60, o1.y1 - o1.y0 + 60, 6), matOf(0xb8b2a4));
    base.position.set((o1.x0 + o1.x1) / 2, (o1.y0 + o1.y1) / 2, -3);
    group.add(base);
    if (mode === 'struct') for (const l of highlight.filter(l => l.type === 'face')) {
      const s = structure.layout.storeys[l.k - 1];
      const f = faceFrame(s.center, l.face);
      const p0 = f.at(0), p1 = f.at(f.len);
      const w = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, s.h), matOf(HL, 0.22));
      plane.material.side = THREE.DoubleSide;
      plane.position.set((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (s.z0 + s.z1) / 2);
      plane.rotation.set(Math.PI / 2, 0, Math.atan2(p1[1] - p0[1], p1[0] - p0[0]));
      group.add(plane);
    }
    if (!framed) { resetCamera(); framed = true; }
    setBlink(false);
    mark();
  }

  /* 利用率 > 1 的桿件閃爍：在紅與淡紅之間切換。 */
  function setBlink(on) {
    for (const m of overMeshes) m.material = matOf(on ? OVER_ALT : OVER);
    mark();
  }

  function resetCamera() {
    if (!last) return;
    const lay = last.layout.storeys;
    const cx = (Math.min(...lay.map(s => s.outer.x0)) + Math.max(...lay.map(s => s.outer.x1))) / 2;
    const cy = (Math.min(...lay.map(s => s.outer.y0)) + Math.max(...lay.map(s => s.outer.y1))) / 2;
    const H = lay.at(-1).z1, span = Math.max(H, 140);
    orbit.target.set(cx, cy, H * 0.45);
    camera.position.set(cx + span * 1.25, cy - span * 1.6, H * 0.45 + span * 0.85);
    orbit.update();
    mark();
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px';
    camera.aspect = w / h; camera.updateProjectionMatrix();
    mark();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  /* 點選構件（按下與放開位置差 < 5 px 才算點選，拖曳旋轉不算） */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(group.children, false).find(h => h.object.userData.memberId);
    onPick?.(hit ? hit.object.userData.memberId : null);
  });
  /* 供測試：把構件中點投影到畫面座標 */
  const screenOf = id => {
    const mesh = group.children.find(o => o.userData.memberId === id);
    if (!mesh) return null;
    const v = mesh.position.clone().project(camera), r = renderer.domElement.getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  };
  /* 立即畫一次並取 PNG（學習單用） */
  const snapshot = () => { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/png'); };
  return { setStructure, setBlink, resetCamera, resize, snapshot, canvas: renderer.domElement, screenOf, redraw: mark, hasOver: () => overMeshes.length > 0 };
}

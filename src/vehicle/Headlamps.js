import * as THREE from 'three';

// +X left, +Z forward. The covers are part of the deforming chassis.
export function createHeadlamps(parent) {
  const rim = new THREE.TorusGeometry(0.037, 0.0045, 10, 48);
  const guide = new THREE.TorusGeometry(0.044, 0.0032, 8, 64);
  const chrome = new THREE.MeshStandardMaterial({ color: 0xbfc6ce, metalness: 0.94, roughness: 0.16 });
  const lens = new THREE.SphereGeometry(0.0328, 32, 16);
  lens.scale(1, 1, 0.48);
  const lamps = [];
  for (const side of [1, -1]) {
    const group = new THREE.Group();
    parent.add(group);
    const halo = new THREE.MeshStandardMaterial({
      color: 0x87919b, roughness: 0.28, emissive: 0xd4eaff,
    });
    const projector = new THREE.MeshPhysicalMaterial({
      color: 0x0b1628, roughness: 0.12, metalness: 0.34, clearcoat: 1,
      clearcoatRoughness: 0.025, iridescence: 0.25, emissive: 0xd6e8ff, emissiveIntensity: 0,
    });
    for (const [x, y, z, yaw] of [[0.505, 0.659, 1.955, 0.28], [0.642, 0.67, 1.862, 0.40]]) {
      const cup = new THREE.Group();
      cup.position.set(side * x, y, z);
      cup.rotation.y = side * yaw;
      cup.add(new THREE.Mesh(rim, chrome), new THREE.Mesh(guide, halo));
      const optic = new THREE.Mesh(lens, projector);
      optic.position.z = -0.003;
      cup.add(optic);
      group.add(cup);
    }
    const beam = new THREE.SpotLight(0xe4efff, 0, 48, 0.8, 1, 2);
    beam.position.set(0.61 * side, 0.65, 2.08);
    beam.target.position.set(-0.18 * side, 0.26, 18);
    parent.add(beam, beam.target);
    lamps.push({ side, group, halo, projector, beam });
  }
  return lamps;
}

export function updateHeadlamps(lamps, car, lightsOn, xrayMode) {
  const intact = car.getZoneIntegrity('front') >= 0.76;
  for (const lamp of lamps) {
    const { side, group, halo, projector, beam } = lamp;
    group.visible = intact && xrayMode === 0 && fitLamp(lamp);
    const broken = side > 0 ? car.headlightLeftBroken : car.headlightRightBroken;
    const lit = group.visible && !broken;
    halo.emissiveIntensity = lit ? (lightsOn ? 3.2 : 1.8) : 0;
    projector.emissiveIntensity = lit && lightsOn ? 2.75 : 0;
    beam.intensity = lit && lightsOn ? 48 : 0;
  }
}

// A rigid projector cannot follow a folded lens. Track three spaced points
// per cover and withdraw the insert when the housing no longer fits it.
export function bindLampCovers(lamps, geometry) {
  const rest = geometry.attributes.aRestPos;
  const point = new THREE.Vector3();
  for (const lamp of lamps) {
    lamp.cover = geometry.attributes.position;
    lamp.anchors = [[0.46, 0.62, 2.01], [0.71, 0.63, 1.85], [0.57, 0.71, 1.94]].map(([x, y, z]) => {
      const target = new THREE.Vector3(lamp.side * x, y, z);
      let nearest = 0, distance = Infinity;
      for (let i = 0; i < rest.count; i++) {
        const d = point.fromBufferAttribute(rest, i).distanceToSquared(target);
        if (d < distance) { nearest = i; distance = d; }
      }
      return { index: nearest, rest: new THREE.Vector3().fromBufferAttribute(rest, nearest), offset: new THREE.Vector3() };
    });
  }
}

const inverse = new THREE.Quaternion();
function fitLamp(lamp) {
  const { group, cover, anchors, beam, side } = lamp;
  if (!cover) return true;
  inverse.copy(group.parent.quaternion).invert();
  group.position.set(0, 0, 0);
  for (const a of anchors) {
    a.offset.fromBufferAttribute(cover, a.index).sub(group.parent.position).applyQuaternion(inverse).sub(a.rest);
    group.position.add(a.offset);
  }
  group.position.multiplyScalar(1 / anchors.length);
  beam.position.set(0.61 * side, 0.65, 2.08).add(group.position);
  return anchors.every(a => a.offset.distanceToSquared(group.position) < 0.035 ** 2);
}

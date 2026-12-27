// The solver supplies a failed member, its orientation and the time of rupture.
// Select opposing banks in material space, not in the current camera view.
// Only fractured skins need independent triangle corners.
export function fractureBanks(geometry, cut) {
  const pos = geometry.attributes.aRestPos;
  const ids = geometry.index.array;
  const banks = [];
  let nearest = 0, distance = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const d = (pos.getX(i)-cut.x)**2 + (pos.getY(i)-cut.y)**2 + (pos.getZ(i)-cut.z)**2;
    if (d < distance) { distance = d; nearest = i; }
  }
  if (distance > 0.3**2) return banks;
  const x = pos.getX(nearest), y = pos.getY(nearest), z = pos.getZ(nearest);
  const plane = (u,v,w) => u*cut.dx + v*cut.dy + w*cut.dz
    + 0.009 * Math.sin(52*u + 31*v + 43*w);
  for (let t = 0; t < ids.length; t += 3) {
    let cx = 0, cy = 0, cz = 0;
    for (let j = t; j < t+3; j++) {
      cx += pos.getX(ids[j])-x;
      cy += pos.getY(ids[j])-y;
      cz += pos.getZ(ids[j])-z;
    }
    const sign = plane(cx/3, cy/3, cz/3) < 0 ? -1 : 1;
    for (let j = t; j < t+3; j++) {
      const u = pos.getX(ids[j])-x, v = pos.getY(ids[j])-y, w = pos.getZ(ids[j])-z;
      const r2 = u*u + v*v + w*w;
      if (r2 >= 0.24**2) continue;
      const taper = Math.max(0, 1 - Math.abs(plane(u,v,w)) / 0.105) * (1 - r2 / 0.24**2);
      if (taper > 0) banks.push({ j, weight: sign*taper });
    }
  }
  return banks;
}

export function updateFractures(entry, cuts, car) {
  const { mesh, base } = entry;
  if (entry.cuts !== cuts) {
    if (mesh.geometry !== base) mesh.geometry.dispose();
    mesh.geometry = base;
    entry.cuts = cuts;
    entry.banks = [];
  }
  if (!cuts?.length) return;
  if (mesh.geometry === base) mesh.geometry = base.toNonIndexed();
  const ids = base.index.array;
  const dst = mesh.geometry.attributes;
  for (const name of ['position','normal','aDamage','aScrape','aFold']) {
    if (!base.attributes[name]) continue;
    const src = base.attributes[name], out = dst[name];
    for (let i = 0; i < ids.length; i++) {
      if (src.itemSize === 1) out.setX(i, src.getX(ids[i]));
      else out.setXYZ(i, src.getX(ids[i]), src.getY(ids[i]), src.getZ(ids[i]));
    }
    out.needsUpdate = true;
  }
  const p = dst.position, n = dst.normal;
  cuts.forEach((cut, i) => {
    const banks = entry.banks[i] ??= fractureBanks(base, cut);
    const a = car.nodes[cut.a], b = car.nodes[cut.b];
    const x = b.x-a.x, y = b.y-a.y, z = b.z-a.z;
    const length = Math.max(0.01, Math.hypot(x,y,z));
    const progress = Math.min(1, (car.elapsedTime - cut.time) / 0.035);
    for (const {j, weight} of banks) {
      const w = weight * progress;
      const gap = 0.025 * w / length, curl = 0.022 * w;
      p.setXYZ(j, p.getX(j) + x*gap + n.getX(j)*curl,
        p.getY(j) + y*gap + n.getY(j)*curl, p.getZ(j) + z*gap + n.getZ(j)*curl);
      dst.aDamage.setX(j, Math.max(dst.aDamage.getX(j), Math.abs(w)));
    }
  });
}

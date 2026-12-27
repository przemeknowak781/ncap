import * as THREE from 'three';
import { skinGauge } from '../physics/PanelStock.js';

export function shellMaterials() {
  const inner = new THREE.MeshStandardMaterial({ color:0x382e2b, metalness:0.31, roughness:0.59 });
  const cut = new THREE.MeshStandardMaterial({
    color:0x90959a, metalness:0.76, roughness:0.43, side:THREE.DoubleSide, flatShading:true,
  });
  const polymer = new THREE.MeshStandardMaterial({
    color:0x292a2b, metalness:0.02, roughness:0.77, side:THREE.DoubleSide,
  });
  return {inner, cut, polymer};
}

function surface(parent, name, count, material) {
  const geometry = new THREE.BufferGeometry();
  for (const key of ['position','normal']) {
    geometry.setAttribute(key, new THREE.BufferAttribute(new Float32Array(count*3),3)
      .setUsage(THREE.DynamicDrawUsage));
  }
  const mesh = new THREE.Mesh(geometry,material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// Weld in rest space, ignoring UV seams but preserving each bank of a tear.
// Reverse the inner winding. Only unmatched edges get sidewalls.
function build(entry, materials) {
  const {mesh,partKey,base,banks} = entry;
  const ids = base.index.array;
  const rest = base.attributes.aRestPos;
  const split = mesh.geometry !== base;
  const signatures = new Array(ids.length).fill('');
  if (split) banks.forEach((bank,i) => {
    for (const {j,weight} of bank) signatures[j] += (weight>0 ? '+' : '-') + i;
  });
  const keys = new Map(), boundary = new Map();
  const sources = [], corners = new Uint32Array(ids.length);
  for (let j=0; j<ids.length; j++) {
    const k=ids[j];
    const key=rest.getX(k)+','+rest.getY(k)+','+rest.getZ(k)+':'+signatures[j];
    if (!keys.has(key)) {
      keys.set(key,sources.length);
      sources.push(split ? j : k);
    }
    corners[j] = keys.get(key);
  }
  function edge(a,b) {
    const key=Math.min(a,b)*sources.length+Math.max(a,b);
    if (boundary.has(key)) boundary.delete(key);
    else if (a!==b) boundary.set(key,[a,b]);
  }
  for (let i=0; i<ids.length; i+=3) {
    const a=corners[i], b=corners[i+1], c=corners[i+2];
    edge(a,b); edge(b,c); edge(c,a);
    corners[i+1]=c; corners[i+2]=b;
  }
  const bumper = partKey.endsWith('Bumper');
  const inner=surface(mesh,partKey+'_inside',sources.length,bumper ? materials.polymer : materials.inner);
  inner.geometry.setIndex(new THREE.BufferAttribute(corners,1));
  const rim=surface(mesh,partKey+'_edges',boundary.size*4,bumper ? materials.polymer : materials.cut);
  const triangles=[];
  for (let i=0;i<boundary.size*4;i+=4) triangles.push(i,i+2,i+1,i+1,i+2,i+3);
  rim.geometry.setIndex(triangles);
  return {inner,rim,sources,pairs:Array.from(boundary.values()),front:mesh.geometry,
    bankCount:banks.length,gauge:skinGauge[partKey]};
}

export function updateShell(entry, materials) {
  let sheet=entry.sheet;
  if (!skinGauge[entry.partKey]) return;
  if (!sheet || sheet.front!==entry.mesh.geometry || sheet.bankCount!==entry.banks.length) {
    if (sheet) for (const layer of [sheet.inner,sheet.rim]) {
      layer.removeFromParent();
      layer.geometry.dispose();
    }
    entry.sheet=sheet=build(entry,materials);
  }
  const {front,inner,rim,sources,pairs,gauge}=sheet;
  const {position:p,normal:n}=front.attributes;
  const back=inner.geometry.attributes.position, normals=inner.geometry.attributes.normal;
  for (let i=0;i<sources.length;i++) {
    const j=sources[i];
    const x=n.getX(j), y=n.getY(j), z=n.getZ(j);
    const k=1/(Math.sqrt(x*x+y*y+z*z)||1);
    normals.setXYZ(i,-k*x,-k*y,-k*z);
    back.setXYZ(i,p.getX(j)-gauge*k*x,p.getY(j)-gauge*k*y,p.getZ(j)-gauge*k*z);
  }
  const wall=rim.geometry.attributes.position;
  for (let i=0;i<pairs.length;i++) {
    const [a,b]=pairs[i];
    wall.copyAt(4*i,p,sources[a]); wall.copyAt(4*i+1,p,sources[b]);
    wall.copyAt(4*i+2,back,a); wall.copyAt(4*i+3,back,b);
  }
  back.needsUpdate=normals.needsUpdate=wall.needsUpdate=true;
  rim.geometry.computeVertexNormals();
}

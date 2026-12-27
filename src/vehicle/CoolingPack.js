import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from '../../vendor/BufferGeometryUtils.js';

const sat = x => Math.min(1,Math.max(0,x));
const box = (x,y,z,w,h,d,segments=1) =>
  new THREE.BoxGeometry(w,h,d,segments,2,1).translate(x,y,z);
const stud = (x,y,z,r,h) => new THREE.CylinderGeometry(r,r,h,6).translate(x,y,z);

// Templates stay in vehicle coordinates. Every update starts from rest,
// so reversing a preset and repeated draws never accumulate distortion.
function batch(parent, name, pieces, material) {
  const g=mergeVertices(mergeGeometries(pieces));
  const mesh=new THREE.Mesh(g,material);
  mesh.name=name;
  mesh.frustumCulled=false;
  mesh.castShadow=mesh.receiveShadow=true;
  parent.add(mesh);
  const position=g.attributes.position;
  position.setUsage(THREE.DynamicDrawUsage);
  return {mesh,position,rest:position.array.slice()};
}

function warp(part, transform) {
  const {mesh,position,rest}=part;
  for (let k=0;k<rest.length;k+=3) {
    const p=transform(rest[k],rest[k+1],rest[k+2]);
    position.setXYZ(k/3,p.x,p.y,p.z);
  }
  position.needsUpdate=true;
  mesh.geometry.computeVertexNormals();
}

export function createCoolingPack(parent,fin,polymer,metal,rubber) {
  const core=[new THREE.BoxGeometry(0.68,0.27,0.049,32,12,2).translate(0,0.481,1.79)];
  const trim=[box(0,0.635,1.79,0.73,0.041,0.072,32),box(0,0.333,1.79,0.71,0.029,0.055,24)];
  const rails=[box(0,0.661,1.82,1.05,0.012,0.068,36),box(0,0.638,1.853,1.05,0.046,0.009,36)];
  for (const sign of [-1,1]) {
    const x=sign*0.164;
    trim.push(box(sign*0.35,0.48,1.79,0.033,0.3,0.065));
    trim.push(new THREE.TorusGeometry(0.115,0.009,6,36).translate(x,0.48,1.75));
    trim.push(new THREE.CylinderGeometry(0.033,0.033,0.026,12).rotateX(Math.PI/2).translate(x,0.48,1.75));
    for (let j=0;j<7;j++) {
      const t=2*Math.PI*j/7;
      trim.push(new THREE.BoxGeometry(0.078,0.029,0.005,3).rotateX(0.48)
        .rotateZ(t+0.2).translate(x+0.069*Math.cos(t),0.48+0.069*Math.sin(t),1.75));
    }
    for (let j=0;j<4;j++) {
      const sx=sign*(0.105+0.121*j);
      trim.push(box(sx,0.669,1.82,0.05,0.006,0.038));
      rails.push(stud(sx,0.678,1.82,0.011,0.014));
    }
    for (let j=0;j<13;j++) trim.push(box(sign*(0.065+0.035*j),0.658,1.775,0.013,0.019,0.058));
  }
  const cap=stud(0.292,0.681,1.76,0.031,0.036);
  trim.push(cap,box(0,0.667,1.835,0.118,0.022,0.058));
  rails.push(stud(0,0.684,1.832,0.014,0.025));
  const brace=[new THREE.CylinderGeometry(0.016,0.016,1.0336,12,36).rotateZ(Math.PI/2)];
  for (const s of [-1,1]) {
    brace.push(box(s*0.488,0,0,0.07,0.022,0.049,3),stud(s*0.493,0.015,0,0.011,0.015));
  }
  // Ring coordinates of a hose in a straight reference pose.
  const hose=new THREE.CylinderGeometry(0.022,0.022,1,12,26,true).translate(0,0.5,0);
  return {
    stack:[batch(parent,'radiatorCore',core,fin),batch(parent,'fanShroud',trim,polymer),
      batch(parent,'slamPanel',rails,metal)],
    brace:batch(parent,'towerBrace',brace,metal), hose:batch(parent,'coolantHose',[hose],rubber),
    mounts:Array.from({length:6},()=>new THREE.Vector3()),
    pressure:new Float32Array(3),
  };
}

// A stack has six independent mounts. A local loss of free space between
// the nose and axle shortens that end and rolls the top flange rearward.
export function updateCoolingPack(pack,car,engine,braceL,braceR) {
  const {left,up,forward}=car.basis;
  const {mounts,pressure}=pack;
  const n=car.nodeMap;
  const side=['r','m','l'];
  for (let j=0;j<3;j++) {
    const suffix=side[j];
    const a=n.get('f0_b'+suffix), b=n.get('f1_b'+suffix);
    const span=(a.x-b.x)*forward.x+(a.y-b.y)*forward.y+(a.z-b.z)*forward.z;
    pressure[j]=sat((a.lz-b.lz-span-0.045)/0.55);
    for (const row of [0,1]) {
      const node=n.get((j===1?'f05_':'f05_web_')+(row?'t':'b')+suffix);
      mounts[j+row*3].copy(node)
        .addScaledVector(left,(j-1)*0.38-node.lx)
        .addScaledVector(up,(row?0.86:0.30)-node.ly)
        .addScaledVector(forward,1.79-node.lz);
    }
  }
  const p=new THREE.Vector3(), q=new THREE.Vector3();
  function surface(x,y,z) {
    const j=x<0?0:1, u=1+x/0.38-j, v=(y-0.30)/0.56;
    const load=pressure[j]+(pressure[j+1]-pressure[j])*sat(u);
    p.lerpVectors(mounts[j],mounts[j+1],u);
    q.lerpVectors(mounts[j+3],mounts[j+4],u);
    p.lerp(q,v);
    const buckle=0.024*Math.sin(29*x+6*v)+0.011*Math.sin(59*x-3*v);
    p.addScaledVector(up,load*(buckle-0.097*v));
    p.addScaledVector(forward,(z-1.79)*(1-0.55*load)+load*(0.55*buckle-0.056*v));
    return p;
  }
  for (const part of pack.stack) warp(part,surface);

  // The coolant outlet stays on the block and the other end follows the
  // moving upper tank. Excess hose length bends upwards between the ends.
  const start=new THREE.Vector3(0.119,0.125,0.284).applyQuaternion(engine.quaternion).add(engine.position);
  const end=surface(0.275,0.628,1.755).clone();
  const slack=sat((0.32-start.distanceTo(end))/0.25);
  const axis=new THREE.Vector3().subVectors(end,start).normalize();
  const normal=new THREE.Vector3().crossVectors(up,axis);
  if (normal.lengthSq()<1e-8) normal.copy(left);
  normal.normalize();
  const binormal=new THREE.Vector3().crossVectors(axis,normal).normalize();
  warp(pack.hose,(x,t,z)=>{
    const arc=4*t*(1-t);
    return p.lerpVectors(start,end,t).addScaledVector(normal,x+arc*(0.025+0.055*slack))
      .addScaledVector(binormal,z+arc*(0.046+0.024*slack));
  });

  // Preserve the two tower anchors while the span bows into the bay.
  const loss=Math.max(0,1.0336-Math.hypot(braceL.x-braceR.x,braceL.y-braceR.y,braceL.z-braceR.z));
  const bend=Math.min(0.165,Math.sqrt(0.36*loss)+0.052*pressure[1]);
  warp(pack.brace,(x,y,z)=>{
    const t=x/1.0336+0.5;
    const shape=4*t*(1-t)*(1+(pressure[2]-pressure[0])*(t-0.5));
    return p.lerpVectors(braceR,braceL,t).addScaledVector(up,y-0.24*shape*bend)
      .addScaledVector(forward,z-shape*bend);
  });
}

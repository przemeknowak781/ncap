// Node 24, uruchom z katalogu repozytorium lub podaj ścieżkę jako argument.
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const file = p => pathToFileURL(resolve(process.argv[2] || '.',p)).href;
registerHooks({resolve(id,ctx,next){return next(id==='three'?file('vendor/three.module.min.js'):id,ctx)}});
const {SoftBodyCar}=await import(file('src/physics/SoftBodyCar.js'));
const {WorldBuilder}=await import(file('src/world/WorldBuilder.js'));
const {SCENARIOS}=await import(file('src/world/Scenarios.js'));
function setup(){
  const c=new SoftBodyCar();
  const w=Object.assign(Object.create(WorldBuilder.prototype),{
    boxes:[],cylinders:[],surfaceZones:[],bumps:[],ramps:[],cones:[],animatedWaterMats:[],
    worldGroup:{add(){}},concretePbr:{normalMap:null,roughnessMap:null,map:null},
    odbTex:{map:null,normalMap:null},hazardTex:null,waterNormalTex:null,
    clearScenario(){},addSignboard(){},addRoadMarkings(){},addBrakingLine(){},addCone(){}
  });
  return {c,w};
}
const rnd=x=>Number(x.toFixed(3));
const tick=(c,w,dt)=>{c.impactEvents.length=0;c.step(dt,w)};
const {c,w}=setup();
for(let i=0;i<180;i++)tick(c,w,1/60);
const load=c.wheels.reduce((v,t)=>v+t.normalLoad,0);
const out={model:{massKg:rnd(c.totalMass),nodes:c.nodes.length,beams:c.beams.length,weightN:rnd(9.81*c.totalMass),staticTireLoadN:rnd(load),staticSpeed:rnd(c.speedKmh)},crashes:[],brakes:[]};
const start=c.elapsedTime;c.throttle=1;
while(c.speedKmh<100 && c.elapsedTime-start<20)tick(c,w,1/60);
out.model.acceleration={seconds:rnd(c.elapsedTime-start),kmh:rnd(c.speedKmh)};
for(const offsetBarrier of [false,true])for(const speed of [50,90])for(const [fps,scale] of [[30,1],[60,1],[120,1],[144,1],[60,0.25],[60,0.1]]){
  const {c,w}=setup();
  SCENARIOS['crash-compare'].launchAction({speed},c,w,{offsetBarrier});
  let before=null;
  while(c.elapsedTime<6){
    const v=c.speedKmh;
    tick(c,w,scale/fps);
    if(before===null && c.impactEvents.some(e=>e.kind==='wall'))before=rnd(v);
    if(c.majorCrashDetected && c.elapsedTime-c.majorCrashTime>1.65)break;
  }
  out.crashes.push({offsetBarrier,speed,fps,scale,beforeWallFrame:before,reportedKmh:rnd(c.majorCrashSpeedKmh),peakG:rnd(c.peakG),broken:c.getBeamStats().broken,cabinPct:rnd(100*c.getZoneIntegrity('cabin')),airbags:c.airbagsDeployed,engine:c.engineAlive});
}
for(const lane of ['dry','wet'])for(const abs of [true,false]){
  const {c,w}=setup();
  SCENARIOS['wet-braking'].launchAction({lane,speed:70},c,w);
  w.boxes=[]; // Przedłużenie wolnej drogi, aby zmierzyć pełne zatrzymanie.
  c.absEnabled=abs;
  while(c.basis.pos.z<8.5 && c.elapsedTime<5)tick(c,w,1/60);
  c.cruiseTargetSpeed=null;c.brake=1;
  const kmh=rnd(c.speedKmh),z=c.basis.pos.z;
  let stop=null;
  for(let i=0;i<600;i++){
    tick(c,w,1/60);
    if(stop===null && c.basis.vel.z<=0)stop=rnd(c.basis.pos.z-z);
  }
  out.brakes.push({lane,abs,kmh,firstStopM:stop,reportedM:c.brakingMeasure.finalDistance===null?null:rnd(c.brakingMeasure.finalDistance),vzAfter10s:rnd(c.basis.vel.z)});
}
console.log(JSON.stringify(out,null,2));

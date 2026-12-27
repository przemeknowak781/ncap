import {fixture} from '../../crash-fixture.mjs';
import fs from 'node:fs';
const {launch,drive}=new Function(fs.readFileSync(new URL('./scenarios.js',import.meta.url),'utf8')+';return {launch,drive}')();
for(const opt of process.argv.slice(2)){
 const [key,sp]=opt.split(':');const speed=Number(sp);
 const {car,world}=fixture();
 world.steelPoleTex=null;world.simClock=0;
 world.addSurfaceZone=(xMin,xMax,zMin,zMax,type,mu)=>world.surfaceZones.push({xMin,xMax,zMin,zMax,type,mu});
 launch(key,car,world,speed);
 let first=false,step=0, start=car.elapsedTime;
 for(let i=1;i<=1800;i++){
   car.impactEvents.length=0;

   let v0=Math.hypot(car.basis.vel.x,car.basis.vel.z)*3.6;
   const count=world.cones.filter(c=>c.knocked).length;
   drive(key,car,world,i-1);
   if(world.cones.filter(c=>c.knocked).length>count)console.log('cone',i);
   if(key==='wet'&&i%60===0)console.log('wet',i,car.basis.pos.x.toFixed(2),car.basis.pos.z.toFixed(2),car.aquaplaningActive);

   if(car.firstContact&&!first){
     first=i;console.log(key,speed,'hit',first,car.firstContact.time-start,car.firstContact.speedKmh,v0);
   }
   const p=car.basis.pos;
   if(key==='moose' ? p.z>=step : first&&(i-first)%48===0){
     if(key==='moose')step+=5;
     console.log(i,...[p.x,p.z,car.basis.forward.x,car.speedKmh,car.rollDeg].map(t=>t.toFixed(2)),world.cones.filter(c=>c.knocked).length);
   }
   if((key==='moose'&&p.z>=89)||(first&&i-first>=250))break;
 }
 console.log(opt,world.cones.filter(c=>c.knocked).map(c=>c.z),car.parts.doorFL.damage,car.parts.doorFL.fractures.length,car.sideGlassLeftShattered);
}

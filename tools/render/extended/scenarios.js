const gates=[[2,14,-1.8],[34,46,1.8],[66,82,-1.8]];
function launch(key,car,world,speed){
  world.clearScenario();
  car.espEnabled=true;car.wornTires=false;
  if(key==='side'){
    world.addRoadMarkings(0,-36,45,13,false);
    world.addSteelPole(0,0,.29,3.8);
    car.reset({x:-4.3,y:.03,z:.32},0);
    for(let i=0;i<36;i++)car.step(1/60,world);
    for(const n of car.nodes){n.vx=speed/3.6;n.vz=0;}
    car.prevCabinVel={x:speed/3.6,y:0,z:0};
    car._updateBasis(0);
  }else if(key==='wet'){
    world.addRoadMarkings(0,-15,56,12,true);
    world.addSurfaceZone(-6.2,6.2,2,42,'water',.42,'WODA',0x0ea5e9);
    world.addConcreteBarrier(-5.2,34,1.4,1.6,18,true,'wall');
    world.addConcreteBarrier(0,41.5,13,2,2,true,'wall');
    car.reset({x:.4,y:.03,z:0},0);
    car.wornTires=true;car.espEnabled=false;
    car.setInitialVelocity(speed);car.cruiseTargetSpeed=speed/3.6;
  }else if(key==='pole'){
    world.addRoadMarkings(0,-25,55,11,true);
    world.addSteelPole(0,26,.25,3.8);
    car.reset({x:0,y:.03,z:0},0);
    car.setInitialVelocity(speed);car.cruiseTargetSpeed=speed/3.6;
  }else{
    world.addRoadMarkings(0,-40,122,12,true);
    for(const [a,b,x] of gates)for(let z=a;z<=b;z+=4)for(const d of [-1,1])world.addCone(x+d*1.94,z);
    car.reset({x:-1.8,y:.03,z:-12},0);
    car.setInitialVelocity(speed);car.cruiseTargetSpeed=speed/3.6;
  }
}
function steer(car){
  const p=car.basis.pos,z=p.z;
  if(z>6)car.cruiseTargetSpeed=null;
  const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
  const desired=h=>-1.8+3.41*(smooth((h-12)/24)-smooth((h-44)/24));
  const lead=13.0;
  const error=desired(z+lead)-p.x-lead*car.basis.forward.x;
  car.steerInput=Math.max(-1,Math.min(1,error*.166-car.basis.yawRate*.10));
}

function drive(key,car,world,tick){
  if(key==='moose')steer(car);
  if(key==='wet'){
    const t=tick/240;
    car.steerInput=t>.30&&t<1.15?-.58:0;
    if(t>.90)car.brake=.85;
  }
  car.step(1/240,world);
  world.updateCones(1/240);
}

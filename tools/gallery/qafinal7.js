async function check(){
  const wait = () => new Promise(resolve=>setTimeout(resolve,30));
  const save = async name=>{
    const url = renderer.domElement.toDataURL('image/png');
    await fetch('/capture/'+name,{method:'POST', body:url});
  };
  const failed=[];
  renderer.debug.onShaderError=(gl,p,vs,fs)=>failed.push(gl.getProgramInfoLog(p)+gl.getShaderInfoLog(vs)+gl.getShaderInfoLog(fs));
  while (!visuals.loaded || !showcase.hdriCache.has('day')) await wait();
  showcase.state.autoOrbit=false;
  showcase.update(.01);
  visuals.update(0,world,camera);
  const frame=async (name,x,y,z,lookY,fov)=>{
    camera.position.set(x,y,z);camera.lookAt(0,lookY,0);camera.fov=fov;camera.updateProjectionMatrix();composer.render();
    await save(name);
  };
  const costs={};
  function renderCost(key){
    renderer.info.autoReset=false;renderer.info.reset();composer.render();
    costs[key]={calls:renderer.info.render.calls,tris:renderer.info.render.triangles};
    renderer.info.autoReset=true;
  }
  const close=async(name,eye,aim,fov)=>{
    visuals.vfx.clearAll();camera.position.set(...eye);camera.lookAt(...aim);camera.fov=fov;camera.updateProjectionMatrix();composer.render();await save(name);
  };
  const reveal=async (name,eye,aim,fov)=>{
    showcase.state.hoodHidden=true;showcase._syncVisualOverrides();visuals.update(.016,world,camera);
    await close(name,eye,aim,fov);
    showcase.state.hoodHidden=false;showcase._syncVisualOverrides();visuals.update(.016,world,camera);
  };
  const above=[.48,2.52,2.38],target=[0,.55,1.22];
  await reveal('fresh',above,target,42);
  await close('paint',[1.85,1.96,2.97],[.12,.79,1.30],31);
  const panels=visuals.skinnedMeshes.filter(e=>e.mesh.material===visuals.paintMaterial);
  await fetch('/log',{method:'POST',body:JSON.stringify(panels.map(e=>[e.partKey,e.count,e.base.index.count,e.sheet?.rim?.geometry?.attributes?.position?.count]))});
  for(const [name,honeycomb,speed,offsetBarrier] of [['left',false,64.37376,true],['right',true,64.37376,true],['wreck',true,90,true],['mid',false,50,false],['hero',false,90,false]]) {
    SCENARIOS['crash-compare'].launchAction({speed},car,world,{offsetBarrier,honeycomb});
    for(let i=0;i<240;i++){car.impactEvents.length=0;car.step(1/60,world)}
    car.impactEvents.length=0;
    const pos=car.basis.pos;
    const yaw=Math.atan2(car.basis.forward.x,car.basis.forward.z);
    const c=Math.cos(yaw),s=Math.sin(yaw);
    for(const n of car.nodes){
      const x=n.x-pos.x,z=n.z-pos.z;
      n.x=x*c-z*s;n.z=x*s+z*c;
      n.vx=n.vy=n.vz=0;
    }
    car._updateBasis(0);
    world.clearScenario();
    showcase._buildShowcaseStage();visuals.update(.016,world,camera);
    visuals.vfx.clearAll();await frame(name,4.45,1.95,3.55,.60,33);
    if(name==='hero') {
      await reveal('bay',above,target,42);
      await close('hood',[1.64,1.60,2.65],[.05,.94,1.32],32);
      await close('lamp',[-1.60,1.24,2.48],[.08,.90,1.23],28);
    }
    if(name==='mid') {
      await reveal('engine',above,target,42);
      await close('glass',[1.91,1.5,2.68],[.07,.80,1.47],29);
    }
    if(name==='left') {
      await reveal('brakes',above,target,42);
      await close('tips',[-1.5,1.66,2.38],[.25,.84,1.26],34);
    }
    if(name==='wreck') await reveal('worn',above,target,42);
    if (name==='hero') await close('nose',[.88,2.74,4.26],[0,.55,1],39);
    if (name==='wreck') await close('fold',[2.85,1.95,2.78],[.16,.62,1.23],31);
    if (name==='right') await close('door',[4.5,1.16,2.3],[.13,.53,.88],29);
    for(const entry of visuals.skinnedMeshes) if(!entry.mesh.geometry.attributes.position.array.every(Number.isFinite))failed.push(entry.mesh.name);
    await fetch('/log',{method:'POST',body:JSON.stringify({name,peak:car.crashMetrics.peakCrushM,failed})});
    showcase._clearShowcaseStage();
  }
}
check().catch(e=>fetch('/log',{method:'POST',body:e.stack}));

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
    camera.position.set(...eye);camera.lookAt(...aim);camera.fov=fov;camera.updateProjectionMatrix();composer.render();await save(name);
  };
  await frame('hero' ,4.55,1.3,4.55,0.65,29);
  renderCost('hero');
  toggleQualityMode();renderCost('high');await save('high');toggleQualityMode();
  await close('lamp',[1.16,.83,3.55],[.55,.65,1.90],15);
  await close('glass',[2.45,1.65,2.4],[.30,1.06,.53],25);
  await close('hood',[1.98,2.2,3.55],[0,.8,1.28],30);
  await close('wheel',[2.5,.57,1.98],[.77,.35,1.32],32);
  await frame('side' ,5.55,1.12,-.75,.65,31);
  camera.position.set(1.16,.54,-4.04);camera.lookAt(0,.35,-2.16);camera.fov=17;camera.updateProjectionMatrix();composer.render();
  await save('tips');

  const doors=visuals.skinnedMeshes.filter(e=>e.mesh.name.startsWith("ExtL21Mtl_door"));
  await close('brakes',[1.74,.44,1.56],[.855,.35,1.37],33);
  const tire=visuals.wheelGroups[0].tire;
  const fresh=tire?.geometry;
  const angle=car.wheels[0].steerAngle;
  car.wheels[0].steerAngle=0.56;visuals.update(0,world,camera);
  await close('fresh',[1.74,.34,2.42],[.81,.33,1.42],32);
  car.wornTires=true;visuals.update(0,world,camera);
  if(tire && tire.geometry===fresh)failed.push("wear toggle");
  await close('worn',[1.74,.34,2.42],[.81,.33,1.42],32);
  car.wornTires=false;car.wheels[0].steerAngle=angle;visuals.update(0,world,camera);
  if(tire && tire.geometry!==fresh)failed.push("wear reset");
  await close('cabin',[1.57,1.28,.14],[.11,.86,-.18],39);
  await close('inside',[.02,1.17,-.16],[.27,.83,.48],68);
  showcase.state.hoodHidden=true;showcase._syncVisualOverrides();visuals.update(.016,world,camera);
  await close('engine',[.95,2.4,2.49],[0,.6,1.35],39);
  await close('bay',[0,2.87,1.96],[0,.64,1.35],38);
  showcase.state.hoodHidden=false;showcase._syncVisualOverrides();
  const sheets=visuals.skinnedMeshes.filter(e=>e.sheet);
  if(sheets.length!==5)failed.push("shell count");
  const states={};

  function record(id){
    const summary={tear:car.parts.hood.fractures.length,split:visuals.skinnedMeshes.filter(e=>e.mesh.geometry!==e.base).map(e=>[e.mesh.name,e.banks.map(b=>b.length)]),rims:visuals.wheelGroups[0].spin.children.map(m=>[m.name,m.userData.dent]),speed:car.firstContact?.speedKmh,crush:car.crashMetrics.peakCrushM,panels:Object.keys(car.parts).filter(k=>car.parts[k].detached),front:car.getZoneIntegrity('front')};
    for (const e of visuals.skinnedMeshes) {
      const {position,normal}=e.mesh.geometry.attributes;
      if(!position.array.every(Number.isFinite)||!normal.array.every(Number.isFinite))failed.push(id+e.mesh.name);
    }
    summary.hood = car.parts.hood.nodeIds.map(k=>{const n=car.nodes[k];return [n.damageAccum,n.scrapeAccum,n.x,n.y,n.z].map(v=>+v.toFixed(2))});
    summary.lamps = visuals.headlamps.map(l=>l.group.visible);
    for(const entry of sheets){
      const {inner,rim}=entry.sheet;
      for(const m of [inner,rim])for(const a of ['position','normal']){
        if(!m.geometry.attributes[a].array.every(Number.isFinite))failed.push(id+m.name);
      }
    }
    states[id]=summary;
  }
  showcase.applyDamagePreset('crash50');visuals.update(.016,world,camera);record('50');
  await frame('mid',3.65,1.58,4.7,.63,31);
  await close('fold',[2.85,1.95,2.78],[.16,.62,1.23],31);
  await close('brakes',[2.20,.49,1.97],[.79,.32,1.29],35);
  showcase.applyDamagePreset('crash90');visuals.update(.016,world,camera);record('90');
  await close('wheel',[2.20,.49,1.97],[.79,.32,1.29],35);
  await frame('wreck',4.45,1.95,3.55,.60,33);
  await frame('left',5.45,1.1,.64,.65,36);
  await frame('right',-4.8,1.7,2.98,.65,34);
  await close('nose',[.88,2.74,4.26],[0,.55,1],39);
  await close('door',[2.95,1.3,1.25],[.65,.62,0],34);
  hud.showCrashReport(car,'crash-compare',()=>{});
  if(!hud.el.reportMetrics.innerHTML.includes('mm') || !hud.el.reportTitle.textContent.includes('89,5'))failed.push(hud.el.reportTitle.textContent);
  hud.hideReport();
  showcase.loadHDRI('night',true);
  while(!showcase.hdriCache.has('night')) await wait();
  showcase.applyDamagePreset('pristine');showcase.update(.01);visuals.update(0,world,camera);
  if(visuals.skinnedMeshes.some(e=>e.mesh.position.y!==0 || e.dmgAttr.array.some(v=>v!==0) || e.scrAttr.array.some(v=>v!==0))) failed.push('panel reset');
  if(sheets.some(e=>e.sheet.front!==e.base||e.crease.array.some(Boolean)||e.mesh.children.length!==2))failed.push('shell reset');
  if(visuals.headlamps.some(l=>!l.group.visible))failed.push("lamp reset");
  await close('beam',[3.8,2.45,6.65],[0,.44,2.4],41);
  await close('tail',[1.7,.98,-3.95],[.54,.8,-2.14],21);
  car.headlightLeftBroken=true;visuals.update(.016,world,camera);
  await close('broken',[0,.85,5.6],[0,.65,1.9],21);
  car.headlightLeftBroken=false;visuals.update(.016,world,camera);
  await frame('night' ,-4.3,1.1,-4.75,.67,30);
  for (const id of ['studio','sunset']){
    showcase.loadHDRI(id,true);
    while(!showcase.hdriCache.has(id))await wait();
    showcase._syncVisualOverrides();showcase.update(.01);visuals.update(.01,world,camera);
    await frame(id,4.6,1.08,-3.15,.66,33);
  }
  await close('paint',[1.65,1.03,.82],[.8,.73,.01],23);
  const tipMesh=visuals.skinnedMeshes.find(e=>e.mesh.name==='exhaustTips');
  const tipVertices=tipMesh?.count;
  const probeOK=!!visuals.paintMaterial?.envMap;
  const vertices=visuals.skinnedMeshes.reduce((n,e)=>n+e.count,0);
  const snapshot=()=>JSON.stringify(visuals.allMaterials.map(m=>[m.opacity,m.transparent,m.depthWrite,m.transmission]));
  const before=snapshot();
  for(let i=0;i<3;i++){visuals.cycleXRayMode();visuals.update(0,world,camera);composer.render()}
  const xrayOK=before===snapshot();
  await showcase.startCrashReel();
  for(let i=0;i<5;i++){
    showcase._startReelScene(i);
    showcase.update(1/60);
    car.step(1/60,world);visuals.update(1/60,world,camera);composer.render();
    if(visuals.paintMaterial?.envMap)failed.push("probe in reel");
  }
  for(const id of ['crash-compare','aquaplaning','wet-braking','moose-test','proving-ground']){
    loadScenario(id);car.step(1/60,world);visuals.update(1/60,world,camera);composer.render();
    if(visuals.paintMaterial?.envMap || scene.environmentIntensity!==1)failed.push("bad exit "+id);
  }
  loadScenario('showcase');showcase.update(.02);visuals.update(1/60,world,camera);composer.render();
  const probeBack=!!visuals.paintMaterial?.envMap;
  loadScenario('crash-compare');
  hud.el.toggleOffset.click();hud.el.toggleOffset.click();
  runScenarioAction({speed:64.37376});
  if (!world.honeycomb) failed.push('mode')
  visuals.update(0,world,camera);
  const look = async name=>close(name,[-1.42,1.12,64.14],[.69,.55,66.1],25);
  await look('fresh');
  for(let i=0;i<240;i++){
    car.impactEvents.length=0; car.step(1/60,world);world.syncBarrier?.();
    if (i===132) {visuals.update(.016,world,camera);await close('worn',[-3.4,1.57,62.2],[0.48,.65,65.3],33)}
  }
  visuals.update(.016,world,camera);
  await close('cabin',[-2.25,2.85,68.12],[0,0.65,64.9],44)
  visuals.vfx.clearAll();visuals.root.visible=false;
  await look('hood');
  visuals.root.visible=true;
  const hh=world.honeycomb;
  hud.showCrashReport(car,'crash-compare',()=>{});
  if(Math.abs(hh.workJ-car.energy.barrier)>0.001)failed.push('mismatch');
  if(hh.workJ<=0 || !hud.el.reportMetrics.innerHTML.includes('kJ'))failed.push("barrier or HUD");
  await fetch('/log',{method:'POST',body:JSON.stringify({energy:car.energy.report(car),barrier:hh.workJ})});
  hud.el.reportMetrics.querySelector('details').open=true;
  const plot=hud.el.reportMetrics.querySelector('polyline');
  if (plot?.getAttribute('points').split(' ').length!==193 || !hud.el.reportMetrics.textContent.includes('Samokolizje'))failed.push("new plot or work");
  const alt=world.honeycomb;
  SCENARIOS['crash-compare'].build(world,car,{honeycomb:true});
  if (world.honeycomb.workJ!==0 || alt===world.honeycomb)failed.push("reset");
  loadScenario('crash-compare');
  if (offsetBarrierMode===2) hud.el.toggleOffset.click();
  const preset=[...document.querySelectorAll('.action-chip')].find(x=>x.textContent==='56 km/h');
  if(!preset)failed.push("56 preset");
  else {
    preset.click();
    for(let i=0;i<240;i++) car.step(1/60,world);
    if(Math.abs((car.pulse?.report().peakG||0)-40.79)>0.1)failed.push(["56 pulse",offsetBarrierMode,car.pulse?.report().peakG]);
  }
  await fetch('/log' ,{method:'POST',body:JSON.stringify({failed,states,costs,tipVertices,xrayOK,vertices,doors:doors.length,probeOK,probeBack})});
}
check().catch(e=>fetch('/log',{method:'POST',body:e.stack}));

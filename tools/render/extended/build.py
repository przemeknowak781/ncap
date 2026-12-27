from pathlib import Path
src=Path('../film/camera.js').read_text()
s=Path('scenarios.js').read_text()+src[:src.index('  const segments=')].replace("!showcase.hdriCache.has('studio')","!showcase.hdriCache.has('night')").replace('1800,4*252','1600,3*225')
s+="""
  const segments=[
    ['pole',138,75,'day',269,1.11979166667,69],
    ['side',126,40.25,'day',73,.303125,51],
    ['moose',186,65,'day',0,0,0],
    ['moose',168,80,'day',0,0,0],
    ['wet',198,95,'night',347,1.44375,78],
  ];
  const total=1650;
  let start=834;
  const sun=sunLight.shadow.camera;
  sun.top=sun.right=8;sun.left=sun.bottom=-8;sun.updateProjectionMatrix();
  const origCloud=visuals.vfx.emitCloud.bind(visuals.vfx);
  visuals.vfx.emitCloud=o=>origCloud({...o,opacity:o.opacity*.45});
  world.addSignboard=()=>{};
  showcase._releaseBayReflection();showcase._clearShowcaseStage();
  showcase.reelRunning=true;showcase.state.autoOrbit=false;
  for(let k=0;k<segments.length;k++){
    const [key,N,speed,env,cTick,contact,impact]=segments[k];
    const moose=key==='moose',wet=key==='wet',side=key==='side';
    camera.up.set(0,1,0);
    showcase.loadHDRI(env,true);
    const sunDir=sunLight.position.clone();
    if(wet){
      renderer.toneMappingExposure*=1.53;sunLight.intensity*=1.85;
      hemiLight.intensity*=1.75;
    }
    launch(key,car,world,speed);
    let elapsed=car.elapsedTime;
    car.impactEvents.length=0;visuals.clearSkidmarksAndParticles();
    visuals.setShowcaseOverrides({hoodHidden:false,forceLights:wet,wheelSpinMode:'none',fx:null});
    let ticks=0,cones=0;
    const samples=[
      [28,35,78,105],[29,49,67,113],[24,67,106,119],[17,65,84,119],[33,38,78,149]
    ][k];
    await logFilm([key,start,N,moose?'':start+impact]);
    for(let i=0;i<N;i++){
      const n=start+i, u=i/(N-1),v=smooth(u),delta=i-impact;
      const shot=preview?samples.indexOf(i):-1;
      const t=delta<0?delta-Math.round((side?.033:.076)*Math.max(0,-delta-26)**2):
        delta+Math.round(.063*Math.max(0,delta-37)**2);
      let target=moose?(speed===65?120:82)+i*8:cTick+t;
      if(wet&&delta>93)target=cTick+291+(delta-93)*8;
      let dt=(target-ticks)/240;
      car.impactEvents.length=0;
      while(ticks<target){
        drive(key,car,world,ticks++);
        if(moose&&world.cones.filter(c=>c.knocked).length>cones) {
          cones=world.cones.filter(c=>c.knocked).length;
          await logFilm(['cone',n,ticks,cones]);
        }
      }
      if(preview&&shot<0)continue;
      const p=car.basis.pos,z=p.z,x=p.x;
      sunLight.position.copy(sunDir);sunLight.position.x+=x;sunLight.position.z+=z;sunLight.target.position.set(x,0,z);
      if(k===0){
        if(i<30)aim(4.02,.92,z+4.67,0,.52,z+.25,32);
        else if(i<105)aim(4.75-.58*u,2.55+.78*u,Math.min(27.5-1.42*u,z+3.46),.1,.56,z+.92,35);
        else aim(x+4.7-u,1.2+.49*u,z+3.56,x,.56,z+.82,35);
      }
      if(side){
        if(i<32)aim(-3.85,6.45,6.75,x*.64,.46,.3,36);
        else if(i<88)aim(.67+u*1.64,2.42+u,6.95-1.42*u,.57*x,.61,z+.15,29.8);
        else aim(2.64+.50*u,4.76-1.85*u,-4.88+u*.86,x+.16,.59,z-.11,34);
      }
      if(moose){
        const f=car.basis.forward;
        if(z<17)aim(x-1.13,2.78,z-7.92,x+.28,.5,z+1.68,34);
        else if(z<60)aim(x*.25+.42,10.84,z-9.16,x*.34,0,z+1.49,41);
        else aim(x+3.88,2.07,z+7.61,x,.55,z-.46,30);
      }
      if(wet){
        if(i<36)aim(x+4.55,.88,z+4.47,x,.51,z+.47,34);
        else if(i<126)aim(x+6.53,1.22+.85*u,z-1.02,x,.61,z+.40,32);
        else aim(x+4.82+.76*u,1.3+u*.69,z-4.9,x,.55,z+.38,33);
      }
      visuals.update(Math.min(dt,.04),world,camera);
      filmicPass.uniforms.uSpeedBlur.value=moose?.105:Math.min(1,dt*30)*.22;
      filmicPass.uniforms.uTime.value=n/30;
      composer.render();
"""
s+=src[src.index('      g.setTransform'):src.index('      const labels=[')]
s+="""
      const labels=[
        ['04    /    SŁUP STALOWY     •     CZOŁOWO','75 km/h'],
        ['05    /    SŁUP STALOWY     •     BOKIEM','32 km/h'],
        ['06    /    PRÓBA ŁOSIA     •     SUCHY ASFALT','Wjazd  65 km/h'],
        ['07    /    PRÓBA ŁOSIA     •     SUCHY ASFALT','Wjazd  80 km/h'],
        ['08    /    AQUAPLANING     •     ESP WYŁ.','95 km/h']
      ];
      g.save();g.translate(82,994+12*(1-smooth(i/12)));
      g.fillStyle='#ff671c';g.fillRect(0,-97,44,6);
      g.fillStyle='white';g.font='600 26px Helvetica Neue, Arial';g.letterSpacing='2.5px';
      g.fillText(labels[k][0],62,-86);
      g.letterSpacing='-1.5px';g.font='bold 67px Helvetica Neue, Arial';g.fillText(labels[k][1],-3,0);
      g.restore();
      if(!moose&&delta>=-26&&delta<=37){
        g.fillStyle='#fff';g.textAlign='right';g.font='bold 30px Menlo';g.fillText('8× WOLNIEJ',1832,947);
        const ms=Math.round((ticks/240-contact)*1000);
        g.font='27px Menlo';g.fillText((ms>=0?'+':'−')+Math.abs(ms)+' ms',1832,990);
        g.textAlign='left';
      }
      if(moose){
        g.textAlign='right';g.fillStyle='white';g.font='600 25px Helvetica Neue, Arial';g.fillText('STRĄCONE PACHOŁKI',1832,940);
        g.fillStyle=cones?'#ff8b49':'white';g.font='bold 48px Menlo';g.fillText(String(cones).padStart(2,'0'),1832,994);g.textAlign='left';
      }
      if(!preview){g.fillStyle='rgba(4,6,9,'+(1-smooth((total-1-n)/25))+')';g.fillRect(0,0,1920,1080)}
      if(preview)sheets[Math.floor(k/3)].getContext('2d').drawImage(frame,shot*400,(k%3)*225,400,225);
      else {
        await save(frame,'frames/'+String(n).padStart(5,'0'));
        if(n%60===0)await logFilm('frame '+n);
      }
    }
    await logFilm([key,speed,'t',car.firstContact?car.firstContact.time-elapsed:'-',car.firstContact?.speedKmh,'cones',cones,'z',car.basis.pos.z]);
    start+=N;
    if(preview&&(k===2||k===4))await save(sheets[Math.floor(k/3)],'sheet'+Math.floor(k/3));
  }
  await logFilm('DONE '+start);
}
shootFilm().catch(e=>logFilm(e.stack));
"""
Path('camera.js').write_text(s)

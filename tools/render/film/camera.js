const logFilm=s=>fetch('/log',{method:'POST',body:String(s)});
async function shootFilm(){
  const mode=new URLSearchParams(location.search).get('mode');
  const preview=mode==='scout', wait=()=>new Promise(r=>setTimeout(r,25));
  const save=async(c,name,q=.965)=>{
    const jpg=await new Promise(r=>c.toBlob(r,'image/jpeg',q));
    if(!jpg || !(await fetch('/'+name+'.jpg',{method:'POST',body:jpg})).ok)throw Error('save '+name);
  };
  renderer.debug.onShaderError=(gl,p,vs,fs)=>logFilm(gl.getProgramInfoLog(p)+gl.getShaderInfoLog(vs)+gl.getShaderInfoLog(fs));
  while(!visuals.loaded||!showcase.hdriCache.has('day'))await wait();
  showcase.preloadAllHDRIs();
  while(!showcase.hdriCache.has('sunset')||!showcase.hdriCache.has('studio'))await wait();
  const W=preview?960:1920,H=W*9/16;
  camera.aspect=W/H;renderer.setPixelRatio(1);composer.setPixelRatio(1);
  renderer.setSize(W,H);composer.setSize(W,H);
  const surface=(w,h)=>{const a=document.createElement('canvas');a.width=w;a.height=h;return a};
  const frame=surface(W,H),g=frame.getContext('2d',{alpha:false});
  const sheets=[surface(1800,4*252),surface(1800,4*252)];
  const sat=u=>Math.min(1,Math.max(0,u)), mix=(a,b,u)=>a+(b-a)*u,smooth=t=>sat(t)**2*(3-2*sat(t));
  let seed=771234;
  Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const aim=(x,y,z,tx,ty,tz,f)=>{camera.position.set(x,y,z);camera.lookAt(tx,ty,tz);camera.fov=f;camera.updateProjectionMatrix()};
  const orbit=(a,r,h,y,z,f,x=0)=>aim(x+r*Math.sin(a),h,z+r*Math.cos(a),x,y,z,f);
  const segments=[
    ['intro',84,0,'sunset'],
    ['frontal',144,50,'day'],
    ['profile',66,50,'day'],
    ['speed',144,90,'day'],
    ['under',84,90,'day'],
    ['offset',168,90,'sunset'],
    ['bay',72,90,'day'],
    ['outro',96,90,'day']
  ];
  const total=segments.reduce((n,s)=>n+s[1],0);
  world.addSignboard=()=>{};
  const sun=sunLight.shadow.camera;
  sun.top=sun.right=7.5;sun.left=sun.bottom=-7.5;sun.updateProjectionMatrix();
  const origCloud=visuals.vfx.emitCloud.bind(visuals.vfx);
  visuals.vfx.emitCloud=o=>origCloud({...o,opacity:o.opacity*.45});
  let start=0;
  for(let k=0;k<segments.length;k++){
    const [name,N,speed,env]=segments[k];
    const off=k>=5, still=[0,2,6,7].includes(k),open=k===4||k===6;
    const cTick=speed===50?460:448;
    camera.up.set(0,1,0);
    showcase._releaseBayReflection();showcase._clearShowcaseStage();world.clearScenario();
    showcase.reelRunning=!still;showcase.state.autoOrbit=false;
    showcase.loadHDRI(env,true);
    const sunDir=sunLight.position.clone();
    if(env==='sunset')renderer.toneMappingExposure*=1.14;
    if(speed)SCENARIOS['crash-compare'].launchAction({speed},car,world,{offsetBarrier:off,honeycomb:off});
    if(still){
      if(speed){
        for(let i=0;i<240;i++){car.impactEvents.length=0;car.step(1/60,world)}
        const p=car.basis.pos,yaw=Math.atan2(car.basis.forward.x,car.basis.forward.z),c=Math.cos(yaw),s=Math.sin(yaw);
        for(const n of car.nodes){const x=n.x-p.x,z=n.z-p.z;n.x=x*c-z*s;n.z=x*s+z*c;n.vx=n.vy=n.vz=0}
        car._updateBasis(0);
      }else car.reset({x:0,y:.03,z:0},0);
      showcase._buildShowcaseStage();showcase.showcaseGroup.children.at(-1).visible=false;
      if(!speed)for(let i=0;i<25;i++)car.step(1/60,world);
      showcase._updateBayReflection();
    }
    car.impactEvents.length=0;
    visuals.clearSkidmarksAndParticles();
    visuals.setShowcaseOverrides({hoodHidden:open,forceLights:env==='sunset',wheelSpinMode:'none',fx:null});
    let ticks=0;
    const impact=k===4?20:70;
    const samples=[0,Math.floor(N*.32),Math.floor(N*.68),N-1];
    if(!still)samples.splice(0,4,k===4?0:29,k===4?19:32,impact+20,k===4?82:k===5?116:106);
    await logFilm([name,start,N,still?'static':'contact '+(start+impact),car.crashMetrics.peakCrushM]);
    for(let i=0;i<N;i++){
      const n=start+i, u=i/(N-1),v=smooth(u),delta=i-impact;
      const shot=preview?samples.indexOf(i):-1;
      const t=k===4?delta:delta<0?delta-Math.round(7*Math.max(0,-delta-26)**2/88):delta+Math.round(.07*Math.max(0,delta-37)**2);
      let target=cTick+t, dt=0;
      if(!still){
        dt=(target-ticks)/240;
        car.impactEvents.length=0;
        while(ticks<target){let d=Math.min(8,target-ticks);car.step(d/240,world);ticks+=d}
      }
      if(preview&&shot<0)continue;
      world.syncBarrier?.();
      const p=car.basis.pos,z=p.z,x=p.x;
      sunLight.position.copy(sunDir);sunLight.position.x+=x;sunLight.position.z+=z;sunLight.target.position.set(x,0,z);
      if(k===0)orbit(1.15-.68*u,6.42-.95*u,.61+.66*v,.53,.26,32);
      if(k===1){
        if(i<30)aim(3.41+i*.032,.61+.55*u,z+4.99-1.63*i/30,0,.61,z+.17,35);
        else aim(6.96-.40*u,1.18+.75*u,64.4-.92*u,0,.55,z+.15,30.5);
      }
      if(k===2)orbit(1.13-.63*u,3.38-.61*u,1.27+.63*u,.79,1.25,32);
      if(k===3){
        if(i<32)aim(-4.44,.55,z-4.85+i*.045,0,.63,z-.15,33);
        else if(i<107)aim(-4.55+.58*u,1.38+.67*u,Math.min(64.4,z+1.2)-.73*u,0,.55,z+1.18,31);
        else aim(-6.3,1.38+u*.44,63.8,0,.6,z+.23,30);
      }
      if(k===4){camera.up.set(1,0,0);aim(-1.35+.63*u,3.98-.26*u,z+1.08,0,.55,z+1.34,36)}
      if(k===5){
        if(i<31)aim(-5.20,1.15,z+3.63-2.02*i/31,0,.6,z+.15,35);
        else if(i<117)aim(-6.07+.48*u,3.75-1.38*u,67.89-1.36*u,x,.57,z+.36,35);
        else aim(x-1.25,5.65+u,60.69,x,.58,z,34);
      }
      if(k===6)orbit(-.51+.91*u,1.60-.52*u,2.52+.63*u,.55,1.27,40);
      if(k===7)orbit(.42+.74*v,3.65+2.6*v,1.57+.39*u,.59,1.08-.89*v,32);
      visuals.update(still?0:Math.min(dt,.045),world,camera);
      if(still||open)visuals.vfx.clearAll();
      filmicPass.uniforms.uSpeedBlur.value=still?0:Math.min(1,dt*30)*.34;
      filmicPass.uniforms.uTime.value=n/30;
      composer.render();
      g.setTransform(W/1920,0,0,W/1920,0,0);
      g.drawImage(renderer.domElement,0,0,1920,1080);
      const grad=g.createLinearGradient(0,734,0,1080);
      grad.addColorStop(0,'rgba(4,8,13,0)');grad.addColorStop(1,'rgba(4,8,13,.79)');
      g.fillStyle=grad;g.fillRect(0,734,1920,346);
      const labels=[
        ['BMW M3 GTS     /     ETAP 07','KINETIC IMPACT'],
        ['01    /    BARIERA SZTYWNA     •     100%','50 km/h'],
        ['01    /    PO ZDERZENIU','Zgniot maks.  499 mm'],
        ['02    /    BARIERA SZTYWNA     •     100%','90 km/h'],
        ['02    /    POWTÓRKA     •     BEZ MASKI','Komora silnika'],
        ['03    /    BARIERA ODKSZTAŁCALNA     •     40%','90 km/h'],
        ['03    /    PO ZDERZENIU','Pas przedni'],
        ['03    /    90 km/h     •     40%','Zgniot maks.  801 mm']
      ];
      g.save();g.translate(82,994+12*(1-smooth(i/12)));
      g.fillStyle='#ff671c';g.fillRect(0,k===0?-127:-97,44,6);
      g.fillStyle='white';g.font='600 26px Helvetica Neue, Arial';g.letterSpacing='2.5px';
      g.fillText(k===3 && i>=107 ? "02    /    90 km/h     •     100%" : labels[k][0],62,k===0?-116:-86);
      g.letterSpacing='-1.5px';g.font=k===0?'italic 900 101px Arial Black, Arial':'bold 67px Helvetica Neue, Arial';g.fillText(k===3 && i>=107 ? 'Zgniot maks.  731 mm':labels[k][1],-3,0);
      g.restore();
      if(!still&&(k===4||delta>=-26&&delta<=37)){
        g.fillStyle='#fff';g.textAlign='right';g.font='bold 30px Menlo';g.fillText('8× WOLNIEJ',1832,947);
        g.font='27px Menlo';g.fillText((ticks>=cTick?'+':'−')+Math.abs(Math.round((ticks/240-(speed===50?1.9135416667:off?1.865625:1.8635416667))*1000))+' ms',1832,990);
        g.textAlign='left';
      }
      if(!preview){g.fillStyle='rgba(4,6,9,'+(1-Math.min(smooth(n/15),smooth((total-1-n)/23)))+')';g.fillRect(0,0,1920,1080)}
      if(preview)sheets[Math.floor(k/4)].getContext('2d').drawImage(frame,shot*450,(k%4)*252,450,252);
      else {
        await save(frame,'frames/'+String(n).padStart(5,'0'));
        if(n===51)await save(frame,'poster');
        if(n%60===0)await logFilm('frame '+n);
      }
    }
    if(!still)await logFilm(['metrics',name,car.firstContact?.time,car.crashMetrics.peakCrushM]);
    start+=N;
    if(preview&&k%4===3)await save(sheets[Math.floor(k/4)],'sheet'+Math.floor(k/4));
  }
  await logFilm('DONE '+start);
}
shootFilm().catch(e=>logFilm(e.stack));

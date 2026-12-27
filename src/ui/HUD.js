// Live Automotive Telemetry HUD, 4-Wheel Suspension/Grip Canvas, G-Force Ball & Educational Crash Report

function floorText(meters) {
  if (meters < 1.5) return 'parter';
  const floors = Math.max(1, Math.round(meters / 3.0));
  return `${floors}. piętro`;
}

export class HUD {
  constructor(callbacks) {
    this.cb = callbacks;

    this.el = {
      scenarioPills: document.querySelectorAll('#scenario-bar .pill'),
      scenarioTitle: document.getElementById('scenario-title'),
      scenarioDesc: document.getElementById('scenario-desc'),
      scenarioActions: document.getElementById('scenario-actions'),

      btnCamera: document.getElementById('btn-camera'),
      btnXray: document.getElementById('btn-xray'),
      btnSlowmo: document.getElementById('btn-slowmo'),
      btnQuality: document.getElementById('btn-quality'),
      btnMute: document.getElementById('btn-mute'),
      btnReset: document.getElementById('btn-reset'),

      beamCountLabel: document.getElementById('beam-count-label'),
      barFront: document.getElementById('bar-front'),
      valFront: document.getElementById('val-front'),
      barCabin: document.getElementById('bar-cabin'),
      valCabin: document.getElementById('val-cabin'),
      barSusp: document.getElementById('bar-susp'),
      valSusp: document.getElementById('val-susp'),
      barRear: document.getElementById('bar-rear'),
      valRear: document.getElementById('val-rear'),
      partsStatus: document.getElementById('parts-status'),

      surfaceBadge: document.getElementById('surface-badge'),
      chassisCanvas: document.getElementById('chassis-canvas'),
      valRoll: document.getElementById('val-roll'),
      barRoll: document.getElementById('bar-roll'),
      valPitch: document.getElementById('val-pitch'),
      barPitch: document.getElementById('bar-pitch'),
      valBrakeDist: document.getElementById('val-brakedist'),

      valSpeed: document.getElementById('val-speed'),
      valGear: document.getElementById('val-gear'),
      barRpm: document.getElementById('bar-rpm'),
      valEnergy: document.getElementById('val-energy'),
      valDrop: document.getElementById('val-drop'),
      gforceCanvas: document.getElementById('gforce-canvas'),
      valGLive: document.getElementById('val-g-live'),
      valGPeak: document.getElementById('val-g-peak'),

      toggleAbs: document.getElementById('toggle-abs'),
      toggleEsp: document.getElementById('toggle-esp'),
      toggleTires: document.getElementById('toggle-tires'),
      toggleOffset: document.getElementById('toggle-offset'),

      centerAlert: document.getElementById('center-alert'),

      reportModal: document.getElementById('report-modal'),
      reportKicker: document.getElementById('report-kicker'),
      reportTitle: document.getElementById('report-title'),
      reportSeverity: document.getElementById('report-severity'),
      reportMetrics: document.getElementById('report-metrics'),
      reportParts: document.getElementById('report-parts'),
      reportInsight: document.getElementById('report-insight'),
      reportRetry: document.getElementById('report-retry'),
      reportCompare: document.getElementById('report-compare'),
      reportClose: document.getElementById('report-close'),
    };

    this.chassisCtx = this.el.chassisCanvas.getContext('2d');
    this.gCtx = this.el.gforceCanvas.getContext('2d');

    this._bindEvents();
  }

  _bindEvents() {
    this.el.scenarioPills.forEach(btn => {
      btn.addEventListener('click', () => this.cb.onSelectScenario(btn.dataset.scenario));
    });

    this.el.btnCamera.addEventListener('click', () => this.cb.onCycleCamera());
    this.el.btnXray.addEventListener('click', () => this.cb.onCycleXray());
    this.el.btnSlowmo.addEventListener('click', () => this.cb.onCycleSlowmo());
    if (this.el.btnQuality) {
      this.el.btnQuality.addEventListener('click', () => this.cb.onToggleQuality && this.cb.onToggleQuality());
    }
    this.el.btnMute.addEventListener('click', () => this.cb.onToggleMute());
    this.el.btnReset.addEventListener('click', () => this.cb.onReset());

    this.el.toggleAbs.addEventListener('click', () => this.cb.onToggleAbs());
    this.el.toggleEsp.addEventListener('click', () => this.cb.onToggleEsp());
    this.el.toggleTires.addEventListener('click', () => this.cb.onToggleTires());
    this.el.toggleOffset.addEventListener('click', () => this.cb.onToggleOffset());

    this.el.reportRetry.addEventListener('click', () => {
      this.hideReport();
      this.cb.onReset();
    });
    this.el.reportClose.addEventListener('click', () => {
      this.hideReport();
      if (this.cb.onInspectWreck) this.cb.onInspectWreck();
    });
  }

  setScenarioUI(scenario, offsetMode) {
    this.el.scenarioPills.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.scenario === scenario.id);
    });
    this.el.scenarioTitle.textContent = scenario.title;
    this.el.scenarioDesc.textContent = scenario.desc;

    this.el.scenarioActions.innerHTML = '';
    for (const act of scenario.actions) {
      const b = document.createElement('button');
      b.className = `action-chip ${act.style || ''}`;
      b.textContent = act.label;
      b.addEventListener('click', () => this.cb.onScenarioAction(act));
      this.el.scenarioActions.appendChild(b);
    }

    this.el.toggleOffset.style.display = scenario.showOffsetToggle ? 'inline-block' : 'none';
    this.updateOffsetToggle(offsetMode);
  }

  updateCameraLabel(name) {
    this.el.btnCamera.textContent = `${name} (C)`;
  }

  updateXrayLabel(mode) {
    const names = ['Soft-Body (V)', 'X-Ray (V)', 'Szkielet (V)'];
    this.el.btnXray.textContent = names[mode];
    this.el.btnXray.classList.toggle('active', mode !== 0);
  }

  updateSlowmoLabel(scale) {
    const pct = Math.round(scale * 100);
    this.el.btnSlowmo.textContent = `${pct}% (T)`;
    this.el.btnSlowmo.classList.toggle('active', scale < 0.99);
  }

  updateQualityLabel(isUltra) {
    if (!this.el.btnQuality) return;
    this.el.btnQuality.textContent = isUltra ? 'Ultra (O)' : 'High (O)';
    this.el.btnQuality.classList.toggle('ultra-on', isUltra);
  }

  updateMuteLabel(muted) {
    this.el.btnMute.textContent = muted ? '🔇' : '🔊';
  }

  updateAssistButtons(car) {
    this.el.toggleAbs.textContent = `ABS: ${car.absEnabled ? 'WŁ' : 'WYŁ'}`;
    this.el.toggleAbs.className = `assist-btn ${car.absEnabled ? 'on' : ''}`;

    this.el.toggleEsp.textContent = `ESP: ${car.espEnabled ? 'WŁ' : 'WYŁ'}`;
    this.el.toggleEsp.className = `assist-btn ${car.espEnabled ? 'on' : ''}`;

    this.el.toggleTires.textContent = car.wornTires ? 'Opony: Łyse 1.6mm' : 'Opony: Nowe 8mm';
    this.el.toggleTires.className = `assist-btn ${car.wornTires ? 'warn' : 'on'}`;
  }

  updateOffsetToggle(offsetMode) {
    this.el.toggleOffset.textContent = offsetMode ? 'Bariera: 40% Offset' : 'Bariera: 100% Czoło';
    this.el.toggleOffset.className = `assist-btn ${offsetMode ? 'warn' : 'on'}`;
  }

  showAlert(text, isInfo = false) {
    if (!text) {
      this.el.centerAlert.classList.add('hidden');
      return;
    }
    this.el.centerAlert.textContent = text;
    this.el.centerAlert.className = `center-alert ${isInfo ? 'info' : ''}`;
  }

  update(car) {
    // Speed, RPM, Gear, Energy
    this.el.valSpeed.textContent = Math.round(car.speedKmh);
    this.el.valGear.textContent = car.gear;
    const rpmPct = Math.min(100, Math.max(8, (car.rpm / 6800) * 100));
    this.el.barRpm.style.width = `${rpmPct}%`;

    const ek = car.getKineticEnergyKJ();
    const dropM = car.getEquivalentDropMeters();
    this.el.valEnergy.textContent = `${Math.round(ek)} kJ`;
    this.el.valDrop.textContent = `Upadek: ${dropM.toFixed(1)} m (${floorText(dropM)})`;

    // Roll & Pitch
    const roll = car.rollDeg;
    const pitch = car.pitchDeg;
    this.el.valRoll.textContent = `${roll >= 0 ? '+' : ''}${roll.toFixed(1)}°`;
    this.el.barRoll.style.left = `${Math.max(6, Math.min(94, 50 + roll * 3.5))}%`;

    this.el.valPitch.textContent = `${pitch >= 0 ? '+' : ''}${pitch.toFixed(1)}°`;
    this.el.barPitch.style.left = `${Math.max(6, Math.min(94, 50 + pitch * 4.5))}%`;

    // Braking distance
    if (car.brakingMeasure.active) {
      this.el.valBrakeDist.textContent = `${car.brakingMeasure.distance.toFixed(1)} m`;
    } else if (car.brakingMeasure.completed && car.brakingMeasure.finalDistance !== null) {
      this.el.valBrakeDist.textContent = `${car.brakingMeasure.finalDistance.toFixed(1)} m`;
    } else {
      this.el.valBrakeDist.textContent = '— m';
    }

    // Surface badge
    const s = car.currentSurface;
    const sClass = car.aquaplaningActive ? 'aqua' : s.type === 'water' ? 'wet' : s.type;
    this.el.surfaceBadge.className = `surface-badge ${sClass}`;
    this.el.surfaceBadge.textContent = car.aquaplaningActive
      ? 'AQUAPLANING · μ≈0.08!'
      : `${s.label} · μ=${s.mu.toFixed(2)}`;

    // Structural integrity bars
    this._setIntegrityBar(this.el.barFront, this.el.valFront, car.getZoneIntegrity('front'));
    this._setIntegrityBar(this.el.barCabin, this.el.valCabin, car.getZoneIntegrity('cabin'));
    this._setIntegrityBar(this.el.barSusp, this.el.valSusp, car.getZoneIntegrity('suspension'));
    this._setIntegrityBar(this.el.barRear, this.el.valRear, car.getZoneIntegrity('rear'));

    const stats = car.getBeamStats();
    this.el.beamCountLabel.textContent = `${stats.intact} OK · ${stats.deformed} zgięte · ${stats.broken} zerw.`;

    // Parts badges
    this._renderPartsStatus(car);

    // G-Force canvas & text
    this.el.valGLive.textContent = `${car.liveG.toFixed(1)} G`;
    this.el.valGPeak.textContent = `MAX ${car.peakG.toFixed(1)} G`;
    this._drawGForce(car.latG, car.longG);

    // 4-Wheel suspension & traction schematic
    this._drawChassisCanvas(car);
  }

  _setIntegrityBar(barEl, valEl, ratio) {
    const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
    barEl.style.width = `${pct}%`;
    barEl.className = `bar-fill ${pct > 75 ? 'ok' : pct > 42 ? 'warn' : 'danger'}`;
    valEl.textContent = `${pct}%`;
  }

  _renderPartsStatus(car) {
    const tags = [];
    for (const [key, p] of Object.entries(car.parts)) {
      if (p.detached) {
        tags.push(`<span class="part-tag detached">${p.label}: ODPADŁO</span>`);
      } else if (p.damage > 0.18) {
        tags.push(`<span class="part-tag bent">${p.label}: ZGIĘTE</span>`);
      }
    }
    if (car.airbagsDeployed) tags.push(`<span class="part-tag bent">SRS Airbag: WYSTRZELONE</span>`);
    if (car.windshieldShattered) tags.push(`<span class="part-tag detached">Szyba czołowa: PĘKNIĘTA</span>`);
    if (car.sideGlassLeftShattered || car.sideGlassRightShattered) {
      tags.push(`<span class="part-tag detached">Szyby boczne: ROZBITE</span>`);
    }
    if (car.radiatorDamaged) tags.push(`<span class="part-tag bent">Chłodnica: WYCIEK</span>`);
    if (!car.engineAlive) tags.push(`<span class="part-tag detached">Silnik: UNIERUCHOMIONY</span>`);

    if (tags.length === 0) {
      this.el.partsStatus.innerHTML = `<span class="part-tag">Wszystkie podzespoły sprawne</span>`;
    } else {
      this.el.partsStatus.innerHTML = tags.join('');
    }
  }

  _drawGForce(latG, longG) {
    const ctx = this.gCtx;
    const w = 92, h = 92, cx = 46, cy = 46, rMax = 38;
    ctx.clearRect(0, 0, w, h);

    // Rings (0.5G, 1.0G, 1.5G)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    for (const frac of [0.33, 0.66, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rMax * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Crosshair
    ctx.beginPath();
    ctx.moveTo(cx - rMax, cy); ctx.lineTo(cx + rMax, cy);
    ctx.moveTo(cx, cy - rMax); ctx.lineTo(cx, cy + rMax);
    ctx.stroke();

    // Dot position (scale 1.5G = rMax)
    const scale = rMax / 1.5;
    let dx = -latG * scale; // lateral G pulls dot opposite turn
    let dy = longG * scale; // braking (-longG) pushes dot UP
    const mag = Math.hypot(dx, dy);
    if (mag > rMax) {
      dx = (dx / mag) * rMax;
      dy = (dy / mag) * rMax;
    }

    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = mag > rMax * 0.72 ? '#ef4444' : '#38bdf8';
    ctx.fill();
  }

  _drawChassisCanvas(car) {
    const ctx = this.chassisCtx;
    const w = 168, h = 148;
    ctx.clearRect(0, 0, w, h);

    // Car outline in center
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.fillStyle = 'rgba(30, 41, 59, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(54, 18, 60, 112, 12);
    ctx.fill();
    ctx.stroke();

    // Direction arrow inside outline
    ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.beginPath();
    ctx.moveTo(84, 30); ctx.lineTo(92, 44); ctx.lineTo(76, 44); ctx.closePath();
    ctx.fill();

    // Draw 4 wheels: [FL, FR, RL, RR]
    const coords = [
      { x: 40, y: 40, label: 'LP', barX: 16 },
      { x: 128, y: 40, label: 'PP', barX: 144 },
      { x: 40, y: 108, label: 'LT', barX: 16 },
      { x: 128, y: 108, label: 'PT', barX: 144 },
    ];

    for (let i = 0; i < 4; i++) {
      const wheel = car.wheels[i];
      const c = coords[i];

      ctx.save();
      ctx.translate(c.x, c.y);
      if (!wheel.detached) ctx.rotate(-wheel.steerAngle);

      // Tire rectangle color by grip usage / aquaplaning / detached
      let col = '#22c55e';
      if (wheel.detached) col = '#ef4444';
      else if (wheel.aquaplaning) col = '#38bdf8';
      else if (wheel.gripUsage > 0.92) col = '#ef4444';
      else if (wheel.gripUsage > 0.65) col = '#f59e0b';

      ctx.fillStyle = wheel.detached ? 'rgba(239, 68, 68, 0.3)' : col;
      ctx.strokeStyle = wheel.detached ? '#ef4444' : '#f8fafc';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-7, -14, 14, 28, 3);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Vertical suspension compression bar beside each wheel
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(c.barX, c.y - 16, 7, 32);
      if (!wheel.detached) {
        const compH = Math.round(Math.max(0, Math.min(1, wheel.compression)) * 32);
        ctx.fillStyle = wheel.compression > 0.78 ? '#f59e0b' : '#38bdf8';
        ctx.fillRect(c.barX, c.y + 16 - compH, 7, compH);
      } else {
        ctx.fillStyle = '#ef4444';
        ctx.font = 'bold 10px monospace';
        ctx.fillText('✕', c.barX, c.y + 4);
      }
    }
  }

  showCrashReport(car, scenarioId, onCompareClick) {
    const spd = Math.round(car.majorCrashSpeedKmh);
    const ek = Math.round((0.5 * car.totalMass * Math.pow(spd / 3.6, 2)) / 1000);
    const dropM = car.getEquivalentDropMeters(spd);
    const peakG = car.peakG;
    const cabinPct = Math.round(car.getZoneIntegrity('cabin') * 100);
    const frontPct = Math.round(car.getZoneIntegrity('front') * 100);
    const intrusionPct = 100 - cabinPct;

    // Severity estimation based on real biomechanics (peak cabin G + cabin intrusion)
    let sevClass = 'safe';
    let sevText = 'BEZPIECZNE';
    let injuryText = 'Niskie ryzyko obrażeń — strefa zgniotu skutecznie pochłonęła energię.';
    if (peakG > 52 || intrusionPct > 24 || spd >= 85) {
      sevClass = 'critical';
      sevText = 'KRYTYCZNE / ZAGROŻENIE ŻYCIA';
      injuryText = 'Klatka bezpieczeństwa uległa deformacji, a przeciążenie przekroczyło bezpieczny próg dla ludzkiego organizmu. Przy tej prędkości strefa zgniotu nie jest w stanie pochłonąć całej energii.';
    } else if (peakG > 32 || intrusionPct > 10 || spd >= 65) {
      sevClass = 'severe';
      sevText = 'CIĘŻKIE OBRAŻENIA';
      injuryText = 'Bardzo wysokie przeciążenia i poważne uszkodzenie przodu pojazdu. Zapięte pasy i poduszki są krytyczne, jednak ryzyko poważnych urazów pozostaje wysokie.';
    } else if (peakG > 16 || spd >= 40) {
      sevClass = 'moderate';
      sevText = 'UMIARKOWANE';
      injuryText = 'Przednia strefa zgniotu uległa trwałemu odkształceniu, chroniąc kabinę pasażerską przed wgnieceniem. Wyraźny przykład, jak konstrukcja auta poświęca przód, by ratować kierowcę.';
    }

    this.el.reportKicker.textContent = 'RAPORT ZDERZENIA · ANALIZA FIZYKI SOFT-BODY';
    this.el.reportTitle.textContent = `Zderzenie przy ${spd} km/h`;
    this.el.reportSeverity.className = `severity-badge ${sevClass}`;
    this.el.reportSeverity.textContent = sevText;

    this.el.reportMetrics.innerHTML = `
      <div class="rm-card">
        <div class="rm-label">Energia kinetyczna</div>
        <div class="rm-val">${ek} kJ</div>
        <div class="rm-sub">Upadek z ${dropM.toFixed(1)} m (${floorText(dropM)})</div>
      </div>
      <div class="rm-card">
        <div class="rm-label">Szczytowe przeciążenie</div>
        <div class="rm-val">${peakG.toFixed(1)} G</div>
        <div class="rm-sub">${peakG > 32 ? 'Powyżej granicy urazów' : peakG > 16 ? 'Wysokie obciążenie pasów' : 'W strefie przeżywalności'}</div>
      </div>
      <div class="rm-card">
        <div class="rm-label">Strefa zgniotu (przód)</div>
        <div class="rm-val">${100 - frontPct}%</div>
        <div class="rm-sub">Stopień zgniecenia przodu</div>
      </div>
      <div class="rm-card">
        <div class="rm-label">Naruszenie kabiny</div>
        <div class="rm-val">${intrusionPct}%</div>
        <div class="rm-sub">Integralność klatki: ${cabinPct}%</div>
      </div>
    `;

    // List detached / bent parts
    const partBadges = [];
    for (const p of Object.values(car.parts)) {
      if (p.detached) partBadges.push(`<span class="part-tag detached">${p.label} — ODPADŁO</span>`);
      else if (p.damage > 0.18) partBadges.push(`<span class="part-tag bent">${p.label} — WYGIĘTE</span>`);
    }
    if (car.airbagsDeployed) partBadges.push(`<span class="part-tag bent">Poduszki SRS — WYSTRZELONE</span>`);
    if (car.windshieldShattered) partBadges.push(`<span class="part-tag detached">Szyba czołowa — PĘKNIĘTA</span>`);
    if (car.sideGlassLeftShattered || car.sideGlassRightShattered) {
      partBadges.push(`<span class="part-tag detached">Szyby boczne — ROZSYPANE</span>`);
    }
    if (!car.engineAlive) partBadges.push(`<span class="part-tag detached">Silnik — ZNISZCZONY</span>`);
    this.el.reportParts.innerHTML = partBadges.join('');

    // Educational takeaway tailored to speed & physics
    let extraTip = '';
    if (scenarioId === 'crash-compare') {
      const ratioTo50 = Math.pow(spd / 50, 2).toFixed(2);
      extraTip = `<br><br><strong>Wniosek dla kierowcy:</strong> Energia zderzenia przy ${spd} km/h to <strong>${ratioTo50}×</strong> energii uderzenia przy 50 km/h. Nawet niewielkie przekroczenie prędkości w mieście dramatycznie zmniejsza szanse na wyjście ze zderzenia bez obrażeń.`;
    } else if (scenarioId === 'aquaplaning') {
      extraTip = `<br><br><strong>Wniosek dla kierowcy:</strong> Na stojącej wodzie opona traci kontakt z asfaltem (aquaplaning). ${car.wornTires ? 'Zużyty bieżnik 1.6 mm obniżył próg aquaplaningu do ok. 52 km/h!' : 'Przy zbyt wysokiej prędkości nawet nowa opona nie zdąży odprowadzić wody.'} Jedyną skuteczną reakcją jest zdjęcie nogi z gazu i brak gwałtownych ruchów kierownicą.`;
    } else if (scenarioId === 'wet-braking') {
      extraTip = `<br><br><strong>Wniosek dla kierowcy:</strong> Mokry asfalt niemal podwaja drogę hamowania! ${!car.absEnabled ? 'Wyłączony ABS zablokował koła — samochód stracił sterowność i pojechał prosto w przeszkodę.' : 'Z włączonym ABS możesz jednocześnie hamować awaryjnie i ominąć przeszkodę.'}`;
    } else if (scenarioId === 'moose-test') {
      extraTip = `<br><br><strong>Wniosek dla kierowcy:</strong> Gwałtowny manewr omijania wywołuje silny wychył nadwozia i przeniesienie masy na zewnętrzne koła. ${!car.espEnabled ? 'Bez ESP tył auta łatwo wpada w niekontrolowany poślizg na śliskim odcinku.' : 'Nawet z ESP fizyki nie da się oszukać — zbyt wysoka prędkość wejścia prowadzi do utraty przyczepności.'}`;
    }

    this.el.reportInsight.innerHTML = `<strong>Ocena biomechaniczna:</strong> ${injuryText}${extraTip}`;

    // Compare button
    if (scenarioId === 'crash-compare') {
      const altSpeed = spd >= 70 ? 50 : 90;
      this.el.reportCompare.style.display = 'inline-block';
      this.el.reportCompare.textContent = `Porównaj z ${altSpeed} km/h`;
      this.el.reportCompare.onclick = () => {
        this.hideReport();
        onCompareClick(altSpeed);
      };
    } else {
      this.el.reportCompare.style.display = 'none';
    }

    this.el.reportModal.classList.remove('hidden');
  }

  showBrakingReport(car) {
    const startSpd = Math.round(car.brakingMeasure.startSpeedKmh);
    const dist = car.brakingMeasure.finalDistance;
    const surf = car.brakingMeasure.surfaceType;
    const isWet = surf === 'wet' || surf === 'water';

    this.el.reportKicker.textContent = 'WYNIK TESTU HAMOWANIA AWARYJNEGO';
    this.el.reportTitle.textContent = `Zatrzymano z ${startSpd} km/h w ${dist.toFixed(1)} m`;
    this.el.reportSeverity.className = 'severity-badge safe';
    this.el.reportSeverity.textContent = 'UNIKNIĘTO KOLIZJI';

    const reactionDist = (startSpd / 3.6) * 1.0; // 1.0s average driver reaction time
    const totalRealDist = reactionDist + dist;

    this.el.reportMetrics.innerHTML = `
      <div class="rm-card">
        <div class="rm-label">Droga hamowania</div>
        <div class="rm-val">${dist.toFixed(1)} m</div>
        <div class="rm-sub">${isWet ? 'Mokry asfalt (μ=0.56)' : 'Suchy asfalt (μ=1.02)'}</div>
      </div>
      <div class="rm-card">
        <div class="rm-label">+ Czas reakcji (1s)</div>
        <div class="rm-val">${reactionDist.toFixed(1)} m</div>
        <div class="rm-sub">Zanim noga dotknie hamulca</div>
      </div>
      <div class="rm-card">
        <div class="rm-label">Całkowita droga zatrzym.</div>
        <div class="rm-val">${totalRealDist.toFixed(1)} m</div>
        <div class="rm-sub">Reakcja + hamowanie</div>
      </div>
      <div class="rm-card">
        <div class="rm-label">System ABS</div>
        <div class="rm-val">${car.absEnabled ? 'WŁĄCZONY' : 'WYŁĄCZONY'}</div>
        <div class="rm-sub">${car.absEnabled ? 'Zachowano sterowność' : 'Koła zablokowane!'}</div>
      </div>
    `;
    this.el.reportParts.innerHTML = '';
    this.el.reportInsight.innerHTML = `<strong>Wniosek dla kierowcy:</strong> W realnym ruchu do samej drogi hamowania (${dist.toFixed(1)} m) musisz doliczyć ok. 1 sekundę czasu reakcji (${reactionDist.toFixed(1)} m przy ${startSpd} km/h) — łącznie aż <strong>${totalRealDist.toFixed(1)} m</strong>! ${isWet ? 'Na mokrej nawierzchni droga hamowania wydłuża się prawie dwukrotnie.' : 'Przetestuj teraz tę samą prędkość na mokrym pasie po prawej stronie!'}`;
    this.el.reportCompare.style.display = 'none';
    this.el.reportModal.classList.remove('hidden');
  }

  hideReport() {
    this.el.reportModal.classList.add('hidden');
  }
}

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
    this.el.toggleOffset.title = 'Zmień barierę. Dostępne są dwie sztywne oraz podatna z aluminiowym wkładem.';
    this.el.toggleOffset.textContent = ['100% · sztywna ↻', '40% · sztywna ↻', '40% · honeycomb ↻'][Number(offsetMode)];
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
    const speed = car.majorCrashSpeedKmh;
    const spd = Number(speed.toFixed(1));
    const ek = Math.round(0.5 * car.totalMass * (speed / 3.6) ** 2 / 1000);
    const dropM = car.getEquivalentDropMeters(speed);
    const peakG = car.peakG;
    const { peakCrushM, pillarLeftM, pillarRightM } = car.crashMetrics;
    const mm = m => Math.round(m * 1000);
    const loose = Object.values(car.parts).filter(p => p.detached).length;
    const sevClass = loose ? 'severe' : 'moderate';
    const sevText = loose ? 'ODERWANE ELEMENTY · ' + loose : 'BEZ ODERWANYCH ELEMENTÓW';

    this.el.reportKicker.textContent = 'RAPORT ZDERZENIA · ANALIZA FIZYKI SOFT-BODY';
    this.el.reportTitle.textContent = `Zderzenie przy ${spd.toLocaleString('pl-PL')} km/h`;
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
        <div class="rm-sub">Węzły podłogi · próbki co 4,17 ms</div>
      </div>
      <div class="rm-card">
        <div class="rm-label">Maks. zgniot przodu</div>
        <div class="rm-val">${mm(peakCrushM)} mm</div>
        <div class="rm-sub">${car.crashMetrics.peakFolded ? 'Uwaga · odwrócona sekcja w rzucie na oś auta' : 'Większe skrócenie z obu stron'}</div>
      </div>
      <div class="rm-card">
        <div class="rm-label">Skrócenie otworów drzwi</div>
        <div class="rm-val">${mm(pillarLeftM)} / ${mm(pillarRightM)} mm</div>
        <div class="rm-sub">L / P · między słupkami A i B</div>
      </div>
    `;

    if (car.energy) {
      const e = car.energy.report(car);
      const kj = v => (v / 1000).toFixed(1).replace('.', ',') + ' kJ';
      const entries = [
        ['Ruch na starcie', e.initial], ['Praca napędu, opon i powietrza', e.external],
        ['Pozostała energia ruchu', e.remaining], ['Zmiana energii potencjalnej', e.gravity],
        ['Zmiana energii sprężyn', e.elastic], ['Plastyczność belek', e.plastic],
        ['Tłumienie', e.damping], ['Zerwane połączenia', e.fracture],
        ['Wkład bariery', e.barrier], ['Pozostały kontakt z przeszkodą', e.contact],
        ['Kontakt z podłożem', e.ground], ['Kontakty wewnętrzne i stabilizatory', e.guards],
        ['Samokolizje i zginanie podłużnic', e.selfContact],
        ['Korekta położenia przy samokontakcie', e.selfProjection],
        ['Ogranicznik prędkości', e.limit], ['Korekta położenia', e.projection],
        ['Krok całkowania', e.integration], ['Nierozliczona różnica', e.residual],
      ];
      const label = e.stroke > 0 ? 'Wkład · ' + mm(e.stroke) + ' mm · ' + kj(e.barrier) : 'Zgniot plastyczny · ' + kj(e.plastic);
      this.el.reportMetrics.insertAdjacentHTML('beforeend', `
        <details class="energy-report">
          <summary>Bilans energii od startu <strong>${label}</strong></summary>
          <div>${entries.map(([key, val]) => `<span>${key}</span><b>${kj(val)}</b>`).join('')}</div>
          <small>Energia początkowa i praca zewnętrzna zasilają układ. Ujemne straty oznaczają dopływ energii. Korekty numeryczne wynikają z pracy solvera.</small>
        </details>`);
    }

    const pulse = car.pulse?.report();
    if (pulse && pulse.g.length > 1) {
      const top = Math.max(10, Math.ceil(pulse.peakG / 10) * 10);
      const points = pulse.g.map((g,i) =>
        `${i * 480 / 192},${(78 - 68 * g / top).toFixed(2)}`).join(' ');
      const fmt = n => n.toFixed(1).replace('.', ',');
      const peak = `${fmt(pulse.peakG)} g po ${fmt(pulse.peakMs)} ms`;
      this.el.reportMetrics.insertAdjacentHTML('beforeend', `
        <details class="energy-report">
          <summary>Opóźnienie wzdłużne <strong>${peak}</strong></summary>
          <svg viewBox="0 0 480 105" role="img" aria-label="Opóźnienie podłogi kabiny, maksimum ${peak}">
            <path d="M0 78H480 M120 10V78 M240 10V78 M360 10V78" stroke="#38506a" fill="none"/>
            <polyline points="${points}" stroke="#fb9461" stroke-width="2" fill="none"/>
            <g fill="#c9d8e9" font-size="11"><text y="12">${top} g</text><text y="100">0 ms</text>
              <text x="240" y="100" text-anchor="middle">100 ms</text>
              <text x="480" y="100" text-anchor="end">200 ms</text></g>
          </svg>
          <small>Oś auta przy kontakcie · 960 Hz · filtr 100 Hz · maks. zmiana prędkości ${fmt(pulse.deltaKmh)} km/h.
          Szczyt powyżej wykresu w karcie przeciążenia uwzględnia wszystkie trzy osie.</small>
        </details>`);
    }

    // List detached / bent parts
    const partBadges = [];
    for (const p of Object.values(car.parts)) {
      if (p.detached) partBadges.push(`<span class="part-tag detached">${p.label} — ODPADŁO</span>`);
      else if (p.fractures.length) partBadges.push(`<span class="part-tag bent">${p.label} · pęknięcia (${p.fractures.length})</span>`);
      else if (p.damage > 0.18 && !car.wheels.some(w => car.parts[w.partId] === p)) partBadges.push(`<span class="part-tag bent">${p.label} — WYGIĘTE</span>`);
    }
    for (const w of car.wheels) {
      const issues = [];
      if (Math.abs(w.toe) > 0.05 || Math.abs(w.camberBend) > 0.05) issues.push('zmieniona geometria');
      if (w.deflated) issues.push('utrata ciśnienia');
      else if (w.leakRate > 0) issues.push('nieszczelność');
      if (w.rimDent > 0.02) issues.push('zgięta felga');
      if (w.frontArm.broken || w.rearArm.broken || w.lateralArm.broken) issues.push('zerwany wahacz');
      if (issues.length) partBadges.push(`<span class="part-tag bent">${car.parts[w.partId].label} · ${issues.join(', ')}</span>`);
    }
    if (car.airbagsDeployed) partBadges.push(`<span class="part-tag bent">Poduszki SRS — WYSTRZELONE</span>`);
    if (car.windshieldShattered) partBadges.push(`<span class="part-tag detached">Szyba czołowa — PĘKNIĘTA</span>`);
    if (car.sideGlassLeftShattered || car.sideGlassRightShattered) {
      partBadges.push(`<span class="part-tag detached">Szyby boczne — ROZSYPANE</span>`);
    }
    if (!car.engineAlive) partBadges.push(`<span class="part-tag detached">Silnik — ZNISZCZONY</span>`);
    this.el.reportParts.innerHTML = partBadges.join('');

    const ratio = (speed / 50) ** 2;
    const comparison = scenarioId === 'crash-compare'
      ? ' Energia kinetyczna wynosi ' + ratio.toFixed(2) + '× wartość dla tego auta przy 50 km/h.' : '';
    this.el.reportInsight.textContent = 'Wyniki dotyczą konstrukcji modelu. Symulacja nie przewiduje obrażeń pasażerów.' + comparison;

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

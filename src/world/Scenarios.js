// 5 Educational Road-Safety Scenarios showcasing real soft-body deformation,
// kinetic energy scaling (50 vs 90 km/h), wet braking & ABS, aquaplaning, Moose Test & ESP, and suspension dynamics.

export const SCENARIOS = {
  'crash-compare': {
    id: 'crash-compare',
    title: 'Zderzenie 50 vs 90 km/h · wybór bariery',
    desc: 'Pod prędkościomierzem wybierz barierę sztywną lub podatną. Przy 40% pokrycia uderza lewa strona auta.',
    showOffsetToggle: true,
    actions: [30, 50, 56, 40 * 1.609344, 70, 90, 120].map(speed => ({
      label: speed.toLocaleString('pl-PL', { maximumFractionDigits: 1 }) + ' km/h',
      speed, style: speed >= 90 ? 'danger' : speed >= 70 ? 'warn' : '',
    })),
    build(world, car, opts = {}) {
      world.clearScenario();
      const offsetMode = opts.offsetBarrier || opts.honeycomb;

      // Test corridor road
      world.addRoadMarkings(0, -40, 80, 10, true);
      for (let z = 0; z <= 60; z += 10) {
        const rem = 64 - z;
        if (rem >= 0 && rem <= 60) {
          world.addSignboard(6.5, z, `${rem}m`, '#0f172a', '#f8fafc', '#f59e0b');
        }
      }

      // Rigid concrete barrier at z = 66m
      if (offsetMode) {
        // 40% Frontal Offset Barrier (left side of car strikes rigid block!)
        const edge = 0.1 * 1.84;
        const backing = 66 + (opts.honeycomb ? 0.54 : 0);
        world.addConcreteBarrier(1.35 + edge, backing + 1.2, 2.7, 2.2, 2.4, true, 'wall');
        if (opts.honeycomb) world.addHoneycomb(edge, backing);
        world.addSignboard(-2.6, 65.5, opts.honeycomb ? '40% HONEYCOMB' : 'OFFSET 40%', '#7c2d12', '#fef3c7', '#f97316');
      } else {
        world.addConcreteBarrier(0, 67.2, 10.0, 2.4, 2.4, true, 'wall');
      }

      // Side safety guide walls
      world.addConcreteBarrier(9.5, 20, 0.8, 1.0, 120, false, 'guardrail');
      world.addConcreteBarrier(-9.5, 20, 0.8, 1.0, 120, false, 'guardrail');

      car.reset({ x: 0, y: 0.03, z: -8 }, 0);
    },
    launchAction(action, car, world, opts) {
      this.build(world, car, opts);
      // Spawn closer for low speeds, slightly further for high speeds so you see approach + impact cleanly
      const dist = action.speed <= 50 ? 28 : action.speed <= 70 ? 38 : 48;
      car.reset({ x: 0, y: 0.03, z: 65 - dist }, 0);
      car.setInitialVelocity(action.speed);
      car.cruiseTargetSpeed = action.speed / 3.6;
    },
  },

  'wet-braking': {
    id: 'wet-braking',
    title: 'Hamowanie awaryjne: Suche vs Mokre i działanie ABS',
    desc: 'Lewy pas: suchy asfalt (μ=1.02). Prawy pas: mokra nawierzchnia (μ=0.56). Naciśnij hamulec (S) na czerwonej linii i sprawdź, czy wyhamujesz przed przeszkodą — przetestuj też ABS WŁ/WYŁ!',
    showOffsetToggle: false,
    actions: [
      { label: '70 km/h · Suche (Lewy pas)', lane: 'dry', speed: 70, style: '' },
      { label: '70 km/h · Mokre (Prawy pas)', lane: 'wet', speed: 70, style: 'warn' },
      { label: '90 km/h · Mokre (Prawy pas)', lane: 'wet', speed: 90, style: 'danger' },
    ],
    build(world, car) {
      world.clearScenario();
      // Left lane (x > 0): Dry asphalt; Right lane (x < 0): Wet glistening asphalt
      world.addRoadMarkings(0, -60, 110, 12, true);
      world.addSurfaceZone(-6.2, -0.1, -60, 110, 'wet', 0.56, 'MOKRY ASFALT', 0x1e3a5f, 0.55, 0.14);

      world.addSignboard(7.8, -10, 'SUCHE μ=1.02', '#14532d', '#dcfce7', '#22c55e');
      world.addSignboard(-7.8, -10, 'MOKRE μ=0.56', '#0c4a6e', '#e0f2fe', '#38bdf8');

      // Braking trigger line at z = 10
      world.addBrakingLine(-6.2, 6.2, 10, 'HAMUJ! 0m');

      // Distance boards every 10m past braking line
      for (let d = 10; d <= 80; d += 10) {
        world.addSignboard(7.5, 10 + d, `${d}m`, '#0f172a', '#e2e8f0', '#38bdf8');
        world.addSignboard(-7.5, 10 + d, `${d}m`, '#0f172a', '#e2e8f0', '#38bdf8');
      }

      // Obstacle barrier across BOTH lanes at 38m past braking line (z = 48m)
      // At 70 km/h on dry (~21m) you stop well before it; on wet (~39-48m) you slam right into it unless you steer with ABS!
      world.addConcreteBarrier(3.0, 49.0, 3.2, 1.35, 1.0, true, 'wall');
      world.addConcreteBarrier(-3.0, 49.0, 3.2, 1.35, 1.0, true, 'wall');

      // Cones framing center escape corridor (if ABS is ON, you can brake AND steer around!)
      for (let z = 20; z <= 44; z += 8) {
        world.addCone(0, z);
      }

      car.reset({ x: -3.0, y: 0.03, z: -38 }, 0);
    },
    launchAction(action, car, world) {
      this.build(world, car);
      const x = action.lane === 'dry' ? 3.0 : -3.0;
      car.reset({ x, y: 0.03, z: -26 }, 0);
      car.setInitialVelocity(action.speed);
      car.cruiseTargetSpeed = action.speed / 3.6;
    },
  },

  'aquaplaning': {
    id: 'aquaplaning',
    title: 'Aquaplaning — utrata kontaktu opon z asfaltem',
    desc: 'Wjedź w głęboką kałużę przed zakrętem. Przy zużytych oponach (1.6 mm) poduszka wodna powstaje już ok. 52 km/h, a kierownica przestaje reagować! Porównaj nowe i zużyte opony.',
    showOffsetToggle: false,
    actions: [
      { label: 'Wjazd 55 km/h', speed: 55, style: '' },
      { label: 'Wjazd 80 km/h', speed: 80, style: 'warn' },
      { label: 'Wjazd 105 km/h', speed: 105, style: 'danger' },
    ],
    build(world, car) {
      world.clearScenario();
      world.addRoadMarkings(0, -50, 120, 11, true);

      // Wet approach + deep standing water basin (z = 16 .. 72)
      world.addSurfaceZone(-5.8, 5.8, -10, 16, 'wet', 0.56, 'MOKRY ASFALT', 0x1e3a5f, 0.52, 0.15);
      world.addSurfaceZone(-5.8, 5.8, 16, 76, 'water', 0.45, 'KAŁUŻA · AQUAPLANING', 0x0ea5e9, 0.58, 0.05);

      world.addSignboard(7.6, 16, 'WODA!', '#0369a1', '#e0f2fe', '#38bdf8');
      world.addSignboard(-7.6, 16, 'WODA!', '#0369a1', '#e0f2fe', '#38bdf8');
      world.addSignboard(7.6, 52, 'ZAKRĘT ←', '#78350f', '#fef3c7', '#f59e0b');

      // Gentle forced turn left at end of water pool with angled outer barrier + cones
      world.addConcreteBarrier(-6.8, 66, 1.0, 1.2, 46, false, 'guardrail');
      world.addConcreteBarrier(-1.5, 86, 12.0, 1.5, 1.4, true, 'wall');

      // Cones guiding left escape lane starting at z = 58
      for (let i = 0; i < 6; i++) {
        world.addCone(5.5 + i * 2.2, 62 + i * 5.2);
        world.addCone(-2.0 + i * 2.2, 68 + i * 5.2);
      }

      car.reset({ x: 0, y: 0.03, z: -26 }, 0);
    },
    launchAction(action, car, world) {
      this.build(world, car);
      car.reset({ x: 0, y: 0.03, z: -24 }, 0);
      car.setInitialVelocity(action.speed);
      car.cruiseTargetSpeed = action.speed / 3.6;
    },
  },

  'moose-test': {
    id: 'moose-test',
    title: 'Test Łosia (ISO 3888-2) — Wychył podwozia i rola ESP',
    desc: 'Omiń nagle przeszkodę slalomem z lewej i wróć na swój pas bez potrącania pachołków. Obserwuj wychył nadwozia (Roll) i wyłącz ESP, aby zobaczyć gwałtowną nadsterowność!',
    showOffsetToggle: false,
    actions: [
      { label: 'Podejście 65 km/h', speed: 65, style: '' },
      { label: 'Podejście 80 km/h', speed: 80, style: 'warn' },
      { label: 'Podejście 95 km/h', speed: 95, style: 'danger' },
    ],
    build(world, car) {
      world.clearScenario();
      world.addRoadMarkings(0, -45, 115, 14, true);

      // Slippery wet/icy return section to vividly demonstrate ESP saving a spinout
      world.addSurfaceZone(-7.0, 7.0, 14, 72, 'wet', 0.58, 'ŚLISKI ASFALT', 0x1e3a5f, 0.5, 0.14);
      world.addSurfaceZone(-6.0, 1.0, 36, 56, 'ice', 0.24, 'CZARNY LÓD', 0xbae6fd, 0.42, 0.06);
      world.addSignboard(-8.5, 42, 'LÓD μ=0.24', '#164e63', '#cffafe', '#22d3ee');

      // Lane 1 entry corridor (x around -2.4, z = 0..16)
      for (let z = 4; z <= 16; z += 4) {
        world.addCone(-4.4, z);
        world.addCone(-0.4, z);
      }

      // Sudden obstacle blocking right lane at z = 24
      world.addConcreteBarrier(-2.4, 26, 3.0, 1.2, 1.2, true, 'wall');
      world.addSignboard(-6.8, 22, 'OMIŃ ←', '#991b1b', '#ffffff', '#ef4444');

      // Left evasion lane corridor (x around +3.2, z = 28..44)
      for (let z = 28; z <= 44; z += 4) {
        world.addCone(1.1, z);
        world.addCone(5.4, z);
      }

      // Return to original right lane (x around -2.4, z = 58..78)
      for (let z = 58; z <= 78; z += 4) {
        world.addCone(-4.6, z);
        world.addCone(-0.2, z);
      }

      // Outer safety guardrails
      world.addConcreteBarrier(11, 35, 0.8, 1.0, 140, false, 'guardrail');
      world.addConcreteBarrier(-11, 35, 0.8, 1.0, 140, false, 'guardrail');

      car.reset({ x: -2.4, y: 0.03, z: -28 }, 0);
    },
    launchAction(action, car, world) {
      this.build(world, car);
      car.reset({ x: -2.4, y: 0.03, z: -28 }, 0);
      car.setInitialVelocity(action.speed);
      // Cruise releases right before the first cone gate so the player steers!
      car.cruiseTargetSpeed = action.speed / 3.6;
    },
  },

  'proving-ground': {
    id: 'proving-ground',
    title: 'Plac Testowy — Praca zawieszenia, rampa i testy zderzeniowe',
    desc: 'Swobodna piaskownica fizyki soft-body: asymetryczne garby (praca 4 kół), rampa skokowa, słup stalowy (test boczny/czołowy) i ściany zderzeniowe. Włącz Siatkę Soft-Body (V)!',
    showOffsetToggle: false,
    actions: [
      { label: 'Na tor garbów (35 km/h)', target: 'bumps', style: '' },
      { label: 'Na rampę (75 km/h)', target: 'ramp', style: 'warn' },
      { label: 'Test słupa (65 km/h)', target: 'pole', style: 'danger' },
    ],
    build(world, car) {
      world.clearScenario();
      world.addRoadMarkings(0, -40, 120, 12, true);

      // 1. Asymmetric Speed Bumps track (left lane x = 0..6, z = 14..52)
      for (let i = 0; i < 6; i++) {
        const isLeft = i % 2 === 0;
        world.addSpeedBump(isLeft ? 0.1 : -3.4, isLeft ? 3.4 : -0.1, 14 + i * 5.2, 0.72, 0.19);
      }
      world.addSignboard(5.2, 12, 'GARBY 4x4', '#1e293b', '#f8fafc', '#facc15');

      // 2. Launch Ramp (right side x = -16..-10, z = 25..37)
      world.addRamp(-16.5, -10.5, 22, 34, 1.45);
      world.addSignboard(-8.5, 22, 'RAMPA', '#7c2d12', '#fef3c7', '#f97316');

      // 3. Euro NCAP Rigid Steel Pole (x = 14, z = 36)
      world.addSteelPole(14, 36, 0.24, 3.6);
      world.addSignboard(17.5, 34, 'SŁUP NCAP', '#7f1d1d', '#fecaca', '#ef4444');

      // 4. Concrete Crash Wall & Offset Block far end (z = 84)
      world.addConcreteBarrier(0, 84, 14, 2.5, 2.4, true, 'wall');
      world.addConcreteBarrier(-14, 72, 2.2, 1.8, 2.2, true, 'wall');

      // 5. Ice & Gravel patches for drifting/testing
      world.addSurfaceZone(22, 46, -10, 50, 'ice', 0.18, 'PLAC LODOWY', 0xbae6fd, 0.45, 0.06);
      world.addSurfaceZone(-42, -22, -10, 50, 'gravel', 0.56, 'SZUTER', 0x78716c, 0.6, 0.92);
      world.addSignboard(25, -10, 'LÓD μ=0.18', '#164e63', '#cffafe', '#22d3ee');
      world.addSignboard(-24, -10, 'SZUTER', '#44403c', '#fde68a', '#f59e0b');

      // Slalom cones on right side
      for (let i = 0; i < 6; i++) {
        world.addCone(14, -8 + i * 6.5);
      }

      car.reset({ x: 0, y: 0.03, z: -12 }, 0);
    },
    launchAction(action, car, world) {
      this.build(world, car);
      if (action.target === 'bumps') {
        car.reset({ x: 0, y: 0.03, z: 0 }, 0);
        car.setInitialVelocity(36);
        car.cruiseTargetSpeed = 36 / 3.6;
      } else if (action.target === 'ramp') {
        car.reset({ x: -13.5, y: 0.03, z: -14 }, 0);
        car.setInitialVelocity(75);
        car.cruiseTargetSpeed = 75 / 3.6;
      } else if (action.target === 'pole') {
        car.reset({ x: 14, y: 0.03, z: 4 }, 0);
        car.setInitialVelocity(65);
        car.cruiseTargetSpeed = 65 / 3.6;
      }
    },
  },
};

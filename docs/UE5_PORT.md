# Port Unreal Engine 5.8 — Architektura, zgodność 1:1 i raport audytu

Niniejszy dokument opisuje techniczny port symulatora **KINETIC IMPACT** z przeglądarkowej wersji WebGL/Three.js (`src/`) do natywnego projektu **Unreal Engine 5.8 C++ (`ue5/`)** na branchu `UE`.

Pełna instrukcja uruchomienia, sterowania i zasobów znajduje się w [../ue5/README.md](../ue5/README.md).

---

## 1. Mapa zgodności modułów 1:1 (WebGL JS ↔ UE 5.8 C++)

| Warstwa | Oryginał WebGL (`src/`) | Port UE 5.8 C++ (`ue5/Source/KineticImpact/`) | Status |
| :--- | :--- | :--- | :---: |
| **Solver 960 Hz (109 węzłów, 536 belek)** | `physics/SoftBodyCar.js` | `Physics/KineticSoftBodyCar.{h,cpp}` | 1:1 |
| **Mechanika zgniotu, samokolizje, grubość, energia, puls 200 ms, koła** | `CrashMechanics.js`, `SelfContact.js`, `PanelStock.js`, `WheelDamage.js`, `CrashPulse.js`, `Energy.js` | `Physics/KineticCrashModules.{h,cpp}` | 1:1 |
| **Wkład UN R94 Honeycomb (14×10)** | `physics/Honeycomb.js` | `Physics/KineticHoneycomb.{h,cpp}` | 1:1 |
| **Świat fizyczny, przeszkody, nawierzchnie, pachołki** | `world/Scenarios.js`, kolizje świata | `Physics/KineticPhysicsWorld.{h,cpp}` | 1:1 |
| **Podział siatki glTF i klasyfikacja paneli** | `vehicle/subdivide.js`, `vehicle/BodyPanels.js` | `Vehicle/KineticMeshGeometry.{h,cpp}` | 1:1 |
| **Skinning RBF, fałdy, szczeliny, podposzycie, `EngineOBB`** | `vehicle/PanelFolds.js`, `Fractures.js`, `PanelShell.js`, `CarVisuals.js` | `Vehicle/KineticCrushDeformer.{h,cpp}` | 1:1 |
| **Chłodnica, koła/bieżnik 8 mm vs 1,6 mm, zaciski, reflektory, zawieszenie** | `vehicle/CoolingPack.js`, `WheelDetail.js`, `Headlamps.js`, `MechanicalDetail.js` | `Vehicle/KineticMechanicalVisuals.{h,cpp}` | 1:1 |
| **Aktor pojazdu, kamery, sterowanie, Showcase Director** | `vehicle/CarVisuals.js`, `showcase/ShowcaseMode.js`, `main.js` | `Vehicle/KineticCarActor.{h,cpp}` | 1:1 |
| **Scena, oświetlenie, bariera `BarrierFace` (56×20×32)** | `world/WorldBuilder.js`, `TrackDetail.js`, `BarrierFace.js`, `WetReflector.js` | `World/KineticWorldActor.{h,cpp}` | 1:1 |
| **Silnik FX 2.0 + światła dynamiczne Lumen** | `fx/VFXManager.js` | `World/KineticVFXComponent.{h,cpp}` | Rozszerzone AAA |
| **Proceduralne audio** | `audio/SoundEngine.js` | `Audio/KineticAudioComponent.{h,cpp}` | Port natywny |
| **Telemetria i wykresy** | `ui/HUD.js` | `UI/KineticHUD.{h,cpp}` | Port natywny |

---

## 2. Konwersja układu współrzędnych (`SimToUE`)

Solver fizyczny (`KineticSim`) zachowuje dokładnie te same osie i jednostki metryczne co wersja WebGL (aby wszystkie progi, wektory, siły i parametry kalibracyjne Etapów 1–7 były identyczne bez narzutu konwersji w pętli 960 Hz):

- **Układ symulacji (`Sim`)**: metry, prawoskrętny — `+X` lewo, `+Y` góra, `+Z` przód.
- **Układ Unreal Engine (`UE`)**: centymetry, lewoskrętny — `+X` przód, `+Y` prawo, `+Z` góra.
- **Transformacja** (zdefiniowana w `KineticPhysicsTypes.h`):
  - `UE.X =  Sim.Z * 100.0`
  - `UE.Y = -Sim.X * 100.0`
  - `UE.Z =  Sim.Y * 100.0`

Ponieważ zmiana z układu prawoskrętnego na lewoskrętny odwraca orientację powierzchni, wszystkie generatory proceduralnych trójkątów w UE 5.8 jawnie odwracają kolejność indeksów (*winding*), aby wektory normalne i *backface culling* odpowiadały geometrii fizycznej.

---

## 3. Raport audytu zgodności milimetrowej 1:1 (Etap 7)

W trakcie weryfikacji portu względem referencyjnego modelu JS wykryto i naprawiono 7 kluczowych rozbieżności geometrycznych oraz fizyczno-wizualnych (commit `9dfa379`):

1. **Pionowe przesunięcie siatki glTF (+10,15 cm)** — skalibrowano dokładną skalę i offset osi (`0.2695 / 26.180803775787354`, `AxleMidX_UE`, `CenterY_UE`), eliminując błąd osadzenia nadwozia względem klatki węzłów.
2. **Kinematyka i uszkodzenia kół (`WheelDetail`)** — poprawiono znak obrotu `+SpinAngle` i ugięcia pochylenia `-CamberBend`, rozdzielono statyczne pionowe spłaszczenie opony pod obciążeniem (`UpdateFlattenedTire`) od obrotu felgi, dodano swobodne koziołkowanie oderwanych kół oraz właściwe pozycjonowanie zacisków (przednie za osią `-0.153 m`, tylne przed osią `+0.153 m`).
3. **Aluminiowa okładzina wkładu Honeycomb (`BarrierFace`)** — zwiększono rozdzielczość okładziny do `56×20×32` (brak aliasingu na krawędzi zgniotu) oraz poprawiono orientację normalnych górnej i dolnej ściany.
4. **Geometria komory silnika (`EngineOBB` i rozpórka kielichów)** — wyrównano przesunięcie `EngineOBB` (`+ EU * 0.05`) oraz wysokość rozpórki (`Lerp(f1_tl, f1_tm, 0.32) - EU * 0.16`), dzięki czemu zagniecenia maski na bloku S65 V8 odpowiadają referencji Etapu 7.
5. **Winding brył proceduralnych i podposzycia** — poprawiono 4 ściany pionowe `AppendBoxSim`, rurki w osi X `AppendTubeSim(bAlongX=true)`, cięcie płaszczyznowe listew zderzaków, dwustronność bocznych krawędzi `PanelShell` oraz górne mocowanie kolumn coilover (`0.72`).
6. **Reflektory (`Headlamps`)** — zsynchronizowano wygaszanie wiązek z dystorsją klosza (`< 35 mm`) i integralnością strefy przedniej (`≥ 0.76`) oraz śledzenie przesunięcia po deformacji pasa przedniego.
7. **Weryfikacja w PIE** — potwierdzono zgodność deformacji w trybach: salonowy, wrak 90 km/h (z maską i bez maski), 40% UN R94 Honeycomb oraz słup NCAP w podglądzie X-Ray.

---

## 4. Rozszerzenia graficzne AAA i VFX 2.0 (UE 5.8)

Poza pełną zgodnością 1:1 symulacji, port wykorzystuje możliwości UE 5.8:
- **Lumen GI, Lumen Reflections i FrontLayer Translucency** z **Virtual Shadow Maps** i **TSR** (`ue5/Config/DefaultEngine.ini`).
- **ClearCoat Dual Normal** dla lakieru Fire Orange z teksturą mikro-płatków (`T_CarPaint_FlakeNormal`), splot Carbon 2×2, profilowany bieżnik Michelin, nawiercane tarcze hamulcowe z żarzeniem termicznym `BrakeHeat` i szkło Fresnel z mapą pajęczyny pęknięć (`T_VFX_WindshieldCrack`).
- **Atmosfera wolumetryczna**: `AVolumetricCloud`, `VolumetricFog`, `SkyAtmosphere`, ACES Filmic `PostProcessVolume` i 4 presety oświetlenia (Dzień, Złota godzina, Noc, Studio).
- **VFX 2.0 (`UKineticVFXComponent`)**: 460 wstęg iskier HDR z rozszczepieniem o asfalt, dynamiczne światła Lumen (`ImpactFlashLight`, `BrakeGlowLight`), 260 miękkich chmur pary/dymu z `DepthFade` (`T_VFX_Cloud_FBM_512`), 160 kropel wody, 220 skręconych odłamków blachy + 160 kryształków szkła, iryzująca kałuża płynu chłodniczego i 600 trwałych śladów hamowania.
- **6-aktowy Cinematic Showcase Director (`[F8]`)**: automatyczna prezentacja wszystkich systemów w PIE oraz deterministyczny tryb nagrywania `1920×1080 @ 24 fps` ze zrzutem telemetrii CSV (`ue5/Content/Python/render_showcase_hd.py`, `encode_showcase_mp4.py`).

---

## 5. Historia commitów na branchu `UE`

- `15cbc8f` — pełny port bazowy fizyki 960 Hz, geometrii Etapu 7, świata, audio, HUD i VFX 2.0 do UE 5.8.
- `9dfa379` — poprawki audytu zgodności milimetrowej 1:1 + upgrade AAA materiałów, tekstur 512×512, oświetlenia Lumen/VSM/TSR i efektów VFX.
- `c9d3351` — 6-aktowy Cinematic Showcase Director (`[F8]`) i deterministyczny rejestrator klatek 1080p HD.
- bieżący commit — pełna dokumentacja portu UE 5.8 (`ue5/README.md`, `docs/UE5_PORT.md`, `README.md`) oraz przenośne skrypty renderujące `ue5/Content/Python/`.

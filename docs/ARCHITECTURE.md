# Architektura techniczna — KINETIC IMPACT

Dokument opisuje wewnętrzną architekturę fizyki miękkiego nadwozia, deformacji siatki 3D, potoku renderowania HDR/PBR oraz deterministycznego nagrywania benchmarku wideo.

---

## 1. Silnik fizyki Soft-Body 960 Hz (`src/physics/SoftBodyCar.js`)

### Struktura węzłowo-belkowa (Node-Beam)
Pojazd składa się z **~103 węzłów masowych** połączonych **483 belkami sprężysto-plastycznymi** rozwiązywanymi jawnym integratorem z krokiem $\Delta t = 1/960\,\text{s}$ (16 podkroków na klatkę 60 Hz):
- **3-stopniowa strefa zgniotu przodu** (`sF0`, `sF05`, `sF1`) ze stopniowo rosnącą sztywnością oraz centralną podłużnicą pochłaniającą energię kinetyczną.
- **Klatka bezpieczeństwa kabiny** (`sC0`, `sC1`, `sR0`, słupki i dach) o wysokiej sztywności i wyższym progu plastyczności.
- **Sztywny 5-węzłowy rdzeń silnika V8** (`eng_fl`, `eng_fr`, `eng_rl`, `eng_rr`, `engine`) w osobnej strefie `'engine'` (nie zawyża metryki integralności przedniej strefy zgniotu), zawieszony na poduszkach mogących ulec zerwaniu przy ciężkim zderzeniu.
- **Wewnętrzne kolizje sztywne (`_applyInternalRigidCollisions`)**: blok silnika V8 fizycznie stawia opór zgniatanemu pasowi przedniemu i chłodnicy, a ograniczniki nadkoli (`minD = 0.62 m`) nie pozwalają przednim kołom wbić się przez gródź do kabiny.
- **Odrywane panele fizyczne**: zderzak przedni (`5×2`), maska (`3×3`), drzwi L/P (`3×2`) oraz zderzak tylny (`3×2`) spięte belkami typu `mount` o zdefiniowanym progu zerwania.

### Model plastyczności i stabilności startowej
- Belki odkształcają się plastycznie powyżej `deformThreshold`, skracając/wydłużając swoją długość spoczynkową `restLen` i akumulując uszkodzenia na węzłach (`node.damageAccum`).
- Krótkie belki montażowe (`mount`) używają efektywnej długości odniesienia `Math.max(origLen, 0.30)` oraz okna stabilizacji startowej `0.25 s`, co gwarantuje `483 OK · 0 zgięte · 0 zerw.` przy spawnie.

### Zawieszenie i model opon
- 4 niezależne kolumny MacPhersona/coilover z progresywnymi odbojami dobicia (`bumpStopLen`) i wyprostu (`droopStopLen`), wahacze oraz stabilizatory poprzeczne (przód `16 kN/m`, tył `12 kN/m`).
- Opony korzystają z **okręgu tarcia Kamma** łączącego siłę wzdłużną i boczną. Systemy **ABS**, **ESP**, stan bieżnika (**8 mm vs 1.6 mm**) oraz **aquaplaning** (utrata tarcia do $\mu \approx 0.08$ powyżej krytycznej prędkości wodnej zależnej od bieżnika) działają fizycznie na poszczególne koła.

---

## 2. Wizualizacja pojazdu i gładka deformacja (`src/vehicle/CarVisuals.js`)

### Przygotowanie siatki glTF (BMW M3 E92 GTS)
1. **Transformacja układu współrzędnych**: konwersja prawoskrętna (`RAW_CX = 20.925`, `RAW_CY = 16.575`, `RAW_SCALE = 0.2695`) ustawiająca przód na `+Z`, grunt na `y = 0`, rozstaw kół `x = ±0.79 m`, rozstaw osi `z = ±1.37 m`.
2. **Usuwanie artefaktów modelu bazowego**:
   - Pomijane są: przezroczysty helper `chassis008`, współpłaszczyznowa 8,8k-trójkątna kopia lakieru `Meshesremap0021Mtl` (eliminuje Z-fighting i przyspiesza skinning o ~40%) oraz płaska tekstura 2D komory silnika (`chassis1`/`cab001`/`misc003` pod maską), dzięki czemu widać pełny model 3D S65 V8.
   - `Mesheslight0021Mtl` jest rozdzielane geometrycznie na przednie reflektory (`cz >= 0`, ksenon) i zewnętrzne tylne lampy (`cz < 0`, karmazynowy LED).
3. **Subdywizja najdłuższych krawędzi (`subdivideLongTriangles`)**: wieloprzebiegowe dzielenie trójkątów o krawędzi `> 14.5 cm` z interpolacją pozycji, wygładzonych normalnych i UV — zapewnia miękkie, realistyczne falowanie blachy bez ostrych ząbków.

### Skinning RBF i nieprzenikanie blachy
- Każdy wierzchołek podłączonego nadwozia jest wiązany z **4 najbliższymi węzłami strukturalnymi klatki** za pomocą wag IDW ($\sigma^2 = 0.085$). Przesunięcie $\Delta P_j$ każdego węzła względem pozycji sztywnej jest gładko interpolowane po całej siatce, zachowując oryginalne normalne modelu bez fasetowania dachu.
- Zdeformowane wierzchołki w strefie silnika sprawdzają kolizję z żywym **OBB bloku V8** (`engineOBB`), owijając zgniecioną maskę/błotniki *na* bloku zamiast przenikać przez niego.
- Wszystkie deformowalne siatki modyfikowane w przestrzeni świata mają `frustumCulled = false`.

### Ortonormalna rama odrywanych paneli
- Po zerwaniu mocowań (`part.detached === true`), panele przechodzą na **ortonormalny układ lokalny `(u1, n, u2)`** z bezpiecznie ograniczoną kompresją (`0.72..1.02`) i falami zgniotu — zapobiega to odwracaniu siatki (efekt „muszki/kolców”) podczas koziołkowania maski lub zderzaka.

### Shader PBR odprysków lakieru (`onBeforeCompile`)
- Atrybuty wierzchołków `aDamage` (float) i `aRestPos` (vec3) sterują w fragment shaderze `MeshPhysicalMaterial`:
  - Wewnętrzna strona blachy (`!gl_FrontFacing`): ciemnoszary matowy podkład (`roughness = 0.82`, `clearcoat = 0.0`).
  - Zewnętrzna strona (`vDamage > 0.14`): maska mnożnikowa 3D szumu kierunkowego (rysy wzdłużne w przestrzeni spoczynkowej) lokalnie matowi `clearcoat`, odsłania ciemny podkład oraz szczotkowaną stal bez utraty koloru BMW Fire Orange na reszcie panelu.

---

## 3. Potok renderowania HDR, odbić i VFX

```text
Scena 3D + 2K HDRI PMREM + Odbicia Planarne WetReflector (HalfFloat)
  │
  ▼
RenderPass (WebGLRenderTarget HalfFloatType, 4x MSAA)
  │
  ▼
UnrealBloomPass (strength=0.28, radius=0.36, threshold=2.15)
  │  -> świecą wyłącznie iskry HDR, Angel Eyes i karmazynowe LED-y
  ▼
FilmicGradeShaderPass (winieta, aberracja chromatyczna uderzeń, kontrast, ziarno)
  │
  ▼
OutputPass (ACES Filmic Tone Mapping + konwersja sRGB)
```

- **Odbicia planarne (`src/world/WetReflector.js`)**: wirtualna kamera odbita renderuje scenę w liniowym buforze HalfFloat, a fragment shader dodaje 5-próbkowe mikro-rozmycie, wielokierunkowe fale wody, fizyczny spadek Fresnela i miękkie wygaszanie krawędzi kałuży.
- **Silnik efektów (`src/fx/VFXManager.js`)**:
  - Iskry HDR: `LineSegments` (`toneMapped: false`, `AdditiveBlending`) rozciągane wektorem prędkości z odbiciami od asfaltu.
  - Wolumetryczne chmury: `InstancedMesh` z własnym atrybutem instancji `aOpacity` i miękką wielooktawową teksturą chmury (para z chłodnicy, czarny dym V8, dym z opon, mgła wodna, pył z betonu).
  - Odłamki 3D: pula 260 instancjonowanych wielościanów (`InstancedMesh`) kolorowanych jako lakier, karbon, szkło i metal z grawitacją, obrotem i osiadaniem na asfalcie.

---

## 4. Tryb Benchmark Showcase i kodowanie wideo 30 FPS

- `src/showcase/ShowcaseMode.js` zarządza pamięcią podręczną 4 map 2K HDRI, 5 kamerami LookDev, deterministycznymi wrakami (synchroniczne 82–96 klatek fizyki 960 Hz przed ustawieniem wraku na środku stanowiska) oraz sekwencją **5 żywych kolizji (`CRASH_REEL_SCENES`)** ze zautomatyzowanym Slow-Mo (`0.20×–0.26×`) i cięciami kamer.
- Podczas nagrywania (`recording === true`) główna pętla w `src/main.js` przełącza krok na stałe `dt = 1/30 s`, kompozytuje każdą klatkę `1280×720` z belką telemetrii na offscreen canvasie i wysyła JPEG do `serve.py` (`/api/video-session/frame`). Po zakończeniu `/api/video-session/finish` uruchamia natywny enkoder `tools/frames_to_mp4` (`AVAssetWriter`, profil H.264 High, 8.5 Mbps, `shouldOptimizeForNetworkUse = YES`), tworząc `benchmark_showcase.mp4`.

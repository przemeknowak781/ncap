# KINETIC IMPACT — Unreal Engine 5.8 C++ Port

Natywny port **1:1** symulatora **KINETIC IMPACT (BMW M3 E92 GTS · 960 Hz Node-Beam Soft-Body Crash & Road-Safety Simulator)** na silnik **Unreal Engine 5.8 (C++ / DirectX 12 SM6 / Lumen / Virtual Shadow Maps / TSR)**.

Zachowuje pełną wierność fizyki 960 Hz (109 węzłów, 536 belek, Etap 7 zgniotu i geometrii poszycia, wkład UN R94 Honeycomb 14×10) i rozbudowuje warstwę wizualną o natywne możliwości UE 5.8: globalne oświetlenie i odbicia **Lumen**, przezroczystość **FrontLayer Translucency**, dwuwarstwowy lakier **ClearCoat**, dynamiczne światła Lumen od iskier i hamulców oraz 6-aktowy **Cinematic Showcase Director (`[F8]`)**.

Szczegółowa mapa zgodności 1:1 z oryginałem WebGL/Three.js oraz raport z audytu deformacji znajdują się w [../docs/UE5_PORT.md](../docs/UE5_PORT.md).

---

## Wymagania

- **Unreal Engine 5.8** (Windows, DirectX 12, Shader Model 6)
- **Visual Studio 2022** z narzędziami C++ dla gier (MSVC)
- Opcjonalnie do automatycznego renderowania filmu 1080p: **Python 3** oraz **FFmpeg** (`libx264`)

## Szybki start

1. Otwórz projekt [KineticImpact.uproject](KineticImpact.uproject) w Unreal Engine 5.8 (przy pierwszym uruchomieniu potwierdź kompilację modułu C++ `KineticImpact` lub zbuduj projekt przez `UnrealBuildTool` / Visual Studio).
2. Domyślna mapa startowa to `/Game/Maps/KineticImpact_Main` z trybem gry `AKineticGameMode` (automatycznie spawnuje świat `AKineticWorldActor`, samochód `AKineticCarActor` i telemetrię `AKineticHUD`).
3. Kliknij **Play (PIE)** w edytorze.
4. Naciśnij **`F8`**, aby uruchomić automatyczny **6-aktowy Cinematic Showcase Director**, albo steruj pojazdem i scenariuszami ręcznie klawiaturą.

---

## Sterowanie w PIE

### Jazda i kamera

| Klawisz | Akcja |
| :---: | :--- |
| `W` / `S` lub `↑` / `↓` | Gaz / Hamulec (i wsteczny) |
| `A` / `D` lub `←` / `→` | Skręt kierownicą |
| `Spacja` | Hamulec ręczny |
| `C` | Przełączenie kamery (`Chase` → `Hood` → `SideCrash` → `Orbit`) |
| LPM / PPM + ruch myszą | Obrót kamery w trybie `Orbit` |
| Rolka myszy | Przybliżenie / oddalenie w trybie `Orbit` (`220–1200 cm`) |

### Systemy pojazdu, diagnostyka i wizualizacja

| Klawisz | Akcja |
| :---: | :--- |
| `V` | Tryb podglądu siatki soft-body (`Normal` → `X-Ray` → `SkeletonOnly`) |
| `T` | Skala czasu (`100%` → `25%` → `10%` Bullet-Time) |
| `U` | Zdejmij / załóż maskę silnika (podgląd V8 S65, rozpórki i chłodnicy) |
| `K` | Przełącz **ABS** |
| `J` | Przełącz **ESP** |
| `N` | Przełącz stan opon (**Nowe 8 mm** vs **Łyse 1,6 mm** — przebudowuje geometrię bieżnika 3D) |
| `M` | Wycisz / włącz proceduralny syntezator audio (`UKineticAudioComponent`) |
| `H` | Pokaż / ukryj HUD telemetryczny (`AKineticHUD`) |
| `R` | Reset bieżącego scenariusza i pojazdu |

### Scenariusze, oświetlenie i Showcase

| Klawisz | Akcja |
| :---: | :--- |
| `1` – `6` | Wybór scenariusza: `1` CrashCompare · `2` WetBraking · `3` Aquaplaning · `4` MooseTest · `5` ProvingGround · `6` Showcase |
| `F1` – `F7` | Szybkie akcje bieżącego scenariusza (np. próby 50/56/64.4/90 km/h, wraki Showcase, przejazdy) |
| `F8` | Start / Stop **6-aktowego Cinematic Showcase Director** |
| `B` | Przełącz barierę (`100% Sztywna` → `40% Sztywna` → `40% UN R94 Honeycomb`) |
| `L` | Przełącz preset oświetlenia HDRI (`Day` → `Sunset` → `Night` → `Studio`) |

### Komendy konsoli (`Kinetic.Test`)

W konsoli PIE lub przez plik `Saved/Logs/kinetic_cmd.txt` dostępne są komendy diagnostyczne i nagrywające `Kinetic.Test <polecenie>`:
- `cinema` — start pokazu 6-aktowego w czasie rzeczywistym
- `cinema_record` — deterministyczne nagrywanie 384 klatek Full HD `1920×1080 @ 24 fps` wraz z eksportem `Saved/ShowcaseFrames/telemetry.csv`
- komendy testowe scenariuszy i kamer (np. preset wraku 90 km/h, zdejmowanie maski, przełączanie bariery Honeycomb).

---

## Architektura C++ (`Source/KineticImpact/`)

### 1. Fizyka 960 Hz Node-Beam Soft-Body (`Physics/`)
- **`KineticPhysicsTypes.h`** — typy węzłów (`FSoftNode`), belek (`FSoftBeam`), kół (`FSoftWheel`), bazy pojazdu (`FCarBasis`), stref (`EZoneType`), paneli (`EPartId`), zdarzeń zderzenia (`FImpactEvent`) i konwersja układu współrzędnych (`SimToUE`, `SimDirToUE`).
- **`KineticSoftBodyCar.h/.cpp`** — główny solver 960 Hz (16 podkroków przy 60 FPS): 109 węzłów, 536 sprężysto-plastycznych belek, 3-stopniowa strefa zgniotu przodu, 5-węzłowy sztywny blok V8 S65, zrywanie paneli (zderzaki, maska, drzwi, koła), niezależne zawieszenie M-Sport, model tarcia Kamma z ABS/ESP, zużyciem bieżnika i aquaplaningiem, termika tarcz hamulcowych (`BrakeHeat`) i odpalanie poduszek SRS (≥18 G).
- **`KineticCrashModules.h/.cpp`** — port 1:1 modułów Etapu 5–7: `CrashMechanics` (podłużnice, mocowania, kontakty paneli), `SelfContact`, `PanelStock` (grubość poszycia i trwałe skrócenie belek), `WheelDamage` (uszkodzenia felg/opon i geometrii zawieszenia), `CrashPulse` (opóźnienie wzdłużne kabiny 200 ms) oraz `Energy` (bilans energetyczny).
- **`KineticHoneycomb.h/.cpp`** — deformowalny wkład aluminiowy **UN R94 / Euro NCAP 40% ODB** na siatce `14×10` z dwustrefową sztywnością i śledzeniem skoku zgniotu.
- **`KineticPhysicsWorld.h/.cpp`** — geometria toru, barier, słupa NCAP, rampy, garbów, stref nawierzchni (suchy/mokry asfalt, woda, lód, szuter) oraz fizyka pachołków.

### 2. Geometria i deformacja Etapu 7 (`Vehicle/`)
- **`KineticMeshGeometry.h/.cpp`** — spójny podział krawędzi siatki glTF (`Subdivide`), klasyfikacja paneli algorytmem Union-Find (`ClassifyPanels` — drzwi, maska, klamki, lusterka), płaszczyznowe wydzielanie zderzaków oraz zachowanie szwów UV i ostrych krawędzi.
- **`KineticCrushDeformer.h/.cpp`** — skinning RBF / Voronoi klatki soft-body, detekcja kolizji z `EngineOBB`, generowanie fałd blachy (`PanelFolds`), szczelin i rozdarć na zerwanych belkach (`Fractures`), dwustronnego podposzycia z podkładem i ciętą krawędzią metalu (`PanelShell`) oraz obliczanie zagnieceń i otarć lakieru.
- **`KineticMechanicalVisuals.h/.cpp`** — deformowalny zespół chłodzenia (`CoolingPack`: chłodnica, przewody, rozpórka kielichów), profilowane koła i opony (`WheelDetail`: głębokość rowków 8 mm vs 1,6 mm, wgniecenia felg `DentRim`, ugięcie opony bez skalowania felgi `FlattenTire`, 6-tłoczkowe zaciski), reflektory (`Headlamps` z kontrolą deformacji klosza `< 35 mm` i integralności przodu `≥ 0.76`) oraz animowane zawieszenie coilover.
- **`KineticCarActor.h/.cpp`** — główny `APawn` spinający solver 960 Hz, przebudowę `UProceduralMeshComponent` dla nadwozia/kół/komory V8/chłodnicy/zawieszenia/poduszek SRS/cienia kontaktowego, materiały dynamiczne (`MID`), kamery, obsługę wejścia oraz 6-aktowy **Cinematic Showcase Director**.

### 3. Świat, materiały AAA i VFX 2.0 (`World/`, `UI/`, `Audio/`, `Core/`)
- **`KineticWorldActor.h/.cpp`** — budowa placu testowego, 6 scenariuszy, 4 presetów oświetlenia (słońce, `AVolumetricCloud`, `VolumetricFog`, ACES `PostProcessVolume`, HDRI), oraz ciągła deformująca się aluminiowa okładzina wkładu bariery (`BarrierFace`, siatka `56×20×32`).
- **`KineticVFXComponent.h/.cpp`** — silnik cząsteczkowy i świetlny VFX 2.0:
  - do **460** wstęg iskier HDR z odbiciem i rozszczepieniem o asfalt oraz deszczem żaru,
  - dynamiczne światło Lumen **`ImpactFlashLight`** (bursztynowy błysk uderzenia oświetlający błotniki, barierę i asfalt),
  - dynamiczne światło Lumen **`BrakeGlowLight`** (czerwona poświata tylnych lamp na asfalcie),
  - do **260** billboardów wolumetrycznego dymu i pary z chłodnicy z miękkim wygaszaniem **`DepthFade`** i turbulencją curl,
  - do **160** łuków kropli wody (aquaplaning / mokry asfalt),
  - dwie pule odłamków 3D: **220** skręconych 8-wierzchołkowych pasm blachy + **160** kryształków szkła hartowanego,
  - rozlewająca się iryzująca kałuża płynu chłodniczego / oleju pod uszkodzoną chłodnicą,
  - do **600** trwałych segmentów śladów hamowania (*skidmarks*).
- **`KineticAudioComponent.h/.cpp`** — proceduralny syntezator dźwięku (silnik V8, pisk opon, zderzenia).
- **`KineticHUD.h/.cpp`** — HUD z prędkościomierzem, przeciążeniem G, bilansem energii, wykresem pulsu zderzenia 200 ms, monitorem 4-kołowego zawieszenia i stanem systemów.
- **`KineticGameMode.h/.cpp`** — inicjalizacja sesji, spawnowanie świata i pojazdu.

---

## Rendering UE 5.8, materiały i zasoby (`Config/`, `Content/`)

### Konfiguracja renderera (`Config/DefaultEngine.ini`)
- **DirectX 12 SM6** (`DefaultGraphicsRHI_DX12`, `PCD3D_SM6`)
- **Lumen Global Illumination & Reflections** (`r.DynamicGlobalIlluminationMethod=1`, `r.ReflectionMethod=1`, `RadianceCache`, `ScreenTraces`, `MaxRoughnessToTrace=0.6`)
- **Lumen FrontLayer Translucency Reflections** (`r.Lumen.TranslucencyReflections.FrontLayer.EnableForProject=1`)
- **Virtual Shadow Maps** (`r.Shadow.Virtual.Enable=1`) + **Mesh Distance Fields**
- **TSR** (`r.AntiAliasingMethod=4`, `r.TemporalAA.Upsampling=1`) + Anizotropia `16x`
- **ClearCoat Dual Normal** (`r.ClearCoatEnableSecondNormal=1`)
- **Volumetric Fog** (`GridPixelSize=8`, `GridSizeZ=128`) + **Volumetric Cloud** + **Sky Atmosphere** + **Extended Luminance AutoExposure**

### Materiały master (`Content/Materials/`)
17 dedykowanych materiałów UE 5.8:
- **Pojazd**: `M_CarPaint_Master` (ClearCoat Fire Orange z mikro-normalną skórki pomarańczy/płatków i parametrami otarć/uszkodzeń), `M_CarGlass_Master` (Surface-Translucent Fresnel z mapą pajęczyny pęknięć `Fracture`), `M_CarbonFiber_Master` (splot 2×2), `M_Tire_Master` (bieżnik Michelin), `M_BrakeRotor_Master` (nawiercana tarcza z termicznym żarzeniem `BrakeHeat`), `M_Caliper_Master`, `M_ContactShadow`.
- **Świat**: `M_Asphalt_Master` (PBR Poly Haven + makro-zużycie), `M_Concrete_Master`, `M_WetSurface_Master` (lustrzana woda z falami normalnymi), `M_Honeycomb_Master` (szczotkowane aluminium UN R94), `M_HazardBarrier_Master`.
- **VFX 2.0**: `M_VFX_VolumetricSmoke` (`DepthFade` + FBM 512×512), `M_VFX_HDRSpark`, `M_VFX_GlassShard`, `M_VFX_CoolantPuddle`, `M_VFX_Skidmark`.

### Tekstury (`Content/Textures/`)
- **`AAA/`** — proceduralne tekstury 512×512 (m.in. `T_CarPaint_FlakeNormal`, `T_CarbonFiber_*`, `T_TireTread_*`, `T_BrakeRotor_*`, `T_VFX_WindshieldCrack`, `T_Water_RippleNormal`, `T_Honeycomb_BrushedNormal`, `T_Asphalt_MacroWear`).
- **`VFX/`** — `T_VFX_Cloud_FBM_512`, `T_VFX_Spark_Ribbon_HD`, `T_VFX_Coolant_Puddle_HD`, `T_VFX_Skidmark`, `T_VFX_ContactShadow`, `T_VFX_HazardStripes`.
- **`HDRI/`** i **`PBR/`** — 4 mapy 2K HDRI CC0 z Poly Haven (`day`, `sunset`, `night`, `studio`) oraz zestawy PBR asfaltu i betonu.

---

## 6-aktowy Cinematic Showcase Director (`[F8]`) i renderowanie 1080p

Wbudowany reżyser (`FKineticCinemaDirector` w `KineticCarActor.cpp`) prezentuje pełne możliwości symulatora w 6 aktach (**384 klatki = 16,0 s @ 24 fps**):

| Akt | Klatki | Scena i prezentowane funkcje |
| :---: | :---: | :--- |
| **I** | `48` | Prezentacja salonowego BMW M3 E92 GTS w oświetleniu Lumen — lakier ClearCoat, splot Carbon 2×2, odbicia. |
| **II** | `84` | Zderzenie czołowe **90 km/h** ze sztywną barierą w **Bullet-Time** — fałdy `PanelFolds`, poduszki SRS, iskry HDR i błysk Lumen. |
| **III** | `72` | **Golden Hour LookDev** i zdjęcie maski — wrak Etapu 7, silnik V8 S65, rozpórka, ugięta chłodnica, para `DepthFade` i kałuża płynu. |
| **IV** | `72` | Uderzenie **64,4 km/h 40% UN R94 Honeycomb** — deformowalna okładzina `56×20×32`, wgniecenie felgi, błysk iskier. |
| **V** | `60` | Uderzenie **65 km/h w stalowy słup Euro NCAP** z płynnym przejściem w **X-Ray** — podgląd naprężeń i zerwań 536 belek. |
| **VI** | `48` | **105 km/h Aquaplaning** i awaryjne hamowanie — fale wody, rozpryski, dym z opon, ślady hamowania i rozgrzane tarcze. |

### Odtwarzanie renderu 1080p HD (opcjonalne)
Przy uruchomionym edytorze UE 5.8 z serwerem MCP (`-ModelContextProtocolStartServer -ModelContextProtocolPort=8000`):

```powershell
# 1. Nagranie 384 klatek Full HD 1920x1080 do ue5/Saved/Screenshots/WindowsEditor/
python ue5/Content/Python/render_showcase_hd.py

# 2. Zakodowanie H.264 MP4 z belkami telemetrii oraz stykówki 3x2 (zapisywane lokalnie w ue5/Saved/)
python ue5/Content/Python/encode_showcase_mp4.py
```

---

## Skrypty narzędziowe Python (`Content/Python/`)

| Skrypt | Przeznaczenie |
| :--- | :--- |
| `setup_kinetic_assets.py` | Import zasobów BMW M3, HDRI, PBR i bazowa konfiguracja mapy `/Game/Maps/KineticImpact_Main` |
| `upgrade_kinetic_shaders.py` | Budowa bazowych shaderów pojazdu i toru |
| `upgrade_kinetic_vfx_and_graphics.py` | Konfiguracja oświetlenia sceny, `PostProcessVolume` i bazowych materiałów FX |
| `upgrade_vfx_textures_and_shaders.py` | Generacja tekstur VFX i podpięcie materiałów cząsteczkowych |
| `ue5_aaa_graphics_upgrade.py` | Generacja tekstur AAA 512×512 i upgrade 10 materiałów master pod Lumen/ClearCoat/VSM |
| `ue5_aaa_fx_assets.py` | Generacja tekstur VFX HD 512×512 i materiału `M_VFX_VolumetricSmoke` z `DepthFade` |
| `render_showcase_hd.py` | Automatyzacja LiveCoding + PIE + deterministycznego zapisu 384 klatek 1080p przez MCP |
| `encode_showcase_mp4.py` | Montaż klatek i telemetrii `telemetry.csv` w lokalny film 1080p H.264 MP4 + stykówkę 3×2 |

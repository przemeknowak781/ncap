# KINETIC IMPACT — BMW M3 GTS · 960 Hz Soft-Body Crash & Road-Safety Simulator

Przeglądarkowy symulator 3D fizyki samochodu, podwozia i destrukcji nadwozia w architekturze **Node-Beam Soft-Body (960 Hz)** inspirowany *BeamNG.drive* — stworzony z myślą o edukacji bezpieczeństwa ruchu drogowego oraz prezentacji realistycznych skutków prędkości, stanu opon, nawierzchni i systemów ABS/ESP.

Działa w **100% lokalnie bez Node.js i bez bundlera** (czyste moduły ES + Three.js r170 + lokalny serwer Python 3).

![KINETIC IMPACT — Benchmark 5 Kolizji (1280x720 @ 30 FPS)](docs/showcase_preview.jpg)

---

## Najważniejsze możliwości

### 1. Fizyka miękkiego nadwozia 960 Hz (`src/physics/SoftBodyCar.js`)
- **~103 węzły i 483 belki sprężysto-plastyczne** rozwiązywane z częstotliwością **960 Hz** (16 podkroków na klatkę 60 Hz):
  - **3-stopniowa strefa zgniotu przodu** z centralną podłużnicą i sztywnym **5-węzłowym blokiem silnika BMW S65 4.0L V8** (fizyczna kolizja maski/błotników/grodi z blokiem V8 i kołami).
  - **Plastyczne odkształcenia metalu** i **zrywanie połączeń** — przedni zderzak (`5×2`), maska (`3×3`), drzwi (`3×2`), tylny zderzak (`3×2`) oraz koła mogą się zgiąć lub całkowicie oderwać.
  - **Niezależne 4-kołowe zawieszenie M-Sport** (kolumny coilover, wahacze, stabilizatory przechyłów) generujące realistyczne nurkowanie przy hamowaniu (*pitch*), przysiad przy przyspieszaniu i wychył boczny (*roll*).
  - **Model opon w okręgu tarcia Kamma**: przełączane **ABS**, **ESP**, stan bieżnika (**Nowe 8 mm vs Łyse 1.6 mm**) oraz fizyka **aquaplaningu**.

### 2. Realistyczna wizualizacja PBR, HDRI i deformacja siatki (`src/vehicle/CarVisuals.js`)
- Model **BMW M3 (E92 GTS)** ze Sketchfaba (CC-BY-4.0) z podziałem na 4 obracające się i skrętne koła z 6-tłoczkowymi zaciskami hamulcowymi.
- **Jednorodna subdywizja długich trójkątów** (`<= 14.5 cm`) + **gładki skinning RBF (4-najbliższe węzły IDW)** zachowujący oryginalne normalne modelu i zapobiegający ostrym, „kolczastym” artefaktom.
- **Ortonormalna rama odrywanych paneli** (odpadająca maska, zderzaki i drzwi zachowują realną bryłę z ograniczonym zgniotem oraz ciemnoszarym matowym spodem blachy `!gl_FrontFacing`).
- **Modelowany 3D silnik BMW S65 4.0L V8** (karbonowy kolektor `M Power`, 8 chromowanych przepustnic ITB, pokrywy zaworów, kolektory wydechowe, chłodnica z wentylatorami, rozpórka kielichów) + **animowane 3D zawieszenie coilover** z pełną ochroną przed przenikaniem (zero prześwitywania w nieuszkodzonym aucie, live OBB wrapping zgniatanej blachy na bloku V8).
- **Dwumechanizmowy shader PBR lakieru (`onBeforeCompile`)**: `aDamage` (zagięcia blachy) cieniuje doliny fałd, a `aScrape` (wyłącznie realny kontakt z barierą/słupem/asfaltem) rysuje cienkie kierunkowe rysy i odsłania stal — bez „krowich łat” na nieuderzonych panelach.
- **Precyzyjne cięcie paneli płaszczyznami** wzdłuż fabrycznych szczelin drzwi, maski i zderzaków (brak poszarpanych „zębów”).
- **Strefowe szyby**: klejona przednia/tylna z shaderem pajęczyny pęknięć wokół punktu uderzenia oraz hartowane boczne, które rozsypują się w 3D kryształki.
- **Poduszki powietrzne SRS** (kierowca, pasażer, pikowane kurtyny boczne) odpalane przy ≥18 G.
- **Podwozie skinowane z soft-body**: nadkola, podłoga, wydech, dyferencjał i progi zgniatają się razem z karoserią.
- **Felgi Satin Anthracite** z rozmyciem obrotu, nawiercane tarcze żarzące się od temperatury hamowania, ugięcie i utrata powietrza w oponach.
- **Klosze z poliwęglanu** nad reflektorami, ringi **BMW Angel Eyes** i trzy listwy LED tylnych lamp E92 LCI generowane shaderem.
- **Cień kontaktowy AO** (podwozie + 4 opony, zanikający realistycznie podczas skoku z rampy).

### 3. Rendering HDR, odbicia planarne i silnik FX (`src/fx/VFXManager.js`, `src/world/WetReflector.js`)
- **4 prawdziwe 2K HDRI CC0 z Poly Haven**: *Słoneczny dzień*, *Złota godzina*, *Noc (plener)*, *Studio LookDev*.
- **Pipeline HalfFloat HDR**: `RenderPass` → `GTAOPass` (okluzja otoczenia w nadkolach, komorze V8 i fałdach blachy) → selektywny `UnrealBloomPass` → filmowy `ShaderPass` (rozmycie prędkości na obrzeżach, winieta, aberracja przy uderzeniu, ziarno) → `OutputPass` (**AgX**).
- **Przełącznik jakości `Ultra / High`** (przycisk w pasku lub klawisz `O`) — włącza/wyłącza GTAO, rozmycie ruchu i podwyższoną rozdzielczość renderu.
- **Odbicia planarne HDR** na mokrym asfalcie modulowane maską kałuż FBM oraz normal/roughness asfaltu PBR (głębokie kałuże jak lustro, wilgotny asfalt rozprasza odbicie).
- **Świat**: fazowane bariery betonowe z blokiem **Euro NCAP ODB (plaster miodu)**, stalowy słup z rękawem ostrzegawczym, iglaki z teksturą igliwia, pawilon z mullionami, słupami i bramami segmentowymi.
- **VFX 2.0**: iskry HDR jako wstęgi skierowane do kamery (biały rdzeń → bursztynowy ogon, niski „kogut” przy szlifowaniu, rozszczepienie przy odbiciu), para i dym FBM z mapą normalnych oświetlane słońcem, nieregularne odłamki karoserii, kryształki szkła hartowanego oraz rozlewająca się kałuża płynu chłodniczego i oleju.

![KINETIC IMPACT — LookDev Showcase (Złota godzina)](docs/hero_lookdev.jpg)

| Wrak po zderzeniu czołowym 90 km/h | Nocny poślizg i uderzenie w barierę ODB |
| :---: | :---: |
| ![Wrak po zderzeniu](docs/showcase_wreck.jpg) | ![Noc — bariera ODB](docs/showcase_night.jpg) |

> **Znane ograniczenia (v22):** na lewych drzwiach nieuszkodzonego auta wciąż widać cienkie poziome ciemne smugi (prawdopodobnie przenikanie wewnętrznej powłoki modelu glTF lub cień w głębokim przetłoczeniu), a rysy kontaktowe na drzwiach po zderzeniu offsetowym są jeszcze zbyt kontrastowe.

---

## Scenariusze edukacyjne i tryb Benchmark Showcase

| Klawisz | Tryb | Opis |
| :---: | :--- | :--- |
| `1` | **50 vs 90 km/h (Euro NCAP)** | Porównanie energii kinetycznej ($E_k \propto v^2$ — przy 90 km/h aż 3,24× więcej energii niż przy 50 km/h) z przełącznikiem bariery **100% Czoło / 40% Offset**. |
| `2` | **Suche vs Mokre i ABS** | Hamowanie awaryjne z pomiarem drogi hamowania na suchym ($\mu=1.02$) i mokrym ($\mu=0.56$) asfalcie z przełączaniem ABS WŁ/WYŁ. |
| `3` | **Aquaplaning** | Wjazd w głęboką kałużę z lustrzanymi odbiciami planarnymi — porównanie nowych opon (8 mm) i zużytych (1.6 mm). |
| `4` | **Test Łosia (ISO 3888-2)** | Slalom omijania przeszkody na śliskim asfalcie i czarnym lodzie ($\mu=0.24$) z podglądem przechyłu (*roll*) i rolą **ESP**. |
| `5` | **Plac Testowy** | Asymetryczne garby zwalniające, rampa skokowa, sztywny słup stalowy NCAP, lód i szuter. |
| `6` | **★ Showcase (Benchmark & LookDev)** | Laboratorium realizmu: 4 HDRI 2K, 4 kule kalibracyjne PBR, 5 kamer, deterministyczne wraki 960 Hz, FX Lab na żywo, suwaki PBR/Bloom oraz **5-kolizyjny Benchmark Reel z nagrywaniem wideo H.264 MP4 (30 FPS)**. |

---

## Sterowanie

| Klawisz | Akcja |
| :--- | :--- |
| `W` / `S` lub `↑` / `↓` | Gaz / Hamulec (i bieg wsteczny) |
| `A` / `D` lub `←` / `→` | Skręt kierownicą |
| `Spacja` | Hamulec ręczny |
| `C` | Zmiana kamery (Pościg / Maska / Boczny Crash / Orbit) |
| `V` | Podgląd Siatki Soft-Body (Normalny / X-Ray / Szkielet naprężeń) |
| `T` | Zwolnione tempo (`100%` / `25%` / `10%`) |
| `M` | Wyciszenie syntezatora audio Web Audio |
| `R` | Reset pojazdu / scenariusza |
| `H` | Ukryj / pokaż panel LookDev w trybie Showcase |
| Mysz (przeciąganie / rolka) | Obrót i przybliżenie kamery Orbit |

---

## Uruchomienie lokalne

Wymagany jest wyłącznie **Python 3** (brak zależności npm/build):

```bash
python3 serve.py 8877
```

Następnie otwórz w przeglądarce:
- Symulator: `http://localhost:8877`
- Bezpośrednio tryb Benchmark Showcase: `http://localhost:8877/?showcase=1`

### Nagrywanie wideo benchmarkowego (1280×720 @ 30 FPS H.264 MP4)
1. Otwórz tryb **`6 ★ Showcase`** (`http://localhost:8877/?showcase=1`).
2. Kliknij **`⏺ Nagraj Wideo (5 Kolizji)`** — symulator wyrenderuje wszystkie 5 kolizji ze stałym krokiem `30.0 FPS` i automatycznie zakoduje plik `benchmark_showcase.mp4` (na macOS serwer `serve.py` kompiluje przy pierwszym użyciu natywny koder `tools/frames_to_mp4.m` oparty na `AVFoundation` / `AVAssetWriter`, tworząc plik w pełni zgodny z QuickTime, Safari, Chrome i VLC).

Więcej szczegółów technicznych i architektury znajdziesz w [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Struktura projektu

```text
car-sim/
├── index.html                    # Główny dokument HTML + importmap + HUD i panel Showcase
├── styles.css                    # Interfejs glassmorphism + stylizacja Showcase
├── serve.py                      # Serwer HTTP no-cache + endpointy kodowania wideo MP4
├── src/
│   ├── main.js                   # Pętla gry, HDR EffectComposer, Bloom, Filmic Grading
│   ├── physics/SoftBodyCar.js    # Silnik fizyki 960 Hz Node-Beam Soft-Body + zawieszenie + opony
│   ├── vehicle/CarVisuals.js     # Skinning RBF, silnik 3D S65 V8, zawieszenie 3D, shader PBR, światła
│   ├── fx/VFXManager.js          # Iskry HDR, wolumetryczna para/dym, rozpryski, odłamki 3D, kałuża
│   ├── world/WorldBuilder.js     # Plac testowy PBR, hala Euro NCAP, maszty, wielowarstwowe drzewa
│   ├── world/WetReflector.js     # Odbicia planarne HDR na mokrym asfalcie (Fresnel + fale wody)
│   ├── world/Scenarios.js        # 5 scenariuszy edukacyjnych BRD
│   ├── showcase/ShowcaseMode.js  # Tryb LookDev, przełącznik 4 HDRI, 5-kolizyjny Benchmark Reel
│   ├── ui/HUD.js                 # Telemetria, wykres G-Force, 4-kołowy monitor zawieszenia, raporty
│   └── audio/SoundEngine.js      # Proceduralny syntezator Web Audio (silnik V8, pisk opon, zderzenia)
├── tools/
│   └── frames_to_mp4.m           # Natywny koder H.264 MP4 (macOS AVFoundation, faststart)
├── assets/
│   ├── bmw_m3/                   # Model glTF BMW M3 (E92 GTS) + tekstury + license.txt (CC-BY-4.0)
│   ├── env/                      # 4 mapy 2K HDRI CC0 z Poly Haven (day, sunset, night, studio)
│   └── pbr/                      # Tekstury PBR CC0 z Poly Haven (asphalt_02, concrete_floor_02)
├── vendor/                       # Three.js r170 + moduły JSM (GLTFLoader, RGBELoader, Bloom, Reflector)
├── docs/                         # Dokumentacja architektury i zrzuty podglądowe
├── LICENSE                       # Licencja MIT dla kodu źródłowego
└── THIRD_PARTY_NOTICES.md        # Pełne atrybucje zasobów 3D, HDRI, PBR i bibliotek
```

---

## Licencje i atrybucje

Kod źródłowy projektu udostępniany jest na licencji **MIT** ([LICENSE](LICENSE)). Zewnętrzne zasoby 3D, HDRI, PBR i biblioteki podlegają własnym licencjom opisanym szczegółowo w [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md):

- **Model 3D (CC-BY-4.0):** This work is based on ["BMW M3"](https://sketchfab.com/3d-models/bmw-m3-57e9c5fb413b4f73b7f1a1cd57728354) by [WARENTERTAINMENT™](https://sketchfab.com/WarEntertainment) licensed under [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/).
- **HDRI & Tekstury PBR (CC0 Public Domain):** [Poly Haven](https://polyhaven.com/) (`kloofendal_38d_partly_cloudy_puresky`, `belfast_sunset_puresky`, `dresden_station_night`, `photo_studio_loft_hall` 2K HDRI; `asphalt_02`, `concrete_floor_02`).
- **Silnik 3D (MIT):** [Three.js r170](https://threejs.org/).

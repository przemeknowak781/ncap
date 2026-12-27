# KINETIC IMPACT — BMW M3 GTS · 960 Hz Soft-Body Crash & Road-Safety Simulator

Przeglądarkowy symulator 3D fizyki samochodu, podwozia i destrukcji nadwozia w architekturze **Node-Beam Soft-Body (960 Hz)** inspirowany *BeamNG.drive* — stworzony z myślą o edukacji bezpieczeństwa ruchu drogowego oraz prezentacji realistycznych skutków prędkości, stanu opon, nawierzchni i systemów ABS/ESP.

Działa w **100% lokalnie bez Node.js i bez bundlera** (czyste moduły ES + Three.js r170 + lokalny serwer Python 3).

> **Port Unreal Engine 5.8 C++ (branch `UE`):** Pełny port 1:1 fizyki 960 Hz, zgniotu Etapu 7, wkładu UN R94 Honeycomb, grafiki AAA (Lumen GI/Reflections, VSM, TSR, ClearCoat, VFX 2.0) oraz 6-aktowego Cinematic Showcase Director (`[F8]`) znajduje się w katalogu [`ue5/`](ue5/README.md). Zobacz [instrukcję UE 5.8](ue5/README.md) oraz [dokumentację architektury i audytu 1:1](docs/UE5_PORT.md).

![KINETIC IMPACT — Benchmark 5 Kolizji (1280x720 @ 30 FPS)](docs/showcase_preview.jpg)

---

## Etap 7 · Poszycie i komora silnika

[Film z ośmioma próbami · 55 s](outputs/NCAP-Etap7-Rozszerzony.mp4) · [Galeria etapu 7](outputs/Etap7.html) · [Wszystkie materiały i skrypty](outputs/README.md)

Filmy i galerie w katalogu `outputs` korzystają z Git LFS. Aby pobrać te pliki po sklonowaniu repozytorium, uruchom `git lfs pull` z zainstalowanym Git LFS.

W trybie **6 · Showcase** przełączaj stan pojazdu między **Salonowy**, **50 km/h** i **Wrak 90**. Zbliż kamerę do przedniego błotnika, żeby obejrzeć zagięcie i brzegi pęknięć maski. Kliknij **Zdejmij maskę**, żeby zobaczyć, jak wyginają się pas przedni, chłodnica, rozpórka i dolot.

[Opis modelu i porównanie 11 prób z etapem 6](docs/CRASH_STAGE7.md) rozdziela wpływ grubości poszycia na kontakt od wizualnego ugięcia osprzętu. Wyniki można odtworzyć poleceniem `node tools/validate-crashes.mjs` w Node.js 24.

[Plan kolejnych prac](docs/ROADMAP.md) obejmuje uszkodzenia szkła i tworzyw, fizykę osprzętu oraz porównanie symulacji z pomiarami.

## Samokolizje i przebieg zderzenia

W scenariuszu `1` wybierz pod prędkościomierzem `100% · sztywna` i **56 km/h**. Po zderzeniu rozwiń **Opóźnienie wzdłużne** oraz **Bilans energii od startu**. Wykres pokazuje pierwsze 200 ms po kontakcie z barierą. Do porównania uderzeń lewą stroną wybierz `40% · sztywna` albo `40% · honeycomb` i tę samą prędkość w obu próbach.

W [raporcie z etapu 6](docs/CRASH_STAGE6.md) opisano kalibrację przebiegu zderzenia i jej ograniczenia. Symulator służy do obserwacji zachowania uproszczonej konstrukcji. Nie przewiduje obrażeń.

## Najważniejsze możliwości

### 1. Fizyka miękkiego nadwozia 960 Hz (`src/physics/SoftBodyCar.js`)
- **109 węzłów i 536 połączeń sprężysto-plastycznych** w modelu obliczanym z częstotliwością **960 Hz** (16 podkroków na klatkę przy 60 FPS).
  - **3-stopniowa strefa zgniotu przodu** z centralną podłużnicą i sztywnym **5-węzłowym blokiem silnika BMW S65 4.0L V8** (fizyczna kolizja maski/błotników/grodzi z blokiem V8 i kołami).
  - **Plastyczne odkształcenia metalu** i **zrywanie połączeń** — przedni zderzak (`5×2`), maska (`3×3`), drzwi (`3×2`), tylny zderzak (`3×2`) oraz koła mogą się zgiąć lub całkowicie oderwać.
  - **Niezależne 4-kołowe zawieszenie M-Sport** (kolumny coilover, wahacze, stabilizatory przechyłów) generujące realistyczne nurkowanie przy hamowaniu (*pitch*), przysiad przy przyspieszaniu i wychył boczny (*roll*).
  - **Model opon w okręgu tarcia Kamma**: przełączane **ABS**, **ESP**, stan bieżnika (**Nowe 8 mm vs Łyse 1.6 mm**) oraz fizyka **aquaplaningu**.

### 2. Realistyczna wizualizacja PBR, HDRI i deformacja siatki (`src/vehicle/CarVisuals.js`)
- Model **BMW M3 (E92 GTS)** ze Sketchfaba (CC-BY-4.0) z podziałem na 4 obracające się i skrętne koła z 6-tłoczkowymi zaciskami hamulcowymi.
- **Spójny podział krawędzi** przed deformacją. Sąsiednie trójkąty dzielą wspólną krawędź tak samo. Model używa indeksowanych wierzchołków z zachowaniem szwów UV i ostrych krawędzi.
- **Drzwi i maska** odrywają się wzdłuż krawędzi modelu glTF. Klamki, lusterka, wewnętrzne poszycie i boczki poruszają się razem z drzwiami. Zderzaki są nadal wydzielane płaszczyznami.
- **Deformacja blachy** zmienia odbicia na zgięciach. Po odłączeniu panelu ugięcie, ślady tarcia i uszkodzenia są interpolowane między węzłami jego siatki.
- **Komora silnika V8** zawiera między innymi dolot z opaskami, przewody, koła pasowe, zbiornik i mocowania rozpórki. Po zdjęciu maski w Showcase widać mechanikę z góry.
- **Wnętrze** zawiera profilowane fotele kubełkowe, pasy z klamrami, uszczelki i progi. Detale są wizualnym przybliżeniem wyposażenia.
- **Lakier bezbarwny** ma mikroteksturę skórki pomarańczy. Cieniowanie szczelin drzwi i maski podąża za odkształceniami blachy.
- **Strefowe szyby**: klejona przednia/tylna z shaderem pajęczyny pęknięć wokół punktu uderzenia oraz hartowane boczne, które rozsypują się w 3D kryształki.
- **Poduszki powietrzne SRS** (kierowca, pasażer, pikowane kurtyny boczne) odpalane przy ≥18 G.
- **Podwozie skinowane z soft-body**: nadkola, podłoga, wydech, dyferencjał i progi zgniatają się razem z karoserią.
- **Koła** mają profilowane opony i zaciski z mostkiem oraz śrubami. Przełącznik stanu opon zmienia głębokość rowków w modelu 3D między 8 mm a 1,6 mm. Ugięcie gumy nie skaluje felgi ani tarczy hamulcowej.
- **Reflektory** mają osobne klosze, wypukłe soczewki, pierścienie i dwie niezależnie gasnące wiązki. Tylne lampy rozróżniają światła pozycyjne i hamowanie.
- **Tor** z nieregularnym zużyciem asfaltu, spójną skalą tekstur betonu i czterema wariantami świerków. Cienie pod kołami reagują na nachylenie i odległość od nawierzchni.
- **Cień kontaktowy AO** (podwozie + 4 opony, zanikający realistycznie podczas skoku z rampy).

### 3. Rendering HDR, odbicia planarne i silnik FX (`src/fx/VFXManager.js`, `src/world/WetReflector.js`)
- **4 prawdziwe 2K HDRI CC0 z Poly Haven**: *Słoneczny dzień*, *Złota godzina*, *Noc (plener)*, *Studio LookDev*.
- **Pipeline HalfFloat HDR**: `RenderPass` → `GTAOPass` (okluzja otoczenia w nadkolach, komorze V8 i fałdach blachy) → selektywny `UnrealBloomPass` → filmowy `ShaderPass` (rozmycie prędkości na obrzeżach, winieta, aberracja przy uderzeniu, ziarno) → `OutputPass` (**AgX**).
- **Przełącznik jakości `Ultra / High`** (przycisk w pasku lub klawisz `O`) — w trybie Ultra włącza refrakcję szyb i kloszy, GTAO, rozmycie kół i wyższą rozdzielczość renderowania. High używa prostszej przezroczystości szkła.
- **Odbicia planarne HDR** na mokrym asfalcie modulowane maską kałuż FBM oraz normal/roughness asfaltu PBR (głębokie kałuże jak lustro, wilgotny asfalt rozprasza odbicie).
- **Świat**: fazowane bariery betonowe o sztywnym czole, stalowy słup z rękawem ostrzegawczym, iglaki z teksturą igliwia, pawilon z mullionami, słupami i bramami segmentowymi.
- **VFX 2.0**: iskry HDR jako wstęgi skierowane do kamery (biały rdzeń → bursztynowy ogon, niski „kogut” przy szlifowaniu, rozszczepienie przy odbiciu), para i dym FBM z mapą normalnych oświetlane słońcem, nieregularne odłamki karoserii, kryształki szkła hartowanego oraz rozlewająca się kałuża płynu chłodniczego i oleju.

![KINETIC IMPACT — LookDev Showcase (Złota godzina)](docs/hero_lookdev.jpg)

| Archiwalne ujęcie zderzenia czołowego | Archiwalne ujęcie nocne |
| :---: | :---: |
| ![Wrak po zderzeniu](docs/showcase_wreck.jpg) | ![Noc — bariera](docs/showcase_night.jpg) |

W trybie **Showcase** lakier i szkło odbijają otoczenie stanowiska z lokalnej mapy sześciennej. Mapa odświeża się po zmianie oświetlenia HDRI. Podczas jazdy i w sekwencji pięciu kolizji samochód korzysta z mapy HDRI. Odbicia na mokrej nawierzchni nadal powstają na żywo.

Testy fizyki, siatki, materiałów i świateł uruchamia się poleceniem `node --test tests/*.mjs` (Node.js 24).

---

## Scenariusze edukacyjne i tryb Benchmark Showcase

| Klawisz | Tryb | Opis |
| :---: | :--- | :--- |
| `1` | **Zderzenia z barierą** | Porównanie energii kinetycznej ($E_k \propto v^2$ — przy 90 km/h aż 3,24× więcej energii niż przy 50 km/h) przy pełnym pokryciu lub uderzeniu lewą stroną w barierę sztywną albo podatną. |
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
ncap/
├── index.html                    # Główny dokument HTML + importmap + HUD i panel Showcase
├── styles.css                    # Interfejs glassmorphism + stylizacja Showcase
├── serve.py                      # Serwer HTTP no-cache + endpointy kodowania wideo MP4
├── src/
│   ├── main.js                   # Pętla gry, HDR EffectComposer, Bloom, Filmic Grading
│   ├── renderLayers.js           # Widoczność szkła i lokalnych odbić dla kamer
│   ├── physics/SoftBodyCar.js    # Silnik fizyki 960 Hz Node-Beam Soft-Body + zawieszenie + opony
│   ├── physics/CrashMechanics.js # Podłużnice, mocowania i kontakt paneli
│   ├── physics/Honeycomb.js      # Zgniatanie wkładu bariery
│   ├── physics/WheelDamage.js    # Opony, felgi i geometria zawieszenia
│   ├── physics/SelfContact.js    # Kontakty krawędzi i zginanie podłużnic
│   ├── physics/PanelStock.js     # Grubość poszycia i trwałe skrócenie belek
│   ├── physics/CrashPulse.js     # Opóźnienie wzdłużne podłogi kabiny
│   ├── physics/Energy.js         # Bilans energii
│   ├── world/BarrierFace.js      # Odkształcenia okładziny wkładu
│   ├── vehicle/Fractures.js      # Szczeliny przy zerwanych połączeniach
│   ├── vehicle/PanelFolds.js     # Fałdy zależne od skrócenia siatki
│   ├── vehicle/PanelShell.js     # Spód poszycia i brzegi rozdarć
│   ├── vehicle/CoolingPack.js    # Ugięcie chłodnicy, przewodu i rozpórki
│   ├── vehicle/subdivide.js      # Podział krawędzi siatki przed deformacją
│   ├── vehicle/BodyPanels.js     # Podział paneli, zgięcia i podparcie po oderwaniu
│   ├── vehicle/MechanicalDetail.js # Komora silnika, fotele i boczki drzwi
│   ├── vehicle/WheelDetail.js    # Profil opon i zaciski
│   ├── vehicle/Headlamps.js      # Soczewki, pierścienie i wiązki reflektorów
│   ├── vehicle/PaintFinish.js    # Mikrotekstura i szczeliny paneli
│   ├── vehicle/CarVisuals.js     # Skinning RBF, silnik 3D S65 V8, zawieszenie 3D, shader PBR, światła
│   ├── fx/VFXManager.js          # Iskry HDR, wolumetryczna para/dym, rozpryski, odłamki 3D, kałuża
│   ├── world/WorldBuilder.js     # Plac testowy PBR, hala Euro NCAP, maszty
│   ├── world/TrackDetail.js      # Zużycie asfaltu, skala betonu i linia drzew
│   ├── world/WetReflector.js     # Odbicia planarne HDR na mokrym asfalcie (Fresnel + fale wody)
│   ├── world/Scenarios.js        # 5 scenariuszy edukacyjnych BRD
│   ├── showcase/ShowcaseMode.js  # Tryb LookDev, przełącznik 4 HDRI, 5-kolizyjny Benchmark Reel
│   ├── ui/HUD.js                 # Telemetria, wykres G-Force, 4-kołowy monitor zawieszenia, raporty
│   └── audio/SoundEngine.js      # Proceduralny syntezator Web Audio (silnik V8, pisk opon, zderzenia)
├── tests/                        # Testy fizyki, geometrii i wizualizacji
├── tools/
│   ├── crash-fixture.mjs         # Scenariusze pomiarowe bez renderowania
│   ├── validate-crashes.mjs      # Raport JSON z 11 prób
│   └── frames_to_mp4.m           # Natywny koder H.264 MP4 (macOS AVFoundation, faststart)
├── assets/
│   ├── bmw_m3/                   # Model glTF BMW M3 (E92 GTS) + tekstury + license.txt (CC-BY-4.0)
│   ├── env/                      # 4 mapy 2K HDRI CC0 z Poly Haven (day, sunset, night, studio)
│   └── pbr/                      # Tekstury PBR CC0 z Poly Haven (asphalt_02, concrete_floor_02)
├── vendor/                       # Three.js r170 + moduły JSM (GLTFLoader, RGBELoader, Bloom, Reflector)
├── docs/                         # Architektura, raporty z prób, port UE 5.8 i plan prac
├── ue5/                          # Natywny port Unreal Engine 5.8 C++ (Lumen, 960 Hz, Etap 7, VFX 2.0)
├── LICENSE                       # Licencja MIT dla kodu źródłowego
└── THIRD_PARTY_NOTICES.md        # Pełne atrybucje zasobów 3D, HDRI, PBR i bibliotek
```

---

## Licencje i atrybucje

Kod źródłowy projektu udostępniany jest na licencji **MIT** ([LICENSE](LICENSE)). Zewnętrzne zasoby 3D, HDRI, PBR i biblioteki podlegają własnym licencjom opisanym szczegółowo w [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md):

- **Model 3D (CC-BY-4.0):** This work is based on ["BMW M3"](https://sketchfab.com/3d-models/bmw-m3-57e9c5fb413b4f73b7f1a1cd57728354) by [WARENTERTAINMENT™](https://sketchfab.com/WarEntertainment) licensed under [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/).
- **HDRI & Tekstury PBR (CC0 Public Domain):** [Poly Haven](https://polyhaven.com/) (`kloofendal_38d_partly_cloudy_puresky`, `belfast_sunset_puresky`, `dresden_station_night`, `photo_studio_loft_hall` 2K HDRI; `asphalt_02`, `concrete_floor_02`).
- **Silnik 3D (MIT):** [Three.js r170](https://threejs.org/).

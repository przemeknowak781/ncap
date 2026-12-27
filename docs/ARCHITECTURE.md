# Architektura techniczna — KINETIC IMPACT

Dokument opisuje wewnętrzną architekturę fizyki miękkiego nadwozia, deformacji siatki 3D, potoku renderowania HDR/PBR oraz deterministycznego nagrywania benchmarku wideo.

---

## 1. Silnik fizyki Soft-Body 960 Hz (`src/physics/SoftBodyCar.js`)

### Struktura węzłowo-belkowa (Node-Beam)
Pojazd składa się z **109 węzłów masowych** połączonych **536 belkami sprężysto-plastycznymi** rozwiązywanymi jawnym integratorem z krokiem $\Delta t = 1/960\,\text{s}$ (16 podkroków na klatkę 60 Hz):
- **3-stopniowa strefa zgniotu przodu** (`sF0`, `sF05`, `sF1`) ze stopniowo rosnącą sztywnością oraz centralną podłużnicą pochłaniającą energię kinetyczną.
- **Klatka bezpieczeństwa kabiny** (`sC0`, `sC1`, `sR0`, słupki i dach) o wysokiej sztywności i wyższym progu plastyczności.
- **Sztywny 5-węzłowy rdzeń silnika V8** (`eng_fl`, `eng_fr`, `eng_rl`, `eng_rr`, `engine`) w osobnej strefie `'engine'` (nie zawyża metryki integralności przedniej strefy zgniotu), zawieszony na poduszkach mogących ulec zerwaniu przy ciężkim zderzeniu.
- **Wewnętrzne kolizje sztywne (`_applyInternalRigidCollisions`)**: blok silnika V8 fizycznie stawia opór zgniatanemu pasowi przedniemu i chłodnicy, a ograniczniki nadkoli (`minD = 0.62 m`) nie pozwalają przednim kołom wbić się przez gródź do kabiny.
- **Odrywane panele fizyczne**: zderzak przedni (`5×2`), maska (`3×3`), drzwi L/P (`3×2`) oraz zderzak tylny (`3×2`) spięte belkami typu `mount` o zdefiniowanym progu zerwania.

### Model plastyczności i stabilności startowej
- Belki odkształcają się plastycznie powyżej `deformThreshold`, skracając/wydłużając swoją długość spoczynkową `restLen` i akumulując uszkodzenia na węzłach (`node.damageAccum`).
- Sterowanie i telemetria działają z częstotliwością 240 Hz. Każdy taki krok obejmuje cztery podkroki fizyki po 1/960 s. Akumulator przechowuje ułamki kroku. Przeglądarka ogranicza przyrost czasu renderowania do 40 ms, więc na bardzo wolnym sprzęcie czas symulacji może pozostawać w tyle.
- `_refineFront()` dodaje 12 węzłów w połowie odległości między środkiem a bokami kolejnych przekrojów oraz 58 belek. Każdy nowy węzeł otrzymuje po połowie swojej masy od obu sąsiadów. Masa i położenie środka masy pozostają bez zmian.
- `CrashMechanics.js` wyznacza trwałe skrócenie 18 głównych belek wzdłużnych i 8 dodatkowych w dwóch pierwszych sekcjach. Początkowa sztywność głównych belek wynosi kolejno 930, 1625 i 3300 kN/m przed ograniczeniem zależnym od masy zredukowanej. Początek płynięcia odpowiada skróceniu sprężystemu o 21, 25 i 22 mm. Przy wydłużaniu trwale zgniecionej belki tłumienie rośnie 1,65 raza. Granica płynięcia rośnie wraz z wykorzystaniem dostępnego skoku. Odciążenie nie przywraca długości początkowej.
- Sprężyste mocowania maski i drzwi śledzą przesunięcie w trzech osiach względem obracającej się kabiny. Otwarcie i ścinanie obciążają połączenie. Same siły ściskające nie wyzwalają zamka. Oderwanie wymaga utraty wszystkich głównych mocowań. Zderzaki i koła zachowały kryteria udziału zerwanych połączeń.
- Pary węzłów różnych części są przygotowywane przy resecie. Kontakt sferyczny paneli z innymi panelami, kołami i konstrukcją rozdziela równe, przeciwne siły z tłumieniem i ograniczonym tarciem. Punkty połączone zachowaną belką są pomijane. Dodatkowy kontakt krawędzi działa również wewnątrz jednego panelu.
- `PanelStock.js` określa grubości poszycia. Promień kontaktu krótkiej krawędzi panelu to 28 mm obwiedni zespołu plus połowa grubości. Dla par blisko siebie odległość kontaktu ogranicza początkowy odstęp. Przy zmianie długości spoczynkowej solver zapamiętuje maksymalne względne skrócenie sąsiednich belek w obu osiach siatki (`foldU`, `foldV`). Pomija przekątne i długie połączenia. [Pomiary etapu 7](CRASH_STAGE7.md) pokazują wpływ na zgniot.
- `SelfContact.js` wyznacza najbliższe punkty na odcinkach klatki i paneli. Pomija zerwane belki, wspólne węzły i celowo krzyżujące się zastrzały. Impuls normalny i tarcie rozkłada na cztery końce proporcjonalnie do położenia punktów styku. Ogranicznik zgięcia trzech kolejnych węzłów działa tylko przy zachowaniu obu belek. Do 14 przebiegów po prędkościach uwzględnia podparcie o ścianę i całkowicie zgniecione pola wkładu.
- Po kontakcie z otoczeniem do 20 przebiegów koryguje odległości wśród wykrytych par z tolerancją 0,5 mm. Korekta waży przesunięcia odwrotnością mas i uwzględnia podparcie. Wartość tolerancji nie gwarantuje górnej granicy penetracji we wszystkich scenariuszach.
- Okno stabilizacji 0,25 s kończy się wcześniej, gdy pojazd uderzy w przeszkodę. [Pomiary i ograniczenia kalibracji](CRASH_STAGE6.md) opisują sposób sprawdzenia wyników.

### Bariera i pomiary

W scenariuszu `crash-compare` opcja `honeycomb` włącza 40% pokrycia. `Honeycomb.resolve` próbkuje sferę węzła na siatce 14 × 10 pól. Rozdziela dostępną energię ruchu normalnego między pola, a po dobiciu uwzględnia podparcie. `WorldBuilder` rozlicza pracę wkładu i kontakt ze sztywnym podłożem bariery w tym samym kroku. `BarrierFace.js` aktualizuje okładzinę po zmianie głębokości. Ponowne uruchomienie próby odtwarza wkład.

`Energy.js` uwzględnia wszystkie węzły, również odłączone. Oddziela odkształcenie plastyczne od pracy wkładu, strat w kontaktach, zerwań, tłumienia i korekt numerycznych. Praca impulsów i sił używa wspólnej średniej prędkości węzła w kroku. W obliczeniu energii uwzględniono obrót belki i przekroczenie odbojów zawieszenia. `CrashPulse.js` zapisuje 240 próbek przy 960 Hz, filtruje je w obu kierunkach i udostępnia pierwsze 200 ms. Telemetria zapamiętuje przy maksymalnym skróceniu przodu stronę, czas, kąt obrotu oraz skrócenia trzech sekcji. Ujemna długość w rzucie na oś auta wywołuje ostrzeżenie w raporcie.

### Zawieszenie i model opon
- `WheelDamage.js` sumuje lokalne zmiany prędkości koła z zanikiem o stałej czasowej 12 ms. Uderzenie może wgnieść felgę i stopniowo rozszczelnić oponę. Ubytek ciśnienia zmniejsza promień z 340 do 279 mm, zmienia przyczepność i opory toczenia. Odkształcenia i pęknięcia wahaczy wpływają na zbieżność oraz pochylenie koła.
- 4 niezależne kolumny MacPhersona/coilover z progresywnymi odbojami dobicia (`bumpStopLen`) i wyprostu (`droopStopLen`), wahacze oraz stabilizatory poprzeczne (przód `16 kN/m`, tył `12 kN/m`).
- Opony korzystają z **okręgu tarcia Kamma** łączącego siłę wzdłużną i boczną. Systemy **ABS**, **ESP**, stan bieżnika (**8 mm vs 1.6 mm**) oraz **aquaplaning** (utrata tarcia do $\mu \approx 0.08$ powyżej krytycznej prędkości wodnej zależnej od bieżnika) działają fizycznie na poszczególne koła.

---

## 2. Wizualizacja pojazdu i gładka deformacja (`src/vehicle/CarVisuals.js`)

### Przygotowanie siatki glTF (BMW M3 E92 GTS)
1. **Transformacja układu współrzędnych**: konwersja prawoskrętna (`RAW_CX = 20.925`, `RAW_CY = 16.575`, `RAW_SCALE = 0.2695`) ustawiająca przód na `+Z`, grunt na `y = 0`, rozstaw kół `x = ±0.79 m`, rozstaw osi `z = ±1.37 m`.
2. **Usuwanie artefaktów modelu bazowego**:
   - Pomijane są: przezroczysty helper `chassis008`, współpłaszczyznowa 8,8k-trójkątna kopia lakieru `Meshesremap0021Mtl` (eliminuje Z-fighting i przyspiesza skinning o ~40%) oraz płaska tekstura 2D komory silnika (`chassis1`/`cab001`/`misc003` pod maską), dzięki czemu widać pełny model 3D S65 V8.
   - `Mesheslight0021Mtl` jest rozdzielane geometrycznie na przednie reflektory (`cz >= 0`, ksenon) i zewnętrzne tylne lampy (`cz < 0`, karmazynowy LED).
3. **Podział krawędzi (`src/vehicle/subdivide.js`)**. Każda krawędź dłuższa niż 14 cm (13,5 cm dla szkła, 5,5 cm dla przedniego zderzaka i 4,6 cm dla maski) dostaje w danym przebiegu punkt środkowy. Obie strony podejmują tę samą decyzję niezależnie od długości pozostałych krawędzi. Po maksymalnie trzech przebiegach `mergeVertices` łączy duplikaty z zachowaniem normalnych i UV. Limit przebiegów oznacza, że w siatce mogą pozostać dłuższe odcinki.

### Skinning RBF i nieprzenikanie blachy
- Każdy wierzchołek podłączonego nadwozia jest wiązany z **4 najbliższymi węzłami strukturalnymi klatki** za pomocą wag IDW ($\sigma^2 = 0.085$). Przesunięcie $\Delta P_j$ każdego węzła względem pozycji sztywnej jest gładko interpolowane po całej siatce, zachowując oryginalne normalne modelu bez fasetowania dachu.
- Na przodzie auta wpływ czwartego sąsiada zanika przy zrównaniu jego odległości z piątym. Środek uszkodzonego zderzaka podąża za własną siatką 5 × 2, a przy nadkolu wraca do interpolacji klatki.
- `CoolingPack.js` wiąże rdzeń chłodnicy, obudowę wentylatorów i górną belkę z sześcioma punktami przekroju `f05`. Zmiana odległości od `f0` do `f1` po bokach i pośrodku steruje lokalnym wyboczeniem. Wąż łączy ruchomy blok silnika ze zbiornikiem, a rozpórka podąża za kielichami. `MechanicalDetail.js` ugina dolot po stronie filtra. Ta geometria nie przekazuje sił do solvera.
- `wheelEnvelope` i `clearWheel` ograniczają nakładanie się poszycia na koła. Używają osi skręconego, pochylonego koła, położenia ścian bocznych i obwiedni bieżnika. Korekta działa na wierzchołki przed wizualnym rozchyleniem pęknięć.
- W układzie bloku V8 (`engineOBB`) poprawka wizualna odsuwa maskę wzdłuż normalnej przechodzącej płynnie od góry do przodu silnika. Pozostałe elementy korzystają ze ścian obwiedni. Drobne części mogą nadal przenikać przez poszycie.
- Wszystkie deformowalne siatki modyfikowane w przestrzeni świata mają `frustumCulled = false`.

### Podział i deformacja paneli

Moduł `src/vehicle/BodyPanels.js` rozpoznaje spójne fragmenty modelu na podstawie wspólnych pozycji wierzchołków. Zachowuje osobne normalne i UV. Wymiary oraz nazwy materiałów dotyczą dołączonego E92. Drzwi obejmują odpowiednie lusterko, klamkę, wewnętrzne poszycie i boczek. Maska zabiera ze sobą emblemat i kratki. Pozostałe fragmenty zderzaków są wycinane płaszczyznami.

Przy rosnącym uszkodzeniu maska i drzwi przechodzą od interpolacji klatki do przemieszczeń swoich węzłów. `PanelFolds.js` interpoluje skrócenie, jego gradient i normalne sąsiednich komórek. Zmienia wysokość oraz przebieg fałd, a atrybut `aFold` steruje utratą lakieru na grzbietach.

`PanelShell.js` tworzy spód poszycia z odwróconą kolejnością wierzchołków oraz ścianki brzegowe. Przy łączeniu wierzchołków o wspólnych współrzędnych spoczynkowych pomija szwy UV i rozróżnia brzegi rozdarcia. Po zmianie liczby rozdarć lub wymianie geometrii zwalnia poprzednie bufory spodu i ścianek.

Połączenie poszycia może pęknąć przy przekroczeniu progu zerwania lub po trwałym wydłużeniu o ponad 39% albo skróceniu o ponad 40%. Są to progi zastępcze dla belek. Po zerwaniu połączenie przestaje przenosić siły. `Fractures.js` dobiera najbliższy trójkąt lakierowanej powierzchni i rozsuwa brzegi szczeliny przez 35 ms w promieniu do 24 cm. Kierunek zależy od uszkodzonej belki. Model nie oblicza propagacji pęknięcia w metalu.

Po zerwaniu mocowań układ lokalny opiera się na czterech narożnikach panelu. Skala w obu osiach jest ograniczona do 0,74–1,02. Każdy wierzchołek pobiera ugięcie, uszkodzenie oraz ścieranie z czterech sąsiednich próbek siatki panelu przez interpolację biliniową. Ugięcie względem początkowej krzywizny ma limit ±25 cm. W miejscach uszkodzeń normalne powierzchni są mieszane z normalnymi zdeformowanych trójkątów ważonymi polem.

Wspólne przesunięcie wszystkich elementów odłączonego panelu utrzymuje jego najniższy punkt nad nawierzchnią. Ta korekta obrazu nie wpływa na solver. Pozostaje możliwe przenikanie odłączonych części. Progi zerwania wymagają osobnej kalibracji.

### Elementy mechaniczne i kabina

`MechanicalDetail.js` grupuje sztywne części silnika według materiału. Elementy komory silnika, fotele, pasy i uszczelki są związane z węzłami nadwozia. `WheelDetail.js` tworzy dwa warianty głębokości bieżnika ze wspólnym promieniem zewnętrznym. Opona obraca się razem z felgą, wgniecenie felgi zachowuje kąt względem obręczy, a opona spłaszcza się przy podłożu. Zacisk podąża za skrętem piasty i zachowuje położenie względem zawieszenia.

### Shader PBR odprysków lakieru (`onBeforeCompile`)
- Atrybuty wierzchołków `aDamage`, `aScrape` (float) i `aRestPos` (vec3) sterują fragment shaderem `MeshPhysicalMaterial`:
  - Wewnętrzna strona blachy (`!gl_FrontFacing`): ciemnoszary matowy podkład (`clearcoat = 0.0`).
  - `aDamage` (odkształcenie plastyczne belek): tylko cieniowanie dolin fałd i drobne pęknięcia lakieru na grzbietach przy dużych zgnieceniach.
  - `aScrape` (akumulowany wyłącznie przy fizycznym kontakcie węzła z barierą, słupem lub asfaltem — `SoftBodyCar.n.scrapeAccum`): cienkie kierunkowe rysy, matowienie `clearcoat` i odsłonięta stal.

`src/vehicle/PaintFinish.js` generuje mapę normalnych bezbarwnego lakieru oraz maskę szczelin. Trzy projekcje mapy normalnych korzystają ze współrzędnych spoczynkowych. Czerwony kanał maski opisuje drzwi w płaszczyźnie ZY, zielony boki maski w ZX. Rdzeń linii ma około 3,4 mm. Zmienia kolor, szorstkość i odbicie powłoki bez wycinania geometrii. Profile są dopasowane do modelu E92.

### Szyby, lampy, poduszki i podwozie
- Z materiału `Mesheschassis0111Mtl` wydzielane są osobne klosze przednich lamp (środek trójkąta powyżej 1,5 m na osi Z). Każda strona ma dwa projektory i jedno światło stożkowe. Flagi awarii sterują stronami niezależnie. Przesunięcie wkładu wynika ze średniego ruchu trzech punktów klosza. Wkład znika, kiedy któryś z punktów odbiega od tej średniej o co najmniej 35 mm lub integralność przodu spada poniżej 0,76. Tylne światła stop reagują na hamulec.
- W Ultra szyby używają `MeshPhysicalMaterial` z transmisją 0,98 i IOR 1,52 przy grubości 4–5 mm. Klosze mają IOR 1,58 i grubość 3 mm. Są to parametry przyjęte do wizualizacji. Pęknięcia zmniejszają transmisję. Refrakcja korzysta z bufora widocznych obiektów nieprzezroczystych, co ogranicza realizm widoku przez kilka szyb. High i X-Ray wyłączają transmisję.
- Szkło dzielone na strefy: przednia i tylna szyba klejona (shader pajęczyny wokół `uImpactCenter`), boczne hartowane (ukrywane po rozbiciu + zdarzenie `temperedGlass` dla VFX). Tylna szyba pęka tylko przy deformacji tyłu/dachu.
- Nadkola, podłoga, wydech, dyferencjał, słupki B i progi są skinowane RBF tak jak karoseria, więc zgniatają się razem z nią.
- Stałe fragmenty tapicerki przy bokach nadwozia są odsuwane do `|x| ≤ 0.695 m`, by nie przebijały przez wklęsłe przetłoczenia drzwi.

---

## 3. Potok renderowania HDR, odbić i VFX

```text
Scena 3D + 2K HDRI PMREM + Odbicia Planarne WetReflector (HalfFloat)
  │
  ▼
RenderPass (WebGLRenderTarget HalfFloatType, 4x MSAA, dodatkowy przebieg transmisji w Ultra)
  │
  ▼
GTAOPass (radius=0.38, 16 próbek, Poisson denoise; pomija obiekty przezroczyste/alphaTest/reflektory i tło)
  │
  ▼
UnrealBloomPass (strength=0.16, radius=0.24, threshold=2.15)
  │  -> poświata najjaśniejszych fragmentów obrazu
  ▼
FilmicGradeShaderPass (rozmycie prędkości na obrzeżach, nasycenie pod AgX, winieta, aberracja, ziarno)
  │
  ▼
OutputPass (AgX Tone Mapping + konwersja sRGB)
```

- `src/renderLayers.js` rozdziela warstwy kamer. Kamera główna widzi szkło na warstwie 2. Kamera odbicia w wodzie korzysta z tej samej animowanej geometrii na warstwie 3 z tańszym materiałem przezroczystym. Warstwa 1 służy do rejestrowania otoczenia stanowiska dla lakieru i szyb.
- Mapa cienia słońca ma 2048 × 2048 pikseli i obejmuje 28 × 28 m wokół samochodu. Przybliżenie jednego rozproszonego odbicia od asfaltu zmienia dolną składową `HemisphereLight` na podstawie kierunku słońca, barwy nieba i mokrości podłoża.
- `src/world/TrackDetail.js` moduluje albedo i szorstkość asfaltu na dwóch skalach. Beton ma kafel o boku 3,2 m na każdej ścianie bryły. Odległe świerki wykorzystują instancje skrzyżowanych płaszczyzn z maską alfa.
- **Odbicia planarne (`src/world/WetReflector.js`)**: wirtualna kamera odbita renderuje scenę w liniowym buforze HalfFloat, a fragment shader dodaje 5-próbkowe mikro-rozmycie, wielokierunkowe fale wody, fizyczny spadek Fresnela i miękkie wygaszanie krawędzi kałuży.
- **Silnik efektów (`src/fx/VFXManager.js`)**:
  - Iskry HDR: `InstancedMesh` wstęg zorientowanych do kamery i rozciągniętych wzdłuż prędkości (`toneMapped: false`, `AdditiveBlending`), chłodzenie ciała doskonale czarnego, rozszczepienie przy odbiciu. Zdarzenia `scrape` mają niską, poziomą trajektorię.
  - Wolumetryczne chmury: `InstancedMesh` z atrybutami `aOpacity`/`aRot`, teksturą FBM i mapą normalnych oświetlaną kierunkiem słońca w przestrzeni widoku.
  - Odłamki 3D: dwie pule — nieregularne odłamki karoserii (lakier, plastik, metal) oraz przezroczyste kryształki szkła hartowanego (`temperedGlass`) i odpryski kloszy.

---

## 4. Tryb Benchmark Showcase i kodowanie wideo 30 FPS

- `src/showcase/ShowcaseMode.js` zarządza pamięcią podręczną 4 map 2K HDRI, 5 kamerami LookDev, deterministycznymi wrakami (synchroniczne 82–96 klatek fizyki 960 Hz przed ustawieniem wraku na środku stanowiska) oraz sekwencją **5 żywych kolizji (`CRASH_REEL_SCENES`)** ze zautomatyzowanym Slow-Mo (`0.20×–0.26×`) i cięciami kamer.
- Podczas nagrywania (`recording === true`) główna pętla w `src/main.js` przełącza krok na stałe `dt = 1/30 s`, kompozytuje każdą klatkę `1280×720` z belką telemetrii na offscreen canvasie i wysyła JPEG do `serve.py` (`/api/video-session/frame`). Po zakończeniu `/api/video-session/finish` uruchamia natywny enkoder `tools/frames_to_mp4` (`AVAssetWriter`, profil H.264 High, 8.5 Mbps, `shouldOptimizeForNetworkUse = YES`), tworząc `benchmark_showcase.mp4`.

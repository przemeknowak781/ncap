# Kinetic Impact | Audyt realizmu

[Wersja 8b50eb7](https://github.com/przemeknowak781/ncap/tree/8b50eb7d361fb8eeec547f67942ad31d38157878) · BMW M3 GTS · Three.js · audyt bez zmian w repozytorium

**Werdykt.** Program dobrze ilustruje ideę stref zgniotu, odrywania części i wpływu prędkości na energię. Nie ma jeszcze podstaw do przewidywania obrażeń ani przebiegu konkretnego wypadku. Największą poprawę obrazu da naprawa powierzchni auta. Największą poprawę wiarygodności da uniezależnienie symulacji i pomiarów od wyświetlania. Dalsza kalibracja ma sens dopiero po tych zmianach.

## 1. Co sprawdziłem

Uruchomiłem Showcase w Chrome w trybie bezokienkowym przy 1440 × 900. Obejrzałem także kadry wraku i nocy z katalogu docs. Przygotowałem odrębną kopię diagnostyczną do izolowania geometrii. Poniższe wartości fizyczne pochodzą z modułów projektu uruchomionych w Node 24, bez renderowania. FPS oznacza zadany rytm wywołań funkcji step. Nie mierzyłem wydajności GPU ani płynności gry na różnych urządzeniach.

[Obraz z Chrome](Showcase.png) · [Kolory identyfikujące siatki](Identyfikacja.png) · [Wyniki wszystkich prób](pomiary.json) · [Skrypt](audyt.mjs)

### Powtarzalność zderzeń

Każdy wiersz odpowiada tej samej prędkości zadanej w scenariuszu crash-compare przy innym sposobie wyświetlania. Test kończy się w chwili odpowiadającej raportowi, ponad 1,65 s po wykryciu kolizji. Wyniki w g dotyczą wskaźnika peakG programu. Nie opisują obciążenia człowieka.

| Ustawienie | Czołowe 50 | Czołowe 90 | Offset 50 | Poduszki przy offset 50 | Zerwane belki przy offset 50 |
|---|---:|---:|---:|---|---:|
| 30 FPS | 23,3 g | 40,6 g | 17,8 g | nie | 23 |
| 60 FPS | 30,3 g | 61,7 g | 24,0 g | tak | 17 |
| 120 FPS | 32,9 g | 79,9 g | 28,1 g | tak | 18 |
| 144 FPS | 34,6 g | 81,9 g | 27,8 g | tak | 19 |
| 60 FPS, tempo 25% | 35,7 g | 95,0 g | 39,3 g | tak | 25 |
| 60 FPS, tempo 10% | 17,2 g | 93,3 g | 37,3 g | tak | 24 |

**Zmiana dotyczy również stanu auta.** Przy pełnym uderzeniu 50 km/h i 60 FPS w normalnym tempie silnik zostaje wyłączony i odpalają poduszki. Przy 10% prędkości symulacji silnik działa, poduszki pozostają schowane. Dwa kompletne uruchomienia skryptu dały identyczne pliki wynikowe dla tych samych ustawień. To rozróżnia powtarzalność jednego wariantu od zgodności między wariantami.

**Przyczyna.** W src/physics/SoftBodyCar.js 744–805 liczba podkroków to co najmniej osiem, a długość pojedynczego podkroku zależy od czasu klatki. Przy 60 FPS jest 960 podkroków na sekundę symulacji, przy 60 FPS i tempie 10% już 4800. Plastyczność w wierszach 884–892 zmienia długość spoczynkową na każdy podkrok bez skalowania czasem. Pozycja układu odniesienia, odrywanie części i telemetria aktualizują się raz na klatkę. Przyspieszenie ma minimalny mianownik 4 ms, a próbki od 180 g wzwyż nie trafiają do maksimum (1378–1408). Przy 30 FPS ograniczenie do 33 ms dodatkowo gubi czas. Różnice wynikają z całego połączenia tych mechanizmów. Nie wyizolowałem wkładu każdego z osobna.

**Prędkość.** Dla pełnej bariery, nastawy 50 i 30 FPS ostatnia klatka przed klatką z kontaktem miała 51,51 km/h. Raport użył 44,73 km/h. To dwa różne momenty, żaden nie jest dokładnym pomiarem w chwili pierwszego kontaktu. W widoku statycznych wraków Showcase przyciski 50 i 90 uruchamiają odpowiednio 54 i 92 km/h (ShowcaseMode.js 743–787). Osobno należy pokazać nastawę, prędkość kontaktu i Δv.

### Jazda i hamowanie

| Próba | Pomiar | Znaczenie |
|---|---:|---|
| Model po utworzeniu | 97 węzłów, 483 belki, 1691,8 kg | README podaje ok. 103 węzłów, komentarz w kodzie ok. 1480 kg. Potrzebny jawny bilans mas. |
| Suma normalLoad po 3 s postoju | 15,31 kN przy ciężarze 16,60 kN | Wartość używana do limitu tarcia jest o 7,8% niższa od ciężaru. Rzeczywiste impulsy podłoża trzeba rejestrować oddzielnie. |
| Pełny gaz od postoju, sucho, 60 FPS | 0–100 km/h w 7,17 s | Producent podaje 4,4 s dla GTS. Różnica ok. 63% względem czasu katalogowego. To porównanie orientacyjne bez odtworzenia procedury startu BMW. |
| Hamowanie na sucho, ABS wł. / wył. | 26,25 / 26,35 m | Prędkość początkowa 71,82 km/h w obu próbach. |
| Hamowanie na mokro, ABS wł. / wył. | 46,52 / 47,73 m | Prędkości początkowe 71,51 / 71,59 km/h. |

W próbach hamowania usunąłem przeszkody ze świata testowego, aby zmierzyć pełną drogę bez uderzenia. Hamowanie od pierwszej klatki z pozycją kabiny z ≥ 8,5 m do pierwszej zmiany znaku prędkości wzdłuż osi toru. Preset 70 km/h, prosto, nowe opony, 60 FPS. Po 10 s trzymania hamulca pojazd na suchym jechał wstecz z prędkością ok. 18 m/s. Wynika to ze wspólnego sterowania hamulcem i wstecznym. W trybie pomiarowym należy je rozdzielić. Próby nie pozwalają oceniać rzeczywistej skuteczności ABS.

## 2. Fizyka | kolejność napraw

### P0 — wiarygodny pomiar

1. **Jeden zegar.** Akumulator czasu, stały krok 1/960 s jako punkt wyjścia, sterowanie i zdarzenia ze znacznikami czasu. Stan kontaktu, awarie i czujniki aktualizować w tym samym czasie symulacji. Obraz interpolować między stanami. Slow motion zmienia tempo odtwarzania. Przy przeciążeniu sygnalizować zaległość zamiast po cichu usuwać czas. Losowość efektów oddzielić od solvera.
2. **Rejestrator.** Rejestrować pierwszą fizyczną styczność, wektory prędkości i przyspieszeń określonych punktów kabiny, Δv w zadanym oknie, przebieg siły, położenie kolumny kierownicy, pedałów i słupków względem kabiny w mm. Zachować surowy sygnał oraz wersję filtrowaną według wybranej procedury. Prędkość średnia z czterech węzłów podłogi nie wystarcza do opisu obrotu i lokalnej deformacji.
3. **Raport.** HUD.js 371–444 wylicza „intruzję” z dopełnienia uśrednionej kondycji belek. Wystarczy sam próg prędkości 85 km/h, aby wyświetlić stwierdzenie o deformacji klatki. Usunąć deklaracje przeżywalności, urazów i bezpieczeństwa. Zostawić opis wyniku symulacji oraz zakres walidacji. W hamowaniu rozróżnić zatrzymanie, uderzenie i wycofanie, integrować odległość po torze i oddzielić zmierzony czas reakcji od założenia 1 s.
4. **Bilans energii.** Wzór ½mv² i stosunek 3,24 dla 90 i 50 km/h przy tej samej masie są poprawne dla ruchu postępowego. Po rozpadzie liczyć energię kinetyczną z prędkości poszczególnych mas, rotację kół, energię sprężystą, grawitację, pracę napędu, tarcia, tłumienia, zerwań i zgniotu. Rejestrować resztę bilansu i każdą aktywację ograniczeń 650 kN i 68 m/s (SoftBodyCar.js 901–928). Testować zbieżność przy zmniejszeniu kroku przy zachowaniu tych samych parametrów materiału.

### P1 — jeden samochód i zgodny kontakt

5. **Konfiguracja GTS.** W kodzie rozstaw osi kół to 2,74 m, a sterownik używa 2,84 m. Opór opisano jako G20, napęd jako 330i, wskazanie biegu to symulacja 8 przełożeń. Dla GTS punktem odniesienia są V8 4,4 l, 331 kW, 440 Nm, 7-biegowa DCT i 1530 kg DIN. Masa testowa może być większa. Udokumentować paliwo, balast, wyposażenie, manekiny, naciski osi, środek masy i tensor bezwładności. Nie skalować całego pojazdu jednym mnożnikiem. [Dane BMW](https://www.press.bmwgroup.com/global/article/attachment/T0080423EN/120831) i [masa DIN](https://www.press.bmwgroup.com/austria/article/attachment/T0237042DE/330972#page=29).
6. **Napęd i opony.** Zastąpić wymuszenie siły 9400 N mapą momentu od obrotów i gazu, sprzęgłami, przekładniami, dyferencjałem i bezwładnością kół. Wyznaczać prędkość obrotową z momentów, obecnie wynika z v/r albo jest zerowana. Dopasować siły wzdłużne i boczne do danych opony przy jednoczesnym poślizgu, obciążeniu, pochyleniu, ciśnieniu i temperaturze. Powiązać przebicie z promieniem, sztywnością i oporem. Ugięcie graficzne nie zastępuje dynamiki opony.
7. **Zawieszenie i hamulce.** Odwzorować punkty mocowania, zmianę zbieżności i pochylenia podczas skoku, charakterystyki dobicia i odbicia, odboje i tuleje. Obecnie koło może mieć przyczepność do 45 mm nad gruntem z minimalnym obciążeniem 400 N. Wyznaczać nacisk ze styku opony, siły w płaszczyźnie lokalnej nawierzchni. ABS powinien regulować moment na podstawie poślizgu i opóźnienia koła, ESP błąd prędkości kątowej i znoszenia przez hamowanie wybranych kół i zmianę momentu. Uwzględnić opóźnienia i temperaturę hamulców. Patrz SoftBodyCar.js 1113–1316.
8. **Woda.** Obecnie parametry 50/82 km/h sterują redukcją tarcia, a sinus dodaje siłę w osi X świata. Przy obecnym wzorze flaga włącza się powyżej ok. 46,25/75,85 km/h dla zużytych/nowych opon. To właściwość programu. Uzależnić unoszenie, opór oraz część śladu opony pozostającą w kontakcie od głębokości, prędkości, ciśnienia, obciążenia i rzeźby bieżnika. Użyć jednej mapy wody w fizyce i renderze. Sprawdzić najazd jedną stroną i tor obrócony o 90°.
9. **Bariera.** WorldBuilder.js 755–765 i 805–835 tworzy bryłę kolizyjną betonu i osobną widoczną nakładkę o głębokości 0,24 m. Jej czoło jest wysunięte o 0,24 × (0,35 + 0,5) = 0,204 m. Wkład nie ma własnej reakcji. Dla betonu usunąć wkład. Dla bariery odkształcalnej wymodelować lokalne zgniatanie, pochłanianie energii, zagęszczanie i trwały profil. W wariancie ruchomym dodać wózek. Przy nominalnej szerokości 1,84 m i krawędzi bloku x = 0,10 m szacunkowe pokrycie wynosi 44,6%. Dokładne pokrycie mierzyć w chwili kontaktu według zadanej definicji szerokości.
10. **Struktura.** Obecne belki reagują głównie osiowo, odrywanie jest progowe, a samokontakt ogranicza się do wybranych par. Zbudować właściwe drogi przenoszenia sił przez podłużnice, progi, poprzeczki, grodź, słupki, dach, ramy pomocnicze i mocowania zespołu napędowego. Rozróżnić rozciąganie, ściskanie, zginanie, wyboczenie, szybkość odkształcenia, zgrzewy, kleje i pękanie. Kalibrować na wykresach siła–przemieszczenie. Użyć ciągłego wykrywania kontaktu cienkich paneli, tarcia zależnego od par materiałów i samokontaktu. Dziś ściana jednorazowo odejmuje 25% prędkości stycznej przy kontakcie zbliżającym, a słup ma inną regułę (WorldBuilder.js 991–1067).

### P2 — wiarygodność testów

11. **Procedury.** Zachować 50/90 i 40% jako autorskie ćwiczenia. Do zgodności z konkretną wersją Euro NCAP potrzebny jest odrębny zestaw warunków. [Protokół zderzeń czołowych v1.0, marzec 2025](https://www.euroncap.com/media/85826/euro-ncap-protocol-crash-protection-frontal-impact-v10.pdf) opisuje MPDB z wózkiem i FWDB z odkształcalnym czołem, pomiary oraz manekiny. Sprawdzić wersję, geometrię, prędkości, pokrycie i tolerancje przed użyciem nazwy procedury. Tak samo udokumentować układ bramek i kryteria testu łosia. Scenariusz z lodem i betonową przeszkodą traktować jako wariant demonstracyjny.
12. **Pasażerowie.** Przy celu ograniczonym do deformacji auta można pominąć biomechanikę i zrezygnować z ocen obrażeń. Do oceny ochrony potrzebne są zwalidowane modele manekinów, pasów z napinaczami i ogranicznikami siły, foteli, wnętrza, czujników oraz napełniania i odpowietrzania poduszek. Osobno walidować sygnały głowy, szyi, klatki i kończyn według procedury. Sam próg 18 g lub kondycja belek nie uzasadniają wniosków o działaniu rzeczywistego SRS.

## 3. Fotorealizm | co widać i jak to naprawić

### P0 — szczeliny na drzwiach

Na obrazie salonowym czarne kreski są widoczne na drzwiach. Render diagnostyczny wykorzystuje wyłącznie dwa zewnętrzne fragmenty ExtL21Mtl, jednolity materiał dwustronny i kamerę ortograficzną. Każdy wiersz pokazuje jedne drzwi. Z lewej pozycje spoczynkowe, z prawej aktualne wierzchołki po osiadaniu auta. Nie ma wnętrza, cieni, oświetlenia ani shadera rys.

![Prześwity w obu panelach po przeliczeniu ich położenia](Drzwi.png)

Próba kontrolna z zerową liczbą dodatkowych podziałów trójkątów w CarVisuals.js 1950. W tych samych warunkach poziome prześwity znikają.

![Drzwi bez dodatkowej subdywizji](Drzwi-kontrola.png)

**Wniosek.** Wystarcza kombinacja podziału i deformacji zewnętrznej powierzchni. Odsuwanie tapicerki lub zmniejszanie AO nie zamknie tych otworów. Najbardziej prawdopodobne są niezgodne podziały wspólnych krawędzi. Funkcja subdivideLongTriangles (148–232) dzieli każdy trójkąt według jego najdłuższej krawędzi. Po nieliniowym przemieszczeniu punkt jednej ściany może odejść od prostej krawędzi sąsiada. Test nie rozstrzyga osobno wpływu cięcia paneli i wag interpolacji.

**Naprawa.** Utworzyć indeksowaną topologię na poziomie panelu, propagować podział wspólnej krawędzi do wszystkich sąsiadów i współdzielić położenie oraz wagi na szwach UV. Zachować rozdzielone normalne na ostrych krawędziach. Automatycznie wykrywać wierzchołki leżące wewnątrz niepodzielonej krawędzi. Sprawdzić maski przy postoju, skręcaniu nadwozia i zgniocie. Wyłączenie podziału służy wyłącznie diagnozie, bo osłabia odwzorowanie fałd.

### P1 — obraz, który wytrzymuje zbliżenie

| Obszar | Co ogranicza realizm | Co wdrożyć i po czym ocenić wynik |
|---|---|---|
| Karoseria i wrak | Prostokątne wycięcia drzwi, ostre krawędzie, wnętrze pozostające za oderwanym poszyciem. W kadrze wraku widać płaskie ciemne powierzchnie. | Osobne panele zgodne z rzeczywistymi szczelinami, grubość i zagięte obrzeża, zamki, zawiasy, uszczelki, belki boczne, nadkola, przewody i mocowania. Po oderwaniu oglądać obie strony części i otwór z 360°. |
| Fałdy i rysy | Cztery wagi przenoszą ruch węzłów. Kod dodaje proceduralne wybrzuszenia i koryguje normalne przybliżeniem. Rysy z szumu mają ustalony kierunek w modelu. | Liczyć normalne i styczne z aktualnej powierzchni lub gradientu deformacji. Fałdy wiązać z kierunkami ściskania. Zapisywać tor kontaktu, nacisk, pracę tarcia i materiał przeszkody w teksturze panelu. Rozdzielić lakier, podkład, metal, plastik i kompozyt. Próbą odbiorczą jest otarcie ukośne, potem takie samo w przeciwnym kierunku. |
| Lakier i odbicia | Lakier ma już clearcoat i mikronormalne. Statyczna mapa otoczenia nie zawiera lokalnej bariery i auta. Na kuli lustrzanej widać głównie niebo. | Ustawić materiał według zdjęć wzornika pod długimi lampami. Dodać lokalne sondy odbić z korektą paralaksy, aktualizować w pobliżu przeszkody. Dla detali rozważyć odbicia ekranowe z zastępczą sondą. Linia odbicia powinna przemieszczać się zgodnie z barierą i ujawniać krzywiznę panelu. |
| Szyby i lampy | Stała przezroczystość przybliża szkło. Przednie światło korzysta z jednego reflektora sceny. Tylna szyba pęka jak szkło. | Warstwowe szyby o właściwej grubości, transmisji, barwie krawędzi i odbiciach. Dla GTS sprawdzić poliwęglan tylnych szyb bocznych i tylnej według [BMW](https://www.press.bmwgroup.com/global/article/detail/T0080423EN/all-clear-given-for-market-launch-of-the-bmw-m3-gts). Osobne lewe i prawe źródła, mierzone rozsyły, soczewki i odbłyśniki. Zweryfikować wiązkę na ścianie po awarii jednej lampy. |
| Koła i wnętrze | Ugięcie opony zależy od skoku zawieszenia, a poduszki i wnętrze w zbliżeniu mają proste bryły. | Kontakt opony według obciążenia i ciśnienia, dwa rozmiary osi, boczne napisy, bieżnik i rant felgi. Model foteli, pasów, szwów i złożonej tkaniny poduszek. Sprawdzić brak przecięć przy pełnym skręcie, dobiciu i utracie ciśnienia. |
| Oświetlenie | HDRI, AgX, GTAO i cień kierunkowy są dobrą podstawą. Mapa cienia obejmuje 48 m przy 2048 pikselach, ok. 23 mm na tekselu. | Zgrać pozycję słońca z HDRI, kalibrować ekspozycję i balans bieli, uwzględnić światło odbite od podłoża, dołożyć bliską kaskadę cieni. Ograniczyć nakładanie sztucznego cienia, GTAO i cienia słońca. Sprawdzić styk opon i brak ciemnej obwódki przy skoku. |
| Tor i woda | Powtarzalne świerki, pusta przestrzeń za barierą, jednakowe garaże. Głębokość kałuży jest szumem w shaderze, fizyka używa prostokąta. | Zmienić sylwetki i skalę roślinności, dodać zróżnicowanie terenu, dylatacje, odwodnienie, ślady po testach, zabrudzenia w strefach ruchu. Powiązać połysk, rozbryzg i siły z tą samą warstwą wody. WetReflector.js miesza odbicie od 0,08–0,22 przy obserwacji z góry mimo komentarza o 0,02. Oddzielić odbicie filmu wodnego od mokrego podłoża. |
| Ruch i kamera | Rozmycie promieniowe zależy od prędkości auta i odległości od środka kadru. Widać ziarno i ostre drobne krawędzie. | Wektory ruchu kamery, kół, deformowanych wierzchołków i odłamków. Ustalić czas migawki, rozmycie według ruchu względem kadru, antyaliasing czasowy z odrzucaniem błędnej historii. W trybie pomiarowym wyłączyć ziarno, aberrację i automatyczną zmianę pola widzenia. |
| Dym, iskry, płyny | Kłęby pary są płaszczyznami zwróconymi do kamery. Część efektów pochodzi z progów lub presetów. | Lokalizować źródło zgodnie z uszkodzoną częścią. Uwzględnić prędkość, wiatr, wypór, przesłanianie i opadanie kropel. Iskry uzależnić od materiału i tarcia, płyny od pochylenia terenu. Przy obrocie kamery para nie powinna nagle zmieniać objętości. |

Miejsca zmian w kodzie obejmują src/vehicle/CarVisuals.js 1151–1320, 1428–1450, 1861–1959, 2306–2490 i 2538–2592, src/main.js 23–113 i 150–211, src/world/WetReflector.js 83–145, src/showcase/ShowcaseMode.js 523–585 oraz src/fx/VFXManager.js 293–456.

## 4. Plan odbioru

1. **Najpierw powtarzalność.** Odtworzyć tę samą sekwencję wejść co do kroku w 30/60/120/144 FPS, trzech tempach i z losowymi opóźnieniami renderowania. Porównywać stan na tych samych krokach. W jednym środowisku wymagaj identycznej kolejności kontaktów, zerwań, decyzji SRS i zapisów czujników. W oddzielnym teście zmniejszać krok i sprawdzać zbieżność.
2. **Potem dane samochodu.** Zebrać ważenia czterech kół, geometrię zawieszenia, charakterystyki opon, amortyzatorów, napędu i hamulców. Próby na tej samej nawierzchni obejmują wybieg, przyspieszenie, hamowanie ze stałej prędkości, jazdę po okręgu, zmianę pasa, garb i jednostronny najazd na wodę. Porównywać przebiegi prędkości, obrotu, przechyłu, nacisków i odległości.
3. **Zgniot od części do pojazdu.** Najpierw próbki materiału, złącza, pojedyncza podłużnica i wkład bariery. Potem uderzenie pełne, częściowe i w słup. Potrzebne są zsynchronizowane nagrania z podziałką, pomiary przyspieszenia, sił i deformacji po próbie. Porównywać kształt impulsu, Δv, czas zgniotu, odbicie, obrót i przemieszczenia grodzi. Część prób zachować wyłącznie do niezależnego sprawdzenia. Granice błędu ustalić przed strojeniem według niepewności pomiarów i zastosowania.
4. **Zdjęcia referencyjne.** Ten sam model, ogniskowa, wysokość kamery, ekspozycja i oświetlenie. Minimum to bok, przód ¾, wnętrze, reflektor, koło, mokra noc i wrak. Porównywać kontury, szczeliny, ciągłość odbić i kontakt z podłożem. Oceniać również sekwencję ruchu, bez HUD i efektów filmowych. Mierzyć osobno czas CPU fizyki, deformacji siatki oraz GPU w 1080p i 4K.
5. **Docelowa architektura.** Zachować model belkowy do pracy interaktywnej, jeżeli przejdzie ustalone testy. Do lokalnych fałd, rozdarć i pomiarów inżynierskich użyć zwalidowanego modelu powłokowego MES jako odniesienia poza przeglądarką. Dla filmów można odtworzyć zapis tej samej symulacji w rendererze śledzącym ścieżki światła. Większa liczba belek, zmiana silnika gry czy wyższa rozdzielczość same nie zapewniają zgodności z pomiarem.

**Odtworzenie pomiarów.** Uruchom w Node 24 polecenie `node audyt.mjs /ścieżka/do/ncap`. Skrypt wypisuje JSON, korzysta z lokalnej biblioteki Three.js i oryginalnych metod kontaktu WorldBuilder. Pomija konstruowanie otoczenia graficznego i pachołków. Nie modyfikuje repozytorium. Obrazy diagnostyczne są osobnymi testami Chrome. Audyt nie obejmował fizycznego badania egzemplarza GTS ani zgodności z pełnym zestawem norm.

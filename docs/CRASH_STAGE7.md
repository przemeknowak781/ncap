# Etap 7 · Poszycie i komora silnika

W 11 próbach bezwzględna różnica maksymalnego zgniotu względem [etapu 6](CRASH_STAGE6.md) wyniosła od **0,06 do 4,39 mm** po zaokrągleniu wyników do setnych milimetra. Największą różnicę uzyskano przy 90 km/h i 40% pokrycia z wkładem honeycomb. To porównanie dwóch wersji symulatora. Nie określa dokładności względem rzeczywistego auta.

![Zderzenie przy 90 km/h z wkładem honeycomb i pokryciem 40%](stage7.png)

Widok po 4 sekundach symulacji. Model [BMW M3 autorstwa WARENTERTAINMENT™](../THIRD_PARTY_NOTICES.md) po adaptacji w symulatorze. [Wyniki 11 prób w formacie JSON](stage7-results.json) stanowią punkt odniesienia dla [kolejnych prac](ROADMAP.md).

## Co wpływa na wynik

| Element | Przyjęta grubość | Promień kontaktu krótkiej krawędzi |
|---|---:|---:|
| Maska | 0,9 mm | 28,45 mm |
| Poszycie drzwi | 0,8 mm | 28,40 mm |
| Osłony zderzaków | 3,0 mm | 29,50 mm |

Wartości grubości są założeniami modelu. Połowa grubości zwiększa promień obwiedni obejmującej także wzmocnienia. Odstęp kontaktowy pary nie przekracza 80% jej początkowej odległości. Zachowano 109 węzłów, 536 połączeń, masę 1691,8 kg i częstotliwość 960 Hz. Grubość nie zmienia sztywności, masy ani progu zerwania belki.

Model zachowuje największe trwałe skrócenie krótkich połączeń panelu względem ich początkowej długości. W raporcie `peakShorteningPct` zawiera maksima dla dwóch osi siatki. Dla maski `u` biegnie w poprzek, a `v` od przedniej krawędzi do szyby. Skrócenie belki przybliża złożenie fragmentu panelu. Nie opisuje odkształcenia próbki metalu. Liczba zerwań `fractures` uwzględnia również przekątne i dłuższe połączenia.

## Wyniki

Wartości zgniotu w mm opisują maksymalne skrócenie bardziej obciążonej strony przodu względem kabiny. Prędkość w tabeli jest nastawą. Kolumna „Maska V” podaje największe trwałe skrócenie wzdłuż maski w etapie 7. Ostatnia kolumna dotyczy połączeń samej maski.

| Bariera i pokrycie | km/h | Etap 6 | Etap 7 | Zmiana | Maska V | Zerwania |
|---|---:|---:|---:|---:|---:|---:|
| Sztywna 100% | 40 | 419,26 | 419,63 | 0,37 | 17,51% | 0 |
| Sztywna 100% | 48 | 484,26 | 485,45 | 1,19 | 26,21% | 0 |
| Sztywna 100% | 50 | 497,67 | 498,58 | 0,91 | 28,81% | 0 |
| Sztywna 100% | 56 | 537,63 | 537,49 | -0,14 | 36,48% | 0 |
| Sztywna 100% | 90 | 731,38 | 731,29 | -0,09 | 40,15% | 4 |
| Sztywna 40% | 50 | 694,52 | 694,46 | -0,06 | 40,27% | 1 |
| Sztywna 40% | 64,4 | 803,72 | 804,93 | 1,21 | 40,24% | 1 |
| Sztywna 40% | 90 | 828,96 | 826,77 | -2,19 | 40,90% | 2 |
| Honeycomb 40% | 50 | 531,89 | 531,36 | -0,53 | 27,49% | 0 |
| Honeycomb 40% | 64,4 | 602,25 | 602,84 | 0,59 | 40,05% | 1 |
| Honeycomb 40% | 90 | 805,41 | 801,02 | -4,39 | 40,82% | 2 |

Przy pełnym pokryciu i 56 km/h szczyt filtrowanego opóźnienia wzdłużnego kabiny wyniósł 40,79 g po 51,04 ms od kontaktu. We wszystkich 11 próbach w chwili maksymalnego zgniotu żadna z trzech sekcji mierzonej strony nie odwróciła się w rzucie na oś kabiny. Maksymalne raportowane nakładanie obwiedni krawędzi wyniosło 0,50 mm. Ta miara nie obejmuje przecięć trójkątów obrazu.

## Efekty wizualne i ograniczenia

- Maska, oba poszycia drzwi i obie osłony zderzaków mają spód oraz ścianki na obwodzie i przy rozdarciach. Lakier na grzbietach fałd traci połysk i miejscami odsłania podkład. Kształt wynika z interpolacji skrócenia oraz kierunku ugięcia siatki.
- Chłodnica, wentylatory, górna belka, przewód, dolot i rozpórka zmieniają kształt wraz z ruchem mocowań. Nie mają osobnej masy, kontaktu ani udziału w bilansie energii.
- Model nie rozwiązuje mechaniki cienkościennych powłok ani propagacji pęknięć. W dużym zgniocie drobne elementy mogą się przecinać. Grubości i kształty fałd wymagają porównania z pomiarami konkretnego samochodu.

## Powtórzenie prób

W katalogu projektu pod Node.js 24 uruchom oba polecenia.

```sh
node --test tests/*.mjs
node tools/validate-crashes.mjs
```

Każdy przebieg `crash-compare` trwa 4 s czasu symulacji na suchej nawierzchni. Próby z 40% pokrycia obciążają lewą stronę. Nastawa 64,4 km/h to zaokrąglone 40 mph. Do oglądania samej geometrii można użyć trybu **6 · Showcase** i opcji **Zdejmij maskę**. Presety tego trybu wykorzystują inną odległość od przeszkody i czas zatrzymania symulacji, więc ich wyniki mogą się różnić od tabeli.

# Etap 6 · Samokolizje i przebieg zderzenia

Przy 90 km/h i 40% pokrycia z wkładem honeycomb maksymalne miejscowe skrócenie przodu spadło z **1122 do 805 mm**. W chwili maksimum trzy dolne sekcje po lewej skróciły się o 223, 293 i 289 mm. Każda zachowała dodatnią długość w rzucie na oś kabiny. Zmieniły się zarówno kontakty, jak i charakterystyka belek, więc nie da się przypisać całej różnicy jednej zmianie.

## Odtworzenie wyników

W katalogu projektu pod Node.js 24 uruchom oba polecenia.

```sh
node --test tests/*.mjs
node tools/validate-crashes.mjs
```

Scenariusz `crash-compare` używa suchej nawierzchni, auta o masie 1691,8 kg i czterech sekund czasu symulacji od startu. Pozycję bariery i jej parametry opisuje [etap 5](CRASH_STAGE5.md). Próby przy 40% pokrycia obciążają lewą stronę. Trzy dodatkowe prędkości przy pełnym pokryciu służą do porównania z badaniami floty.

| Bariera | Pokrycie | Nastawa km/h | Kontakt km/h | Zgniot auta mm | Czas do maks. zgniotu ms | Szczyt wzdłużny g | Wkład kJ |
|---|---:|---:|---:|---:|---:|---:|---:|
| Sztywna | 100% | 40 | 39,99 | 419 | 92,7 | 24,57 | 0 |
| Sztywna | 100% | 48 | 48,02 | 484 | 86,5 | 33,18 | 0 |
| Sztywna | 100% | 50 | 49,98 | 498 | 82,3 | 34,25 | 0 |
| Sztywna | 100% | 56 | 55,98 | 538 | 78,1 | 40,82 | 0 |
| Sztywna | 100% | 90 | 89,97 | 731 | 86,5 | 64,23 | 0 |
| Sztywna | 40% | 50 | 49,98 | 695 | 124,0 | 20,60 | 0 |
| Sztywna | 40% | 64,4 | 64,41 | 804 | 118,7 | 27,10 | 0 |
| Sztywna | 40% | 90 | 89,97 | 829 | 113,5 | 41,71 | 0 |
| Honeycomb | 40% | 50 | 49,98 | 532 | 161,5 | 22,04 | 48,3 |
| Honeycomb | 40% | 64,4 | 64,41 | 602 | 109,4 | 30,35 | 55,3 |
| Honeycomb | 40% | 90 | 89,97 | 805 | 109,4 | 41,24 | 68,9 |

Zgniot oznacza największe chwilowe skrócenie odcinka od dolnego węzła `f0` do `c0` po bardziej obciążonej stronie. Pomiar wykorzystuje bieżącą oś kabiny. Wartość zależy również od obrotu zginanych elementów. Kadr po czterech sekundach pokazuje już stan po częściowym odbiciu.

## Samokontakt

- Na 74 krawędziach modelu fizycznego zdefiniowano obwiednie o promieniach 48 mm dla przekrojów konstrukcji i 28 mm dla paneli. Dla każdej z 2540 par wymagany odstęp jest ograniczony do 80% początkowej odległości. Nie obejmuje to wszystkich zastrzałów ani wszystkich trójkątów obrazu.
- Nakładanie to dodatnia część różnicy między wymaganym odstępem a odległością najbliższych punktów dwóch odcinków. Porównanie archiwalnej i nowej symulacji używa tych samych obwiedni. W ośmiu wspólnych próbach po kontakcie maksima etapu 5 wyniosły 91,59–96,00 mm. W etapie 6 po korekcie wyniosły ok. 0,50 mm. Wynik odpowiada tolerancji algorytmu, nie dokładności pomiaru rzeczywistej blachy. Dodatkowa próba przy 120 km/h i pełnym pokryciu dała 0,89 mm.
- Ogranicznik zgięcia działa na 18 trójek węzłów. Przyjęty próg cosinusa 0,78 odpowiada ok. 39° odchylenia sąsiednich odcinków od linii prostej. Pęknięcie belki wyłącza odpowiadające jej ograniczenie. To przybliżenie sztywności na zginanie.
- W etapie 5 odwrócenie rzutu co najmniej jednej dolnej sekcji w chwili maksymalnego zgniotu wystąpiło w 6 z 8 prób. W etapie 6 w tych samych próbach wystąpiło 0 razy. Ten wskaźnik dotyczy tylko strony i chwili maksimum. Inne elementy w trakcie składania przodu nadal mogą się odwracać.
- Poszycie uwzględnia kształt i skręt koła. Zderzak reaguje na odkształcenie własnej siatki, a chłodnica na położenie podpór. Po silnym zgniocie nadal można zauważyć przecięcia między fragmentami grilla, krawędzią zderzaka i nadkolem.

## Kalibracja opóźnienia

Punktem odniesienia są skorygowane średnie dla samochodów osobowych klasy średniej z [Locey i in., Homogenization of Vehicle Fleet Frontal Crash Pulses from 2000–2010, dodatek 1](https://pmc.ncbi.nlm.nih.gov/articles/PMC3503406/). Porównanie dotyczy pełnego pokrycia i sztywnej bariery. Parametry dobrano głównie dla 56 km/h. Wszystkie trzy prędkości były obserwowane podczas strojenia.

| km/h | Szczyt g, model / badanie | Czas do szczytu ms, model / badanie | Zmiana prędkości km/h, model / badanie |
|---:|---:|---:|---:|
| 40 | 24,57 / 30,5 | 22,92 / 48,7 | 47,26 / 45,6 |
| 48 | 33,18 / 37,9 | 57,29 / 50,8 | 56,82 / 54,2 |
| 56 | 40,82 / 40,6 | 51,04 / 51,5 | 66,42 / 64,2 |

Przy 56 km/h szczyt jest bliski średniej, ale odbicie pozostaje za duże. Przy 40 km/h szczyt następuje ok. 26 ms za wcześnie. Przy 48 km/h szczyt jest niższy od średniej o 4,72 g. Jeden zestaw parametrów daje różną zgodność zależnie od prędkości. Brakuje krzywej siła–zgniot, trajektorii i pomiarów dla konkretnego E92 GTS. Wartości dla floty nie walidują tego wariantu auta, prędkości 90 km/h ani prób częściowych.

`CrashPulse.js` mierzy zmianę średniej prędkości czterech węzłów podłogi wzdłuż osi auta ustalonej przy kontakcie. Zapisuje 250 ms przy 960 Hz. Dwukierunkowy filtr dolnoprzepustowy ma łączny spadek 3 dB przy 100 Hz. Wykres pokazuje pierwsze 200 ms, a `pulse.deltaKmh` to maksimum skumulowanej zmiany prędkości w tym oknie. Oś, punkty pomiarowe, filtr i okno mogą różnić się od procedury badawczej. Pole `peakCabinG` pozostaje surowym maksimum trójosiowym przy 240 Hz. Żaden odczyt nie jest miarą obrażeń.

## Energia i powtarzalność

`energyJ.selfContact` obejmuje impulsy samokontaktu i ograniczenia zgięcia. `selfProjection` to praca korekt położenia między elementami auta, a `projection` dotyczy otoczenia. Wspólna średnia prędkość węzła w kroku pozwala rozliczyć równoczesne działanie sił i impulsów. `integration` uwzględnia też zmianę kierunku belek i pracę odbojów.

Przy 90 km/h z wkładem korekty wynoszą odpowiednio −11,45 kJ, −17,39 kJ oraz +1,45 kJ. Ujemna korekta oznacza dopływ energii. W 11 próbach bezwzględna pozostała różnica wyniosła do 0,24% początkowej energii kinetycznej. Mała reszta po korektach nie określa wiarygodności fizycznej. Testy porównują pozycje, uszkodzenia, energię i wykres przy 30, 60, 120 i 144 FPS oraz w zwolnionym tempie.

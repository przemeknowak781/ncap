# Etap 5 · Bariera podatna i uszkodzenia lokalne

Przy 40% pokrycia i prędkości kontaktu 64,4 km/h podatny wkład pochłonął **66,1 kJ**. Maksymalne skrócenie przodu auta było o 86 mm mniejsze niż przy sztywnej barierze. Przy 90 km/h kierunek różnicy się odwrócił. W tej próbie szczególnie ważne są geometria złożenia podłużnicy i ograniczenia pomiaru.

## Osiem prób w trybie jazdy

Scenariusz `crash-compare`, suchy tor, masa 1691,8 kg, 109 węzłów i 536 połączeń. Przy 40% pokrycia uderza lewa strona samochodu. Każda próba trwa cztery sekundy od startu. Tempomat wyłącza się przy kontakcie. Nastawa 64,4 km/h odpowiada 40 mph.

| Bariera | Pokrycie | Nastawa km/h | Kontakt km/h | Zgniot auta mm | Szczyt w kabinie g | Plastyczność auta kJ | Wkład kJ | Zerwane połączenia |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Sztywna | 100% | 50 | 49,98 | 612 * | 34,71 | 66,2 | 0 | 4 |
| Sztywna | 100% | 90 | 89,94 | 827 | 85,20 | 172,9 | 0 | 16 |
| Sztywna | 40% | 50 | 49,98 | 778 * | 30,00 | 49,2 | 0 | 10 |
| Honeycomb | 40% | 50 | 49,98 | 657 * | 19,53 | 31,9 | 51,5 | 7 |
| Sztywna | 40% | 64,4 | 64,40 | 863 * | 40,35 | 90,4 | 0 | 12 |
| Honeycomb | 40% | 64,4 | 64,40 | 777 | 34,84 | 61,9 | 66,1 | 8 |
| Sztywna | 40% | 90 | 89,94 | 1009 * | 65,49 | 173,5 | 0 | 21 |
| Honeycomb | 40% | 90 | 89,94 | 1122 * | 49,63 | 145,5 | 75,9 | 18 |

Gwiazdka oznacza, że w chwili maksimum końce co najmniej jednej sekcji zmieniły kolejność w rzucie na oś kabiny (`peakFolded`). W pięciu próbach dotyczy to skrajnej przedniej sekcji, o 1,6–12,0 mm. W szóstej, przy 90 km/h z wkładem, dotyczy środkowej sekcji, o 44,3 mm. Sam rzut nie rozstrzyga, czy elementy przeniknęły się w 3D.

- **Zgniot auta** to największe chwilowe skrócenie odcinka od dolnego węzła `f0` do `c0` po lewej lub prawej stronie, mierzone wzdłuż bieżącej osi kabiny. Obrót sekcji też skraca jej rzut. Końcowe wgniecenie blachy może być inne.
- **Szczyt w kabinie** to maksimum modułu przyspieszenia podłogi liczonego z różnicy prędkości co 4,17 ms bez filtrowania. Nie służy do oceny obrażeń. Pola `leftMm` i `rightMm` opisują skrócenie otworów drzwi między słupkami A i B na koniec próby. Wartość ujemna oznacza wydłużenie.
- **Uszkodzenia** dotyczą pojedynczych zerwanych połączeń. W żadnej próbie nie odpadł cały panel. Przy 40% pokrycia ciśnienie straciła tylko lewa przednia opona. Przy pełnym pokryciu i 50 km/h wszystkie opony zachowały ciśnienie, a przy 90 km/h obie przednie je straciły.

## Dlaczego wynik przy 90 km/h wymaga weryfikacji

Przy 40% pokrycia maksimum po lewej stronie wystąpiło po 84,37 ms dla bariery sztywnej i po 138,54 ms dla podatnej. Obrót auta wynosił odpowiednio 3,83° i 14,89°. Pole `peakSectionsMm` zapisuje skrócenia sekcji od przodu do kabiny w tej samej chwili. Ich początkowe rzuty to 360, 410 i 750 mm.

| Bariera | Pierwsza mm | Druga mm | Trzecia mm |
|---|---:|---:|---:|
| Sztywna | 365,14 | 339,94 | 303,88 |
| Honeycomb | 213,33 | 454,30 | 454,03 |

Po kontakcie z wkładem większa część skrócenia przypadła na głębsze sekcje. Rozstrzygnięcie, jak wiernie model odtwarza takie złożenie, wymaga porównania z pomiarami deformacji i przebiegiem przyspieszenia rzeczywistego samochodu. Model belkowy ma ograniczony samokontakt. Przy silnych zgnieceniach fragmenty poszycia mogą się przenikać.

## Wkład i założenia

Nominalne wymiary rdzenia aluminiowego (1000 × 650 × 450 mm, 0,342 MPa) i dolnego elementu zderzakowego (1000 × 330 × 90 mm, 1,711 MPa) pochodzą z [załącznika 9 do Regulaminu ONZ nr 94](https://eur-lex.europa.eu/eli/reg/2012/94/oj/eng/pdf#page=41).

Symulacja przyjmuje dolną krawędź na wysokości 200 mm, 140 niezależnych pól zgniatanych wzdłuż osi toru i limit skoku równy 88% grubości. Najpierw ugina się słabszy rdzeń. W każdym teście wkładu przynajmniej jedno pole osiągnęło 475,2 mm. Pozostałe pola zachowują własną głębokość. Praca zależy od obszaru i głębokości odcisku. Model pomija m.in. ścinanie między polami i zależność naprężenia od szybkości odkształcenia. Parametry auta, kół i progów zerwania pozostają przybliżeniami. Próby nie stanowią homologacji ani walidacji BMW M3 GTS.

## Bilans energii

Wszystkie pola `energyJ` są w dżulach. Zmiany energii sprężystej i grawitacyjnej liczone są od startu. Energia kinetyczna obejmuje również oderwane węzły. Obrót kół jest kinematyczny i nie ma osobnej bezwładności.

```text
initial + external = remaining + gravity + elastic + plastic + damping
                   + fracture + contact + ground + limit + barrier + guards
                   + projection + integration + residual
```

Praca napędu, opon i powietrza ma znak (`external`). Plastyczność obejmuje już pracę podłużnic podaną osobno w `railWorkKJ`. Kontakt z przeszkodą rozlicza pracę wkładu osobno. Po prawej stronie ujemne straty oznaczają dopływ energii.

Przy 64,4 km/h z wkładem korekta położenia (`projection`) wyniosła −18,08 kJ, a oszacowana korekta całkowania (`integration`) +13,19 kJ. Po uwzględnieniu korekt nierozliczona różnica wynosi 0,27–0,76% energii początkowej w ośmiu próbach. To miara domknięcia rachunku. Nie określa dokładności fizycznej symulacji.

## Odtworzenie

W katalogu projektu, w Node.js 24, uruchom oba polecenia.

```sh
node --test tests/*.mjs
node tools/validate-crashes.mjs
```

Testy porównują stan węzłów, belek, uszkodzenia i bilans energii dla 50 i 90 km/h w trzech trybach bariery przy 30, 60, 120 i 144 FPS oraz w zwolnionym tempie 25% i 10% przy 60 FPS. Raport w aplikacji powstaje po upływie 1,65 s od wykrycia poważnego zderzenia. Stan końcowy w JSON pochodzi z czwartej sekundy od startu. Ujęcia Showcase mają osobny, krótszy rozbieg bez tempomatu.

[Archiwalne próby etapu 4 i odniesienie do IIHS](CRASH_VALIDATION.md) dotyczą wcześniejszej siatki i sposobu rozliczania pracy.

# Etap 4 · Zderzenia z barierą

W obu próbach czołowych przednie drzwi i maska pozostały na zawiasach. Przy 90 km/h puściło środkowe mocowanie zamka maski i otworzyły się dwa rozcięcia poszycia. Przy 50 km/h zgięcie maski nie otworzyło rozcięć. Model rozróżnia trwały zgniot, zerwanie pojedynczego mocowania i utratę całego panelu.

## Pomiary w scenariuszu jazdy

Samochód ma w symulacji masę 1691,8 kg, 97 węzłów i 478 połączeń. Próby wykorzystują scenariusz `crash-compare`, sztywną barierę, suchy tor, fabryczne ustawienia symulatora i cztery sekundy czasu symulacji od startu. W próbie częściowej lewa strona pojazdu trafia w barierę. Jej krawędź leży 184 mm na lewo od osi auta, przy założonej szerokości nadwozia 1,84 m.

| Pokrycie | Nastawa km/h | Kontakt km/h | Maks. zgniot mm | Zmiana A–B lewa / prawa mm | Praca plastyczna kJ | Zerwane połączenia |
|---|---:|---:|---:|---:|---:|---:|
| 100% | 50 | 49,97 | 618 | 1,2 / 1,2 | 40,95 | 2 |
| 100% | 90 | 89,95 | 819 | 3,9 / 3,9 | 90,60 | 6 |
| 40% | 50 | 49,97 | 776 | −1,7 / 2,3 | 19,69 | 4 |
| 40% | 64,37 | 64,40 | 861 | 7,7 / 0,4 | 34,34 | 4 |
| 40% | 90 | 89,95 | 1024 | 23,8 / −2,6 | 65,27 | 5 |

- **Kontakt** oznacza ostatnią próbkę prędkości kabiny przed wykryciem uderzenia w barierę. Próg prędkości normalnej węzła wynosi 2,2 m/s. Próbki kabiny dzieli 4,17 ms.
- **Zgniot** to największe chwilowe skrócenie odcinka od dolnego węzła przedniego pasa do grodzi, mierzone wzdłuż osi pojazdu. Wynik pochodzi z bardziej zgniecionej strony. Nie opisuje całej szerokości przodu ani końcowej głębokości wgniecenia.
- **Zmiana A–B** mierzy skrócenie między środkowymi węzłami słupków po czterech sekundach. Wartość ujemna oznacza wydłużenie. To przybliżony wskaźnik deformacji kabiny.
- **Praca plastyczna** obejmuje wyłącznie spadek energii sprężystej przy trwałym skracaniu 18 belek wzdłużnych przodu. Pomija tłumienie, inne belki, tarcie i straty kontaktowe.
- **Przeciążenie** w aplikacji pochodzi ze zmian średniej prędkości czterech węzłów podłogi. Surowe maksimum zależy od próbkowania i sztywności kontaktu. Nie ma tu modelu ciała pasażera ani pomiarów manekina.

## Odniesienie do rzeczywistej próby

W [teście IIHS CEF0524](https://www.iihs.org/ratings/vehicle/bmw/3-series-4-door-sedan/2010) czterodrzwiowego BMW 325i z 2006 r. opublikowano cofnięcie słupka A o 0 cm i intruzję w przestrzeni stóp wynoszącą 1 cm. [Protokół IIHS](https://www.iihs.org/media/0b2d83b4-04b9-4581-b832-227d69d61222/sIYtVA/Ratings/Protocols/archive/test_protocol_high_vXII.pdf#page=2) opisuje test przy 40 mph z 40% pokrycia i podatnym czołem bariery.

W symulacji przy 64,40 km/h lewy otwór drzwiowy skrócił się o **7,73 mm**. Zmiana odległości między dwoma ruchomymi węzłami różni się od pomiaru słupka A względem układu odniesienia IIHS. Inne są też nadwozie, masa i podatność bariery. Nie wyznaczamy z tych liczb błędu procentowego. Model nie ma punktów pomiarowych dla stóp ani pedałów.

Dane IIHS posłużyły do strojenia sztywności kabiny. To ogranicza ich przydatność jako niezależnego sprawdzianu. Do walidacji E92 GTS potrzebne są zgodne warunki bariery, masa testowa, trajektorie punktów pomiarowych, przebiegi opóźnień i pomiary trwałego zgniotu dla tego samego wariantu samochodu.

## Pokaz w przeglądarce

W trybie Showcase auto ma krótszy dojazd bez napędu. Startuje z 50 lub 90 km/h, a zmierzone prędkości kontaktu to 49,58 oraz 89,53 km/h. Maksymalne skrócenia wynoszą odpowiednio 611 i 823 mm. W etapie 3 te same przyciski uruchamiały próby z prędkościami początkowymi 54 i 92 km/h oraz aktywnym tempomatem. Suwak porównuje gotowe wersje pokazu, więc obejmuje również tę zmianę.

## Powtarzanie pomiarów

W katalogu repozytorium z Node.js 24 można uruchomić dwa polecenia.

```sh
node tools/validate-crashes.mjs
node --test tests/*.mjs
```

Pierwsze wypisuje pięć wierszy danych w JSON. Drugie porównuje między innymi pełny stan węzłów i połączeń po identycznym czasie symulacji w 24 przebiegach. Każda kombinacja prędkości 50/90 i pokrycia 100/40% obejmuje 30, 60, 120 i 144 FPS oraz 60 FPS przy 0,25× i 0,1×. Zgodność dotyczy fizyki dla tych samych wejść. Rozrzut odłamków i kształt wycieku są losowe.

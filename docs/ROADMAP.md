# Plan prac po etapie 7

Punktem odniesienia są [wyniki etapu 7](CRASH_STAGE7.md) oraz [dane z 11 prób](stage7-results.json). Obecnie solver oblicza zgniot konstrukcji i zerwania połączeń. Drobne odłamki, wycieki i ugięcie osprzętu pozostają efektami wizualnymi. Poniższe etapy są propozycją kolejności prac.

## Etap 8 · Uszkodzenia materiałów

Najpierw powiązać miejsce uszkodzenia z konkretną częścią auta. Zacząć od jednej szyby i jednego reflektora. Sprawdzić zachowanie przy uderzeniu jednostronnym, a potem rozszerzyć obsługę na pozostałe elementy.

| Kolejność | Zakres | Jak sprawdzić wynik |
|---|---|---|
| 1. Szkło | Rejestrować punkt i czas uderzenia. Rozwijać pęknięcia od tego miejsca. Oddzielić zachowanie szyby czołowej od szyb bocznych. | W próbie z jednostronnym kontaktem pęknięcie zaczyna się po trafionej stronie. Po resecie szyby są całe. |
| 2. Reflektory i zderzaki | Odrywać fragmenty uszkodzonej siatki. Nadać im prędkość punktu mocowania i obsłużyć kontakt z podłożem. | Oderwany fragment znika z części macierzystej, odbija się i zatrzymuje. Kolejna klatka nie tworzy jego kopii. |
| 3. Lakier | Uzależnić rysy i odsłonięcie kolejnych warstw od kierunku poślizgu oraz pracy tarcia. | Przy otarciu ślad biegnie wzdłuż kontaktu. Zmiana kamery nie przesuwa śladu po panelu. |
| 4. Płyny | Powiązać wyciek z uszkodzonym zbiornikiem lub przewodem. Ograniczyć wypływ pozostałą objętością. | Sprawny układ pozostaje szczelny. Źródło porusza się z uszkodzoną częścią, a po opróżnieniu wypływ ustaje. |

Przed włączeniem sprzężenia odłamków z pojazdem sprawdzić, czy same zmiany obrazu zachowują wyniki 11 prób. Zmierzyć czas klatki i liczbę aktywnych fragmentów podczas kilku kolejnych zderzeń i resetów.

## Etap 9 · Kontakt i odkształcenia

- Zacząć od chłodnicy. Wydzielić jej masę z obecnej konstrukcji, dodać mocowania i kontakt z blokiem silnika. Sprawdzić masę, środek masy oraz bilans energii przed zmianą i po niej.
- Na wybranym fragmencie maski porównać obecną siatkę z gęstszym modelem uwzględniającym zginanie i grubość. Zmierzyć wpływ rozdzielczości na trwałą fałdę, przenikanie i czas obliczeń.
- Rozszerzyć rozwiązanie na kolejne elementy po wyjaśnieniu zmian zgniotu, szczytu opóźnienia i energii w próbach czołowych oraz częściowych.

## Etap 10 · Porównanie z pomiarami i dopracowanie obrazu

1. Zebrać dostępne przebiegi opóźnienia, wymiary zgniotu i zdjęcia dla porównywalnych pojazdów oraz barier. Zapisać źródło, warunki i ograniczenia każdego zestawu. Oddzielić próby używane do strojenia od prób kontrolnych.
2. Porównać czas do szczytu, zmianę prędkości, skrócenie sekcji i przemieszczenie słupków. Raportować rozbieżności dla każdej próby. Bez danych konkretnego auta pozostawić otwartą kwestię zgodności z BMW E92.
3. W stałych kadrach dziennych, nocnych i studyjnych sprawdzić skalę uszkodzeń, odbicia szkła, wnętrza rozdarć i styki części. Porównać koszt renderowania na tym samym sprzęcie.

## Kontrola po każdym etapie

W katalogu repozytorium z Node.js 24 uruchomić testy i zapisać osobny raport.

```sh
node --test tests/*.mjs
node tools/validate-crashes.mjs > /tmp/ncap-results.json
```

Zestawić próby według rodzaju bariery, pokrycia i prędkości. W przeglądarce porównać te same kadry po 4 sekundach jazdy, następnie sprawdzić zmianę jakości, tryb rentgenowski i powrót do stanu salonowego. W raporcie rozdzielić zmiany wyglądu od zmian wpływających na siły i energię.

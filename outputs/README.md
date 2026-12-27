# Kinetic Impact · materiały i odtwarzanie wyników

## Filmy

| Plik | Długość | Zawartość |
|---|---:|---|
| [Pełny film](NCAP-Etap7-Rozszerzony.mp4) | 55 s | Osiem prób w Full HD z dźwiękiem stereo |
| [Etap 7](NCAP-Etap7.mp4) | 28,6 s | Dwie prędkości, dwa rodzaje bariery, powtórka bez maski |
| [Nowe próby](NCAP-Nowe-proby.mp4) | 27,2 s | Słup, próba łosia i nocny poślizg |

W pełnym filmie od 27,8 s widać czołowe uderzenie w słup przy 75 km/h, od 32,4 s boczne przy 32 km/h, a od 36,6 s i 42,8 s dwa przejazdy między pachołkami. Ostatni przejazd na wodzie rozpoczyna się w 48,4 s. Dźwięk jest syntezowany na potrzeby filmu.

W próbie bocznej model otrzymuje początkową prędkość poprzeczną 40,25 km/h. Do kontaktu z przeszkodą spada ona do około 32 km/h. Oba przejazdy próby łosia wykorzystują ten sam algorytm sterowania i autorski układ bramek na suchym torze. Przy 65 km/h model nie potrącił żadnego pachołka, przy 80 km/h potrącił sześć. Scenariusze filmowe różnią się od interaktywnych presetów symulatora. Wyniki nie stanowią badań homologacyjnych.

## Galerie i pomiary

Pobierz plik HTML i uruchom go w przeglądarce. Obrazy znajdują się wewnątrz pliku. Filmy, galerie, PNG i archiwum ZIP w tym katalogu korzystają z Git LFS. W lokalnym klonie z zainstalowanym Git LFS użyj polecenia `git lfs pull`.

- [Audyt wersji 8b50eb7](Audyt.md) · [Archiwum ZIP](Audyt-NCAP.zip) · [Skrypt pomiarowy](audyt.mjs) · [Pomiary](pomiary.json)
- [Porównanie początkowe](Porownanie.html) · [Etap 2](Etap2.html) · [Etap 3](Etap3.html)
- [Etap 4](Etap4.html) · [Pomiary](Etap4-pomiary.json) · [Raport](../docs/CRASH_VALIDATION.md)
- [Etap 5](Etap5.html) · [Pomiary](Etap5-pomiary.json) · [Raport](../docs/CRASH_STAGE5.md)
- [Etap 6](Etap6.html) · [Pomiary](Etap6-pomiary.json) · [Raport](../docs/CRASH_STAGE6.md)
- [Etap 7](Etap7.html) · [Pomiary](Etap7-pomiary.json) · [Raport](../docs/CRASH_STAGE7.md)

## Skrypty

Uruchamiaj polecenia z katalogu głównego repozytorium. Skrypty zapisują nowe materiały w osobnych podkatalogach ignorowanego przez Git katalogu `.rec_frames`. Wypisują ścieżkę roboczą po uruchomieniu. Nie nadpisują opublikowanych plików.

### Generowanie filmów na macOS

Wymagane są Google Chrome w katalogu Applications, Python 3, narzędzia wiersza poleceń Xcode i systemowy program afconvert. Uruchom jeden wariant naraz. Serwer renderujący nasłuchuje na 127.0.0.1 na porcie 8896.

```sh
bash tools/render/render.sh scout
bash tools/render/render.sh render
```

Tryb **scout** zapisuje podglądy kamer w podkatalogach `work/film` oraz `work/extended`. Tryb **render** tworzy sekwencje JPEG, koduje trzy pliki MP4 do podkatalogu `outputs` i dekoduje je kontrolnie. Wymaga kilku GB wolnego miejsca. Renderowanie może dać niewielkie różnice obrazu zależnie od sprzętu i wersji Chrome.

[Skrypt kamery](../tools/render/film/camera.js) steruje pierwszą częścią. [Generator drugiej części](../tools/render/extended/build.py) korzysta z jej ustawień oraz [scenariuszy](../tools/render/extended/scenarios.js). Plik [edit.py](../tools/render/extended/edit.py) przygotowuje dalszą część ścieżki dźwiękowej i eksportu. Skrypty te wywołuje automatycznie `render.sh`.

### Kontrola wyników

Pomiary fizyki wymagają Node.js 24. Pierwsze polecenie sprawdza pięć dodatkowych przejazdów bez renderowania. Drugie odtwarza serię 11 prób z raportu etapu 7.

```sh
node tools/render/extended/probe.mjs pole:75 side:40.25 moose:65 moose:80 wet:95
node tools/validate-crashes.mjs
```

Do ponownego złożenia galerii z archiwalnych ujęć osadzonych w HTML i porównania plików użyj Pythona 3. Do wykonania nowych ujęć WebGL bieżącej wersji potrzebne są dodatkowo Chrome na macOS i wolny port 8893.

```sh
python3 tools/gallery/rebuild.py
bash tools/gallery/snapshot.sh
```

Model [BMW M3](https://sketchfab.com/3d-models/bmw-m3-57e9c5fb413b4f73b7f1a1cd57728354) autorstwa WARENTERTAINMENT™ udostępniono na licencji [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Adaptacja obejmuje materiały, geometrię i odkształcenia. [Pełna lista zasobów i licencji](../THIRD_PARTY_NOTICES.md).

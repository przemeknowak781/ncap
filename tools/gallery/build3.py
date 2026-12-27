from pathlib import Path
import base64,json,shutil
w=Path('../work')
out=Path('../outputs')
shots=[
 ['fold','Zgniot','Wariant „50 km/h”. Porównaj kształt maski, położenie projektorów i krawędź otworu drzwiowego.'],
 ['door','Drzwi','Lusterko, klamka i boczek odchodzą razem z drzwiami. Widać pełny profil progu, fotel, pasy i kurtynę.'],
 ['mid','Wrak 50','Maska zgina się zgodnie z ruchem dziewięciu węzłów. Oderwane części mogą nadal przenikać się wzajemnie.'],
 ['wreck','Wrak 90','W obu próbach odrywają się maska i oboje drzwi. Progi zerwania są takie same jak w etapie 2. Rozrzut odłamków i kształt wycieku są losowe.'],
 ['right','Prawy bok','Sprawdź otwór po prawych drzwiach i sposób, w jaki światło odbija się od zgniecionych błotników.'],
 ['engine','Silnik','Po zdjęciu maski widać dolot, opaski, przewody, zbiornik i mocowania rozpórki.'],
 ['bay','Widok z góry','Fabryczna tekstura komory silnika zniknęła. Osprzęt silnika i elementy związane z nadwoziem poruszają się osobno.'],
 ['brakes','Hamulec','Zacisk ma profilowany korpus, mostek i śruby. Obręcz i tarcza pozostają sztywne przy ugięciu gumy.'],
 ['wear','Bieżnik','Oba ujęcia pokazują etap 3 przy jednakowym skręcie. Przesuń suwak nad oponą, aby porównać rowki nowego i zużytego bieżnika.'],
 ['side','Profil','Porównaj koła, nadkola i linię zamkniętych drzwi przed uderzeniem.'],
 ['hero','Przód','Cały samochód w tym samym oświetleniu dziennym po obu etapach.']
]
def png(file):return 'data:image/png;base64,'+base64.b64encode((w/(file+'.png')).read_bytes()).decode()
frames={name:[png('stage3-fresh'),png('stage3-worn')] if name=='wear' else [png(stage+'-'+name) for stage in ['prev3','stage3']] for name,_,_ in shots}
s=(w/'compare.html').read_text()
s=s[:s.index('const shots=')]+'const shots='+json.dumps(shots,ensure_ascii=False)+';\n'+s[s.index('const slide='):]
s=s.replace('PRZED','ETAP 2').replace('>PO<','>ETAP 3<').replace('Wersja bazowa 8b50eb7','Etap 2 i 3 · Ultra').replace("slide.value=id==='doors'?75:50;", """const wear=id==='wear';
  const labels=view.querySelectorAll('b');
  labels[0].textContent=wear?'NOWE · 8 mm':'ETAP 2';
  labels[1].textContent=wear?'ZUŻYTE · 1,6 mm':'ETAP 3';
  slide.value=50;""")
s=s.replace('Porównanie ujęć','Etap 2 i 3').replace('BMW M3 GTS','BMW M3 GTS · Etap 3')
(out/'Etap3.html').write_text(s.replace('FRAMES_HERE',json.dumps(frames)))
shutil.copyfile(w/'stage3-fold.png',out/'Etap3.png')

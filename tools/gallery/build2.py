from pathlib import Path
import base64,json,shutil
w=Path('../work')
out=Path('../outputs')
shots=[
 ['hero','Przód','Porównaj krawędzie maski, szkło, fakturę betonowej bariery i sylwetki świerków.'],
 ['side','Profil','Linie wokół drzwi są wyznaczone na powierzchni blachy. Przyjrzyj się dolnej krawędzi i okolicy klamki.'],
 ['lamp','Reflektor','Oryginalny klosz modelu osłania dwie wypukłe soczewki, metalowe oprawy i pierścienie świateł dziennych.'],
 ['glass','Szyby','W Ultra szyby załamują światło i odbijają otoczenie stanowiska. Zwróć uwagę na klatkę i deskę rozdzielczą.'],
 ['hood','Maska','Po bokach maski widać przyciemnione szczeliny. Mikrotekstura powłoki jest najłatwiejsza do zauważenia na jasnych refleksach.'],
 ['wheel','Koło','Pod bieżnikiem pojawił się gęstszy cień kontaktowy. Na asfalcie widać nieregularności zużycia.'],
 ['beam','Wiązki','Obie lampy oświetlają mokrą nawierzchnię. Kształt wiązek wynika z dwóch świateł stożkowych.'],
 ['broken','Awaria','W obu ujęciach wymuszono awarię lewej lampy samochodu, po prawej stronie kadru. Przesuń suwak do końca, żeby porównać obie wersje.'],
 ['tail','Tylna lampa','Trzy pasy światła biegną wzdłuż nadwozia. Przy włączonych światłach i zwolnionym hamulcu świecą pozycyjne.'],
 ['sunset','Zachód','Niskie światło uwidacznia odbicia na drzwiach, bocznych szybach i mokrym asfalcie.'],
 ['wreck','Zderzenie','Ujęcie po zderzeniu przy 90 km/h pokazuje uszkodzone panele i szyby. Rozrzut odłamków i kształt kałuży mogą się różnić.']
]
frames={name:['data:image/png;base64,'+base64.b64encode((w/(stage+'-'+name+'.png')).read_bytes()).decode() for stage in ['stage1','stage2']] for name,_,_ in shots}
s=(w/'compare.html').read_text()
s=s[:s.index('const shots=')]+'const shots='+json.dumps(shots,ensure_ascii=False)+';\n'+s[s.index('const slide='):]
s=s.replace('PRZED','ETAP 1').replace('>PO<','>ETAP 2<').replace('Wersja bazowa 8b50eb7','Etap 1 i 2 · Ultra').replace("id==='doors'?75:50","id==='broken'?18:50")
s=s.replace('Porównanie ujęć','Etap 1 i 2').replace('BMW M3 GTS','BMW M3 GTS · Etap 2')
(out/'Etap2.html').write_text(s.replace('FRAMES_HERE',json.dumps(frames)))
shutil.copyfile(w/'stage2-hero.png',out/'Etap2.png')

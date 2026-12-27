from pathlib import Path
import base64,json,shutil
w=Path('../work')
out=Path('../outputs')
shots=[
 ['wreck','90 · Całe auto','Przy starcie z 90 km/h puściło środkowe mocowanie zamka maski. Maska oraz lewe i prawe drzwi pozostały na zawiasach.'],
 ['mid','50 · Całe auto','Przy starcie z 50 km/h uszkodziły się dwie podpory maski. Oba zawiasy i wszystkie punkty zamka utrzymały się.'],
 ['fold','50 · Zbliżenie','Maska układa się na dziewięciu węzłach. Porównaj grzbiet zgięcia, położenie grilla oraz szczelinę nad lewym reflektorem.'],
 ['nose','90 · Przód','Po utracie podpór i silnym zgniocie rozchodzą się dwie krawędzie przy przednim brzegu maski. Ich przebieg jest z góry określony.'],
 ['door','90 · Drzwi','Zerwanie części mocowań nie odłącza już całych drzwi. Zawiasy i zamki reagują na otwarcie oraz ścinanie.'],
 ['right','90 · Prawy bok','Porównaj linię progu i prawy błotnik. Rozrzut odłamków i kształt wycieku są losowe.'],
 ['test','50 vs 90','Obie strony pokazują etap 4 z tej samej kamery. W trybie Showcase prędkości kontaktu wyniosły 49,58 i 89,53 km/h, a maksymalny zgniot przodu 611 i 823 mm.'],
 ['front','50 vs 90 · Zbliżenie','W obu próbach maska zgięła się nad silnikiem. Przy wyższej prędkości widać mocniejsze uszkodzenia zderzaka i dwie szczeliny w poszyciu maski.']
]
def png(file):return 'data:image/png;base64,'+base64.b64encode((w/(file+'.png')).read_bytes()).decode()
frames={name:[png(stage+'-'+name) for stage in ['stage3','final4']] for name,_,_ in shots[:-2]}
frames['test']=[png('match50-wreck')]
frames['front']=[png('match50-nose')]
s=(w/'compare.html').read_text()
s=s[:s.index('const shots=')]+'frames.test.push(frames.wreck[1]);frames.front.push(frames.nose[1]);const shots='+json.dumps(shots,ensure_ascii=False)+';\n'+s[s.index('const slide='):]
s=s.replace('PRZED','ETAP 3').replace('>PO<','>ETAP 4<').replace('Wersja bazowa 8b50eb7','Etap 3 i 4 · Ultra').replace("slide.value=id==='doors'?75:50;", """const match=id==='test'||id==='front';
  const labels=view.querySelectorAll('b');
  labels[0].textContent=match?'50 km/h':'ETAP 3';
  labels[1].textContent=match?'90 km/h':'ETAP 4';
  document.querySelector('#note').textContent=match?'Obie próby dotyczą sztywnej bariery i pełnego pokrycia. Odczyty opisują model konstrukcji.':'W etapie 3 auto startowało z 54 i 92 km/h, w etapie 4 z 50 i 90 km/h. Porównanie obejmuje też korektę prędkości startowej.';
  slide.value=50;""")
s=s.replace('Porównanie ujęć','Etap 3 i 4').replace('BMW M3 GTS','Etap 4 · Zderzenia').replace('<footer>', '<p id="note" style="font-size:14px;color:#b1bcc5"></p><footer>')
(out/'Etap4.html').write_text(s.replace('FRAMES_HERE',json.dumps(frames)))
shutil.copyfile(w/'final4-wreck.png',out/'Etap4.png')

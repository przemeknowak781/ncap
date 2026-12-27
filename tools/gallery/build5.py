from pathlib import Path
import base64,json,shutil
w=Path('../work')
out=Path('../outputs')
shots=[
 ['offset','40% · Auto','Uderzenie lewą stroną przy 64,4 km/h. Po czterech sekundach od startu wyrównano pozycję i kierunek aut, żeby porównać lewe koło, maskę i błotnik.','SZTYWNA','HONEYCOMB','finalpair-left','finalpair-right'],
 ['insert','40% · Wkład','Trwałe wgniecenie wkładu po tej samej próbie przy 64,4 km/h. Auto ukryto, żeby odsłonić kształt odcisku. Wkład pochłonął 66,1 kJ.','PRZED','PO','finalpair-fresh','finalpair-hood'],
 ['wheel','Koło','Lewe przednie koło w trybie Showcase przy pełnym pokryciu. Przy wyższej prędkości opona straciła ciśnienie. Porównaj jej dolny profil i położenie felgi.','50 km/h','90 km/h','full5-brakes','full5-wheel'],
 ['fold','50 · Maska','Showcase, start z 50 km/h. Porównaj ugięcie maski i zderzaka po zagęszczeniu siatki przodu. W etapie 5 nie pękło żadne połączenie poszycia maski.','ETAP 4','ETAP 5','final4-fold','full5-fold'],
 ['nose','90 · Przód','Showcase, start z 90 km/h. W etapie 5 zerwały się dwa połączenia poszycia maski i pięć w przednim zderzaku. Położenie szczelin wynika z uszkodzeń belek.','ETAP 4','ETAP 5','final4-nose','full5-nose'],
 ['wreck','90 · Całe auto','Showcase, start z 90 km/h i pełne pokrycie. Porównaj położenie przednich kół i profil przodu. Drobne odłamki i rozlewisko mają losowy rozrzut.','ETAP 4','ETAP 5','final4-wreck','full5-wreck']]
def png(file):return 'data:image/png;base64,'+base64.b64encode((w/(file+'.png')).read_bytes()).decode()
frames={row[0]:list(map(png,row[-2:])) for row in shots}
s=(w/'compare.html').read_text()
s=s[:s.index('const shots=')]+'const shots='+json.dumps([r[:5] for r in shots],ensure_ascii=False)+';'+s[s.index('const slide='):]
s=s.replace('Wersja bazowa 8b50eb7','Etap 5 · Ultra').replace('Porównanie ujęć','Etap 5').replace('BMW M3 GTS','Etap 5 · Zderzenia').replace('Procent obrazu sprzed zmian','Udział lewego ujęcia').replace('[id,label,description]', '[id,label,description,a,b]').replace("slide.value=id==='doors'?75:50;", """const labels=view.querySelectorAll('b');
  labels[0].textContent=document.querySelector('#left').alt=a;
  labels[1].textContent=document.querySelector('#right').alt=b;
  slide.value=id==='offset'?34:50;""").replace("querySelectorAll('button')","querySelectorAll('nav button')")
s=s.replace('</style>',"""
section{padding:16px 0;border-top:1px solid #34393d}
h2{font-size:18px;margin:0}section header{margin:0 0 12px}
#speeds{display:flex;gap:6px}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
td,th{padding:7px 9px;text-align:right}th{font-size:13px;font-weight:500;color:#b5c3cb}td:first-child,th:first-child{text-align:left}
tbody tr{border-top:1px solid #34393d}tbody tr+tr{color:#ffaf7f;background:#201e1e}
#note{margin:12px 0 0;font-size:14px;color:#c6cfd5}
@media(max-width:600px){td,th{padding:5px 3px;font-size:12px}}
</style>""").replace('<footer>',"""<section>
<header><h2>Pomiary w trybie jazdy · 40% pokrycia</h2><div id="speeds" aria-label="Prędkość w tabeli"></div></header>
<table><thead><tr><th>Bariera</th><th>Zgniot auta<br>mm</th><th>Szczyt w kabinie<br>g</th><th>Praca wkładu<br>kJ</th><th>Obrót przy maks. zgniocie<br>°</th></tr></thead><tbody></tbody></table>
<p id="note" aria-live="polite"></p></section><footer>""")
data=json.loads((out/'Etap5-pomiary.json').read_text())
s=s.replace('</script>',"""const data="""+json.dumps([r for r in data if r['overlap']==40])+""";
const num=(n,d=1)=>n.toFixed(d).replace('.',',');
const speeds=document.querySelector('#speeds');
for(const speed of [...new Set(data.map(r=>r.targetKmh))]){
 const btn=document.createElement('button');speeds.append(btn);
 btn.textContent=num(speed,Number(!Number.isInteger(speed)))+' km/h';
 btn.onclick=()=>{
  for(const x of speeds.children)x.setAttribute('aria-pressed',String(x===btn));
  const rows=data.filter(r=>r.targetKmh===speed);
  document.querySelector('tbody').innerHTML=rows.map(r=>'<tr><td>'+(r.barrier==='rigid'?'Sztywna':'Honeycomb')+'</td><td>'+num(r.peakCrushMm,0)+(r.peakFolded?' *':'')+'</td><td>'+num(r.peakCabinG,2)+'</td><td>'+num(r.energyJ.barrier/1000)+'</td><td>'+num(r.peakYawDeg,2)+'</td></tr>').join('');
  const diff=rows[1].peakCrushMm-rows[0].peakCrushMm;
  document.querySelector('#note').textContent='Z wkładem maksymalny miejscowy zgniot auta był o '+num(Math.abs(diff),0)+' mm '+(diff>0?'większy.':'mniejszy.')+' * Przy maksymalnym zgniocie końce jednej sekcji podłużnicy zamieniły kolejność w rzucie na oś auta. Przyspieszenie dotyczy podłogi kabiny. Zmiana prędkości aktualizuje tylko tabelę.';
 };
}
speeds.children[1].click();
</script>""")
(out/'Etap5.html').write_text(s.replace('FRAMES_HERE',json.dumps(frames)))
shutil.copyfile(w/'full5-wreck.png',out/'Etap5.png')

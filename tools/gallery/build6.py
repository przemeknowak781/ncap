from pathlib import Path
import base64, json, shutil
w=Path('../work')
out=Path('../outputs')
shots=[
 ['wreck','90 · Honeycomb',10,'Przy 40% pokrycia lewa podłużnica składa się w trzech sekcjach. Porównaj położenie koła, progu i maski.'],
 ['fold','90 · Zbliżenie',10,'Ten sam wrak z bliska. Zderzak opiera się o bieżnik, a chłodnica podąża za ugięciem przedniej konstrukcji.'],
 ['right','64,4 · Honeycomb',9,'Uderzenie lewą stroną w podatny wkład. Porównaj krawędź maski i odkształcenie zderzaka pod lewym reflektorem.'],
 ['left','64,4 · Sztywna',6,'Sztywna bariera i 40% pokrycia. Obserwuj zapadnięcie pasa przedniego i linię nadkola.'],
 ['mid','50 · Czołowe',2,'Pełne pokrycie. Zmiana sztywności podłużnic i ich wzajemne podparcie zmniejszyły maksymalny zgniot o 114 mm.'],
 ['hero','90 · Czołowe',4,'Pełne pokrycie. W etapie 6 maska nadal zgina się nad silnikiem. Podczas tej próby zerwały się cztery połączenia jej poszycia.'],
 ['nose','90 · Maska',4,'Widok z góry po zderzeniu czołowym. Szczeliny w poszyciu odpowiadają zerwanym połączeniom.']]
def png(f):return 'data:image/png;base64,'+base64.b64encode((w/(f+'.png')).read_bytes()).decode()
frames={r[0]:[png(v+'-'+r[0]) for v in ['before6','best6']] for r in shots}
a=json.loads((w/'before6.json').read_text())
b=json.loads((out/'Etap6-pomiary.json').read_text())
s=(w/'compare.html').read_text()
s=s[:s.index('const shots=')]+'const shots='+json.dumps(shots,ensure_ascii=False)+';const results='+json.dumps(list(zip(a,b)))+';'+s[s.index('const slide='):]
s=s.replace('Wersja bazowa 8b50eb7','Etapy 5 i 6').replace('Porównanie ujęć','Etap 6').replace('BMW M3 GTS','Etap 6 · Samokolizje').replace('PRZED','ETAP 5').replace('>PO<','>ETAP 6<').replace('id,label,description','id,label,row,description').replace("slide.value=id==='doors'?75:50;","slide.value=id==='nose'?50:34; measure(row);")
s=s.replace('</style>',"""
#caption{margin-bottom:10px}section{border-top:1px solid #34393d;padding-top:16px}
h2{font-size:19px;margin:0}section header{margin:0 0 15px}
select{max-width:100%;font:inherit;font-size:14px;color:#ffb589;background:#252a2e;border:1px solid #434951;border-radius:6px;padding:8px}
.grid{display:grid;grid-template-columns:1fr 1.06fr;gap:22px;align-items:center}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:14px}
td,th{padding:7px 5px;text-align:right}th{font-weight:600}td:first-child,th:first-child{text-align:left;color:#c6cfd5}
td:nth-child(2),th:nth-child(2){color:#9ed4ef}td:last-child,th:last-child{color:#ffaf7f}
tbody tr{border-top:1px solid #34393d}svg{display:block;width:100%;background:#191e22;border-radius:8px}
#note,.hint{font-size:13px;color:#adb6c0}.hint{margin:0 0 16px}
@media(max-width:850px){.grid{grid-template-columns:1fr;gap:10px}}
</style>""").replace('<footer>',"""
<p class="hint">Ujęcia po 4 sekundach od startu. Po symulacji wyrównano pozycję i kierunek aut. Maksymalny zgniot występuje wcześniej.</p>
<section><header><h2>Opóźnienie wzdłużne · 0–200 ms</h2><select aria-label="Próba dla wykresu i tabeli"></select></header>
<div class="grid"><svg role="img" aria-label="Przebieg opóźnienia wzdłużnego dla obu etapów" viewBox="0 0 460 185"></svg>
<table><thead><tr><th>Pomiar</th><th>Etap 5</th><th>Etap 6</th></tr></thead><tbody></tbody></table></div>
<p id="note"></p>
<p class="hint">Ujęcie ustawia odpowiadającą mu próbę. Lista zmienia tylko wykres i tabelę. Obie krzywe opisują podłogę kabiny, próbkowaną przy 960 Hz z filtrem 100 Hz. Nakładanie dotyczy obwiedni 74 krawędzi modelu fizycznego. Pomiar pomija drobne elementy grafiki.</p></section><footer>""")
s=s.replace("document.querySelector('button').click();","""
const num=(n,d=1)=>n.toFixed(d).replace('.',',');
const select=document.querySelector('select');
results.forEach(([,r],i)=>select.add(new Option(num(r.targetKmh,Number(!Number.isInteger(r.targetKmh)))+' km/h  ·  '+r.overlap+'%  ·  '+(r.barrier==='rigid'?'sztywna':'honeycomb'),i)));
select.onchange=()=>measure(+select.value);
function measure(i){
 select.value=i;
 const pair=results[i],r=pair[1];
 const metrics=[['Maks. zgniot auta',r=>num(r.peakCrushMm,0)+' mm'],['Czas do maks. zgniotu',r=>num(r.peakTimeMs)+' ms'],['Szczyt opóźnienia',r=>num(r.pulse.peakG,2)+' g'],['Czas do szczytu',r=>num(r.pulse.peakMs)+' ms'],['Maks. zmiana prędkości',r=>num(r.pulse.deltaKmh)+' km/h'],['Nakładanie obwiedni',r=>num(r.maxOverlapMm,2)+' mm']];
 document.querySelector('tbody').innerHTML=metrics.map(([label,val])=>'<tr><td>'+label+'</td>'+pair.map(x=>'<td>'+val(x)+'</td>').join('')+'</tr>').join('');
 const max=10*Math.ceil(Math.max(...pair.map(r=>r.pulse.peakG))/10),y=g=>142-123*g/max;
 let chart='';
 for(let k=0;k<=4;k++){
   const x=43+k*98,top=y(k*max/4);
   chart+='<path d="M'+x+' 19V142 M43 '+top+'H435" fill="none" stroke="#333d46"/><g fill="#c6cfd5" font-size="10"><text x="35" y="'+(top+3)+'" text-anchor="end">'+num(max*k/4,(max*k)%4?1:0)+' g</text><text x="'+x+'" y="173" text-anchor="middle">'+(50*k)+' ms</text></g>';
 }
 pair.forEach((r,j)=>chart+='<polyline stroke="'+['#9ed4ef','#ff9b60'][j]+'" stroke-width="2.1" fill="none" points="'+r.pulse.g.map((g,k)=>(43+392*k/192)+','+y(g)).join(' ')+'"/>');
 document.querySelector('svg').innerHTML=chart;
 const ref={40:[30.5,48.7,45.6],48:[37.9,50.8,54.2],56:[40.6,51.5,64.2]}[r.targetKmh];
 document.querySelector('#note').innerHTML=ref?'Dla porównania, w <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC3503406/">badaniu aut klasy średniej</a> średni szczyt wyniósł '+num(ref[0])+' g po '+num(ref[1])+' ms, a zmiana prędkości '+num(ref[2])+' km/h. Model strojono głównie dla 56 km/h.':'Oba przebiegi są wynikami symulacji. Dla 40, 48 i 56 km/h przy pełnym pokryciu podano też średnie z badań aut klasy średniej.';
}
document.querySelector('button').click();""")
(out/'Etap6.html').write_text(s.replace('FRAMES_HERE',json.dumps(frames)))
shutil.copyfile(w/'best6-wreck.png',out/'Etap6.png')

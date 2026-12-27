from pathlib import Path
import base64, json, shutil
w=Path('../work')
out=Path('../outputs')
shots=[
 ['fold','90 · Honeycomb',10,'40% pokrycia. Zobacz, jak po stronie uderzenia zawija się brzeg maski i odsłania mocowanie chłodnicy.'],
 ['glass','50 · Maska',2,'Pełne pokrycie. Maska zgina się nad dolotem. W tej próbie żadne połączenie jej siatki nie pękło.'],
 ['hood','90 · Maska',4,'Pełne pokrycie. Cztery zerwane połączenia maski. Przyjrzyj się załamaniu nad silnikiem i rozchyleniu blachy przy błotniku.'],
 ['bay','90 · Silnik',4,'Ta sama próba z ukrytą maską. Porównaj wygięcie rozpórki, kształt dolotu oraz położenie górnej belki chłodnicy.'],
 ['tips','64,4 · Przód',6,'Sztywna bariera, 40% pokrycia. Uderzenie lewą stroną przesuwa załamanie maski. Pięć połączeń przedniego zderzaka uległo zerwaniu.'],
 ['brakes','64,4 · Chłodnica',6,'Ta sama próba z ukrytą maską. Widać, jak jedna strona pasa przedniego cofa się w kierunku silnika.'],
 ['door','64,4 · Drzwi',9,'Podatna bariera, 40% pokrycia. Porównaj przetłoczenie na drzwiach, krawędź maski i profil przedniego nadkola.']]
def png(f):return 'data:image/png;base64,'+base64.b64encode((w/(f+'.png')).read_bytes()).decode()
frames={r[0]:[png(v+'-'+r[0]) for v in ['base7','best7']] for r in shots}
a,b=[json.loads((out/('Etap%d-pomiary.json'%i)).read_text()) for i in [6,7]]
assert all((r['targetKmh'],r['overlap'],r['barrier'])==(t['targetKmh'],t['overlap'],t['barrier']) for r,t in zip(a,b))
s=(w/'compare.html').read_text()
s=s[:s.index('const shots=')]+'const shots='+json.dumps(shots,ensure_ascii=False)+';const results='+json.dumps(list(zip(a,b)))+';'+s[s.index('const slide='):]
s=s.replace('Wersja bazowa 8b50eb7','Etapy 6 i 7').replace('Porównanie ujęć','Etap 7').replace('BMW M3 GTS','Etap 7 · Poszycie i komora silnika').replace('PRZED','ETAP 6').replace('>PO<','>ETAP 7<').replace('id,label,description','id,label,row,description').replace("slide.value=id==='doors'?75:50;","slide.value=32; measure(row);")
s=s.replace('</style>',"""
#caption{margin-bottom:6px}section{border-top:1px solid #34393d;padding-top:16px}
h2{font-size:19px;margin:0}section header{margin:0 0 15px}
select{max-width:100%;font:inherit;font-size:14px;color:#ffb589;background:#252a2e;border:1px solid #434951;border-radius:6px;padding:8px}
.grid{display:grid;grid-template-columns:1fr 1.06fr;gap:26px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:14px}
td,th{padding:7px 4px;text-align:right}th{font-weight:600}td:first-child,th:first-child{text-align:left;color:#c6cfd5}
td:nth-child(2),th:nth-child(2){color:#9ed4ef}td:last-child,th:last-child{color:#ffaf7f}
tbody tr{border-top:1px solid #34393d}#panels td:nth-child(2){color:#f5f4ed}
#note,.hint{font-size:13px;color:#adb6c0}.hint{margin:0 0 16px}
@media(max-width:850px){.grid{grid-template-columns:1fr;gap:14px}td,th{font-size:13px}}
</style>""").replace('<footer>',"""
<p class="hint">Ujęcia po 4 sekundach od startu, z wyrównanym położeniem aut i wyłączonymi efektami cząsteczkowymi. Maksymalny zgniot występuje wcześniej.</p>
<section><header><h2>Wyniki 11 prób</h2><select aria-label="Próba dla obu tabel"></select></header>
<div class="grid">
<table><thead><tr><th>Pomiar</th><th>Etap 6</th><th>Etap 7</th></tr></thead><tbody id="metrics"></tbody></table>
<table><thead><tr><th>Poszycie · Etap 7</th><th>Skrócenie</th><th>Zerwania</th></tr></thead><tbody id="panels"></tbody></table></div>
<p id="note"></p>
<p class="hint">Wybór ujęcia ustawia odpowiadającą mu próbę. Lista zmienia tylko tabele. Skrócenie oznacza największy trwały spadek długości spoczynkowej pojedynczego połączenia wzdłuż osi siatki. Zerwania obejmują wszystkie połączenia poszycia panelu, w tym ukośne.</p>
<p class="hint">Przyjęte grubości wynoszą 0,9 mm dla maski, 0,8 mm dla drzwi i 3 mm dla osłon zderzaków. Model korzysta z uproszczonego kontaktu krawędzi. Deformacja osprzętu jest wizualna. Brak kalibracji dla konkretnego modelu BMW.</p></section><footer>""")
s=s.replace("document.querySelector('button').click();","""
const num=(n,d=1)=>n.toFixed(d).replace('.',',');
const select=document.querySelector('select');
results.forEach(([,r],i)=>select.add(new Option(num(r.targetKmh,Number(!Number.isInteger(r.targetKmh)))+' km/h  ·  '+r.overlap+'%  ·  '+(r.barrier==='rigid'?'sztywna':'honeycomb'),i)));
select.onchange=()=>measure(+select.value);
function measure(i){
 select.value=i;
 const pair=results[i],r=pair[1];
 const metrics=[['Maks. zgniot auta',r=>num(r.peakCrushMm,2)+' mm'],['Czas do maks. zgniotu',r=>num(r.peakTimeMs)+' ms'],['Szczyt opóźnienia',r=>num(r.pulse.peakG,2)+' g'],['Czas do szczytu',r=>num(r.pulse.peakMs)+' ms'],['Nakładanie obwiedni',r=>num(r.maxOverlapMm,2)+' mm']];
 document.querySelector('#metrics').innerHTML=metrics.map(([label,val])=>'<tr><td>'+label+'</td>'+pair.map(x=>'<td>'+val(x)+'</td>').join('')+'</tr>').join('');
 const names={hood:'Maska',frontBumper:'Zderzak przedni',doorFL:'Drzwi lewe',doorFR:'Drzwi prawe',rearBumper:'Zderzak tylny'};
 document.querySelector('#panels').innerHTML=Object.entries(names).map(([k,label])=>{
 const {u,v}=r.peakShorteningPct[k],peak=Math.max(u,v);
 return '<tr><td>'+label+'</td><td style="background:linear-gradient(to right,#ffffff12 '+(peak*2)+'%,transparent 0)">'+num(peak,2)+'%</td><td>'+(r.fractures[k]||0)+'</td></tr>';
 }).join('');
 const d=r.peakCrushMm-pair[0].peakCrushMm;
 document.querySelector('#note').textContent='W etapie 7 maksymalny zgniot auta był o '+num(Math.abs(d),2)+' mm '+(d<0?'mniejszy':'większy')+' niż w etapie 6.';
}
document.querySelector('button').click();""")
(out/'Etap7.html').write_text(s.replace('FRAMES_HERE',json.dumps(frames)))
shutil.copyfile(w/'best7-fold.png',out/'Etap7.png')

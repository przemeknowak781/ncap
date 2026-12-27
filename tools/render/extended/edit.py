from pathlib import Path
src=Path('../film/foley.cpp').read_text().replace('858*1600','1650*1600').replace('dur=28.6','dur=55.')
src=src.replace('int main(){','''
// Tire scrubbing, with a noisy high-frequency resonance under side load.
void slide(double a,double b,double amp,double center,double pan){
 LP hz,band,road,edge,drift;
 double phase=0,phase2=0;
 for(int i=int(a*R);i<int(b*R);i++){
   const double t=double(i)/R, u=(t-a)/(b-a);
   double e=env(t,a,b,.21*(b-a),.39*(b-a));
   double w=drift.lp(noise(),16);
   double f=center*(.84+.16*sin(3.64*u)+.68*w+.16*hz.lp(noise(),685));
   phase+=tau*f/R; phase2+=tau*(f*.78+21*sin(7*u))/R;
   double air=band.lp(noise(),4300);
   double rough=air-edge.lp(air,1050);
   double squeal=sin(phase)+.61*sin(phase2)+.18*sin(phase*2.39);
   double mix=squeal*(.27+.11*sin(55*u)+4.0*w)+.96*rough+2.42*road.lp(noise(),380);
   add(i,amp*e*mix,pan*(1-2*u));
 }
}
void spray(double a,double b){
 for(int c=0;c<2;c++){
    LP hiss,rumble,band;
    for(int i=int(a*R);i<b*R;i++){
      double t=double(i)/R;
      double rain=hiss.lp(noise(),5900);
      bus[c][i]+=env(t,a,b,.41,1.58)*(.049*(rain-band.lp(rain,1250))+.39*rumble.lp(noise(),364));
    }
 }
}
int main(){''')
src=src.replace(' crunch(22.19,.17,.1,640,.47);',''' crunch(22.19,.17,.1,640,.47);
 engine(27.5,30.09,183,.2,-.44);
 crash(903./30-.012,1.04,-.23,.84);
 ring(30.113,.13,241,.38,-.15,.016);
 slide(32.32,34.19,.118,846,.3);
 crash(1023./30-.008,.75,.32,.49);
 ring(34.15,.087,192,.39,.2,.08);
 crunch(35.64,.18,.069,780,-.22);
 engine(36.49,42.71,167,.138,.26);
 slide(37.66,39.46,.073,835,.45);
 slide(39.62,41.49,.067,919,-.29);
 engine(42.73,48.32,213,.165,.29);
 slide(43.51,45.68,.112,923,-.41);
 slide(45.65,47.78,.129,789,.52);
 for(double n:{1335.,1351.,1353.,1401.,1403.,1414.}){
    double t=n/30, pan=.42*noise();
    crunch(t,.39,.023,1530,pan);
    ring(t,.14,207,.037,pan,.51);
    crunch(t+.162,.14,.012,1100,pan*.77);
 }
 engine(48.24,50.98,221,.2,-.35);
 spray(48.36,52.92);
 crash(1530./30-.015,1.077,-.25,1.03);
 crunch(52.79,.265,.133,880,.33);
 crunch(53.22,.16,.154,610,-.12);
 spray(52.78,54.95);''')
Path('foley.cpp').write_text(src)
s=Path('../film/finish.m').read_text().replace('NCAP-Etap7.mp4','NCAP-Etap7-Rozszerzony.mp4').replace('858','1650').replace('1372000','2640000').replace('count==391||count==477||count==615||count==789','count==833||count==912||count==1030||count==1068||count==1184||count==1357||count==1418||count==1548||count==1615')
Path('finish.m').write_text(s)

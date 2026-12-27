#include <cmath>
#include <cstdio>
#include <cstdint>
#include <algorithm>
#include <random>
using namespace std;
constexpr int R=48000, N=858*1600;
constexpr double tau=6.28318530718, dur=28.6;
double bus[2][N]={};
mt19937 gen(917);
double rnd(){return double(gen())/4294967296.;}
double noise(){return 2*rnd()-1;}
double sm(double t){t=clamp(t,0.,1.);return t*t*(3-2*t);}
double env(double t,double a,double b,double attack,double decay){return sm((t-a)/attack)*sm((b-t)/decay);}
struct LP{
 double s=0;
 double lp(double q,double hz){s+=(1-exp(-tau*hz/R))*(q-s);return s;}
};
void add(int i,double a,double pan){
 if(i<0||i>=N)return;
 bus[0][i]+=a*sqrt(1-pan);bus[1][i]+=a*sqrt(1+pan);
}
void engine(double a,double b,double f,double vol,double pan,bool idle=false){
 double phase=0;LP rpm,body,air,spin,low;
 for(int i=int(R*a);i<R*(b+.18);i++){
  double t=i/double(R),u=(t-a)/(b-a);
  double speed=idle?1+.041*sin(t*3)+.77*env(t,1.35,2.68,.37,.87):(.91+.17*u)*(1-.55*sm((u-.35)/.48));
  double r=f*speed*(1+.19*rpm.lp(noise(),50));
  phase+=tau*r/R;
  double beat=phase+.13*sin(.5*phase)+.08*sin(.25*phase)+.07*sin(phase*.125);
  double p=.65*sin(beat)+.34*sin(beat*.5+.7)+.46*sin(2*beat+.3)+.24*sin(3*beat)+.12*sin(beat*4)+.09*sin(beat*6);
  double pulse=exp(4*(cos(beat)-1));
  double rough=body.lp(noise(),980)*(.9+pulse*5.4);
  double wind=air.lp(noise(),2250)+.98*spin.lp(noise(),280);
  double a0=env(t,a,b+.13,idle?.4:.32,.145)*vol;
  double val=low.lp(tanh(p+rough),idle?430:820)*.88+wind*(idle?.09:.47);
  add(i,a0*val,pan*(1.6*u-.75));
 }
}
void ring(double t,double a,double f,double decay,double pan,double drop){
 double x=0;
 for(int j=0;j<R*decay*5.7;j++){
  double dt=j/double(R);
  x+=tau*f*(1+drop*exp(-dt*5/decay))/R;
  add(int(t*R)+j,a*sm(dt/.0007)*exp(-dt/decay)*(sin(x)+.24*sin(x*2.013)),pan);
 }
}
void crunch(double t,double amp,double width,double cutoff,double pan){
 LP hi,lo,l;
 for(int j=0;j<R*width*6;j++){
  double x=j/double(R),n=noise(),w=hi.lp(n,cutoff);
  double a=w-lo.lp(w,cutoff*.085);
  add(int(t*R)+j,amp*sm(x/.00085)*exp(-x/width)*(a+2.7*l.lp(n,100)),pan);
 }
}
void crash(double t,double force,double pan,double length,bool bay=false){
 ring(t,.82*force,43,.23,pan*.5,1.5);
 ring(t+.018,.46*force,75,.14,pan,.83);
 crunch(t,1.54*force,.085,3200,pan);
 crunch(t+.043,.86*force,.22,720,pan);
 crunch(t+.008,.58*force,.029,10200,pan);
 for(int j=0;j<7;j++){
  double hit=t+length*(.065+j*.113+rnd()*.051);
  crunch(hit,force*(.31+.52*rnd()),.025+rnd()*.045,460+rnd()*2450,pan+.22*noise());
  ring(hit,force*(.06+rnd()*.2),50+132*rnd(),.06+.086*rnd(),pan,.58);
 }
 for(int j=0;j<115;j++){
  double u=rnd(),h=t+.007+length*u*u;
  double p=pan+.37*noise();
  crunch(h,(.09+.36*rnd())*force*(1-u*.58),.003+.015*rnd(),1350+8150*rnd(),p);
  ring(h,.067*force,265+1680*rnd(),.01+.035*rnd(),p,.22);
 }
 for(int j=0;j<85;j++){
  double u=rnd(),h=t+.16+length*2.1*u*u;
  double f=1350+5300*rnd(),a=(.021+.065*rnd())*(1-.68*u)*force;
  double p=noise()*.83;
  for(int m=0;m<3;m++){
   ring(h,a,f,.009+.019*rnd(),p,.008);
   ring(h,a*.55,f*1.41,.016,p,.02);
   crunch(h,a*1.9,.004,11200,p);
   h+=.015+rnd()*.118;a*=.53;
  }
 }
 for(int j=0;j<10;j++)ring(t+.02+rnd()*.47,.029*force,(bay?210:128)+rnd()*680,.08+.29*rnd(),noise()*.67,.073);
 for(int c=0;c<2;c++){
  LP lo,hi,b;
  for(int i=int(t*R);i<min(int((t+4.8)*R),N);i++){
   double x=i/double(R)-t;
   double air=hi.lp(noise(),6200);double hiss=air-lo.lp(air,1550);
   bus[c][i]+=(hiss*.042*sm((x-.3)/.65)+b.lp(noise(),190)*.66)*exp(-x/1.53)*force*sm(x/.13);
  }
 }
}
int main(){
 for(int c=0;c<2;c++){
  LP low,air,hi,sub;
  for(int i=0;i<N;i++){
   double t=i/double(R);
   double w=low.lp(noise(),310);
   bus[c][i]+=(w-sub.lp(w,72))*.052+air.lp(noise(),2700)*.009;
   for(double pass:{2.8,9.8,17.4})bus[c][i]+=(w*.58+hi.lp(noise(),920)*.11)*env(t,pass-.34,pass+1.68,.64,1.21);
  }
 }
 engine(0,2.72,54,.116,.16,true);
 engine(2.42,5.115,152,.198,-.48);
 engine(9.26,12.12,208,.239,.55);
 engine(14.55,15.25,99,.13,.16);
 engine(16.93,19.72,228,.215,.49);
 crash(154./30-.025,.77,-.27,.72);
 crash(364./30-.023,1.03,.31,.81);
 crash(458./30-.023,.69,.19,.78,true);
 crash(592./30-.013,1.02,.34,1.02);
 crunch(21.86,.24,.13,1150,-.39);
 crunch(22.19,.17,.1,640,.47);
 for(int c=0;c<2;c++){
  LP hp,ref;
  for(int i=0;i<N;i++){
   double &x=bus[c][i];
   for(int j=0;j<6;j++){
    int delay=(int[]){1512,3078,5360,8320,11500,19180}[j]+c*(41+j*33);
    if(i>delay)x+=bus[c][i-delay]*(.106-.013*j);
   }
   x-=hp.lp(x,31);
   double t=i/double(R);
   x=.91*tanh(1.59*x)*env(t,0,dur,.35,1.58);
  }
 }
 FILE*o=fopen("foley.wav","wb");
 auto wr=[&](uint32_t a,int n=4){fwrite(&a,1,n,o);};
 fprintf(o,"RIFF");wr(36+4*N);fprintf(o,"WAVEfmt ");wr(16);wr(1,2);wr(2,2);wr(R);wr(R*4);wr(4,2);wr(16,2);fprintf(o,"data");wr(4*N);
 for(int i=0;i<N;i++)for(int c=0;c<2;c++)wr((int16_t)round(bus[c][i]*32767.),2);
 fclose(o);
}

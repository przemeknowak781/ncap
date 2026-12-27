// Fixed track axis at impact. Sample the floor, not the driver, at 960 Hz.
// A two-pole filter in both directions gives -3 dB at 100 Hz with no
// relative phase delay. This is a comparator, not a certified SAE channel.
const hz = 960;
const cutoff = Math.tan(Math.PI*100/hz) / (Math.SQRT2-1)**0.25;
const den = 1 + Math.SQRT2*cutoff + cutoff**2;
const b = cutoff**2 / den, a1 = 2*(cutoff**2-1)/den, a2 = (1-Math.SQRT2*cutoff+cutoff**2)/den;

function filter(data) {
  let x1=data[0],x2=x1,y1=x1,y2=x1;
  for (let i=0;i<data.length;i++) {
    const x=data[i];
    const y=b*(x+2*x1+x2)-a1*y1-a2*y2;
    x2=x1; x1=x; y2=y1; y1=y;
    data[i]=y;
  }
  return data;
}

export class CrashPulse {
  constructor(car) {
    const {forward:f}=car.basis;
    this.x=f.x; this.y=f.y; this.z=f.z;
    this.floor=['c0_bl','c0_br','c1_bl','c1_br'].map(id=>car.nodeMap.get(id));
    this.last=this.floor.reduce((v,n)=>v+0.25*(n.preX*f.x+n.preY*f.y+n.preZ*f.z),0);
    this.raw=[];
  }

  sample() {
    if (this.raw.length>=240) return;
    let speed=0;
    for (const n of this.floor) speed+=0.25*(n.vx*this.x+n.vy*this.y+n.vz*this.z);
    this.raw.push((this.last-speed)*hz/9.81);
    this.last=speed;
  }

  report() {
    if (!this.raw.length) return null;
    const padded=[...Array(32).fill(0), ...this.raw];
    const g=filter(filter(padded).reverse()).reverse().slice(32,193+32);
    let peak=0,delta=0,deltaMax=0;
    for (let i=0;i<g.length;i++) {
      if (g[i]>g[peak]) peak=i;
      delta+=g[i]*9.81/hz*3.6;
      deltaMax=Math.max(deltaMax,delta);
    }
    return {peakG:g[peak], peakMs:1000*peak/hz, deltaKmh:deltaMax, g};
  }
}

// Unit cell normals follow the physical panel even as a torn lip turns
// upright. Smooth neighbouring cells by accumulating at shared nodes.
export function updateFoldField(db,nodes) {
  const {grid,cols}=db;
  const field=db.field ??= Array.from(grid,()=>({}));
  for (let i=0;i<grid.length;i++) {
    const n=nodes[grid[i]], v=field[i];
    v.x=v.y=v.z=0;
    v.u=n.foldU; v.v=n.foldV;
    // Interpolate gradients at shared nodes so a ridge does not jump
    // when it crosses a cell boundary.
    const l=i%cols===0 ? i : i-1, r=(i+1)%cols===0 ? i : i+1;
    const a=i<cols ? i : i-cols, b=i+cols>=grid.length ? i : i+cols;
    v.skew=(nodes[grid[r]].foldV-nodes[grid[l]].foldV)/(r-l);
    v.tilt=(nodes[grid[a]].foldU-nodes[grid[b]].foldU)*cols/(b-a);
  }
  for (let i=0;i<grid.length-cols;i++) {
    if ((i+1)%cols===0) continue;
    const a=nodes[grid[i]], b=nodes[grid[i+1]], c=nodes[grid[i+cols]], d=nodes[grid[i+cols+1]];
    const x=d.x-a.x, y=d.y-a.y, z=d.z-a.z;
    const u=c.x-b.x, v=c.y-b.y, w=c.z-b.z;
    const nx=y*w-z*v, ny=z*u-x*w, nz=x*v-y*u;
    const inv=1/(Math.hypot(nx,ny,nz)||1);
    for (const j of [i,i+1,i+cols,i+cols+1]) {
      const t=field[j];
      t.x+=nx*inv; t.y+=ny*inv; t.z+=nz*inv;
    }
  }
  return field;
}

const sat=x=>Math.max(0,Math.min(1,x));
function ridge(distance,width) {
  const t=distance/width;
  return 1/(1+t*t);
}

// Each ridge consumes part of the excess length along a compressed span.
// Amplitude follows the small-slope arc-length relation, then saturates.
// Its width and handedness follow the local strain gradient, not the camera.
export function foldAt(db,i,part,out) {
  const {cell,cols,field,u,v}=db;
  const j=cell[i], s=u[i], t=v[i];
  const a=field[j], b=field[j+1], c=field[j+cols], d=field[j+cols+1];
  const wa=(1-s)*(1-t), wb=s*(1-t), wc=(1-s)*t, wd=s*t;
  const across=a.u*wa+b.u*wb+c.u*wc+d.u*wd;
  const along=a.v*wa+b.v*wb+c.v*wc+d.v*wd;
  const nx=a.x*wa+b.x*wb+c.x*wc+d.x*wd;
  const ny=a.y*wa+b.y*wb+c.y*wc+d.y*wd;
  const nz=a.z*wa+b.z*wb+c.z*wc+d.z*wd;
  const inv=1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
  out.x=nx*inv; out.y=ny*inv; out.z=nz*inv;
  out.height=out.crease=0;
  if (Math.max(across,along)<0.012) return;
  const hood=part==='hood', door=part.startsWith('door');
  const x=(j%cols+s)/(cols-1), y=(Math.floor(j/cols)+t)/(field.length/cols-1);
  const flex=Math.sqrt(sat((along-0.012)/0.38));
  const pinch=Math.sqrt(sat((across-0.012)/0.38));
  const bow=0.5-Math.abs(x-0.5);
  const skew=a.skew*wa+b.skew*wb+c.skew*wc+d.skew*wd;
  const tilt=a.tilt*wa+b.tilt*wb+c.tilt*wc+d.tilt*wd;
  const crest=0.42+0.20*bow+0.08*skew+0.055*flex;
  const dy=y-crest;
  const lip=ridge(dy,0.038)-0.58*ridge(dy+0.089,0.049);
  const slack=ridge(y-(0.22+0.12*bow-0.09*skew),0.065);
  const dx=x-(0.42+0.28*y-0.24*tilt);
  const pleat=ridge(dx,0.035)-0.54*ridge(dx-0.085,0.041);
  const taper=sat(7*x)*sat(7*(1-x))*sat(8*y)*sat(8*(1-y));
  const ripple=hood ? lip+0.72*slack : ridge(y-0.48-0.14*skew,0.11)-0.44;
  out.height=taper*((hood?0.087:0.038)*flex*ripple+(door?0.042:0.052)*pinch*pleat);
  out.crease=taper*(flex*(hood ? lip+0.35*slack : ripple)+pinch*pleat);
}

// Finds the beat, bars, parts, key and energy of a song. Pure maths, so it runs in a worker and in tests.
export const SR=11025,HOP=128;
export const KEYS=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
export const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0,clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
export const cos=(a,b)=>{let d=0,p=0,q=0;for(let i=0;i<a.length;i++){d+=a[i]*b[i];p+=a[i]*a[i];q+=b[i]*b[i]}return d/(Math.sqrt(p*q)||1)};
export function average(t,a,b){const s=t.B.slice(Math.max(0,a),Math.min(t.n,b)),c=new Array(12).fill(0);s.forEach(v=>v.c.forEach((q,i)=>c[i]+=q));return{r:mean(s.map(v=>v.r)),h:mean(s.map(v=>v.h)),c}}

export function fftMaker(n){const co=new Float64Array(n/2),si=new Float64Array(n/2),rev=new Uint32Array(n),win=new Float64Array(n),bits=Math.log2(n);
  for(let i=0;i<n/2;i++){co[i]=Math.cos(2*Math.PI*i/n);si[i]=Math.sin(2*Math.PI*i/n)}
  for(let i=0;i<n;i++){let r=0;for(let b=0;b<bits;b++)if(i>>b&1)r|=1<<(bits-1-b);rev[i]=r;win[i]=.5-.5*Math.cos(2*Math.PI*i/n)}
  const re=new Float64Array(n),im=new Float64Array(n),mag=new Float64Array(n/2);
  return(x,o)=>{for(let i=0;i<n;i++){re[rev[i]]=(x[o+i]||0)*win[i];im[rev[i]]=0}
    for(let s=2;s<=n;s*=2){const h=s/2,k=n/s;for(let i=0;i<n;i+=s)for(let j=0;j<h;j++){const c=co[j*k],d=si[j*k],p=i+j,q=p+h,tr=re[q]*c+im[q]*d,ti=im[q]*c-re[q]*d;re[q]=re[p]-tr;im[q]=im[p]-ti;re[p]+=tr;im[p]+=ti}}
    for(let i=0;i<n/2;i++)mag[i]=Math.hypot(re[i],im[i]);return mag}}

// x is the song as one channel at 11025 samples a second
export function analyse(x,scale=1){
  const N=1024,F=Math.max(1,Math.floor((x.length-N)/HOP)),fft=fftMaker(N);
  const on=new Float32Array(F),lo=new Float32Array(F),prev=new Float64Array(N/2);
  for(let f=0;f<F;f++){const m=fft(x,f*HOP);let a=0,l=0;for(let k=2;k<N/2;k++){const v=Math.log1p(8*m[k]),d=v-prev[k];if(d>0){a+=d;if(k<15)l+=d}prev[k]=v}if(f){on[f]=a;lo[f]=l}
    }
  const env=new Float32Array(F);let run=0;const W=43;
  for(let i=0;i<F;i++){run+=on[i]+4*lo[i];if(i>=W)run-=on[i-W]+4*lo[i-W];env[i]=Math.max(0,on[i]+4*lo[i]-run/Math.min(W,i+1))}
  const fps=SR/HOP,ac1=l=>{let t=0;for(let i=0;i+l<F;i++)t+=env[i]*env[i+l];return t/(F-l)};
  const acv=[];const top=Math.min(F-1,Math.ceil(fps*60/70*4)+2);for(let l=0;l<=top;l++)acv[l]=ac1(l);
  let best=[-1,43];for(let bpm=70;bpm<=180;bpm+=.5){const p=fps*60/bpm;let v=0;for(const k of[1,2,4]){const q=p*k,i=Math.floor(q);v+=((acv[i]||0)*(1-q+i)+(acv[i+1]||0)*(q-i))}
    v*=Math.exp(-.5*(Math.log2(bpm/120)/.7)**2);if(v>best[0])best=[v,p]}
  const comb=(p,ph)=>{let t=0,n=0;for(let q=ph;q<F-1;q+=p){const i=q|0;t+=env[i]*(1-q+i)+env[i+1]*(q-i);n++}return n?t/n:0};
  const search=(c,w,st)=>{let b=[-1,c,0];for(let p=c-w;p<=c+w;p+=st)for(let ph=0;ph<p;ph++){const v=comb(p,ph);if(v>b[0])b=[v,p,ph]}return b};
  let r=search(best[1],.6,.04);r=search(r[1],.04,.004);
  // scale corrects a beat that was read at half or double speed
  r[1]*=scale;r[2]%=r[1];
  const track={x,lo,fps,F,seconds:x.length/SR,period:r[1],phase:r[2],steady:r[0]/(mean(Array.from(env))||1)};
  const w=[];for(let i=0;i<400;i++){let m=0;const a=Math.floor(i*x.length/400),b=Math.floor((i+1)*x.length/400);for(let j=a;j<b;j+=4)m=Math.max(m,Math.abs(x[j]));w.push(m)}track.wave=w;
  bars(track);const{x:_x,lo:_l,...keep}=track;return keep}

function bars(t){
  const {x,lo,fps,F}=t;t.bpm=60*fps/t.period;const nb=Math.floor((F-t.phase)/t.period);
  const ds=[0,1,2,3].map(o=>{let s=0;for(let b=o;b<nb;b+=4){const i=Math.round(t.phase+b*t.period);for(let j=-2;j<3;j++)s+=lo[i+j]||0}return s});
  // chroma change separates bar starts when every beat has a kick
  const N=4096,fft=fftMaker(N),bs=t.period/fps,t0=t.phase/fps+.05,ch=[];
  for(let b=0;b<nb;b++){const m=fft(x,Math.max(0,Math.round((t0+b*bs)*SR))),c=new Array(12).fill(0);for(let k=38;k<740;k++){const p=Math.round(69+12*Math.log2(k*SR/N/440));c[(p%12+12)%12]+=m[k]}ch.push(c)}
  const cd=[0,1,2,3].map(o=>{let s=0,n=0;for(let b=o||4;b<nb;b+=4){s+=1-cos(ch[b-1],ch[b]);n++}return s/(n||1)});
  const nm=a=>{const m=Math.max(...a)||1;return a.map(v=>v/m)},A=nm(ds),B=nm(cd);let o=0;for(let i=1;i<4;i++)if(A[i]+B[i]*1.5>A[o]+B[o]*1.5)o=i;
  t.bar=4*bs;t.start=t.phase/fps+512/SR+.025+o*bs;if(t.start-t.bar>-.06)t.start=Math.max(0,t.start-t.bar);t.n=Math.max(1,Math.floor((x.length/SR-t.start)/t.bar));
  t.B=[];for(let b=0;b<t.n;b++){const i0=Math.floor((t.start+b*t.bar)*SR),i1=Math.min(x.length,Math.floor(i0+t.bar*SR));let e=0,h=0;for(let i=i0+1;i<i1;i++){e+=x[i]*x[i];h+=(x[i]-x[i-1])**2}
    const c=new Array(12).fill(0);for(let k=0;k<4;k++)(ch[o+b*4+k]||[]).forEach((v,i)=>c[i]+=v);t.B.push({e:Math.sqrt(e/(i1-i0)),h:Math.sqrt(h/(e||1)),c})}
  const se=t.B.map(b=>b.e).sort((a,b)=>a-b);t.loud=se[Math.floor(se.length*.85)]||.1;t.B.forEach(b=>b.r=Math.min(1.3,b.e/t.loud));
  const avg=(a,b)=>average(t,a,b);
  t.nov=t.B.map((_,b)=>{if(b<2||b>t.n-3)return 0;const p=avg(b-4,b),q=avg(b,b+4);return Math.abs(p.r-q.r)+Math.abs(p.h-q.h)*.8+(1-cos(p.c,q.c))});
  let g=0,gb=-1;for(let k=0;k<4;k++){let s=0;for(let b=k;b<t.n;b+=4)s+=t.nov[b]**2;if(s>gb){gb=s;g=k}}
  const pk=[];for(let b=g;b<t.n;b+=4)pk.push([t.nov[b],b]);pk.sort((p,q)=>q[0]-p[0]);const bd=[];
  for(const[v,b]of pk){if(v>.08&&b>=4&&b<=t.n-4&&bd.every(z=>Math.abs(z-b)>=8))bd.push(b);if(bd.length>=12)break}
  t.bd=[0,...bd.sort((p,q)=>p-q),t.n];if(t.bd.length<4){t.bd=[];for(let b=g%4;b<t.n;b+=16)t.bd.push(b);t.bd.push(t.n)}
  t.S=[];for(let i=0;i+1<t.bd.length;i++)t.S.push({a:t.bd[i],z:t.bd[i+1],...avg(t.bd[i],t.bd[i+1])});
  label(t);
  const c=avg(0,t.n).c,M=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],m=[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
  const corr=(p,q)=>{const a=mean(p),b=mean(q);return cos(p.map(v=>v-a),q.map(v=>v-b))};let kb=-2;for(let k=0;k<12;k++)for(const[i,pr]of[M,m].entries()){const v=corr(c.map((_,j)=>c[(j+k)%12]),pr);if(v>kb){kb=v;t.key=[k,i]}}
  const major=t.key[1]?(t.key[0]+3)%12:t.key[0];t.cam=((major*7+7)%12+1)+(t.key[1]?'A':'B');}

// Marks how surely each part returns elsewhere (rep), and which parts are likely choruses or drops (peak and label).
// It needs only the bars, so a saved song can be labelled again without its sound.
export function label(t){const n=t.n,B=t.B;
  // How different the notes of every pair of bars are, measured against what is normal inside this song
  const D=Array.from({length:n},(_,i)=>Float32Array.from({length:n},(_,j)=>1-cos(B[i].c,B[j].c))),some=[];for(let i=0;i<n;i+=2)for(let j=i+4;j<n;j+=3)some.push(D[i][j]);some.sort((p,q)=>p-q);
  const usual=Math.max(.02,some[some.length>>1]||0);
  // Two runs of bars match when their notes follow each other bar by bar and they are about as loud
  const match=(a,b,len)=>{let d=0,p=0,q=0;for(let k=0;k<len;k++){d+=D[a+k][b+k];p+=B[a+k].r;q+=B[b+k].r}return clamp(1-.35*d/len/usual,0,1)-Math.max(0,Math.abs(p-q)/len-.05)};
  for(const s of t.S){const len=Math.min(8,s.z-s.a);s.rep=0;for(let b=0;b+len<=n;b++)if(b+len<=s.a||b>=s.z)s.rep=Math.max(s.rep,match(s.a,b,len))}
  const mx=Math.max(...t.S.map(s=>s.r)),bars=B.map(b=>b.r).sort((p,q)=>p-q),middle=bars[n>>1],top=Math.max(0,...t.S.filter(s=>s.rep>.7).map(s=>s.r)); // one loud part that never returns must not hide the choruses
  // A chorus or drop is among the loudest parts that return, and stands out: a clear lift from the part before, or above the song's usual level
  t.S.forEach((s,i)=>{const lift=i?s.r-t.S[i-1].r:0;s.peak=s.rep>.7&&s.r>.88*top&&(lift>.12||s.r-middle>.08&&lift>.04)});
  // A part that leads straight into a louder one that returns is the verse before it
  t.S.forEach((s,i)=>{const q=t.S[i+1];if(s.peak&&q&&q.rep>.7&&q.r-s.r>.06)s.peak=false});
  t.S.forEach((s,i)=>{s.label=i==0&&s.r<.85*mx?'Intro':i==t.S.length-1&&s.r<.85*mx?'Ending':s.peak?'Likely chorus or drop':s.r>.85*mx?'High-energy part':s.r<.6*mx?'Quiet part':'Medium-energy part'})}
export const at=(t,b)=>t.start+b*t.bar;

// 0 to 1: how energetic the whole song feels, from its speed, brightness and how much of it is loud
export function energy(t){const bpm=t.bpm<85?t.bpm*2:t.bpm>175?t.bpm/2:t.bpm,h=mean(t.B.map(b=>b.h)),full=t.B.filter(b=>b.r>.75).length/t.n;return clamp(.45*clamp((bpm-80)/55,0,1)+.3*clamp((h-.1)/.5,0,1)+.25*full,0,1)}

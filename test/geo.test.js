const G=require('../www/geo.js'),A=require('assert');
const near=(a,b,t)=>A(Math.abs(a-b)<t,a+' vs '+b);
const med={lat:6.2442,lon:-75.5812},rio={lat:6.1551,lon:-75.3737};
near(G.dist(med,rio),25000,1000); near(G.azimut(med,rio),113,3);
const q=G.destino(med,37,20000); near(G.dist(med,q),20000,1); near(G.azimut(med,q),37,.01);
// Teléfono vertical (beta 90): alpha 0 -> cámara al norte; alpha 270 -> este
let e=G.ejesSensor(0,90,0,0); near(e.f[1],1,1e-9); near(e.u[2],1,1e-9); near(e.r[0],1,1e-9);
near(G.rumbo(G.ejesSensor(270,90,0,0)),90,1e-6);
// Horizontal: el celular girado 90° a la izquierda mirando al norte (derecha->arriba)
// ejes del equipo: X=arriba, Y=oeste, Z=sur. gamma=-90, beta=0 => alpha=90
e=G.ejesSensor(90,0,-90,90); near(e.f[1],1,1e-9); near(e.u[2],1,1e-9); near(e.r[0],1,1e-9);
// sensor y manual coinciden, y proyección correcta
for(const az of [10,130,250])for(const el of [-20,0,25]){const s=G.ejesSensor(360-az,90+el,0,0),m=G.ejesManual(az,el);for(const k of 'ruf')s[k].forEach((v,i)=>near(v,m[k][i],1e-9));
 const p=G.proyectar(m,az,el,500,400,800);near(p[0],200,1e-6);near(p[1],400,1e-6);
 A(G.proyectar(m,az+5,el,500,400,800)[0]>200);A(G.proyectar(m,az,el+5,500,400,800)[1]<400);A.equal(G.proyectar(m,az+180,0,500,400,800),null);}
// Relieve: llanura a 1000 m con un muro de 2000 m entre 10 y 11 km al este
const o={lat:6.2,lon:-75.5};
for(const [x,y] of G.teselas(o,61000)){const t=new Float32Array(65536);for(let j=0;j<256;j++)for(let i=0;i<256;i++){const lon=(x*256+i+.5)/(256*1024)*360-180,d=(lon+75.5)*111195*Math.cos(6.2*Math.PI/180);t[j*256+i]=d>10000&&d<11000?2000:1000}G.tiles.set(x+'/'+y,t)}
const t0=Date.now(),r=G.barrer(o);console.log('barrido ms',Date.now()-t0,'teselas',G.tiles.size);
near(r.h0,1002,.5);const ve=(az,d,h)=>G.visible(r,az,d,G.angulo(h,d,r.h0),.1);
A(!ve(90,20000,1500));A(ve(90,20000,3200));A(ve(90,5000,1010));A(ve(270,20000,1060));A(ve(90,10500,2000));
// Sol en Medellín: altura máxima, lado y rumbo de salida en los solsticios
G.tiles.clear();
for(const [m,max,lado,sale] of [[5,72.8,0,66.4],[11,60.3,180,113.6]]){
 const R=G.recorrido(6.2442,-75.5812,null,Date.UTC(2026,m,21,12)+75.5812*240000),top=R.pts.reduce((a,b)=>b.el>a.el?b:a);
 near(top.el,max,.15);A(Math.abs(((top.az-lado+540)%360)-180)<4,top.az);near(R.sale.az,sale,.6);
 const f=x=>new Date(x-5*36e5).toISOString().slice(11,16);console.log(m+1,'sale',f(R.sale.ms),'cenit',f(top.ms),'pone',f(R.pone.ms));}
// con el muro al este, el sol sale más tarde que por el oeste llano
// Filos: dos cordones circulares (1300 m a 5 km, 1800 m a 15 km) y otro detrás más alto
const Tt=(d)=>d>5000&&d<5600?1300:d>15000&&d<16000?1950:d>40000&&d<42000?5200:1000;
for(const [x,y] of G.teselas(o,61000)){const t=new Float32Array(65536);for(let j=0;j<256;j++)for(let i=0;i<256;i++){const n=256*1024,lon=(x*256+i+.5)/n*360-180,lat=Math.atan(Math.sinh(Math.PI*(1-2*(y*256+j+.5)/n)))*180/Math.PI;t[j*256+i]=Tt(G.dist(o,{lat,lon}))}G.tiles.set(x+'/'+y,t)}
const rr=G.barrer(o),fi=G.escoger(rr.filos,3),uso=new Array(720).fill(0);for(const c of fi)c.a.forEach((_,i)=>uso[(c.k0+i)%720]++);
console.log('filos',fi.length,'por rumbo',Math.min(...uso),Math.max(...uso),fi.slice(0,2).map(c=>[c.a.length,Math.round(c.d[0]),c.a[0].toFixed(2)]));
A(Math.max(...uso)<=3);A(uso.filter(u=>u>=2).length>700);
A(G.escoger(rr.filos,1).every((c,_,L)=>L.length>0));A.equal(G.escoger(rr.filos,0).length,0);
console.log('todo bien');

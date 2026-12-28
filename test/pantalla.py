import asyncio, io, json, math, http.server, threading, functools, sys
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright
H=functools.partial(http.server.SimpleHTTPRequestHandler,directory='www'); H.log_message=lambda *a:None
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8123),H); threading.Thread(target=srv.serve_forever,daemon=True).start()
def tile(x,y):   # relieve SIMULADO
    n=256*1024
    X,Y=np.meshgrid(x*256+np.arange(256)+.5,y*256+np.arange(256)+.5)
    lon=X/n*360-180; lat=np.degrees(np.arctan(np.sinh(math.pi*(1-2*Y/n))))
    e=(lon+75.5812)*110.5; m=(lat-6.2442)*110.6
    h=1500+1100*(1-np.exp(-(e/9)**2))+250*np.sin(e/3.1+m/5)+200*np.sin(m/3.3-e/7)+120*np.sin(e*1.1)*np.sin(m*.9)
    r=np.hypot(e,m)
    for d0,alt,an in ((3,130,.5),(7,520,.8),(14,1300,1.6),(28,3300,3)): h=(h if d0>3 else h*0+1500)+(alt*(1+.35*np.sin(e/2+m/1.3+d0)))*np.exp(-((r-d0-.6*np.sin(m/2))/an)**2)
    v=h+32768
    a=np.dstack([v//256,v%256//1,(v%1)*256//1]).astype('uint8'); b=io.BytesIO(); Image.fromarray(a).save(b,'PNG'); return b.getvalue()
els=[{"type":"node","lat":6.30,"lon":-75.40,"tags":{"natural":"peak","name":"Pico de prueba <b>A</b>","ele":"3100"}},
 {"type":"node","lat":6.18,"lon":-75.42,"tags":{"natural":"peak","name":"Alto de prueba B"}},
 {"type":"node","lat":6.2442,"lon":-75.55,"tags":{"place":"hamlet","name":"Vereda de prueba"}},
 {"type":"node","lat":6.2518,"lon":-75.5636,"tags":{"place":"city","name":"Medellín"}},
 {"type":"way","tags":{"waterway":"river","name":"Río de prueba"},"geometry":[{"lat":6.1+i*.003,"lon":-75.571+.002*math.sin(i)} for i in range(100)]}]
els+=[{"type":"way","center":{"lat":6.262,"lon":-75.53},"tags":{"natural":"water","water":"reservoir","name":"Embalse de prueba","wikidata":"Q1"}},
 {"type":"node","lat":6.236,"lon":-75.545,"tags":{"tourism":"viewpoint","name":"Mirador de prueba"}}]
for i,e in enumerate(els): e['id']=i
els.append(dict(els[0]))
SIM='''async()=>{ // celular: giroscopio firme, brújula que se va corriendo; rumbo real = 90
  const A=(d)=>((360-d)%360+360)%360, ev=(ty,az,ab)=>dispatchEvent(new DeviceOrientationEvent(ty,{alpha:A(az),beta:90,gamma:0,absolute:ab}));
  const dec=declinacion(6.2442,-75.5812), pausa=()=>new Promise(r=>setTimeout(r,10)), r=()=>Geo.corto(Geo.rumbo(__horizonte.ejes())-90);
  const correr=async(n,err,real=()=>90)=>{let peor=0;for(let i=0;i<n;i++){const v=real(i);ev('deviceorientation',v-200,false);ev('deviceorientationabsolute',v-dec+err(i),true);await pausa();if(i>n/2)peor=Math.max(peor,Math.abs(Geo.corto(Geo.rumbo(__horizonte.ejes())-v)))}return peor};
  const o={}; document.getElementById('refrescar').click();
  o.inicio=await correr(150,()=>0);
  o.saltos=await correr(200,i=>25*Math.sin(i/6));             // brújula loca ±25°
  document.getElementById('refrescar').click(); await correr(60,()=>12); o.brujula_mala=r();
  document.getElementById('ajustar').click(); __horizonte.cfg.dAz-=r(); document.getElementById('listo').click();
  o.fijada=await correr(400,i=>12+i/8);                       // la brújula se corre 50° más
  await correr(100,i=>62,i=>90+i*.6); await correr(100,i=>62,i=>150-i*.6); o.tras_girar=await correr(40,()=>62);
  document.getElementById('refrescar').click(); o.refrescada=await correr(120,()=>0); o.suelta=!__horizonte.fijada; return o}'''
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    c=await b.new_context(viewport={'width':393,'height':851},device_scale_factor=2,has_touch=True,timezone_id='America/Bogota',locale='es-CO',permissions=['geolocation','camera'],geolocation={'latitude':6.2442,'longitude':-75.5812})
    pg=await c.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); n={'o':0,'t':0}; modo={'red':True}
    async def s3(r):
        n['t']+=1
        if not modo['red']: return await r.abort()
        q=r.request.url.split('/'); await r.fulfill(body=tile(int(q[-2]),int(q[-1][:-4])),content_type='image/png',headers={'Access-Control-Allow-Origin':'*'})
    async def ov(r):
        n['o']+=1
        if not modo['red']: return await r.abort()
        if n['o']==1: return await r.fulfill(status=504,headers={'Access-Control-Allow-Origin':'*'})
        await r.fulfill(json={"elements":els},headers={'Access-Control-Allow-Origin':'*'})
    async def nom(r):
        if not modo['red']: return await r.abort()
        if 'xyz' in r.request.url: return await r.fulfill(json=[],headers={'Access-Control-Allow-Origin':'*'})
        await r.fulfill(json=[{"name":"Madrid","display_name":"Madrid, Comunidad de Madrid, España <i>","lat":"40.4168","lon":"-3.7038"}],headers={'Access-Control-Allow-Origin':'*'})
    await c.route('**/nominatim.openstreetmap.org/**',nom)
    await c.route('**/photon.komoot.io/**',lambda r:r.fulfill(json={'features':[]},headers={'Access-Control-Allow-Origin':'*'}) if modo['red'] else r.abort())
    await c.route('**/elevation-tiles-prod/**',s3); await c.route('**/api/interpreter',ov)
    await pg.add_init_script('window.__segRevision=4');await pg.goto('http://127.0.0.1:8123/'); await pg.screenshot(path='/tmp/1.png')
    await pg.click('#empezar')
    ori="(a)=>{for(let i=0;i<60;i++){const e=new DeviceOrientationEvent('deviceorientationabsolute',{alpha:a[0],beta:a[1],gamma:a[2],absolute:true});dispatchEvent(e)}}"
    await pg.wait_for_function("__horizonte.rel && document.getElementById('estado').textContent==''",timeout=30000)
    decl=await pg.evaluate("declinacion(6.2442,-75.5812)")
    await pg.evaluate(ori,[360-(90-decl),90,0]); await pg.wait_for_timeout(300)
    az=await pg.evaluate("Geo.rumbo(__horizonte.ejes())"); print('decl',decl,'rumbo verdadero (esperado 90):',az); assert abs(az-90)<.01
    O=await pg.evaluate("__horizonte.objetos.map(o=>[o.l.t,o.l.n,Math.round(o.d),Math.round(o.az),o.ve])"); print(len(O),O[:14])
    assert sum(o[1]=='Medellín' for o in O)==1 and not any('Vereda' in o[1] for o in O)
    await pg.screenshot(path='/tmp/2.png')
    await pg.click('#ajustar'); await pg.mouse.move(200,400); await pg.mouse.down(); await pg.mouse.move(260,420,steps=5); await pg.mouse.up()
    print('ajuste',await pg.evaluate("[__horizonte.cfg.dAz,__horizonte.cfg.dEl]")); await pg.screenshot(path='/tmp/3.png')
    await pg.click('#restablecer'); await pg.click('#listo')
    r=await pg.evaluate(SIM); print({k:(v if isinstance(v,bool) else round(v,2)) for k,v in r.items()})
    assert r['inicio']<.5 and r['saltos']<4 and abs(r['brujula_mala'])>9 and r['fijada']<.5 and r['tras_girar']<1 and r['refrescada']<1.5 and r['suelta']
    await pg.wait_for_timeout(300); 
    for nn in (4,1,0):
        await pg.evaluate(f"__horizonte.cfg.lineas={nn}"); await pg.wait_for_timeout(200); await pg.screenshot(path=f'/tmp/l{nn}.png')
    await pg.evaluate("__horizonte.cfg.lineas=4"); await pg.click('#modo'); await pg.wait_for_timeout(300)
    await pg.screenshot(path='/tmp/4.png')
    k=await pg.evaluate("(()=>{const c=__horizonte.cajas[0];return [c.x+c.w/2,c.y+20,c.o.l.n]})()"); await pg.mouse.click(k[0],k[1])
    t=await pg.inner_text('#ficha'); print(repr(t)); assert k[2] in t; await pg.screenshot(path='/tmp/5.png'); await pg.click('#cerrarFicha')
    for el,az,f in ((50,180,'a'),(8,112,'b'),(8,68,'c'),(70,0,'d')):
        await pg.evaluate(f"__horizonte.manual.az={az};__horizonte.manual.el={el}"); await pg.wait_for_timeout(200); await pg.screenshot(path=f'/tmp/sol{f}.png')
    await pg.evaluate("__horizonte.manual.az=90;__horizonte.manual.el=0")
    tipos="[...new Set(__horizonte.objetos.map(o=>o.l.t))].sort().join()"; print(await pg.evaluate(tipos))
    for k in ('poblado','pico','rio','sitio'):
        await pg.click(f'[data-capa={k}]'); assert k not in (await pg.evaluate(tipos)).split(',')
    await pg.click('[data-capa=sol]'); assert await pg.evaluate("__horizonte.objetos.length")==0; await pg.wait_for_timeout(200); await pg.screenshot(path='/tmp/off.png')
    for k in ('poblado','pico','rio','sitio','sol'): await pg.click(f'[data-capa={k}]')
    REV='''async([dh,dv])=>{const t0=performance.now();setTimeout(()=>dispatchEvent(new DeviceMotionEvent('devicemotion',{rotationRate:{alpha:0,beta:0,gamma:0}})),50);document.getElementById('revisar').click();
      while(performance.now()-t0<4600){const m=(performance.now()-t0)/60000;
       for(const [t,a] of [['deviceorientation',false],['deviceorientationabsolute',true]])dispatchEvent(new DeviceOrientationEvent(t,{alpha:200-dh*m,beta:85+dv*m,gamma:0,absolute:a}));
       await new Promise(r=>setTimeout(r,20))}return document.getElementById('informe').textContent}'''
    x=await pg.evaluate(REV,[0,0]); print(x); assert 'El giroscopio está estable' in x and 'inclinación está estable' in x
    x=await pg.evaluate(REV,[9,5]); print(x); assert 'giroscopio se corre' in x and 'inclinación se corre' in x and '9,0°' in x and '5,0°' in x
    await pg.click('#menu'); await pg.fill('#buscar','guatap'); await pg.screenshot(path='/tmp/6.png'); await pg.click('#cerrar')
    # buscador: 5 lugares
    await pg.click('#irBuscar')
    for t in ('rionegro','cali','alto de prueba','bogota'):
        await pg.fill('#lugar',t); await pg.click('#resultados button')
    await pg.fill('#lugar','madrid'); await pg.click('#enLinea'); await pg.wait_for_function("/Toca/.test(document.getElementById('avisoBuscar').textContent)")
    await pg.screenshot(path='/tmp/b0.png'); await pg.click('#resultados button')
    await pg.fill('#lugar','6.5, -75.5'); await pg.press('#lugar','Enter'); x=await pg.inner_text('#avisoBuscar'); assert 'Ya tienes 5' in x,x
    await pg.fill('#lugar','xyzq'); await pg.click('#enLinea'); await pg.wait_for_function("/No encontré/.test(document.getElementById('avisoBuscar').textContent)"); await pg.fill('#lugar','')
    await pg.screenshot(path='/tmp/b1.png'); D=await pg.evaluate("__horizonte.destinos.map(o=>[o.l.n,Math.round(o.d/1000),Math.round(o.az),+o.ang.toFixed(1),o.ve,o.l.color])"); print(D)
    d={q[0]:q for q in D}; assert len(D)==5 and len({q[5] for q in D})==5 and abs(d['Madrid'][1]-8020)<60 and abs(d['Cali'][1]-330)<15 and 195<d['Cali'][2]<205 and abs(d['Rionegro'][1]-25)<2
    await pg.click('#cerrarBuscar'); await pg.evaluate("__horizonte.manual.az=100;__horizonte.manual.el=0"); await pg.wait_for_timeout(400); await pg.screenshot(path='/tmp/b2.png')
    for z in range(0,360,15):
        await pg.evaluate(f"__horizonte.manual.az={z}"); await pg.wait_for_timeout(500)
        q=await pg.evaluate("[__horizonte.cajas.filter(c=>c.o.l.t=='destino').length, (()=>{const C=__horizonte.cajas;let n=0;C.forEach((a,i)=>C.slice(i+1).forEach(b=>{if((a.o.l.color||b.o.l.color)&&a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+38&&b.y<a.y+38)n++}));return n})()]"); assert q==[5,0],(z,q)
    await pg.evaluate("__horizonte.manual.az=100"); await pg.wait_for_timeout(300)
    k=await pg.evaluate("(()=>{const c=__horizonte.cajas.find(c=>c.o.l.n=='Cali');return [c.x+c.w/2,c.y+20,c.lado]})()"); assert k[2]==1
    await pg.mouse.click(k[0],k[1]); await pg.wait_for_timeout(300); assert abs(await pg.evaluate("__horizonte.manual.az")-d['Cali'][2])<1; await pg.screenshot(path='/tmp/b3.png'); await pg.click('#cerrarFicha')
    await pg.evaluate("__horizonte.manual.el=60"); await pg.wait_for_timeout(300); assert await pg.evaluate("__horizonte.cajas.some(c=>c.o.l.n=='Cali')"); await pg.evaluate("__horizonte.manual.el=0")
    await pg.click('#irBuscar'); await pg.click('[aria-label="Quitar Cali"]'); assert await pg.evaluate("__horizonte.destinos.length")==4; await pg.click('#cerrarBuscar')
    # sin señal: reabrir debe funcionar con lo guardado
    modo['red']=False; antes=dict(n); await pg.reload(); await pg.click('#empezar')
    await pg.wait_for_function("__horizonte.rel && document.getElementById('estado').textContent==''",timeout=20000)
    print('sin red, peticiones nuevas:',{k:n[k]-antes[k] for k in n}, 'objetos',await pg.evaluate("__horizonte.objetos.length")); assert n==antes
    assert await pg.evaluate("__horizonte.destinos.length")==4
    await pg.click('#irBuscar'); await pg.fill('#lugar','madrid españa'); await pg.click('#enLinea'); await pg.wait_for_function("/revisa internet/.test(document.getElementById('avisoBuscar').textContent)"); await pg.click('#cerrarBuscar')
    await pg.set_viewport_size({'width':851,'height':393}); await pg.wait_for_timeout(300); await pg.screenshot(path='/tmp/7.png')
    # lugar nuevo sin red: mensaje claro
    await pg.click('#menu'); await pg.fill('#buscar','4.6, -74.08'); await pg.click('#hallados button')
    await pg.wait_for_function("/Sin relieve/.test(document.getElementById('estado').textContent)",timeout=40000); print(await pg.inner_text('#estado'))
    print('errores',errs); assert not errs
    await b.close()
asyncio.run(main())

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
    await c.route('**/elevation-tiles-prod/**',s3); await c.route('**/api/interpreter',ov)
    await pg.goto('http://127.0.0.1:8123/'); await pg.screenshot(path='/tmp/1.png')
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
    await pg.click('#restablecer'); await pg.click('#listo'); await pg.click('#modo'); await pg.wait_for_timeout(300)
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
    await pg.click('#menu'); await pg.fill('#buscar','guatap'); await pg.screenshot(path='/tmp/6.png'); await pg.click('#cerrar')
    # sin señal: reabrir debe funcionar con lo guardado
    modo['red']=False; antes=dict(n); await pg.reload(); await pg.click('#empezar')
    await pg.wait_for_function("__horizonte.rel && document.getElementById('estado').textContent==''",timeout=20000)
    print('sin red, peticiones nuevas:',{k:n[k]-antes[k] for k in n}, 'objetos',await pg.evaluate("__horizonte.objetos.length")); assert n==antes
    await pg.set_viewport_size({'width':851,'height':393}); await pg.wait_for_timeout(300); await pg.screenshot(path='/tmp/7.png')
    # lugar nuevo sin red: mensaje claro
    await pg.click('#menu'); await pg.fill('#buscar','4.6, -74.08'); await pg.click('#hallados button')
    await pg.wait_for_function("/Sin relieve/.test(document.getElementById('estado').textContent)",timeout=40000); print(await pg.inner_text('#estado'))
    print('errores',errs); assert not errs
    await b.close()
asyncio.run(main())

# Horizonte

App Android que muestra sobre la cámara los poblados, picos y ríos que se ven desde donde estás.

- `www/`: la app. `geo.js` (relieve y visibilidad), `datos.js` (descargas y copia local), `app.js` (pantalla).
- `test/`: `npm test` prueba la geometría; `python3 test/pantalla.py` prueba la app con relieve simulado.
- Cada cambio en la rama `horizonte` compila el APK y lo publica en **Releases**. No toca GeoMerce (rama `main`).

Datos: GeoNames (CC BY), OpenStreetMap (ODbL), Terrain Tiles de Mapzen en AWS, modelo magnético WMM 2025.

// Declinación magnética (modelo WMM 2025, vigente hasta 2030)
const g = require('geomagnetism');
window.declinacion = (lat, lon) => g.model(new Date(), { allowOutOfBoundsModel: true }).point([lat, lon]).decl;

window.SalishColors = {
  ramp(t, stops) {
    t = Math.max(0, Math.min(1, t));
    const idx = t * (stops.length - 1);
    const i = Math.min(stops.length - 2, idx | 0);
    const u = idx - i;
    const a = stops[i], b = stops[i + 1];
    return [
      (a[0] * (1 - u) + b[0] * u) | 0,
      (a[1] * (1 - u) + b[1] * u) | 0,
      (a[2] * (1 - u) + b[2] * u) | 0
    ];
  },

  divergingRGB(val, vmax) {
    const t = Math.max(-1, Math.min(1, val / vmax));
    if (t < 0) {
      const u = -t;
      return [(226 * (1 - u) + 29 * u) | 0, (232 * (1 - u) + 78 * u) | 0, (240 * (1 - u) + 216 * u) | 0];
    }
    return [(226 * (1 - t) + 220 * t) | 0, (232 * (1 - t) + 38 * t) | 0, (240 * (1 - t) + 38 * t) | 0];
  },

  speedRGB(v)       { return this.ramp(v / 2.0, [[15,23,42],[6,182,212],[250,204,21],[220,38,38]]); },
  windRGB(v)        { return this.ramp(v / 18.0, [[15,23,42],[56,189,248],[250,204,21],[239,68,68]]); },
  tempRGB(v)        { return this.ramp((v - 4) / 16, [[15,44,110],[34,197,94],[239,68,68]]); },
  salRGB(v)         { return this.ramp((v - 10) / 24, [[224,242,254],[15,23,75]]); },
  diatomsRGB(v)     { return this.ramp(v / 10, [[15,23,42],[16,185,129],[253,224,71]]); },
  flagellatesRGB(v) { return this.ramp(v / 4, [[24,24,48],[217,119,6],[253,186,116]]); },
  nitrateRGB(v)     { return this.ramp(v / 30, [[15,23,66],[99,102,241],[224,231,255]]); },
  doRGB(v)          { return this.ramp((v - 150) / 250, [[185,28,28],[245,158,11],[56,189,248],[15,44,110]]); },
  dicRGB(v)         { return this.ramp((v - 1700) / 500, [[15,23,42],[168,85,247],[244,114,182]]); },
  taRGB(v)          { return this.ramp((v - 1700) / 600, [[15,23,42],[20,184,166],[204,251,241]]); },
  atmpresRGB(v)     { return this.ramp((v - 980) / 60, [[30,58,138],[226,232,240],[185,28,28]]); },
  solarRGB(v)       { return this.ramp(v / 800, [[15,23,42],[234,179,8],[254,249,195]]); },
  tairRGB(v)        { return this.ramp((v - 0) / 25, [[30,58,138],[56,189,248],[250,204,21],[220,38,38]]); },

  LEGEND_META: {
    twl:                        { title: 'Total Water Level (m)',  min: '-2.00', mid: '0.00',  max: '+2.00', unit: 'm',       grad: 'linear-gradient(90deg,#1d4ed8,#06b6d4,#e2e8f0,#f59e0b,#dc2626)' },
    tide:                       { title: 'Tide Only (m)',          min: '-2.00', mid: '0.00',  max: '+2.00', unit: 'm',       grad: 'linear-gradient(90deg,#1d4ed8,#06b6d4,#e2e8f0,#f59e0b,#dc2626)' },
    surge:                      { title: 'Storm Surge (m)',        min: '-0.35', mid: '0.00',  max: '+0.35', unit: 'm',       grad: 'linear-gradient(90deg,#1d4ed8,#06b6d4,#e2e8f0,#f59e0b,#dc2626)' },
    uv:                         { title: 'Current Speed (m/s)',    min: '0.00',  mid: '1.00',  max: '2.00',  unit: 'm/s',     grad: 'linear-gradient(90deg,#0f172a,#06b6d4,#facc15,#dc2626)' },
    temp:                       { title: 'Temperature (°C)',       min: '4.0',   mid: '12.0',  max: '20.0',  unit: '°C',      grad: 'linear-gradient(90deg,#0f2c6e,#22c55e,#ef4444)' },
    sal:                        { title: 'Salinity (g/kg)',        min: '10.0',  mid: '22.0',  max: '34.0',  unit: 'g/kg',    grad: 'linear-gradient(90deg,#e0f2fe,#0f174b)' },
    diatoms:                    { title: 'Diatoms (mmol/m³)',      min: '0.0',   mid: '5.0',   max: '10.0',  unit: 'mmol/m³', grad: 'linear-gradient(90deg,#0f172a,#10b981,#fde047)' },
    flagellates:                { title: 'Flagellates (mmol/m³)',  min: '0.0',   mid: '2.0',   max: '4.0',   unit: 'mmol/m³', grad: 'linear-gradient(90deg,#181830,#d97706,#fdba74)' },
    nitrate:                    { title: 'Nitrate (mmol/m³)',      min: '0.0',   mid: '15.0',  max: '30.0',  unit: 'mmol/m³', grad: 'linear-gradient(90deg,#0f1742,#6366f1,#e0e7ff)' },
    dissolved_oxygen:           { title: 'Dissolved Oxygen (µM)',  min: '150',   mid: '275',   max: '400',   unit: 'µM',      grad: 'linear-gradient(90deg,#b91c1c,#f59e0b,#38bdf8,#0f2c6e)' },
    dissolved_inorganic_carbon: { title: 'DIC (µmol/kg)',          min: '1700',  mid: '1950',  max: '2200',  unit: 'µmol/kg', grad: 'linear-gradient(90deg,#0f172a,#a855f7,#f472b6)' },
    total_alkalinity:           { title: 'Total Alkalinity',       min: '1700',  mid: '2000',  max: '2300',  unit: 'µmol/kg', grad: 'linear-gradient(90deg,#0f172a,#14b8a6,#ccfbf1)' },
    wind:                       { title: 'Wind Speed (m/s)',       min: '0',     mid: '9',     max: '18',    unit: 'm/s',     grad: 'linear-gradient(90deg,#0f172a,#38bdf8,#facc15,#ef4444)' },
    atmpres:                    { title: 'Air Pressure (hPa)',     min: '980',   mid: '1010',  max: '1040',  unit: 'hPa',     grad: 'linear-gradient(90deg,#1e3a8a,#e2e8f0,#b91c1c)' },
    solar:                      { title: 'Solar Radiation (W/m²)', min: '0',     mid: '400',   max: '800',   unit: 'W/m²',    grad: 'linear-gradient(90deg,#0f172a,#eab308,#fef9c3)' },
    tair:                       { title: 'Air Temperature (°C)',   min: '0',     mid: '12.5',  max: '25',    unit: '°C',      grad: 'linear-gradient(90deg,#1e3a8a,#38bdf8,#facc15,#dc2626)' }
  }
};

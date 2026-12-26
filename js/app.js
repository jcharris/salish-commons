(function () {
  /* Populate UTC hour dropdown */
  const jumpHourSel = document.getElementById('jump-hour');
  for (let h = 0; h < 24; h++) {
    const opt = document.createElement('option');
    opt.value = String(h);
    opt.textContent = `${String(h).padStart(2, '0')}:30 UTC`;
    jumpHourSel.appendChild(opt);
  }

  /* MapLibre GL map + salishsea.io raster basemap (locked North-up 2D) */
  const map = new maplibregl.Map({
    container: 'map',
    style: {
      version: 8,
      sources: {
        basemap: {
          type: 'raster',
          tiles: ['https://tiles.salishsea.io/images/316e3ac9b2c13c3f/{z}/{x}/{y}.webp'],
          tileSize: 256,
          maxzoom: 14,
          attribution: '<a href="https://protomaps.com">Protomaps</a> &copy; OSM. Not for navigation.'
        }
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': '#0b1120' } },
        { id: 'basemap', type: 'raster', source: 'basemap' }
      ]
    },
    center: [-123.25, 48.65],
    zoom: 8,
    minZoom: 4,
    maxBounds: [[-180, 15], [-90, 70]],
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  /* App State */
  let activeVar = 'twl';
  let currentHour = 0;
  let playRaf = null, lastTick = 0;
  const MS_PER_HOUR = 80;
  let selectedHexIdx = -1, selectedStation = null;
  let selectedMarker = null;
  let stationFeatures = [];
  let activePopup = null;
  let justClickedZone = false;
  let lastHover = null;

  const oceanLayer = window.createH3Overlay(map, () => ({
    activeVar, currentHour,
    showArrows: document.getElementById('arrowsToggle').checked
  }));

  /* Drawer toggle */
  const drawer = document.getElementById('controls-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const toggleDrawer = (open) => { drawer.classList.toggle('open', open); backdrop.classList.toggle('open', open); };
  document.getElementById('controls-toggle-btn').addEventListener('click', () => toggleDrawer(true));
  document.getElementById('close-controls-btn').addEventListener('click', () => toggleDrawer(false));
  backdrop.addEventListener('click', () => toggleDrawer(false));

  document.getElementById('arrowsToggle').addEventListener('change', () => oceanLayer.redraw());
  document.getElementById('ssh-opacity').addEventListener('input', (e) => oceanLayer.setOpacity(e.target.value));

  /* Timestamp formatting (WA/BC aware) */
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const waFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hour12: false });
  const bcFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Vancouver', hour: '2-digit', minute: '2-digit', hour12: false });
  const waTzFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'short' });

  function formatTimestamp(tStartIso, hourOffset) {
    const d = new Date(new Date(tStartIso).getTime() + hourOffset * 3600 * 1000);
    const yr = d.getUTCFullYear(), mo = MONTHS[d.getUTCMonth()], dy = String(d.getUTCDate()).padStart(2, '0');
    const hhmm = d.toISOString().slice(11, 16);
    const waTime = waFmt.format(d), bcTime = bcFmt.format(d);
    if (waTime === bcTime) {
      const part = waTzFmt.formatToParts(d).find((p) => p.type === 'timeZoneName');
      return `${yr}\u00A0${mo}\u00A0${dy}\u00A0\u2022\u00A0${hhmm}\u00A0UTC (${waTime}\u00A0${part ? part.value : 'PT'})`;
    }
    return `${yr}\u00A0${mo}\u00A0${dy}\u00A0\u2022\u00A0${hhmm}\u00A0UTC (${waTime}\u00A0WA / ${bcTime}\u00A0BC)`;
  }

  function updateLegend() {
    const legend = document.getElementById('floating-legend');
    if (activeVar === 'off') { legend.style.display = 'none'; return; }
    legend.style.display = 'block';
    const c = SalishColors.LEGEND_META[activeVar];
    document.getElementById('legend-title').textContent = c.title;
    document.getElementById('drawer-colorbar').style.background = c.grad;
    document.getElementById('floating-colorbar').style.background = c.grad;
    document.getElementById('cb-min').textContent = `${c.min} ${c.unit}`;
    document.getElementById('cb-mid').textContent = `${c.mid} ${c.unit}`;
    document.getElementById('cb-max').textContent = `${c.max} ${c.unit}`;
    document.getElementById('leg-min').textContent = c.min;
    document.getElementById('leg-mid').textContent = c.mid;
    document.getElementById('leg-max').textContent = c.max;
  }

  function updateStationStyles() {
    if (!map.getLayer('stations-circle')) return;
    const isSSH = (activeVar === 'twl' || activeVar === 'tide' || activeVar === 'surge');
    map.setPaintProperty('stations-circle', 'circle-color', isSSH ? '#4ade80' : '#64748b');
    map.setPaintProperty('stations-circle', 'circle-opacity', isSSH ? 0.95 : 0.4);
    map.setPaintProperty('stations-circle', 'circle-stroke-color', isSSH ? '#0f172a' : '#334155');
  }

  document.getElementById('stationsToggle').addEventListener('change', (e) => {
    if (!map.getLayer('stations-circle')) return;
    map.setLayoutProperty('stations-circle', 'visibility', e.target.checked ? 'visible' : 'none');
  });

  function findNearestHex(lat, lng) {
    const ssh = SalishData.ssh;
    if (!ssh) return -1;
    const cosLat = Math.cos(lat * Math.PI / 180);
    let bestIdx = -1, bestDistSq = 0.0004;
    for (let i = 0; i < ssh.nDisp; i++) {
      const dLat = ssh.dispCenterLat[i] - lat;
      if (Math.abs(dLat) > 0.025) continue;
      const dLng = (ssh.dispCenterLng[i] - lng) * cosLat;
      const d2 = dLat * dLat + dLng * dLng;
      if (d2 < bestDistSq) { bestDistSq = d2; bestIdx = i; }
    }
    return bestIdx;
  }

  /* Live-updating hover tooltip */
  const tooltip = document.getElementById('hex-tooltip');
  function refreshTooltip() {
    if (!lastHover || !SalishData.ssh || activeVar === 'off') { tooltip.style.display = 'none'; return; }
    const idx = findNearestHex(lastHover.lat, lastHover.lng);
    if (idx === -1) { tooltip.style.display = 'none'; return; }
    if (activeVar === 'twl' || activeVar === 'tide' || activeVar === 'surge') {
      const v = SalishData.computeSSH(idx, currentHour);
      tooltip.innerHTML =
        `<strong>Total: ${v.twl >= 0 ? '+' : ''}${v.twl.toFixed(2)} m</strong><br>` +
        `Tide: ${v.tide >= 0 ? '+' : ''}${v.tide.toFixed(2)} m<br>` +
        `Surge: ${v.surge >= 0 ? '+' : ''}${v.surge.toFixed(2)} m`;
    } else if (activeVar === 'uv' && SalishData.uv) {
      const uv = SalishData.computeVec(SalishData.uv, 'u', 'v', idx, currentHour);
      tooltip.innerHTML = `<strong>Speed: ${uv.spd.toFixed(2)} m/s</strong><br>u: ${uv.u.toFixed(2)} m/s • v: ${uv.v.toFixed(2)} m/s`;
    } else if (activeVar === 'wind' && SalishData.atmo) {
      const w = SalishData.computeVec(SalishData.atmo, 'u_wind', 'v_wind', idx, currentHour);
      tooltip.innerHTML = `<strong>Wind: ${w.spd.toFixed(2)} m/s</strong><br>u: ${w.u.toFixed(2)} m/s • v: ${w.v.toFixed(2)} m/s`;
    } else {
      const v = SalishData.sampleVar(activeVar, idx, currentHour);
      const cfg = SalishColors.LEGEND_META[activeVar];
      tooltip.innerHTML = Number.isFinite(v)
        ? `<strong>${cfg.title}: ${v.toFixed(2)} ${cfg.unit}</strong>`
        : `Loading ${cfg.title}…`;
    }
    tooltip.style.left = (lastHover.x + 14) + 'px';
    tooltip.style.top = (lastHover.y + 14) + 'px';
    tooltip.style.display = 'block';
  }
  map.on('mousemove', (e) => {
    lastHover = { lat: e.lngLat.lat, lng: e.lngLat.lng, x: e.point.x, y: e.point.y };
    refreshTooltip();
  });
  map.getCanvas().addEventListener('mouseleave', () => { lastHover = null; tooltip.style.display = 'none'; });

  /* Location selection & time-series chart */
  function selectLocation(lat, lng, stationObj = null) {
    if (!SalishData.ssh) return;
    const idx = findNearestHex(lat, lng);
    if (idx === -1) { closePlot(); return; }
    selectedHexIdx = idx; selectedStation = stationObj;
    const mLat = stationObj ? stationObj.lat : SalishData.ssh.dispCenterLat[idx];
    const mLng = stationObj ? stationObj.lng : SalishData.ssh.dispCenterLng[idx];

    if (!selectedMarker) {
      const el = document.createElement('div');
      el.style.cssText = 'width:14px;height:14px;border-radius:50%;background:#38bdf8;border:2.5px solid #0f172a;box-shadow:0 0 8px rgba(56,189,248,0.8);';
      selectedMarker = new maplibregl.Marker({ element: el }).setLngLat([mLng, mLat]).addTo(map);
    } else {
      selectedMarker.setLngLat([mLng, mLat]);
    }

    if (stationObj && !stationObj.obsArr) {
      fetch(stationObj.obs_file).then((r) => (r.ok ? r.arrayBuffer() : null)).then((buf) => {
        if (!buf) return;
        stationObj.obsArr = new Float32Array(buf);
        if (selectedStation === stationObj) SalishChart.draw(selectedHexIdx, selectedStation, activeVar, currentHour);
      }).catch(() => {});
    }
    document.getElementById('ts-card').classList.add('open');
    SalishChart.draw(selectedHexIdx, selectedStation, activeVar, currentHour);
  }

  function closePlot() {
    selectedHexIdx = -1; selectedStation = null;
    document.getElementById('ts-card').classList.remove('open');
    if (selectedMarker) { selectedMarker.remove(); selectedMarker = null; }
  }

  map.on('click', (e) => {
    if (justClickedZone) return;
    if (map.getLayer('stations-circle')) {
      const bbox = [[e.point.x - 14, e.point.y - 14], [e.point.x + 14, e.point.y + 14]];
      const hits = map.queryRenderedFeatures(bbox, { layers: ['stations-circle'] });
      if (hits.length) {
        const s = SalishData.stations[hits[0].properties.idx];
        selectLocation(s.lat, s.lng, s);
        return;
      }
    }
    selectLocation(e.lngLat.lat, e.lngLat.lng, null);
  });

  document.getElementById('ts-close').addEventListener('click', closePlot);
  document.querySelectorAll('.ts-win-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.ts-win-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      SalishChart.windowDays = parseInt(btn.dataset.days, 10);
      SalishChart.draw(selectedHexIdx, selectedStation, activeVar, currentHour);
    });
  });

  document.getElementById('ts-canvas').addEventListener('click', (e) => {
    if (!SalishData.ssh || selectedHexIdx === -1) return;
    const rect = e.target.getBoundingClientRect();
    const xFrac = ((e.clientX - rect.left) / rect.width) * e.target.width;
    const tFrac = Math.max(0, Math.min(1, (xFrac - 70) / (e.target.width - 88)));
    setHour(Math.round(SalishChart.tsLastStartH + tFrac * (SalishChart.tsLastEndH - SalishChart.tsLastStartH)));
  });

  /* Time slider + clickable date/hour popover */
  const slider = document.getElementById('time-slider');
  const readout = document.getElementById('time-readout');
  const popover = document.getElementById('date-popover');
  const jumpDate = document.getElementById('jump-date');
  const playBtn = document.getElementById('play-btn');

  function setHour(h) {
    if (!SalishData.ssh) return;
    currentHour = Math.max(0, Math.min(SalishData.ssh.meta.n_times - 1, h));
    slider.value = String(currentHour);
    const ms = new Date(SalishData.ssh.meta.t_start).getTime() + currentHour * 3600 * 1000;
    readout.textContent = formatTimestamp(SalishData.ssh.meta.t_start, currentHour);
    const d = new Date(ms);
    const isoDate = d.toISOString().slice(0, 10);
    jumpDate.value = isoDate;
    jumpHourSel.value = String(d.getUTCHours());

    if (map.getLayer('zone-echo-fill')) {
      const isActive = ['all', ['<=', ['get', 'start'], isoDate], ['>=', ['get', 'end'], isoDate]];
      map.setPaintProperty('zone-echo-fill', 'fill-opacity', ['case', isActive, 0.20, 0.03]);
      map.setPaintProperty('zone-echo-line', 'line-opacity', ['case', isActive, 0.95, 0.25]);
    }

    if (map.getLayer('mammals-circle')) {
      const nowSec = Math.floor(ms / 1000);
      const windowSec = 12 * 3600; // 12-hour fading trail
      map.setFilter('mammals-circle', [
        'all',
        ['<=', ['get', 'ts'], nowSec],
        ['>=', ['get', 'ts'], nowSec - windowSec]
      ]);
      const ageExpr = ['-', nowSec, ['get', 'ts']];
      map.setPaintProperty('mammals-circle', 'circle-opacity', [
        'interpolate', ['linear'], ageExpr,
        0, 0.95,
        2 * 3600, 0.75,
        windowSec, 0.12
      ]);
      map.setPaintProperty('mammals-circle', 'circle-color', [
        'interpolate', ['linear'], ageExpr,
        0, '#f472b6',
        3 * 3600, '#cbd5e1',
        windowSec, '#475569'
      ]);
    }

    if (window.SalishAIS) window.SalishAIS.redraw(ms);

    oceanLayer.redraw();
    refreshTooltip();
    SalishChart.draw(selectedHexIdx, selectedStation, activeVar, currentHour);
  }

  readout.addEventListener('click', (e) => { e.stopPropagation(); if (SalishData.ssh) popover.classList.toggle('open'); });
  popover.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', () => popover.classList.remove('open'));
  document.getElementById('jump-go-btn').addEventListener('click', () => {
    if (!SalishData.ssh || !jumpDate.value) return;
    const hh = String(jumpHourSel.value).padStart(2, '0');
    const targetMs = new Date(`${jumpDate.value}T${hh}:30:00Z`).getTime();
    const startMs = new Date(SalishData.ssh.meta.t_start).getTime();
    setHour(Math.round((targetMs - startMs) / 3600000));
    popover.classList.remove('open');
  });

  slider.addEventListener('input', (e) => setHour(parseInt(e.target.value, 10)));
  document.getElementById('step-back-btn').addEventListener('click', () => setHour(currentHour - 1));
  document.getElementById('step-fwd-btn').addEventListener('click', () => setHour(currentHour + 1));

  function animate(now) {
    if (!playRaf) return;
    if (now - lastTick >= MS_PER_HOUR) {
      lastTick = now;
      if (SalishData.ssh) setHour((currentHour + 1) % SalishData.ssh.meta.n_times);
    }
    playRaf = requestAnimationFrame(animate);
  }
  playBtn.addEventListener('click', () => {
    if (playRaf) { cancelAnimationFrame(playRaf); playRaf = null; playBtn.textContent = '▶'; }
    else { playBtn.textContent = '⏸'; lastTick = performance.now(); playRaf = requestAnimationFrame(animate); }
  });

  document.querySelectorAll('.var-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.var-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeVar = btn.dataset.var;
      document.getElementById('layer-status').textContent = `Active: ${btn.textContent}`;
      updateLegend();
      updateStationStyles();
      oceanLayer.redraw();
      refreshTooltip();
      SalishChart.draw(selectedHexIdx, selectedStation, activeVar, currentHour);
    });
  });

  /* Marine Zones helper */
  const ZONE_LAYERS = [
    { id: 'zone-wdfw',   file: 'data/zones/us_wdfw_fishing.geojson',      label: 'WDFW Marine Areas (US)',                  color: '#38bdf8' },
    { id: 'zone-danger', file: 'data/zones/us_danger_zones.geojson',      label: 'Naval / Danger Zones (US)',               color: '#ef4444' },
    { id: 'zone-usmpa',  file: 'data/zones/us_mpas.geojson',              label: 'Marine Protected Areas (US)',             color: '#4ade80' },
    { id: 'zone-pfma',   file: 'data/zones/ca_pfma_fishing.geojson',      label: 'DFO PFMA Areas (CA)',                     color: '#f59e0b' },
    { id: 'zone-campa',  file: 'data/zones/ca_mpas.geojson',              label: 'MPAs & Refuges (CA)',                     color: '#10b981' },
    { id: 'zone-tribal', file: 'data/zones/tribal_first_nations.geojson', label: 'Tribal / First Nations Areas',            color: '#c084fc' },
    { id: 'zone-echo',   file: 'data/zones/whale_slowdown_zones.geojson', label: 'Whale Slowdown Zones (ECHO / Quiet Sound)', color: '#f59e0b' }
  ];

  function getZoneMeta(p, fallbackLabel) {
    if (p.SUBAREA || p.LABEL) {
      return { name: p.NAME || p.LABEL || `PFMA ${p.SUBAREA}`, sub: p.SUBAREA ? `Subarea ${p.SUBAREA}` : '', extra: p.LABEL && p.NAME ? p.LABEL : '' };
    }
    if (p.boundaryName) return { name: p.boundaryName, sub: p.agencyOfUse || p.state || '', extra: p.boundaryType || '' };
    if (p.MPA_Name) return { name: p.MPA_Name, sub: 'Marine Protected Area (WDFW)', extra: '' };
    if (p.MACN !== undefined && p.MACN !== null && p.MACN !== '') {
      return { name: `WDFW Marine Area ${p.MACN}`, sub: 'Recreational Fishing Area', extra: '' };
    }
    return {
      name: p.name || p.Name || p.NAME || p.Area_Name || p.AREA_NAME || p.label || fallbackLabel,
      sub: p.agency || p.Agency || p.AGENCY || p.TypeOfMPA || p.WAC || '',
      extra: p.type || p.Type || p.TYPE || p.Category || ''
    };
  }

  /* Load everything once MapLibre style is ready */
  map.on('load', async () => {
    const zonesBox = document.getElementById('zones-toggles');

    // 1. Optional 22-Zone GeoJSON
    fetch('salish_regions.geojson').then((r) => (r.ok ? r.json() : null)).then((data) => {
      if (!data) return;
      map.addSource('regions', { type: 'geojson', data });
      const vis = document.getElementById('bordersToggle').checked ? 'visible' : 'none';
      map.addLayer({ id: 'regions-fill', type: 'fill', source: 'regions', layout: { visibility: vis }, paint: { 'fill-color': '#334155', 'fill-opacity': 0.04 } });
      map.addLayer({ id: 'regions-line', type: 'line', source: 'regions', layout: { visibility: vis }, paint: { 'line-color': '#334155', 'line-width': 1.4 } });
    }).catch(() => {});

    document.getElementById('bordersToggle').addEventListener('change', (e) => {
      const vis = e.target.checked ? 'visible' : 'none';
      if (map.getLayer('regions-fill')) map.setLayoutProperty('regions-fill', 'visibility', vis);
      if (map.getLayer('regions-line')) map.setLayoutProperty('regions-line', 'visibility', vis);
    });

    // 2. Marine Zones
    ZONE_LAYERS.forEach((z) => {
      fetch(z.file).then((r) => (r.ok ? r.json() : null)).then((data) => {
        if (!data) return;
        map.addSource(z.id, { type: 'geojson', data });
        map.addLayer({ id: `${z.id}-fill`, type: 'fill', source: z.id, layout: { visibility: 'none' }, paint: { 'fill-color': z.color, 'fill-opacity': 0.12 } });
        map.addLayer({ id: `${z.id}-line`, type: 'line', source: z.id, layout: { visibility: 'none' }, paint: { 'line-color': z.color, 'line-width': 1.6 } });

        map.on('click', `${z.id}-fill`, (e) => {
          if (!e.features.length) return;
          justClickedZone = true;
          setTimeout(() => { justClickedZone = false; }, 120);
          const meta = getZoneMeta(e.features[0].properties || {}, z.label);
          const { lat, lng } = e.lngLat;
          const html = [
            `<strong>${meta.name}</strong>`,
            meta.sub ? `<div style="color:#94a3b8;font-size:12px">${meta.sub}</div>` : '',
            meta.extra ? `<div style="color:#cbd5e1;font-size:11px">${meta.extra}</div>` : '',
            `<button type="button" class="popup-plot-btn">Plot time-series here</button>`
          ].join('');
          if (activePopup) activePopup.remove();
          activePopup = new maplibregl.Popup().setLngLat([lng, lat]).setHTML(html).addTo(map);
          setTimeout(() => {
            const btn = document.querySelector('.popup-plot-btn');
            if (btn) btn.onclick = () => { activePopup.remove(); selectLocation(lat, lng, null); };
          }, 0);
        });

        const label = document.createElement('label');
        label.className = 'row';
        label.innerHTML = `<input type="checkbox" id="${z.id}" /><span>${z.label}</span>`;
        zonesBox.appendChild(label);
        label.querySelector('input').addEventListener('change', (e) => {
          const vis = e.target.checked ? 'visible' : 'none';
          map.setLayoutProperty(`${z.id}-fill`, 'visibility', vis);
          map.setLayoutProperty(`${z.id}-line`, 'visibility', vis);
        });
      }).catch(() => {});
    });

    // 3. Marine Mammal Sightings (SalishSea.io — wired to mammalsToggle in live.html)
    const mammalsToggle = document.getElementById('mammalsToggle');
    fetch('data/mammals_demo.geojson').then((r) => (r.ok ? r.json() : null)).then((data) => {
      if (!data) return;
      map.addSource('mammals', { type: 'geojson', data });
      map.addLayer({
        id: 'mammals-circle',
        type: 'circle',
        source: 'mammals',
        layout: { visibility: mammalsToggle && mammalsToggle.checked ? 'visible' : 'none' },
        paint: { 'circle-radius': 4.5, 'circle-color': '#f472b6', 'circle-opacity': 0.85, 'circle-stroke-width': 1, 'circle-stroke-color': '#0f172a' }
      });
      if (SalishData.ssh) setHour(currentHour);
    }).catch(() => {});

    if (mammalsToggle) {
      mammalsToggle.addEventListener('change', (e) => {
        if (map.getLayer('mammals-circle')) {
          map.setLayoutProperty('mammals-circle', 'visibility', e.target.checked ? 'visible' : 'none');
        }
      });
    }

    // 4. Tide Stations
    fetch('data/stations/stations.json').then((r) => (r.ok ? r.json() : null)).then((stations) => {
      if (!stations) return;
      SalishData.stations = stations;
      stationFeatures = stations.map((s, idx) => ({
        type: 'Feature',
        properties: { idx, name: s.name, agency: s.agency, id: s.id },
        geometry: { type: 'Point', coordinates: [s.lng, s.lat] }
      }));
      map.addSource('stations', { type: 'geojson', data: { type: 'FeatureCollection', features: stationFeatures } });
      map.addLayer({
        id: 'stations-circle',
        type: 'circle',
        source: 'stations',
        paint: { 'circle-radius': 6, 'circle-color': '#4ade80', 'circle-opacity': 0.95, 'circle-stroke-width': 1.8, 'circle-stroke-color': '#0f172a' }
      });
      updateStationStyles();
    }).catch(() => {});

    // 5. Optional AIS Vessel Layer (wired to static aisToggle in live.html)
    if (window.SalishAIS) {
      window.SalishAIS.attach(map);
      window.SalishAIS.loadMeta();
      const aisToggle = document.getElementById('aisToggle');
      if (aisToggle) {
        aisToggle.addEventListener('change', (e) => {
          window.SalishAIS.enabled = e.target.checked;
          if (SalishData.ssh) {
            const ms = new Date(SalishData.ssh.meta.t_start).getTime() + currentHour * 3600 * 1000;
            window.SalishAIS.redraw(ms);
          }
        });
      }
    }

    // 6. Load SSH + build sharp watertight H3 overlay from salish_board.json
    try {
      const ssh = await SalishData.loadSSH();
      slider.max = String(ssh.meta.n_times - 1);
      jumpDate.min = ssh.meta.t_start.slice(0, 10);
      jumpDate.max = ssh.meta.t_end.slice(0, 10);

      document.getElementById('layer-status').textContent = 'Building sharp H3 grid…';
      await oceanLayer.init(ssh, 7);

      // Ensure stations & mammals stay visually on top of H3 cells
      if (map.getLayer('mammals-circle')) map.moveLayer('mammals-circle');
      if (map.getLayer('stations-circle')) map.moveLayer('stations-circle');

      setHour(0);
      document.getElementById('layer-status').textContent =
        `Active: Total Water Level (${oceanLayer.getCellCount().toLocaleString()} H3 cells)`;
      updateLegend();

      const splash = document.getElementById('loading-overlay');
      if (splash) { splash.style.opacity = '0'; setTimeout(() => splash.remove(), 350); }

      SalishData.loadGroup('data/uv', 'uv_meta.json', ['u', 'v'])
        .then((g) => { SalishData.uv = g; if (activeVar === 'uv') oceanLayer.redraw(); });
      SalishData.loadGroup('data/ts', 'ts_meta.json', ['temp', 'sal'])
        .then((g) => { SalishData.ts = g; if (activeVar === 'temp' || activeVar === 'sal') oceanLayer.redraw(); });
      SalishData.loadGroup('data/bio', 'bio_meta.json', ['diatoms', 'flagellates', 'nitrate'])
        .then((g) => { SalishData.bio = g; if (['diatoms', 'flagellates', 'nitrate'].includes(activeVar)) oceanLayer.redraw(); });
      SalishData.loadGroup('data/chem', 'chem_meta.json', ['dissolved_oxygen', 'dissolved_inorganic_carbon', 'total_alkalinity'])
        .then((g) => { SalishData.chem = g; if (['dissolved_oxygen', 'dissolved_inorganic_carbon', 'total_alkalinity'].includes(activeVar)) oceanLayer.redraw(); });
      SalishData.loadGroup('data/atmo', 'atmo_meta.json', ['u_wind', 'v_wind', 'atmpres', 'solar', 'tair'])
        .then((g) => { SalishData.atmo = g; if (['wind', 'atmpres', 'solar', 'tair'].includes(activeVar)) oceanLayer.redraw(); });
    } catch (err) {
      console.error(err);
      document.getElementById('layer-status').textContent = `Error: ${err.message}`;
      readout.textContent = 'Load failed';
    }
  });
})();

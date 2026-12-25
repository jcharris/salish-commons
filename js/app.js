(function () {
  /* Populate UTC hour dropdown */
  const jumpHourSel = document.getElementById('jump-hour');
  for (let h = 0; h < 24; h++) {
    const opt = document.createElement('option');
    opt.value = String(h);
    opt.textContent = `${String(h).padStart(2, '0')}:30 UTC`;
    jumpHourSel.appendChild(opt);
  }

  /* Map + panes + salishsea.io basemap */
  const map = L.map('map', {
    center: [48.65, -123.25], zoom: 8, minZoom: 4,
    maxBounds: [[15, -180], [70, -90]], preferCanvas: true, zoomControl: false
  });
  L.control.zoom({ position: 'topright' }).addTo(map);
  const bordersPane = map.createPane('bordersPane');
  bordersPane.style.zIndex = 600;
  bordersPane.style.pointerEvents = 'auto';
  const stationsPane = map.createPane('stationsPane');
  stationsPane.style.zIndex = 620;

  L.tileLayer('https://tiles.salishsea.io/images/316e3ac9b2c13c3f/{z}/{x}/{y}.webp', {
    maxNativeZoom: 14, keepBuffer: 4,
    attribution: '<a href="https://protomaps.com">Protomaps</a> &copy; OSM. Not for navigation.'
  }).addTo(map);

  /* Optional 22-Zone GeoJSON */
  let bordersLayer = null;
  fetch('salish_regions.geojson').then((r) => (r.ok ? r.json() : null)).then((data) => {
    if (!data) return;
    bordersLayer = L.geoJSON(data, { pane: 'bordersPane', style: { color: '#334155', weight: 1.4, fillOpacity: 0.04 } });
    if (document.getElementById('bordersToggle').checked) bordersLayer.addTo(map);
  }).catch(() => {});
  document.getElementById('bordersToggle').addEventListener('change', (e) => {
    if (!bordersLayer) return;
    e.target.checked ? bordersLayer.addTo(map) : map.removeLayer(bordersLayer);
  });

  /* Auto-detecting Marine Zones (hover stays free for ocean tooltip; click shows zone popup + Plot button) */
  let justClickedZone = false;
  const ZONE_LAYERS = [
    { id: 'zone-wdfw',   file: 'data/zones/us_wdfw_fishing.geojson',      label: 'WDFW Marine Areas (US)',       color: '#38bdf8' },
    { id: 'zone-danger', file: 'data/zones/us_danger_zones.geojson',      label: 'Naval / Danger Zones (US)',    color: '#ef4444' },
    { id: 'zone-usmpa',  file: 'data/zones/us_mpas.geojson',              label: 'Marine Protected Areas (US)',  color: '#4ade80' },
    { id: 'zone-pfma',   file: 'data/zones/ca_pfma_fishing.geojson',      label: 'DFO PFMA Areas (CA)',          color: '#f59e0b' },
    { id: 'zone-campa',  file: 'data/zones/ca_mpas.geojson',              label: 'MPAs & Refuges (CA)',          color: '#10b981' },
    { id: 'zone-tribal', file: 'data/zones/tribal_first_nations.geojson', label: 'Tribal / First Nations Areas', color: '#c084fc' }
  ];

  function getZoneMeta(p, fallbackLabel) {
    // 1. DFO PFMA (CA)
    if (p.SUBAREA || p.LABEL) {
      return {
        name: p.NAME || p.LABEL || `PFMA ${p.SUBAREA}`,
        sub: p.SUBAREA ? `Subarea ${p.SUBAREA}` : '',
        extra: p.LABEL && p.NAME ? p.LABEL : ''
      };
    }
    // 2. US Danger Zones (MarineCadastre)
    if (p.boundaryName) {
      return {
        name: p.boundaryName,
        sub: p.agencyOfUse || p.state || '',
        extra: p.boundaryType || ''
      };
    }
    // 3. US MPAs (WDFW)
    if (p.MPA_Name) {
      return { name: p.MPA_Name, sub: 'Marine Protected Area (WDFW)', extra: '' };
    }
    // 4. US WDFW Marine Areas
    if (p.MACN !== undefined && p.MACN !== null && p.MACN !== '') {
      return { name: `WDFW Marine Area ${p.MACN}`, sub: 'Recreational Fishing Area', extra: '' };
    }
    // Generic fallback for future layers
    return {
      name: p.Name || p.NAME || p.Area_Name || p.AREA_NAME || p.label || fallbackLabel,
      sub: p.Agency || p.AGENCY || p.TypeOfMPA || p.WAC || '',
      extra: p.Type || p.TYPE || p.Category || ''
    };
  }

  const zonesRenderer = L.svg({ pane: 'bordersPane' });
  const zonesBox = document.getElementById('zones-toggles');
  ZONE_LAYERS.forEach((z) => {
    fetch(z.file).then((r) => (r.ok ? r.json() : null)).then((data) => {
      if (!data) return;
      const layer = L.geoJSON(data, {
        pane: 'bordersPane',
        renderer: zonesRenderer,
        interactive: true,
        style: { color: z.color, weight: 1.6, fillOpacity: 0.12 },
        onEachFeature: (feature, lyr) => {
          const meta = getZoneMeta(feature.properties || {}, z.label);
          lyr.on('click', (e) => {
            justClickedZone = true;
            setTimeout(() => { justClickedZone = false; }, 120);
            if (e.originalEvent) e.originalEvent.stopPropagation();
            L.DomEvent.stopPropagation(e);
            const { lat, lng } = e.latlng;
            const html = [
              `<strong>${meta.name}</strong>`,
              meta.sub ? `<div style="color:#94a3b8;font-size:12px">${meta.sub}</div>` : '',
              meta.extra ? `<div style="color:#cbd5e1;font-size:11px">${meta.extra}</div>` : '',
              `<button type="button" class="popup-plot-btn">Plot time-series here</button>`
            ].join('');
            L.popup().setLatLng(e.latlng).setContent(html).openOn(map);
            setTimeout(() => {
              const btn = document.querySelector('.popup-plot-btn');
              if (btn) btn.onclick = () => { map.closePopup(); selectLocation(lat, lng, null); };
            }, 0);
          });
        }
      });
      const label = document.createElement('label');
      label.className = 'row';
      label.innerHTML = `<input type="checkbox" id="${z.id}" /><span>${z.label}</span>`;
      zonesBox.appendChild(label);
      label.querySelector('input').addEventListener('change', (e) => {
        e.target.checked ? layer.addTo(map) : map.removeLayer(layer);
      });
    }).catch(() => {});
  });

  /* Drawer toggle */
  const drawer = document.getElementById('controls-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const toggleDrawer = (open) => { drawer.classList.toggle('open', open); backdrop.classList.toggle('open', open); };
  document.getElementById('controls-toggle-btn').addEventListener('click', () => toggleDrawer(true));
  document.getElementById('close-controls-btn').addEventListener('click', () => toggleDrawer(false));
  backdrop.addEventListener('click', () => toggleDrawer(false));

  /* App State */
  let activeVar = 'twl';
  let currentHour = 0;
  let raster = null;
  let playRaf = null, lastTick = 0;
  const MS_PER_HOUR = 80;
  let selectedHexIdx = -1, selectedStation = null, selectedMarker = null;
  const stationsGroup = L.layerGroup().addTo(map);
  const stationsRenderer = L.svg({ pane: 'stationsPane' });

  const oceanLayer = new RasterOverlay(() => ({
    activeVar, currentHour, raster,
    showArrows: document.getElementById('arrowsToggle').checked
  })).addTo(map);

  function updateStationStyles() {
    const isSSH = (activeVar === 'twl' || activeVar === 'tide' || activeVar === 'surge');
    stationsGroup.eachLayer((layer) => {
      if (isSSH) {
        layer.setStyle({ fillColor: '#4ade80', fillOpacity: 0.95, color: '#0f172a', opacity: 1 });
      } else {
        layer.setStyle({ fillColor: '#64748b', fillOpacity: 0.4, color: '#334155', opacity: 0.6 });
      }
    });
  }

  document.getElementById('stationsToggle').addEventListener('change', (e) => {
    e.target.checked ? stationsGroup.addTo(map) : map.removeLayer(stationsGroup);
  });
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

  /* Hover tooltip */
  const tooltip = document.getElementById('hex-tooltip');
  map.on('mousemove', (e) => {
    if (!SalishData.ssh || activeVar === 'off') { tooltip.style.display = 'none'; return; }
    const idx = findNearestHex(e.latlng.lat, e.latlng.lng);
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
    tooltip.style.left = (e.containerPoint.x + 14) + 'px';
    tooltip.style.top = (e.containerPoint.y + 14) + 'px';
    tooltip.style.display = 'block';
  });
  map.on('mouseout', () => { tooltip.style.display = 'none'; });

  /* Location selection & time-series chart */
  function selectLocation(lat, lng, stationObj = null) {
    if (!SalishData.ssh) return;
    const idx = findNearestHex(lat, lng);
    if (idx === -1) { closePlot(); return; }
    selectedHexIdx = idx; selectedStation = stationObj;
    const mLat = stationObj ? stationObj.lat : SalishData.ssh.dispCenterLat[idx];
    const mLng = stationObj ? stationObj.lng : SalishData.ssh.dispCenterLng[idx];
    if (!selectedMarker) {
      selectedMarker = L.circleMarker([mLat, mLng], {
        radius: 7, color: '#0f172a', weight: 2.5, fillColor: '#38bdf8', fillOpacity: 1
      }).addTo(map);
    } else selectedMarker.setLatLng([mLat, mLng]);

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
    if (selectedMarker) { map.removeLayer(selectedMarker); selectedMarker = null; }
  }

  map.on('click', (e) => {
    if (justClickedZone) return;
    selectLocation(e.latlng.lat, e.latlng.lng, null);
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
    jumpDate.value = d.toISOString().slice(0, 10);
    jumpHourSel.value = String(d.getUTCHours());
    oceanLayer.redraw();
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
      SalishChart.draw(selectedHexIdx, selectedStation, activeVar, currentHour);
    });
  });

  /* Load tide stations + data (SVG renderer so empty space passes clicks to zones underneath) */
  async function loadStations() {
    try {
      const res = await fetch('data/stations/stations.json');
      if (!res.ok) return;
      SalishData.stations = await res.json();
      stationsGroup.clearLayers();
      for (const s of SalishData.stations) {
        const m = L.circleMarker([s.lat, s.lng], {
          radius: 5.5, color: '#0f172a', weight: 1.8, fillColor: '#4ade80', fillOpacity: 0.95,
          pane: 'stationsPane',
          renderer: stationsRenderer
        }).bindTooltip(`${s.name} (${s.agency}${s.id})`, { direction: 'top', offset: [0, -6] });
        m.on('click', (ev) => { L.DomEvent.stopPropagation(ev); selectLocation(s.lat, s.lng, s); });
        m.addTo(stationsGroup);
      }
      updateStationStyles();
    } catch (e) {}
  }

  SalishData.loadSSH().then((ssh) => {
    raster = buildRasterIndex(ssh.dispCenterLat, ssh.dispCenterLng, ssh.nDisp);
    slider.max = String(ssh.meta.n_times - 1);
    jumpDate.min = ssh.meta.t_start.slice(0, 10);
    jumpDate.max = ssh.meta.t_end.slice(0, 10);
    setHour(0);
    document.getElementById('layer-status').textContent =
      `Active: Total Water Level (${ssh.meta.n_modes} modes, ${ssh.meta.periods_h.length} const.)`;
    updateLegend();
    loadStations();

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
  }).catch((err) => {
    console.error(err);
    document.getElementById('layer-status').textContent = `Error loading ${err.message} — check console`;
    readout.textContent = 'Load failed';
  });
})();

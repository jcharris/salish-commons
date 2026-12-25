(function () {
  const COLOR_FN = {
    uv: (v) => SalishColors.speedRGB(v),
    wind: (v) => SalishColors.windRGB(v),
    temp: (v) => SalishColors.tempRGB(v),
    sal: (v) => SalishColors.salRGB(v),
    diatoms: (v) => SalishColors.diatomsRGB(v),
    flagellates: (v) => SalishColors.flagellatesRGB(v),
    nitrate: (v) => SalishColors.nitrateRGB(v),
    dissolved_oxygen: (v) => SalishColors.doRGB(v),
    dissolved_inorganic_carbon: (v) => SalishColors.dicRGB(v),
    total_alkalinity: (v) => SalishColors.taRGB(v),
    atmpres: (v) => SalishColors.atmpresRGB(v),
    solar: (v) => SalishColors.solarRGB(v),
    tair: (v) => SalishColors.tairRGB(v)
  };

  function drawArrow(ctx, x, y, ux, uy, len) {
    const angle = Math.atan2(uy, ux);
    const tipX = x + Math.cos(angle) * len;
    const tipY = y + Math.sin(angle) * len;
    const headLen = Math.min(7.5, Math.max(4.5, len * 0.32));

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(tipX, tipY);
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - headLen * Math.cos(angle - 0.5), tipY - headLen * Math.sin(angle - 0.5));
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - headLen * Math.cos(angle + 0.5), tipY - headLen * Math.sin(angle + 0.5));
    ctx.stroke();
  }

  function findNearestSSH(lat, lng, ssh) {
    const cosLat = Math.cos(lat * Math.PI / 180);
    let best = -1, bestD2 = Infinity;
    for (let i = 0; i < ssh.nDisp; i++) {
      const dLat = ssh.dispCenterLat[i] - lat;
      if (Math.abs(dLat) > 0.08) continue;
      const dLng = (ssh.dispCenterLng[i] - lng) * cosLat;
      const d2 = dLat * dLat + dLng * dLng;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    return best;
  }

  /**
   * BFS flood-fill from the open ocean (Strait of Juan de Fuca) using board.neighbors.
   * Automatically drops disconnected inland lakes (Vancouver Island lakes, Lake Washington, etc.).
   */
  function getConnectedOceanSet(board) {
    const connected = new Set();
    if (!board.neighbors || !board.h3) return null;

    // Find the wet cell closest to open Juan de Fuca Strait [48.45, -123.35]
    let seed = -1, bestD2 = Infinity;
    for (let i = 0; i < board.h3.length; i++) {
      if (board.kind[i] !== 0) continue;
      const [lat, lng] = h3.cellToLatLng(board.h3[i]);
      const d2 = (lat - 48.45) ** 2 + (lng - -123.35) ** 2;
      if (d2 < bestD2) { bestD2 = d2; seed = i; }
    }
    if (seed === -1) return null;

    const queue = [seed];
    connected.add(seed);
    while (queue.length > 0) {
      const cur = queue.pop();
      const nbrs = board.neighbors[cur];
      if (!nbrs) continue;
      for (let j = 0; j < nbrs.length; j++) {
        const nb = nbrs[j];
        if (!connected.has(nb) && board.kind[nb] === 0) {
          connected.add(nb);
          queue.push(nb);
        }
      }
    }
    return connected;
  }

  window.createH3Overlay = function (map, getParams) {
    let cells = [];
    let ready = false;
    let opacity = parseFloat(document.getElementById('ssh-opacity').value) || 0.80;
    let lastVecU = null, lastVecV = null, lastVals = null, lastSpdScale = 18, lastMinSpd = 0.05;

    const arrowCanvas = document.createElement('canvas');
    arrowCanvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
    map.getContainer().appendChild(arrowCanvas);
    const arrowCtx = arrowCanvas.getContext('2d');

    function resizeArrowCanvas() {
      const rect = map.getContainer().getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      arrowCanvas.width = Math.max(1, Math.round(rect.width * dpr));
      arrowCanvas.height = Math.max(1, Math.round(rect.height * dpr));
      arrowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawArrows() {
      resizeArrowCanvas();
      const rect = map.getContainer().getBoundingClientRect();
      arrowCtx.clearRect(0, 0, rect.width, rect.height);

      const { activeVar, showArrows } = getParams();
      if (!ready || !showArrows || !lastVecU || !lastVecV || !lastVals) return;
      if (activeVar !== 'uv' && activeVar !== 'wind') return;

      const spacing = 48;
      // Pick the single water cell closest to the CENTER of each 48x48 screen bucket
      const buckets = new Map();

      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        const s = c.sshIdx;
        if (s < 0) continue;
        const spd = lastVals[s];
        if (!Number.isFinite(spd) || spd < lastMinSpd) continue;

        const pt = map.project([c.lng, c.lat]);
        if (pt.x < 0 || pt.x > rect.width || pt.y < 0 || pt.y > rect.height) continue;

        const gx = Math.floor(pt.x / spacing);
        const gy = Math.floor(pt.y / spacing);
        const cx = (gx + 0.5) * spacing;
        const cy = (gy + 0.5) * spacing;
        const d2 = (pt.x - cx) ** 2 + (pt.y - cy) ** 2;

        const key = `${gx},${gy}`;
        const prev = buckets.get(key);
        if (!prev || d2 < prev.d2) {
          const len = Math.min(30, 8 + Math.sqrt(spd) * lastSpdScale);
          buckets.set(key, {
            d2, x: pt.x, y: pt.y,
            ux: lastVecU[s] / spd,
            uy: -lastVecV[s] / spd,
            len
          });
        }
      }

      const toDraw = Array.from(buckets.values());
      arrowCtx.lineCap = 'round';
      arrowCtx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
      arrowCtx.lineWidth = 3.2;
      for (const a of toDraw) drawArrow(arrowCtx, a.x, a.y, a.ux, a.uy, a.len);

      arrowCtx.strokeStyle = 'rgba(248, 250, 252, 0.95)';
      arrowCtx.lineWidth = 1.6;
      for (const a of toDraw) drawArrow(arrowCtx, a.x, a.y, a.ux, a.uy, a.len);
    }

    map.on('move', drawArrows);
    map.on('zoom', drawArrows);
    map.on('resize', drawArrows);

    async function init(ssh, targetRes = 7) {
      const res = await fetch('salish_board.json');
      if (!res.ok) throw new Error(`HTTP ${res.status} loading salish_board.json`);
      const board = await res.json();

      // Drop all disconnected inland lakes via graph flood-fill
      const connectedOcean = getConnectedOceanSet(board);

      const expanded = [];
      const features = [];
      let id = 0;

      for (let i = 0; i < board.h3.length; i++) {
        if (board.kind[i] !== 0) continue;
        if (connectedOcean && !connectedOcean.has(i)) continue;

        const baseH = board.h3[i];
        const [pLat, pLng] = h3.cellToLatLng(baseH);
        const sshIdx = findNearestSSH(pLat, pLng, ssh);
        if (sshIdx === -1) continue;

        const baseRes = h3.getResolution(baseH);
        const kids = baseRes < targetRes ? h3.cellToChildren(baseH, targetRes) : [baseH];

        for (let k = 0; k < kids.length; k++) {
          const h = kids[k];
          const [lat, lng] = h3.cellToLatLng(h);

          expanded.push({ id, h, lat, lng, sshIdx });
          features.push({
            type: 'Feature',
            properties: { id },
            geometry: {
              type: 'Polygon',
              coordinates: [h3.cellToBoundary(h, true)]
            }
          });
          id++;
        }
      }

      cells = expanded;

      const beforeLayer = map.getLayer('regions-line') ? 'regions-line' :
                          map.getLayer('stations-circle') ? 'stations-circle' : undefined;

      map.addSource('salish-h3', {
        type: 'geojson',
        promoteId: 'id',
        data: { type: 'FeatureCollection', features }
      });

      map.addLayer({
        id: 'salish-h3-fill',
        type: 'fill',
        source: 'salish-h3',
        paint: {
          'fill-opacity': opacity,
          'fill-color': ['coalesce', ['feature-state', 'color'], 'rgba(0,0,0,0)'],
          'fill-outline-color': ['coalesce', ['feature-state', 'color'], 'rgba(0,0,0,0)']
        }
      }, beforeLayer);

      ready = true;
      redraw();
    }

    function setOpacity(val) {
      opacity = parseFloat(val);
      if (map.getLayer('salish-h3-fill')) {
        map.setPaintProperty('salish-h3-fill', 'fill-opacity', opacity);
      }
    }

    function redraw() {
      if (!ready) return;
      const { activeVar, currentHour } = getParams();
      const ssh = SalishData.ssh;

      if (!ssh || activeVar === 'off') {
        if (map.getLayer('salish-h3-fill')) {
          map.setLayoutProperty('salish-h3-fill', 'visibility', 'none');
        }
        lastVecU = lastVecV = lastVals = null;
        drawArrows();
        return;
      }

      if (map.getLayer('salish-h3-fill')) {
        map.setLayoutProperty('salish-h3-fill', 'visibility', 'visible');
      }

      const nDisp = ssh.nDisp;
      const vals = new Float32Array(nDisp);
      let colorFn = COLOR_FN[activeVar];
      let vecU = null, vecV = null, spdScale = 18, minSpd = 0.05;

      if (activeVar === 'twl' || activeVar === 'tide' || activeVar === 'surge') {
        const vmax = activeVar === 'surge' ? 0.35 : 2.0;
        colorFn = (v) => SalishColors.divergingRGB(v, vmax);
        for (let i = 0; i < nDisp; i++) {
          const r = SalishData.computeSSH(i, currentHour);
          vals[i] = activeVar === 'tide' ? r.tide : (activeVar === 'surge' ? r.surge : r.twl);
        }
      } else if (activeVar === 'uv' && SalishData.uv) {
        vecU = new Float32Array(nDisp); vecV = new Float32Array(nDisp);
        spdScale = 18; minSpd = 0.05;
        for (let i = 0; i < nDisp; i++) {
          const r = SalishData.computeVec(SalishData.uv, 'u', 'v', i, currentHour);
          vecU[i] = r.u; vecV[i] = r.v; vals[i] = r.spd;
        }
      } else if (activeVar === 'wind' && SalishData.atmo) {
        vecU = new Float32Array(nDisp); vecV = new Float32Array(nDisp);
        spdScale = 6.5; minSpd = 0.4;
        for (let i = 0; i < nDisp; i++) {
          const r = SalishData.computeVec(SalishData.atmo, 'u_wind', 'v_wind', i, currentHour);
          vecU[i] = r.u; vecV[i] = r.v; vals[i] = r.spd;
        }
      } else {
        let hasData = false;
        for (let i = 0; i < nDisp; i++) {
          const v = SalishData.sampleVar(activeVar, i, currentHour);
          vals[i] = v;
          if (i === 0 && Number.isFinite(v)) hasData = true;
        }
        if (!hasData) return;
      }

      lastVecU = vecU;
      lastVecV = vecV;
      lastVals = vals;
      lastSpdScale = spdScale;
      lastMinSpd = minSpd;

      for (let i = 0; i < cells.length; i++) {
        const v = vals[cells[i].sshIdx];
        if (!Number.isFinite(v)) {
          map.setFeatureState({ source: 'salish-h3', id: i }, { color: null });
          continue;
        }
        const rgb = colorFn(v);
        map.setFeatureState(
          { source: 'salish-h3', id: i },
          { color: `rgb(${rgb[0]},${rgb[1]},${rgb[2]})` }
        );
      }

      drawArrows();
    }

    return { init, redraw, setOpacity, getCellCount: () => cells.length };
  };
})();

(function () {
  function latToMercY(lat) {
    return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  }

  window.buildRasterIndex = function (latArr, lngArr, nDisp) {
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (let i = 0; i < nDisp; i++) {
      if (latArr[i] < minLat) minLat = latArr[i]; if (latArr[i] > maxLat) maxLat = latArr[i];
      if (lngArr[i] < minLng) minLng = lngArr[i]; if (lngArr[i] > maxLng) maxLng = lngArr[i];
    }
    const pad = 0.015; minLat -= pad; maxLat += pad; minLng -= pad; maxLng += pad;
    const minMY = latToMercY(minLat), maxMY = latToMercY(maxLat);
    const W = 840, H = 1120;
    const gridIdx = new Int32Array(W * H).fill(-1);
    const bestD2 = new Float32Array(W * H).fill(Infinity);
    const dMYStep = (maxMY - minMY) / (H - 1), dLngStep = (maxLng - minLng) / (W - 1);
    const splatR = 2, maxD2 = 0.000045;

    for (let i = 0; i < nDisp; i++) {
      const cLat = latArr[i], cLng = lngArr[i];
      const py = Math.round((maxMY - latToMercY(cLat)) / dMYStep);
      const px = Math.round((cLng - minLng) / dLngStep);
      const cosLat = Math.cos(cLat * Math.PI / 180);
      for (let dy = -splatR; dy <= splatR; dy++) {
        const y = py + dy; if (y < 0 || y >= H) continue;
        const pLat = (2 * Math.atan(Math.exp(maxMY - y * dMYStep)) - Math.PI / 2) * 180 / Math.PI;
        const dLat = pLat - cLat;
        for (let dx = -splatR; dx <= splatR; dx++) {
          const x = px + dx; if (x < 0 || x >= W) continue;
          const dLng = ((minLng + x * dLngStep) - cLng) * cosLat;
          const d2 = dLat * dLat + dLng * dLng;
          const k = y * W + x;
          if (d2 < bestD2[k] && d2 < maxD2) { bestD2[k] = d2; gridIdx[k] = i; }
        }
      }
    }
    const offCanvas = document.createElement('canvas'); offCanvas.width = W; offCanvas.height = H;
    const offCtx = offCanvas.getContext('2d');
    return { offCanvas, offCtx, imgData: offCtx.createImageData(W, H), gridIdx, minLat, maxLat, minLng, maxLng };
  };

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

  window.RasterOverlay = L.Layer.extend({
    initialize(getParams) { this._getParams = getParams; },
    onAdd(mapInstance) {
      this._map = mapInstance;
      this._canvas = L.DomUtil.create('canvas', 'leaflet-zoom-animated');
      this._canvas.style.pointerEvents = 'none';
      this._canvas.style.opacity = document.getElementById('ssh-opacity').value;
      mapInstance.getPane('overlayPane').appendChild(this._canvas);
      mapInstance.on('move moveend zoomend viewreset resize', this._reset, this);
      mapInstance.on('zoomanim', this._animateZoom, this);
      this._reset();
    },
    onRemove(mapInstance) {
      L.DomUtil.remove(this._canvas);
      mapInstance.off('move moveend zoomend viewreset resize', this._reset, this);
      mapInstance.off('zoomanim', this._animateZoom, this);
    },
    _animateZoom(e) {
      const scale = this._map.getZoomScale(e.zoom);
      const offset = this._map._latLngToNewLayerPoint(this._bounds.getNorthWest(), e.zoom, e.center);
      L.DomUtil.setTransform(this._canvas, offset, scale);
    },
    _reset() {
      const size = this._map.getSize();
      const topLeft = this._map.containerPointToLayerPoint([0, 0]);
      this._bounds = this._map.getBounds();
      this._canvas.width = size.x; this._canvas.height = size.y;
      this._canvas.style.width = size.x + 'px'; this._canvas.style.height = size.y + 'px';
      L.DomUtil.setPosition(this._canvas, topLeft);
      this._ctx = this._canvas.getContext('2d');
      this.redraw();
    },
    setOpacity(val) { if (this._canvas) this._canvas.style.opacity = val; },
    redraw() {
      if (!this._ctx || !this._map) return;
      const ctx = this._ctx, size = this._map.getSize();
      ctx.clearRect(0, 0, size.x, size.y);

      const { activeVar, currentHour, raster, showArrows } = this._getParams();
      const ssh = SalishData.ssh;
      if (!ssh || !raster || activeVar === 'off') return;

      const { offCanvas, offCtx, imgData, gridIdx, minLat, maxLat, minLng, maxLng } = raster;
      const nDisp = ssh.nDisp, data = imgData.data;
      const vals = new Float32Array(nDisp);
      let colorFn = COLOR_FN[activeVar];
      let vecU = null, vecV = null, arrowScale = 12;

      if (activeVar === 'twl' || activeVar === 'tide' || activeVar === 'surge') {
        const vmax = activeVar === 'surge' ? 0.35 : 2.0;
        colorFn = (v) => SalishColors.divergingRGB(v, vmax);
        for (let i = 0; i < nDisp; i++) {
          const r = SalishData.computeSSH(i, currentHour);
          vals[i] = activeVar === 'tide' ? r.tide : (activeVar === 'surge' ? r.surge : r.twl);
        }
      } else if (activeVar === 'uv' && SalishData.uv) {
        vecU = new Float32Array(nDisp); vecV = new Float32Array(nDisp);
        for (let i = 0; i < nDisp; i++) {
          const r = SalishData.computeVec(SalishData.uv, 'u', 'v', i, currentHour);
          vecU[i] = r.u; vecV[i] = r.v; vals[i] = r.spd;
        }
      } else if (activeVar === 'wind' && SalishData.atmo) {
        vecU = new Float32Array(nDisp); vecV = new Float32Array(nDisp); arrowScale = 1.6;
        for (let i = 0; i < nDisp; i++) {
          const r = SalishData.computeVec(SalishData.atmo, 'u_wind', 'v_wind', i, currentHour);
          vecU[i] = r.u; vecV[i] = r.v; vals[i] = r.spd;
        }
      } else {
        let ready = false;
        for (let i = 0; i < nDisp; i++) {
          const v = SalishData.sampleVar(activeVar, i, currentHour);
          vals[i] = v;
          if (i === 0 && Number.isFinite(v)) ready = true;
        }
        if (!ready) return;
      }

      for (let p = 0; p < gridIdx.length; p++) {
        const src = gridIdx[p], off = p * 4;
        if (src === -1) { data[off + 3] = 0; continue; }
        const rgb = colorFn(vals[src]);
        data[off] = rgb[0]; data[off + 1] = rgb[1]; data[off + 2] = rgb[2]; data[off + 3] = 255;
      }
      offCtx.putImageData(imgData, 0, 0);
      const nw = this._map.latLngToContainerPoint([maxLat, minLng]);
      const se = this._map.latLngToContainerPoint([minLat, maxLng]);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(offCanvas, nw.x, nw.y, se.x - nw.x, se.y - nw.y);

      if (showArrows && vecU && vecV) {
        const bounds = this._map.getBounds();
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
        ctx.lineWidth = 1.4;
        const z = this._map.getZoom();
        const step = z >= 10 ? 8 : (z >= 9 ? 16 : 32);
        for (let i = 0; i < nDisp; i += step) {
          const lat = ssh.dispCenterLat[i], lng = ssh.dispCenterLng[i];
          if (!bounds.contains([lat, lng])) continue;
          const spd = vals[i]; if (spd < 0.08) continue;
          const pt = this._map.latLngToContainerPoint([lat, lng]);
          const len = Math.min(22, Math.max(6, spd * arrowScale));
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y);
          ctx.lineTo(pt.x + (vecU[i] / spd) * len, pt.y + (-vecV[i] / spd) * len);
          ctx.stroke();
        }
      }
    }
  });
})();

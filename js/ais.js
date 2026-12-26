window.SalishAIS = {
  meta: null,
  cache: {},
  loading: {},
  enabled: false,
  _canvas: null,
  _ctx: null,
  _map: null,
  _lastMs: NaN,

  async loadMeta() {
    try {
      const base = typeof DATA_BASE !== 'undefined' ? DATA_BASE : '';
      const r = await fetch(`${base}data/ais/ais_meta.json`);
      if (!r.ok) return false;
      this.meta = await r.json();
      return true;
    } catch (e) { return false; }
  },

  async ensureMonth(tag) {
    if (this.cache[tag] || this.loading[tag]) return;
    if (!this.meta || !this.meta.months.includes(tag)) return;
    this.loading[tag] = true;
    try {
      const base = typeof DATA_BASE !== 'undefined' ? DATA_BASE : '';
      const r = await fetch(`${base}data/ais/ais_${tag}.bin`);
      if (!r.ok) return;
      const buf = await r.arrayBuffer();
      const dv = new DataView(buf);
      const ts0 = dv.getInt32(4, true);
      const nHours = dv.getUint32(8, true);
      const offsets = new Uint32Array(buf, 12, nHours + 1);
      const dataStart = 12 + (nHours + 1) * 4;
      this.cache[tag] = { ts0, nHours, offsets, buf, dataStart };
      this.redraw();
    } catch (e) {}
    finally { delete this.loading[tag]; }
  },

  vesselColor(type) {
    if (type >= 70 && type <= 79) return '#f59e0b'; // Cargo
    if (type >= 80 && type <= 89) return '#ef4444'; // Tanker
    if (type >= 60 && type <= 69) return '#38bdf8'; // Passenger / Ferry
    if (type === 30)              return '#4ade80'; // Fishing
    if (type === 31 || type === 32 || type === 52) return '#c084fc'; // Tug / Towing
    return '#e2e8f0';                               // Other / Pleasure
  },

  attach(map) {
    this._map = map;
    this._canvas = document.createElement('canvas');
    this._canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;';
    map.getContainer().appendChild(this._canvas);
    this._ctx = this._canvas.getContext('2d');

    const resize = () => {
      const rect = map.getContainer().getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      this._canvas.width = Math.max(1, Math.round(rect.width * dpr));
      this._canvas.height = Math.max(1, Math.round(rect.height * dpr));
      this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.redraw();
    };
    map.on('move', () => this.redraw());
    map.on('zoom', () => this.redraw());
    map.on('resize', resize);
    resize();
  },

  redraw(currentIsoMs) {
    if (!this._ctx || !this._map) return;
    const rect = this._map.getContainer().getBoundingClientRect();
    const ctx = this._ctx;
    ctx.clearRect(0, 0, rect.width, rect.height);
    if (!this.enabled || !this.meta) return;

    const ms = (typeof currentIsoMs === 'number') ? currentIsoMs : this._lastMs;
    if (!Number.isFinite(ms)) return;
    this._lastMs = ms;

    const d = new Date(ms);
    const tag = `${d.getUTCFullYear()}_${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const m = this.cache[tag];
    if (!m) { this.ensureMonth(tag); return; }

    const tsSec = Math.floor(ms / 1000);
    const hIdx = Math.floor((tsSec - m.ts0) / 3600);
    if (hIdx < 0 || hIdx >= m.nHours) return;

    const iStart = m.offsets[hIdx];
    const iEnd = m.offsets[hIdx + 1];
    const dv = new DataView(m.buf);
    const { lat_min, lat_max, lon_min, lon_max } = this.meta;
    const dLat = lat_max - lat_min, dLon = lon_max - lon_min;
    const r = this._map.getZoom() >= 10 ? 5.5 : 4;

    for (let i = iStart; i < iEnd; i++) {
      const off = m.dataStart + i * 8;
      const lat = lat_min + (dv.getUint16(off, true) / 65535) * dLat;
      const lon = lon_min + (dv.getUint16(off + 2, true) / 65535) * dLon;
      const pt = this._map.project([lon, lat]);
      if (pt.x < -10 || pt.x > rect.width + 10 || pt.y < -10 || pt.y > rect.height + 10) continue;

      const cogRad = ((dv.getUint8(off + 4) / 255) * 360 - 90) * Math.PI / 180;
      const type = dv.getUint8(off + 6);

      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(cogRad);
      ctx.beginPath();
      ctx.moveTo(r * 1.4, 0);
      ctx.lineTo(-r, -r * 0.75);
      ctx.lineTo(-r, r * 0.75);
      ctx.closePath();
      ctx.fillStyle = this.vesselColor(type);
      ctx.fill();
      ctx.strokeStyle = 'rgba(15,23,42,0.7)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
    }
  }
};

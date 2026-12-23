const DATA_BASE = ''; // Local: '' | Cloudflare R2 later: 'https://your-r2-domain.com/'

window.SalishData = {
  ssh: null, uv: null, ts: null, bio: null, chem: null, atmo: null, stations: [],

  async tryBuf(url) {
    const r = await fetch(DATA_BASE + url);
    return r.ok ? r.arrayBuffer() : null;
  },

  async loadGroup(dir, metaFile, vars) {
    try {
      const meta = await fetch(`${DATA_BASE}${dir}/${metaFile}`).then((r) => (r.ok ? r.json() : null));
      if (!meta) return null;
      const out = { meta };
      await Promise.all(vars.map(async (v) => {
        const [mB, moB, sB, cB] = await Promise.all([
          this.tryBuf(`${dir}/${v}_mean.f32`),
          this.tryBuf(`${dir}/${v}_modes.i8`),
          this.tryBuf(`${dir}/${v}_scales.f32`),
          this.tryBuf(`${dir}/${v}_coeffs.f32`)
        ]);
        if (mB && moB && sB && cB) {
          out[v] = {
            mean: new Float32Array(mB),
            modes: new Int8Array(moB),
            scales: new Float32Array(sB),
            coeffs: new Float32Array(cB)
          };
        }
      }));
      return out;
    } catch (e) { return null; }
  },

  computeSSH(srcIdx, t) {
    const { meta, surgeMean, surgeModes, surgeScales, surgeCoeffs, harmCoeffs } = this.ssh;
    const nHex = meta.n_hex, nModes = meta.n_modes, periods = meta.periods_h;
    const tt = Math.min(t, meta.n_times - 1);
    let tide = harmCoeffs[srcIdx];
    for (let p = 0; p < periods.length; p++) {
      const w = (2 * Math.PI) / periods[p];
      tide += Math.cos(w * tt) * harmCoeffs[(1 + 2 * p) * nHex + srcIdx];
      tide += Math.sin(w * tt) * harmCoeffs[(2 + 2 * p) * nHex + srcIdx];
    }
    let surge = surgeMean[srcIdx];
    const off = tt * nModes;
    for (let m = 0; m < nModes; m++) {
      surge += surgeCoeffs[off + m] * (surgeModes[m * nHex + srcIdx] * surgeScales[m]);
    }
    return { tide, surge, twl: tide + surge };
  },

  computeScalar(pod, meta, srcIdx, t) {
    const nHex = meta.n_hex, nModes = meta.n_modes;
    const off = Math.min(t, meta.n_times - 1) * nModes;
    let val = pod.mean[srcIdx];
    for (let m = 0; m < nModes; m++) {
      val += pod.coeffs[off + m] * (pod.modes[m * nHex + srcIdx] * pod.scales[m]);
    }
    return val;
  },

  computeVec(group, uKey, vKey, srcIdx, t) {
    const u = this.computeScalar(group[uKey], group.meta, srcIdx, t);
    const v = this.computeScalar(group[vKey], group.meta, srcIdx, t);
    return { u, v, spd: Math.hypot(u, v) };
  },

  sampleVar(activeVar, srcIdx, t) {
    if (activeVar === 'uv' && this.uv) return this.computeVec(this.uv, 'u', 'v', srcIdx, t).spd;
    if (activeVar === 'wind' && this.atmo) return this.computeVec(this.atmo, 'u_wind', 'v_wind', srcIdx, t).spd;
    if ((activeVar === 'temp' || activeVar === 'sal') && this.ts) return this.computeScalar(this.ts[activeVar], this.ts.meta, srcIdx, t);
    if (this.bio && this.bio[activeVar]) return this.computeScalar(this.bio[activeVar], this.bio.meta, srcIdx, t);
    if (this.chem && this.chem[activeVar]) return this.computeScalar(this.chem[activeVar], this.chem.meta, srcIdx, t);
    if (this.atmo && this.atmo[activeVar]) {
      const raw = this.computeScalar(this.atmo[activeVar], this.atmo.meta, srcIdx, t);
      if (activeVar === 'atmpres') return raw / 100.0;   // Pa -> hPa
      if (activeVar === 'tair') return raw - 273.15;     // K -> °C
      return raw;
    }
    return NaN;
  },

  async loadSSH() {
    const [meta, latBuf, lngBuf, meanBuf, modesBuf, scalesBuf, coeffsBuf, harmBuf] = await Promise.all([
      fetch(`${DATA_BASE}data/ssh/ssh_meta.json`).then((r) => { if (!r.ok) throw new Error('ssh_meta.json'); return r.json(); }),
      this.tryBuf('data/ssh/water_lat.f32'),
      this.tryBuf('data/ssh/water_lng.f32'),
      this.tryBuf('data/ssh/surge_mean.f32'),
      this.tryBuf('data/ssh/surge_modes.i8'),
      this.tryBuf('data/ssh/surge_scales.f32'),
      this.tryBuf('data/ssh/surge_coeffs.f32'),
      this.tryBuf('data/ssh/tide_harmonics.f32')
    ]);
    const dispCenterLat = new Float32Array(latBuf);
    const dispCenterLng = new Float32Array(lngBuf);
    this.ssh = {
      meta, nDisp: dispCenterLat.length, dispCenterLat, dispCenterLng,
      surgeMean: new Float32Array(meanBuf), surgeModes: new Int8Array(modesBuf),
      surgeScales: new Float32Array(scalesBuf), surgeCoeffs: new Float32Array(coeffsBuf),
      harmCoeffs: new Float32Array(harmBuf)
    };
    return this.ssh;
  }
};

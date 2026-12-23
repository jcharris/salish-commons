window.SalishChart = {
  tsLastStartH: 0,
  tsLastEndH: 0,
  windowDays: 7,

  draw(selectedHexIdx, selectedStation, activeVar, currentHour) {
    const tsCard = document.getElementById('ts-card');
    const ssh = SalishData.ssh;
    if (!ssh || selectedHexIdx === -1 || !tsCard.classList.contains('open')) return;

    const tsCanvas = document.getElementById('ts-canvas');
    const ctx = tsCanvas.getContext('2d');
    const tsTitle = document.getElementById('ts-title');
    const tsSub = document.getElementById('ts-sub');
    const tsLegend = document.getElementById('ts-legend');

    const halfH = Math.floor((this.windowDays * 24) / 2);
    const startH = Math.max(0, currentHour - halfH);
    const endH = Math.min(ssh.meta.n_times - 1, startH + this.windowDays * 24);
    this.tsLastStartH = startH;
    this.tsLastEndH = endH;
    const n = endH - startH + 1;

    const W = tsCanvas.width, H = tsCanvas.height;
    const padL = 70, padR = 18, padT = 22, padB = 34;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const xOf = (idx) => padL + (idx / Math.max(1, n - 1)) * plotW;

    ctx.clearRect(0, 0, W, H);

    /* All non-SSH single-series variables (UV, T/S, Bio, Chem, Atmo) */
    if (activeVar !== 'twl' && activeVar !== 'tide' && activeVar !== 'surge' && activeVar !== 'off') {
      const cfg = SalishColors.LEGEND_META[activeVar];
      const vals = new Float32Array(n);
      let yMin = Infinity, yMax = -Infinity;
      for (let i = 0; i < n; i++) {
        const v = SalishData.sampleVar(activeVar, selectedHexIdx, startH + i);
        vals[i] = v;
        if (Number.isFinite(v)) { if (v < yMin) yMin = v; if (v > yMax) yMax = v; }
      }
      if (!Number.isFinite(yMin)) return;
      const padY = Math.max(0.1, (yMax - yMin) * 0.14);
      yMin -= padY; yMax += padY;
      const yOf = (val) => padT + (1 - (val - yMin) / (yMax - yMin)) * plotH;

      ctx.fillStyle = '#94a3b8'; ctx.font = '22px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(`${yMax.toFixed(1)}`, padL - 10, padT + 4);
      ctx.fillText(`${yMin.toFixed(1)}`, padL - 10, H - padB - 4);

      ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 3.2; ctx.beginPath();
      for (let i = 0; i < n; i++) {
        if (!Number.isFinite(vals[i])) continue;
        if (i === 0) ctx.moveTo(xOf(i), yOf(vals[i])); else ctx.lineTo(xOf(i), yOf(vals[i]));
      }
      ctx.stroke();

      const cx = xOf(currentHour - startH);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, H - padB); ctx.stroke();

      const lat = ssh.dispCenterLat[selectedHexIdx].toFixed(3);
      const lng = Math.abs(ssh.dispCenterLng[selectedHexIdx]).toFixed(3);
      const vNow = vals[Math.max(0, Math.min(n - 1, currentHour - startH))];
      tsTitle.textContent = selectedStation
        ? `${selectedStation.name} — ${cfg.title}`
        : `${cfg.title} — ${lat}°N, ${lng}°W`;
      tsSub.textContent = `Current: ${Number.isFinite(vNow) ? vNow.toFixed(2) : '—'} ${cfg.unit}${selectedStation ? ' (no obs gauge for this variable)' : ''}`;
      tsLegend.innerHTML = `<span><i class="ts-dot" style="background:#38bdf8"></i>${cfg.title}</span>`;
      return;
    }

    /* SSH mode (Total, Tide, Surge + Observed Tide Gauge) */
    tsLegend.innerHTML =
      '<span><i class="ts-dot" style="background:#f8fafc"></i>Modeled Total</span>' +
      '<span><i class="ts-dot" style="background:#38bdf8"></i>Tide</span>' +
      '<span><i class="ts-dot" style="background:#f59e0b"></i>Surge</span>' +
      '<span id="ts-obs-legend" style="display:none"><i class="ts-dot" style="background:#4ade80"></i>Observed Gauge (mean-aligned)</span>';

    const twlArr = new Float32Array(n), tideArr = new Float32Array(n), surgeArr = new Float32Array(n);
    let yMin = Infinity, yMax = -Infinity;
    for (let i = 0; i < n; i++) {
      const v = SalishData.computeSSH(selectedHexIdx, startH + i);
      twlArr[i] = v.twl; tideArr[i] = v.tide; surgeArr[i] = v.surge;
      if (v.twl < yMin) yMin = v.twl; if (v.twl > yMax) yMax = v.twl;
      if (v.surge < yMin) yMin = v.surge; if (v.surge > yMax) yMax = v.surge;
    }

    let obsAligned = null, rmseCm = null;
    if (selectedStation && selectedStation.obsArr) {
      const obs = selectedStation.obsArr;
      let sumO = 0, sumM = 0, cnt = 0;
      for (let i = 0; i < n; i++) {
        const ov = obs[startH + i];
        if (Number.isFinite(ov)) { sumO += ov; sumM += twlArr[i]; cnt++; }
      }
      if (cnt > 0) {
        const shift = (sumM / cnt) - (sumO / cnt);
        obsAligned = new Float32Array(n);
        let se = 0;
        for (let i = 0; i < n; i++) {
          const ov = obs[startH + i];
          if (Number.isFinite(ov)) {
            const av = ov + shift; obsAligned[i] = av;
            se += (av - twlArr[i]) ** 2;
            if (av < yMin) yMin = av; if (av > yMax) yMax = av;
          } else obsAligned[i] = NaN;
        }
        rmseCm = Math.sqrt(se / cnt) * 100;
      }
    }
    const obsLeg = document.getElementById('ts-obs-legend');
    if (obsLeg) obsLeg.style.display = obsAligned ? 'inline' : 'none';

    const padY = Math.max(0.15, (yMax - yMin) * 0.12);
    yMin -= padY; yMax += padY;
    const yOf = (val) => padT + (1 - (val - yMin) / (yMax - yMin)) * plotH;

    if (yMin < 0 && yMax > 0) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)'; ctx.lineWidth = 1.8; ctx.setLineDash([7, 7]);
      ctx.beginPath(); ctx.moveTo(padL, yOf(0)); ctx.lineTo(W - padR, yOf(0)); ctx.stroke(); ctx.setLineDash([]);
    }

    ctx.fillStyle = '#94a3b8'; ctx.font = '22px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText(`${yMax.toFixed(1)}m`, padL - 10, padT + 4);
    if (yMin < 0 && yMax > 0) ctx.fillText('0.0m', padL - 10, yOf(0));
    ctx.fillText(`${yMin.toFixed(1)}m`, padL - 10, H - padB - 4);

    function stroke(arr, color, width, dash = []) {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.beginPath();
      let started = false;
      for (let i = 0; i < n; i++) {
        const val = arr[i];
        if (!Number.isFinite(val)) { started = false; continue; }
        if (!started) { ctx.moveTo(xOf(i), yOf(val)); started = true; }
        else ctx.lineTo(xOf(i), yOf(val));
      }
      ctx.stroke(); ctx.setLineDash([]);
    }

    stroke(tideArr, '#38bdf8', 2.4);
    stroke(surgeArr, '#f59e0b', 3.0);
    stroke(twlArr, '#f8fafc', 3.2);
    if (obsAligned) stroke(obsAligned, '#4ade80', 2.8, [8, 6]);

    const cx = xOf(currentHour - startH);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, H - padB); ctx.stroke();

    const vNow = SalishData.computeSSH(selectedHexIdx, currentHour);
    if (selectedStation) {
      tsTitle.textContent = `${selectedStation.name} (${selectedStation.agency} ${selectedStation.id})`;
      const rmseStr = rmseCm !== null ? ` • RMSE ${rmseCm.toFixed(1)} cm` : '';
      tsSub.textContent = `Modeled ${vNow.twl >= 0 ? '+' : ''}${vNow.twl.toFixed(2)} m • Surge ${vNow.surge >= 0 ? '+' : ''}${vNow.surge.toFixed(2)} m${rmseStr}`;
    } else {
      const lat = ssh.dispCenterLat[selectedHexIdx].toFixed(3);
      const lng = Math.abs(ssh.dispCenterLng[selectedHexIdx]).toFixed(3);
      tsTitle.textContent = `${lat}°N, ${lng}°W`;
      tsSub.textContent = `Total ${vNow.twl >= 0 ? '+' : ''}${vNow.twl.toFixed(2)} m • Tide ${vNow.tide >= 0 ? '+' : ''}${vNow.tide.toFixed(2)} m • Surge ${vNow.surge >= 0 ? '+' : ''}${vNow.surge.toFixed(2)} m`;
    }
  }
};

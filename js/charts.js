(() => {
  function drawLineChart(canvas, points, options = {}) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 320;
    const cssH = canvas.clientHeight || 180;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pad = { top: 16, right: 12, bottom: 28, left: 36 };
    const w = cssW - pad.left - pad.right;
    const h = cssH - pad.top - pad.bottom;

    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = "#fffdf8";
    ctx.fillRect(0, 0, cssW, cssH);

    const values = points.map((p) => Number(p.value)).filter((n) => Number.isFinite(n));
    if (!points.length || !values.length) {
      ctx.fillStyle = "#5c635c";
      ctx.font = "600 13px Manrope, sans-serif";
      ctx.fillText(options.emptyText || "Sem dados ainda", pad.left, cssH / 2);
      return;
    }

    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) {
      min = Math.max(0, min - 1);
      max = max + 1;
    }
    const span = max - min;

    ctx.strokeStyle = "#d7d0c4";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i += 1) {
      const y = pad.top + (h * i) / 3;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + w, y);
      ctx.stroke();
      const label = (max - (span * i) / 3).toFixed(options.decimals ?? 0);
      ctx.fillStyle = "#5c635c";
      ctx.font = "600 10px Manrope, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(label, pad.left - 6, y + 3);
    }

    const xAt = (i) => pad.left + (points.length === 1 ? w / 2 : (w * i) / (points.length - 1));
    const yAt = (v) => pad.top + h - ((v - min) / span) * h;

    ctx.beginPath();
    points.forEach((p, i) => {
      const x = xAt(i);
      const y = yAt(Number(p.value));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = options.color || "#c45c26";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    points.forEach((p, i) => {
      const x = xAt(i);
      const y = yAt(Number(p.value));
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = options.color || "#c45c26";
      ctx.fill();
      ctx.fillStyle = "#5c635c";
      ctx.font = "600 10px Manrope, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(p.label || "", x, cssH - 8);
    });
  }

  window.TreinoCharts = { drawLineChart };
})();

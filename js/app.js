(() => {
  const STORAGE_KEY = "treino-hipertrofia-v1";
  const { workouts, weekdayMap, seedSessions, rules, profile } = window.TreinoData;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const state = loadState();
  let view = "home";
  let draft = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!parsed.sessions?.length) {
          parsed.sessions = structuredClone(seedSessions);
        }
        return parsed;
      }
    } catch {
      /* ignore corrupt storage */
    }
    return {
      sessions: structuredClone(seedSessions),
      sheetsUrl: "",
    };
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function todayISO() {
    const d = new Date();
    const off = d.getTimezoneOffset();
    const local = new Date(d.getTime() - off * 60000);
    return local.toISOString().slice(0, 10);
  }

  function formatDate(iso) {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  }

  function suggestedWorkoutId() {
    const last = [...state.sessions].sort((a, b) => `${a.date}${a.id}`.localeCompare(`${b.date}${b.id}`)).at(-1);
    const order = ["A1", "B1", "C1", "D1", "E1", "F1"];
    if (last?.workoutId) {
      const i = order.indexOf(last.workoutId);
      return order[(i + 1) % order.length];
    }
    return weekdayMap[new Date().getDay()] || "A1";
  }

  function lastForExercise(workoutId, exerciseId) {
    const sessions = state.sessions
      .filter((s) => s.workoutId === workoutId)
      .sort((a, b) => b.date.localeCompare(a.date));
    for (const s of sessions) {
      const hit = s.exercises.find((e) => e.exerciseId === exerciseId);
      if (hit) return { session: s, exercise: hit };
    }
    return null;
  }

  function parseRepRange(range) {
    const m = String(range).match(/(\d+)\s*[–-]\s*(\d+)/);
    if (!m) return { min: 8, max: 12 };
    return { min: Number(m[1]), max: Number(m[2]) };
  }

  function emptyDraft(workoutId) {
    const w = workouts[workoutId];
    return {
      id: `draft-${Date.now()}`,
      date: todayISO(),
      workoutId,
      startedAt: Date.now(),
      durationMin: "",
      effort: 7,
      notes: "",
      exercises: w.exercises.map((ex) => {
        const prev = lastForExercise(workoutId, ex.id);
        const loadKg = prev?.exercise.loadKg ?? "";
        const loadLabel = prev?.exercise.loadLabel ?? "";
        return {
          exerciseId: ex.id,
          name: ex.name,
          setsPlanned: ex.sets,
          repsRange: ex.reps,
          type: ex.type,
          note: ex.note,
          loadKg,
          loadLabel: loadLabel || (loadKg !== "" ? `${loadKg} kg` : ""),
          sets: Array.from({ length: ex.sets }, () => ""),
          decision: "",
        };
      }),
    };
  }

  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function setView(next) {
    view = next;
    $$(".nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function completedSetsCount(sessionLike) {
    return sessionLike.exercises.reduce(
      (acc, ex) => acc + ex.sets.filter((r) => String(r).trim() !== "").length,
      0
    );
  }

  function plannedSetsCount(workoutId) {
    return workouts[workoutId].totalSets;
  }

  function render() {
    const root = $("#view");
    if (view === "home") root.innerHTML = renderHome();
    if (view === "session") root.innerHTML = renderSession();
    if (view === "history") root.innerHTML = renderHistory();
    if (view === "export") root.innerHTML = renderExport();
    bindView();
  }

  function renderHome() {
    const nextId = suggestedWorkoutId();
    const next = workouts[nextId];
    const last = [...state.sessions].sort((a, b) => b.date.localeCompare(a.date))[0];
    const dayHint = weekdayMap[new Date().getDay()];
    return `
      <section class="card stack">
        <p class="eyebrow">Próximo da sequência</p>
        <h2>${next.name}</h2>
        <p class="muted">${next.focus} · ${next.totalSets} séries</p>
        ${next.caution ? `<p class="chip warn">${next.caution}</p>` : ""}
        <button class="btn btn-primary btn-block" data-action="start" data-id="${next.id}">Começar ${next.id}</button>
      </section>

      <section class="card stack">
        <p class="eyebrow">Escolher treino</p>
        <div class="workout-grid">
          ${Object.values(workouts)
            .map(
              (w) => `
            <button class="workout-pick ${w.id === nextId ? "active" : ""}" data-action="start" data-id="${w.id}">
              ${w.id}
              <small>${w.focus.split(" ")[0]}</small>
            </button>`
            )
            .join("")}
        </div>
        <p class="muted">Hoje o calendário sugere ${dayHint || "descanso"}. A sequência automática segue o último treino registrado.</p>
      </section>

      <section class="card stack">
        <p class="eyebrow">Última sessão</p>
        ${
          last
            ? `<h3>${workouts[last.workoutId].name}</h3>
               <p class="muted">${formatDate(last.date)} · ${last.durationMin || "—"} min · esforço ${last.effort || "—"}/10</p>
               <p>${last.notes || "Sem observações."}</p>`
            : `<p class="muted">Nenhuma sessão ainda.</p>`
        }
      </section>

      <section class="card">
        <p class="eyebrow">Perfil</p>
        <h3>${profile.goal}</h3>
        <p class="muted">${profile.heightM} m · ${profile.weightKg} kg · ${profile.split}</p>
        <ul class="rules muted">
          ${rules.map((r) => `<li>${r}</li>`).join("")}
        </ul>
      </section>
    `;
  }

  function renderSession() {
    if (!draft) {
      return `
        <section class="card stack">
          <h2>Nenhuma sessão aberta</h2>
          <button class="btn btn-primary" data-action="goto-home">Voltar ao início</button>
        </section>`;
    }

    const w = workouts[draft.workoutId];
    const done = completedSetsCount(draft);
    const total = plannedSetsCount(draft.workoutId);
    const pct = Math.min(100, Math.round((done / total) * 100));

    return `
      <section class="card stack">
        <div class="row wrap" style="justify-content:space-between">
          <div>
            <p class="eyebrow">Sessão ao vivo</p>
            <h2>${w.name}</h2>
          </div>
          <span class="chip">${done}/${total} séries</span>
        </div>
        <div class="progress-bar"><span style="width:${pct}%"></span></div>
        <div class="grid-2">
          <div class="field">
            <label>Data</label>
            <input type="date" id="session-date" value="${draft.date}">
          </div>
          <div class="field">
            <label>Esforço (1–10)</label>
            <input type="number" id="session-effort" min="1" max="10" step="1" value="${draft.effort}">
          </div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label>Duração (min)</label>
            <input type="number" id="session-duration" min="1" step="1" value="${draft.durationMin}" placeholder="80">
          </div>
          <div class="field">
            <label>Ação</label>
            <button class="btn btn-secondary btn-block" data-action="cancel-session">Cancelar</button>
          </div>
        </div>
        ${w.caution ? `<p class="chip warn">${w.caution}</p>` : ""}
      </section>

      ${draft.exercises
        .map((ex, idx) => {
          const prev = lastForExercise(draft.workoutId, ex.exerciseId);
          const prevText = prev
            ? `Última (${formatDate(prev.session.date)}): ${prev.exercise.loadLabel || prev.exercise.loadKg + " kg"} · ${prev.exercise.sets.join(" / ")}`
            : "Sem histórico — baseline: 1ª série no início/meio da faixa, 1–2 reps de reserva.";
          const { max } = parseRepRange(ex.repsRange);
          return `
          <section class="card exercise" data-ex-index="${idx}">
            <div class="exercise-head">
              <div>
                <p class="eyebrow">Exercício ${idx + 1}</p>
                <h3>${ex.name}</h3>
                <p class="muted">${ex.setsPlanned}×${ex.repsRange} · ${ex.type === "compound" ? "composto ~2–3 min" : "isolador ~60–90 s"}</p>
              </div>
              <div class="meta">${ex.note || ""}</div>
            </div>
            <div class="prev">${prevText}${prev?.exercise.decision ? `<br><strong>Alvo:</strong> ${prev.exercise.decision}` : ""}</div>
            <div class="field">
              <label>Carga</label>
              <div class="stepper">
                <button class="btn-icon" data-action="bump-load" data-ex="${idx}" data-delta="-1">−</button>
                <input type="number" inputmode="decimal" data-field="loadKg" data-ex="${idx}" value="${ex.loadKg}" step="0.1" placeholder="kg">
                <button class="btn-icon" data-action="bump-load" data-ex="${idx}" data-delta="1">+</button>
              </div>
            </div>
            <div class="field">
              <label>Rótulo da carga (como aparece no diário)</label>
              <input type="text" data-field="loadLabel" data-ex="${idx}" value="${ex.loadLabel || ""}" placeholder="ex.: 30 kg/lado">
            </div>
            <div class="sets">
              ${ex.sets
                .map(
                  (reps, sIdx) => `
                <div class="set-row">
                  <div class="set-label">S${sIdx + 1}</div>
                  <div class="stepper">
                    <button class="btn-icon" data-action="bump-reps" data-ex="${idx}" data-set="${sIdx}" data-delta="-1">−</button>
                    <input class="reps-cell" type="number" inputmode="numeric" data-field="reps" data-ex="${idx}" data-set="${sIdx}" value="${reps}" min="0" max="50" placeholder="${max}">
                    <button class="btn-icon" data-action="bump-reps" data-ex="${idx}" data-set="${sIdx}" data-delta="1">+</button>
                  </div>
                </div>`
                )
                .join("")}
            </div>
          </section>`;
        })
        .join("")}

      <section class="card stack">
        <div class="field">
          <label>Observações da sessão</label>
          <textarea id="session-notes" placeholder="Recuperação, dor, execução, ajustes...">${draft.notes || ""}</textarea>
        </div>
        <button class="btn btn-primary btn-block" data-action="finish-session">Salvar sessão</button>
      </section>
    `;
  }

  function renderHistory() {
    const sessions = [...state.sessions].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    return `
      <section class="card">
        <p class="eyebrow">Histórico</p>
        <h2>${sessions.length} sessões</h2>
        <div>
          ${
            sessions.length
              ? sessions
                  .map((s) => {
                    const w = workouts[s.workoutId];
                    const sets = completedSetsCount(s);
                    return `
                    <article class="history-item">
                      <div class="row wrap" style="justify-content:space-between">
                        <strong>${w.name}</strong>
                        <span class="chip">${formatDate(s.date)}</span>
                      </div>
                      <p class="muted">${s.durationMin || "—"} min · esforço ${s.effort || "—"}/10 · ${sets} séries</p>
                      <p>${s.notes || ""}</p>
                      <details>
                        <summary>Ver exercícios</summary>
                        <ul>
                          ${s.exercises
                            .map(
                              (e) =>
                                `<li><strong>${e.name}</strong>: ${e.loadLabel || e.loadKg + " kg"} · ${e.sets.join(" / ")}${e.decision ? ` — ${e.decision}` : ""}</li>`
                            )
                            .join("")}
                        </ul>
                      </details>
                    </article>`;
                  })
                  .join("")
              : `<p class="muted">Nada registrado ainda.</p>`
          }
        </div>
      </section>
    `;
  }

  function renderExport() {
    return `
      <section class="card stack">
        <p class="eyebrow">Sheets / backup</p>
        <h2>Exportar</h2>
        <p class="muted">Gera CSV no formato do diário (Data, Treino, Exercício, Séries, Observações) para colar no Google Sheets.</p>
        <div class="field">
          <label>Link do Google Sheets (opcional)</label>
          <input type="url" id="sheets-url" value="${state.sheetsUrl || ""}" placeholder="https://docs.google.com/spreadsheets/d/...">
        </div>
        <button class="btn btn-secondary btn-block" data-action="save-sheets-url">Guardar link</button>
        <button class="btn btn-primary btn-block" data-action="export-csv">Baixar CSV</button>
        <button class="btn btn-ghost btn-block" data-action="copy-csv">Copiar CSV</button>
        <button class="btn btn-ghost btn-block" data-action="export-json">Baixar JSON</button>
      </section>
      <section class="card stack">
        <p class="eyebrow">Atenção</p>
        <p class="muted">A sincronização automática com o Drive depende do conector Google nesta conversa e do link da planilha. Enquanto isso, use o CSV.</p>
      </section>
    `;
  }

  function syncDraftMetaFromDom() {
    if (!draft) return;
    const date = $("#session-date")?.value;
    const effort = $("#session-effort")?.value;
    const duration = $("#session-duration")?.value;
    const notes = $("#session-notes")?.value;
    if (date) draft.date = date;
    if (effort !== undefined && effort !== null && effort !== "") draft.effort = Number(effort);
    if (duration !== undefined) draft.durationMin = duration === "" ? "" : Number(duration);
    if (notes !== undefined) draft.notes = notes;
  }

  function decideLoad(ex) {
    const filled = ex.sets.map((r) => Number(r)).filter((n) => Number.isFinite(n) && n > 0);
    if (!filled.length) return "Sem dados suficientes.";
    const { max } = parseRepRange(ex.repsRange);
    const hitTop = filled.length === ex.setsPlanned && filled.every((n) => n >= max);
    if (hitTop) return `Topo da faixa (${max}) em todas as séries. Na próxima, considerar menor incremento de carga.`;
    return `Manter carga. Buscar ${Array(ex.setsPlanned).fill(max).join(" / ")} antes de subir.`;
  }

  function finishSession() {
    syncDraftMetaFromDom();
    const incomplete = draft.exercises.some((ex) => ex.sets.some((r) => String(r).trim() === ""));
    if (incomplete && !confirm("Há séries em branco. Salvar mesmo assim?")) return;

    const session = {
      id: `sess-${draft.date}-${draft.workoutId}-${Date.now()}`,
      date: draft.date,
      workoutId: draft.workoutId,
      durationMin: draft.durationMin === "" ? null : Number(draft.durationMin),
      effort: Number(draft.effort) || null,
      notes: draft.notes || "",
      exercises: draft.exercises.map((ex) => ({
        exerciseId: ex.exerciseId,
        name: ex.name,
        loadLabel: ex.loadLabel || (ex.loadKg !== "" ? `${ex.loadKg} kg` : ""),
        loadKg: ex.loadKg === "" ? null : Number(ex.loadKg),
        sets: ex.sets.map((r) => (String(r).trim() === "" ? null : Number(r))),
        decision: decideLoad(ex),
      })),
    };

    state.sessions.push(session);
    saveState();
    draft = null;
    toast("Sessão salva");
    setView("history");
  }

  function toCSV() {
    const header = [
      "Data",
      "Treino",
      "Exercício",
      "Série 1 (kg x reps)",
      "Série 2 (kg x reps)",
      "Série 3 (kg x reps)",
      "Série 4 (kg x reps)",
      "RIR final",
      "Descanso (s)",
      "Observações",
    ];
    const rows = [header];
    const sessions = [...state.sessions].sort((a, b) => a.date.localeCompare(b.date));
    for (const s of sessions) {
      const w = workouts[s.workoutId];
      s.exercises.forEach((ex, i) => {
        const label = ex.loadLabel || (ex.loadKg != null ? `${ex.loadKg} kg` : "");
        const cells = [1, 2, 3, 4].map((n) => {
          const reps = ex.sets[n - 1];
          if (reps == null || reps === "") return "";
          return `${label} × ${reps}`.replace(/^ × /, "");
        });
        const obs =
          i === 0
            ? `Sessão: ${s.durationMin ?? "—"} min; esforço ${s.effort ?? "—"}/10. ${s.notes || ""} ${ex.decision || ""}`.trim()
            : ex.decision || "";
        rows.push([
          formatDate(s.date),
          w.name,
          ex.name,
          cells[0],
          cells[1],
          cells[2],
          cells[3],
          "",
          "",
          obs,
        ]);
      });
    }
    return rows
      .map((r) => r.map((c) => `"${String(c ?? "").replaceAll('"', '""')}"`).join(","))
      .join("\n");
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function bindView() {
    $$("[data-action]").forEach((el) => {
      el.addEventListener("click", onAction);
    });

    $$("input[data-field], textarea, #session-date, #session-effort, #session-duration, #session-notes").forEach((el) => {
      el.addEventListener("input", onInput);
      el.addEventListener("change", onInput);
    });
  }

  function onInput(e) {
    const el = e.target;
    if (!draft) return;

    if (el.id === "session-date") draft.date = el.value;
    if (el.id === "session-effort") draft.effort = Number(el.value);
    if (el.id === "session-duration") draft.durationMin = el.value === "" ? "" : Number(el.value);
    if (el.id === "session-notes") draft.notes = el.value;

    const exIdx = el.dataset.ex;
    if (exIdx == null) return;
    const ex = draft.exercises[Number(exIdx)];
    if (!ex) return;

    if (el.dataset.field === "loadKg") {
      ex.loadKg = el.value === "" ? "" : Number(el.value);
      if (!ex.loadLabel || /kg$/i.test(ex.loadLabel) || ex.loadLabel === "") {
        ex.loadLabel = ex.loadKg === "" ? "" : `${ex.loadKg} kg`;
        const labelInput = $(`input[data-field="loadLabel"][data-ex="${exIdx}"]`);
        if (labelInput && (!labelInput.value || /kg$/i.test(labelInput.value))) {
          labelInput.value = ex.loadLabel;
        }
      }
    }
    if (el.dataset.field === "loadLabel") ex.loadLabel = el.value;
    if (el.dataset.field === "reps") {
      const sIdx = Number(el.dataset.set);
      ex.sets[sIdx] = el.value === "" ? "" : Number(el.value);
    }
  }

  function onAction(e) {
    const btn = e.currentTarget;
    const action = btn.dataset.action;

    if (action === "start") {
      draft = emptyDraft(btn.dataset.id);
      setView("session");
      toast(`${workouts[btn.dataset.id].name} iniciado`);
      return;
    }
    if (action === "goto-home") {
      setView("home");
      return;
    }
    if (action === "cancel-session") {
      if (confirm("Cancelar esta sessão sem salvar?")) {
        draft = null;
        setView("home");
      }
      return;
    }
    if (action === "finish-session") {
      finishSession();
      return;
    }
    if (action === "bump-load") {
      const idx = Number(btn.dataset.ex);
      const ex = draft.exercises[idx];
      const current = Number(ex.loadKg) || 0;
      const delta = Number(btn.dataset.delta);
      const step = current >= 20 ? 2.5 : current >= 10 ? 1 : 0.5;
      ex.loadKg = Math.max(0, Math.round((current + delta * step) * 10) / 10);
      if (!ex.loadLabel || /kg/i.test(ex.loadLabel)) ex.loadLabel = `${ex.loadKg} kg`;
      render();
      return;
    }
    if (action === "bump-reps") {
      const idx = Number(btn.dataset.ex);
      const sIdx = Number(btn.dataset.set);
      const ex = draft.exercises[idx];
      const current = Number(ex.sets[sIdx]) || 0;
      ex.sets[sIdx] = Math.max(0, current + Number(btn.dataset.delta));
      render();
      return;
    }
    if (action === "save-sheets-url") {
      state.sheetsUrl = $("#sheets-url").value.trim();
      saveState();
      toast("Link guardado no aparelho");
      return;
    }
    if (action === "export-csv") {
      download(`diario-treino-${todayISO()}.csv`, toCSV(), "text/csv;charset=utf-8");
      toast("CSV baixado");
      return;
    }
    if (action === "copy-csv") {
      navigator.clipboard.writeText(toCSV()).then(
        () => toast("CSV copiado"),
        () => toast("Não foi possível copiar")
      );
      return;
    }
    if (action === "export-json") {
      download(
        `treino-hipertrofia-${todayISO()}.json`,
        JSON.stringify({ profile, sessions: state.sessions }, null, 2),
        "application/json"
      );
      toast("JSON baixado");
    }
  }

  $$(".nav button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.view === "session" && !draft) {
        toast("Abra um treino pelo início");
        setView("home");
        return;
      }
      if (view === "session") syncDraftMetaFromDom();
      setView(btn.dataset.view);
    });
  });

  $("#today-label").textContent = formatDate(todayISO());
  render();
})();

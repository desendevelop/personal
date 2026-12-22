(() => {
  const { workouts, weekdayMap, seedSessions, rules, profile, block: defaultBlock } = window.TreinoData;
  const db = window.TreinoDB;
  const charts = window.TreinoCharts;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const state = {
    sessions: [],
    block: { ...defaultBlock },
    draft: null,
    ready: false,
  };

  let view = "home";
  let draft = null;
  let perfWorkoutId = "A1";
  let perfExerciseId = null;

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

  function shortDate(iso) {
    if (!iso) return "";
    const [, m, d] = iso.split("-");
    return `${d}/${m}`;
  }

  function daysBetween(a, b) {
    const ms = new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`);
    return Math.max(0, Math.round(ms / 86400000));
  }

  function weeksOnBlock() {
    return Math.floor(daysBetween(state.block.startedAt, todayISO()) / 7) + 1;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  async function refreshSessions() {
    state.sessions = await db.getAllSessions();
  }

  async function persistDraft() {
    await db.setMeta("draft", draft);
  }

  function suggestedWorkoutId() {
    const last = [...state.sessions]
      .sort((a, b) => `${a.date}${a.id}`.localeCompare(`${b.date}${b.id}`))
      .at(-1);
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
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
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

  function sessionVolume(session) {
    return session.exercises.reduce((acc, ex) => {
      const load = Number(ex.loadKg) || 0;
      const reps = (ex.sets || []).reduce((sum, r) => sum + (Number(r) || 0), 0);
      return acc + load * reps;
    }, 0);
  }

  function totalReps(exercise) {
    return (exercise.sets || []).reduce((sum, r) => sum + (Number(r) || 0), 0);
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
      (acc, ex) => acc + ex.sets.filter((r) => r != null && String(r).trim() !== "").length,
      0
    );
  }

  function plannedSetsCount(workoutId) {
    return workouts[workoutId].totalSets;
  }

  function blockAdvice() {
    const week = weeksOnBlock();
    const { minWeeks, reviewWeeks, maxWeeks } = state.block;
    const sessions = state.sessions.length;
    const byWorkout = Object.keys(workouts).map((id) => ({
      id,
      count: state.sessions.filter((s) => s.workoutId === id).length,
    }));
    const missing = byWorkout.filter((w) => w.count === 0).map((w) => w.id);

    if (week < minWeeks || missing.length) {
      return {
        tone: "ok",
        title: `Semana ${week} de ${maxWeeks} — manter o bloco`,
        text: missing.length
          ? `Ainda falta registrar ${missing.join(", ")}. O bloco só entra em revisão depois de ${minWeeks} semanas e com histórico de todos os treinos.`
          : `Mínimo de ${minWeeks} semanas neste PPL. Continue a progressão dupla e registre cada sessão.`,
      };
    }

    if (week < reviewWeeks) {
      return {
        tone: "ok",
        title: `Semana ${week} — janela de progressão`,
        text: `Você já passou do mínimo de ${minWeeks} semanas. Continue até a revisão da semana ${reviewWeeks}, a menos que haja dor ou queda clara de desempenho.`,
      };
    }

    if (week <= maxWeeks) {
      return {
        tone: "warn",
        title: `Semana ${week} — hora de revisar`,
        text: `Entre a semana ${reviewWeeks} e a ${maxWeeks} avaliamos se o bloco ainda gera carga e volume. Com ${sessions} sessões registradas, a troca deve ser por decisão conjunta, não por calendário sozinho.`,
      };
    }

    return {
      tone: "warn",
      title: `Semana ${week} — bloco alongado`,
      text: `Passou de ${maxWeeks} semanas. Vale fechar este bloco e montar o próximo, preservando o que ainda está progredindo.`,
    };
  }

  function render() {
    const root = $("#view");
    if (!state.ready) {
      root.innerHTML = `<section class="card"><p class="muted">Carregando base local…</p></section>`;
      return;
    }
    if (view === "home") root.innerHTML = renderHome();
    if (view === "session") root.innerHTML = renderSession();
    if (view === "history") root.innerHTML = renderHistory();
    if (view === "performance") root.innerHTML = renderPerformance();
    bindView();
    if (view === "performance") requestAnimationFrame(drawPerformanceCharts);
  }

  function renderHome() {
    const nextId = suggestedWorkoutId();
    const next = workouts[nextId];
    const last = [...state.sessions].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))[0];
    const dayHint = weekdayMap[new Date().getDay()];
    const advice = blockAdvice();
    return `
      <section class="card stack">
        <p class="eyebrow">Bloco atual</p>
        <h2>${escapeHtml(state.block.name)}</h2>
        <p class="muted">Início ${formatDate(state.block.startedAt)} · semana ${weeksOnBlock()}</p>
        <span class="chip ${advice.tone}">${escapeHtml(advice.title)}</span>
        <p class="muted">${escapeHtml(advice.text)}</p>
        <p class="muted">${escapeHtml(state.block.rationale)}</p>
      </section>

      <section class="card stack">
        <p class="eyebrow">Próximo da sequência</p>
        <h2>${next.name}</h2>
        <p class="muted">${next.focus} · ${next.totalSets} séries</p>
        ${next.caution ? `<p class="chip warn">${next.caution}</p>` : ""}
        ${
          draft
            ? `<button class="btn btn-primary btn-block" data-action="resume-draft">Continuar sessão aberta (${draft.workoutId})</button>`
            : `<button class="btn btn-primary btn-block" data-action="start" data-id="${next.id}">Começar ${next.id}</button>`
        }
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
               <p>${escapeHtml(last.notes || "Sem observações.")}</p>`
            : `<p class="muted">Nenhuma sessão ainda.</p>`
        }
      </section>

      <section class="card">
        <p class="eyebrow">Perfil</p>
        <h3>${escapeHtml(profile.goal)}</h3>
        <p class="muted">${profile.heightM} m · ${profile.weightKg} kg · ${profile.split}</p>
        <ul class="rules muted">
          ${rules.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
        </ul>
        <p class="muted">Os dados ficam neste aparelho, na base local do app. Use o backup no Histórico de tempos em tempos.</p>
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
                <h3>${escapeHtml(ex.name)}</h3>
                <p class="muted">${ex.setsPlanned}×${ex.repsRange} · ${ex.type === "compound" ? "composto ~2–3 min" : "isolador ~60–90 s"}</p>
              </div>
              <div class="meta">${escapeHtml(ex.note || "")}</div>
            </div>
            <div class="prev">${escapeHtml(prevText)}${prev?.exercise.decision ? `<br><strong>Alvo:</strong> ${escapeHtml(prev.exercise.decision)}` : ""}</div>
            <div class="field">
              <label>Carga</label>
              <div class="stepper">
                <button class="btn-icon" data-action="bump-load" data-ex="${idx}" data-delta="-1">−</button>
                <input type="number" inputmode="decimal" data-field="loadKg" data-ex="${idx}" value="${ex.loadKg}" step="0.1" placeholder="kg">
                <button class="btn-icon" data-action="bump-load" data-ex="${idx}" data-delta="1">+</button>
              </div>
            </div>
            <div class="field">
              <label>Rótulo da carga</label>
              <input type="text" data-field="loadLabel" data-ex="${idx}" value="${escapeHtml(ex.loadLabel || "")}" placeholder="ex.: 30 kg/lado">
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
          <textarea id="session-notes" placeholder="Recuperação, dor, execução, ajustes...">${escapeHtml(draft.notes || "")}</textarea>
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
        <h2>${sessions.length} ${sessions.length === 1 ? "sessão" : "sessões"}</h2>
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
                      <p class="muted">${s.durationMin || "—"} min · esforço ${s.effort || "—"}/10 · ${sets} séries · volume ${Math.round(sessionVolume(s))}</p>
                      <p>${escapeHtml(s.notes || "")}</p>
                      <details>
                        <summary>Ver exercícios</summary>
                        <ul>
                          ${s.exercises
                            .map(
                              (e) =>
                                `<li><strong>${escapeHtml(e.name)}</strong>: ${escapeHtml(e.loadLabel || e.loadKg + " kg")} · ${e.sets.join(" / ")}${e.decision ? ` — ${escapeHtml(e.decision)}` : ""}</li>`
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

      <section class="card stack">
        <p class="eyebrow">Backup local</p>
        <h3>Base neste aparelho</h3>
        <p class="muted">Exporte um JSON para guardar uma cópia. A importação substitui o histórico atual.</p>
        <div class="backup-row">
          <button class="btn btn-secondary btn-block" data-action="export-json">Baixar backup JSON</button>
          <label class="btn btn-ghost btn-block" for="import-json">Importar backup JSON</label>
          <input class="hidden" id="import-json" type="file" accept="application/json,.json">
        </div>
      </section>
    `;
  }

  function renderPerformance() {
    const w = workouts[perfWorkoutId];
    const sessions = state.sessions
      .filter((s) => s.workoutId === perfWorkoutId)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    if (!perfExerciseId || !w.exercises.some((e) => e.id === perfExerciseId)) {
      perfExerciseId = w.exercises[0].id;
    }
    const exercise = w.exercises.find((e) => e.id === perfExerciseId);
    const last = sessions.at(-1);
    const avgEffort =
      sessions.length && sessions.every((s) => s.effort != null)
        ? (sessions.reduce((a, s) => a + Number(s.effort), 0) / sessions.length).toFixed(1)
        : "—";
    const advice = blockAdvice();

    return `
      <section class="card stack">
        <p class="eyebrow">Desempenho</p>
        <h2>Por treino</h2>
        <div class="workout-grid">
          ${Object.values(workouts)
            .map(
              (item) => `
            <button class="workout-pick ${item.id === perfWorkoutId ? "active" : ""}" data-action="perf-workout" data-id="${item.id}">
              ${item.id}
              <small>${(() => {
                const n = state.sessions.filter((s) => s.workoutId === item.id).length;
                return `${n} ${n === 1 ? "sessão" : "sessões"}`;
              })()}</small>
            </button>`
            )
            .join("")}
        </div>
      </section>

      <section class="card stack">
        <p class="eyebrow">${w.name}</p>
        <h3>${w.focus}</h3>
        <div class="metrics">
          <div class="metric"><span class="muted">${sessions.length === 1 ? "Sessão" : "Sessões"}</span><strong>${sessions.length}</strong></div>
          <div class="metric"><span class="muted">Esforço médio</span><strong>${avgEffort}</strong></div>
          <div class="metric"><span class="muted">Último volume</span><strong>${last ? Math.round(sessionVolume(last)) : "—"}</strong></div>
          <div class="metric"><span class="muted">Última data</span><strong style="font-size:1.2rem">${last ? shortDate(last.date) : "—"}</strong></div>
        </div>
        ${
          sessions.length
            ? ""
            : `<p class="muted">Ainda não há sessão deste treino. Os gráficos aparecem depois do primeiro registro.</p>`
        }
      </section>

      <section class="card stack chart-card">
        <p class="eyebrow">Volume por sessão</p>
        <canvas id="chart-volume" aria-label="Gráfico de volume"></canvas>
      </section>

      <section class="card stack chart-card">
        <p class="eyebrow">Esforço percebido</p>
        <canvas id="chart-effort" aria-label="Gráfico de esforço"></canvas>
      </section>

      <section class="card stack">
        <p class="eyebrow">Exercício</p>
        <div class="field">
          <label>Escolher exercício do ${perfWorkoutId}</label>
          <select id="perf-exercise">
            ${w.exercises
              .map(
                (ex) =>
                  `<option value="${ex.id}" ${ex.id === perfExerciseId ? "selected" : ""}>${escapeHtml(ex.name)}</option>`
              )
              .join("")}
          </select>
        </div>
        <div class="ex-chart chart-card">
          <p class="muted">${escapeHtml(exercise.name)} · carga</p>
          <canvas id="chart-load" aria-label="Gráfico de carga"></canvas>
        </div>
        <div class="ex-chart chart-card">
          <p class="muted">${escapeHtml(exercise.name)} · repetições totais</p>
          <canvas id="chart-reps" aria-label="Gráfico de repetições"></canvas>
        </div>
      </section>

      <section class="card stack">
        <p class="eyebrow">Quando trocar o treino</p>
        <span class="chip ${advice.tone}">${escapeHtml(advice.title)}</span>
        <p class="muted">${escapeHtml(advice.text)}</p>
        <ul class="rules muted">
          <li>Mínimo: ${state.block.minWeeks} semanas neste bloco.</li>
          <li>Revisão: semana ${state.block.reviewWeeks}.</li>
          <li>Teto: ${state.block.maxWeeks} semanas.</li>
          <li>Sinais para revisar antes: dor que não passa, queda de reps em várias sessões, recuperação ruim.</li>
          <li>Enquanto houver progresso de reps ou carga, o bloco continua.</li>
        </ul>
      </section>
    `;
  }

  function pointsForWorkout(metric) {
    return state.sessions
      .filter((s) => s.workoutId === perfWorkoutId)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
      .map((s) => ({
        label: shortDate(s.date),
        value: metric(s),
      }))
      .filter((p) => Number.isFinite(Number(p.value)));
  }

  function pointsForExercise(metric) {
    const points = [];
    state.sessions
      .filter((s) => s.workoutId === perfWorkoutId)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
      .forEach((s) => {
        const ex = s.exercises.find((e) => e.exerciseId === perfExerciseId);
        if (!ex) return;
        const value = metric(ex);
        if (Number.isFinite(Number(value))) {
          points.push({ label: shortDate(s.date), value });
        }
      });
    return points;
  }

  function drawPerformanceCharts() {
    charts.drawLineChart($("#chart-volume"), pointsForWorkout(sessionVolume), {
      emptyText: "Sem volume ainda",
      decimals: 0,
    });
    charts.drawLineChart(
      $("#chart-effort"),
      pointsForWorkout((s) => s.effort),
      { emptyText: "Sem esforço registrado", decimals: 1, color: "#2f6b4f" }
    );
    charts.drawLineChart(
      $("#chart-load"),
      pointsForExercise((ex) => ex.loadKg),
      { emptyText: "Sem carga ainda", decimals: 1 }
    );
    charts.drawLineChart(
      $("#chart-reps"),
      pointsForExercise(totalReps),
      { emptyText: "Sem repetições ainda", decimals: 0, color: "#486581" }
    );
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

  async function finishSession() {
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
      blockId: state.block.id,
      exercises: draft.exercises.map((ex) => ({
        exerciseId: ex.exerciseId,
        name: ex.name,
        loadLabel: ex.loadLabel || (ex.loadKg !== "" ? `${ex.loadKg} kg` : ""),
        loadKg: ex.loadKg === "" ? null : Number(ex.loadKg),
        sets: ex.sets.map((r) => (String(r).trim() === "" ? null : Number(r))),
        decision: decideLoad(ex),
      })),
    };

    await db.putSession(session);
    draft = null;
    await persistDraft();
    await refreshSessions();
    toast("Sessão salva na base local");
    setView("history");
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

  async function importBackup(file) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const sessions = Array.isArray(parsed.sessions) ? parsed.sessions : null;
    if (!sessions) throw new Error("Arquivo sem sessões");
    if (!confirm("Importar este backup e substituir o histórico atual?")) return;
    await db.replaceAllSessions(sessions);
    if (parsed.block) {
      state.block = parsed.block;
      await db.setMeta("block", state.block);
    }
    await refreshSessions();
    toast("Backup importado");
    render();
  }

  function bindView() {
    $$("[data-action]").forEach((el) => {
      el.addEventListener("click", onAction);
    });

    $$("input[data-field], textarea, #session-date, #session-effort, #session-duration, #session-notes").forEach((el) => {
      el.addEventListener("input", onInput);
      el.addEventListener("change", onInput);
    });

    const exerciseSelect = $("#perf-exercise");
    if (exerciseSelect) {
      exerciseSelect.addEventListener("change", () => {
        perfExerciseId = exerciseSelect.value;
        render();
      });
    }

    const importInput = $("#import-json");
    if (importInput) {
      importInput.addEventListener("change", async () => {
        const file = importInput.files?.[0];
        if (!file) return;
        try {
          await importBackup(file);
        } catch {
          toast("Backup inválido");
        }
        importInput.value = "";
      });
    }
  }

  async function onInput(e) {
    const el = e.target;
    if (!draft) return;

    if (el.id === "session-date") draft.date = el.value;
    if (el.id === "session-effort") draft.effort = Number(el.value);
    if (el.id === "session-duration") draft.durationMin = el.value === "" ? "" : Number(el.value);
    if (el.id === "session-notes") draft.notes = el.value;

    const exIdx = el.dataset.ex;
    if (exIdx != null) {
      const ex = draft.exercises[Number(exIdx)];
      if (ex) {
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
    }

    await persistDraft();
  }

  async function onAction(e) {
    const btn = e.currentTarget;
    const action = btn.dataset.action;

    if (action === "start") {
      if (draft && !confirm("Há uma sessão aberta. Começar outra e descartar o rascunho?")) return;
      draft = emptyDraft(btn.dataset.id);
      await persistDraft();
      setView("session");
      toast(`${workouts[btn.dataset.id].name} iniciado`);
      return;
    }
    if (action === "resume-draft") {
      setView("session");
      return;
    }
    if (action === "goto-home") {
      setView("home");
      return;
    }
    if (action === "cancel-session") {
      if (confirm("Cancelar esta sessão sem salvar?")) {
        draft = null;
        await persistDraft();
        setView("home");
      }
      return;
    }
    if (action === "finish-session") {
      await finishSession();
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
      await persistDraft();
      render();
      return;
    }
    if (action === "bump-reps") {
      const idx = Number(btn.dataset.ex);
      const sIdx = Number(btn.dataset.set);
      const ex = draft.exercises[idx];
      const current = Number(ex.sets[sIdx]) || 0;
      ex.sets[sIdx] = Math.max(0, current + Number(btn.dataset.delta));
      await persistDraft();
      render();
      return;
    }
    if (action === "perf-workout") {
      perfWorkoutId = btn.dataset.id;
      perfExerciseId = null;
      render();
      return;
    }
    if (action === "export-json") {
      download(
        `treino-hipertrofia-${todayISO()}.json`,
        JSON.stringify(
          {
            profile,
            block: state.block,
            sessions: state.sessions,
            exportedAt: new Date().toISOString(),
          },
          null,
          2
        ),
        "application/json"
      );
      toast("Backup baixado");
    }
  }

  $$(".nav button").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (btn.dataset.view === "session" && !draft) {
        toast("Abra um treino pelo início");
        setView("home");
        return;
      }
      if (view === "session") {
        syncDraftMetaFromDom();
        await persistDraft();
      }
      setView(btn.dataset.view);
    });
  });

  async function boot() {
    $("#today-label").textContent = formatDate(todayISO());
    render();
    try {
      const bootState = await db.bootstrap(seedSessions, defaultBlock);
      state.sessions = bootState.sessions;
      state.block = bootState.block || { ...defaultBlock };
      draft = bootState.draft || null;
      state.ready = true;
      render();
    } catch (err) {
      $("#view").innerHTML = `<section class="card stack"><h2>Falha ao abrir a base local</h2><p class="muted">${escapeHtml(err?.message || err)}</p></section>`;
    }
  }

  window.addEventListener("resize", () => {
    if (view === "performance") drawPerformanceCharts();
  });

  boot();
})();

(() => {
  const programs = window.TreinoData.profiles;
  let program = programs.denes;
  let workouts = program.workouts;
  let weekdayMap = program.weekdayMap;
  let seedSessions = program.seedSessions;
  let rules = program.rules;
  let profile = program.profile;
  let defaultBlock = program.block;
  const db = window.TreinoDB;
  const charts = window.TreinoCharts;
  const syncApi = window.TreinoSync;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const state = {
    sessions: [],
    block: { ...defaultBlock },
    draft: null,
    ready: false,
    profileId: null,
    loadedProfileId: null,
    sync: {
      creds: null,
      status: "local",
      message: "Só neste aparelho",
      lastSyncAt: null,
      revealedCode: "",
      needsSaveCode: false,
    },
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

  function compareSessionsAsc(a, b) {
    return `${a?.date || ""}${a?.id || ""}`.localeCompare(`${b?.date || ""}${b?.id || ""}`);
  }

  function compareSessionsDesc(a, b) {
    return compareSessionsAsc(b, a);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function isValidSession(session) {
    return Boolean(session?.id && session?.date && session?.workoutId && workouts[session.workoutId]);
  }

  function isBlank(value) {
    return value == null || String(value).trim() === "";
  }

  function peakLoad(loads) {
    const nums = (loads || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    return nums.length ? Math.max(...nums) : "";
  }

  function normalizeExercise(ex, plannedSets) {
    const sourceSets = Array.isArray(ex?.sets) ? ex.sets : [];
    const sourceLoads = Array.isArray(ex?.loads) ? ex.loads : [];
    const n = Math.max(plannedSets || 0, sourceSets.length, sourceLoads.length);
    const sets = [];
    const loads = [];
    for (let i = 0; i < n; i += 1) {
      const raw = sourceSets[i];
      if (raw && typeof raw === "object") {
        sets.push(isBlank(raw.reps) ? "" : raw.reps);
        loads.push(isBlank(raw.loadKg) ? "" : raw.loadKg);
      } else {
        sets.push(isBlank(raw) ? "" : raw);
        if (!isBlank(sourceLoads[i])) loads.push(sourceLoads[i]);
        else if (!isBlank(ex?.loadKg)) loads.push(ex.loadKg);
        else loads.push("");
      }
    }
    const peak = peakLoad(loads);
    return {
      ...ex,
      sets,
      loads,
      loadKg: peak === "" ? (ex?.loadKg ?? "") : peak,
      loadLabel: ex?.loadLabel || "",
    };
  }

  function normalizeSession(session) {
    if (!session) return session;
    const plan = workouts[session.workoutId];
    return {
      ...session,
      exercises: (session.exercises || []).map((ex) => {
        const planned = plan?.exercises.find((item) => item.id === ex.exerciseId);
        return normalizeExercise(ex, Math.max(ex.sets?.length || 0, planned?.sets || 0));
      }),
    };
  }

  function plannedExercise(workoutId, exerciseId, index) {
    const plan = workouts[workoutId];
    return plan?.exercises.find((item) => item.id === exerciseId) || plan?.exercises[index] || null;
  }

  function normalizeDraft(current) {
    if (!current?.workoutId || !workouts[current.workoutId]) return current;
    const plan = workouts[current.workoutId];
    const exercises = plan.exercises.map((item, idx) => {
      const existing =
        current.exercises?.[idx] ||
        (current.exercises || []).find((ex) => ex.slotId === item.id || ex.exerciseId === item.id) ||
        {};
      return normalizeExercise(
        {
          ...existing,
          slotId: item.id,
          exerciseId: item.id,
          originalName: item.name,
          name: existing.name || item.name,
          substitutedFrom: existing.substitutedFrom || "",
          setsPlanned: item.sets,
          repsRange: existing.repsRange || item.reps,
          type: existing.type || item.type,
          note: existing.note ?? item.note,
        },
        item.sets
      );
    });
    const currentExercise = Math.min(
      Math.max(0, Number(current.currentExercise) || 0),
      Math.max(0, exercises.length - 1)
    );
    const plannedSets = exercises[currentExercise]?.sets.length || 1;
    const currentSet = Math.min(Math.max(0, Number(current.currentSet) || 0), Math.max(0, plannedSets - 1));
    return {
      ...current,
      exercises,
      currentExercise,
      currentSet,
      phase: current.phase === "wrapup" ? "wrapup" : "exercise",
    };
  }

  function formatExerciseLog(ex) {
    const normalized = normalizeExercise(ex);
    const loads = normalized.loads;
    const reps = normalized.sets;
    const sameLoad = loads.length && loads.every((load) => String(load) === String(loads[0]));
    const label = normalized.loadLabel || (!isBlank(normalized.loadKg) ? `${normalized.loadKg} kg` : "");
    if (sameLoad) {
      return `${label} · ${reps.map((r) => (isBlank(r) ? "—" : r)).join(" / ")}`;
    }
    return normalized.sets
      .map((r, i) => {
        const loadText = !isBlank(loads[i])
          ? normalized.loadLabel
            ? `${loads[i]} (${normalized.loadLabel})`
            : `${loads[i]} kg`
          : "—";
        return `S${i + 1} ${loadText} · ${isBlank(r) ? "—" : r}`;
      })
      .join(" · ");
  }

  function exerciseChartLoad(ex) {
    const peak = peakLoad(normalizeExercise(ex).loads);
    return peak === "" ? Number(ex?.loadKg) : peak;
  }

  function sessionNeedsNormalize(session) {
    return (session.exercises || []).some((ex) => {
      if (!Array.isArray(ex.loads) || ex.loads.length !== (ex.sets || []).length) return true;
      return (ex.sets || []).some((set) => set && typeof set === "object");
    });
  }

  async function refreshSessions() {
    const rows = await db.getAllSessions();
    const validRows = rows.filter(isValidSession);
    const needsNormalize = validRows.some(sessionNeedsNormalize);
    const valid = validRows.map(normalizeSession);
    if (valid.length !== rows.length || needsNormalize) await db.replaceAllSessions(valid);
    state.sessions = valid;
  }

  async function persistDraft() {
    await db.setMeta("draft", draft);
  }

  function sessionStamp(session) {
    return session.updatedAt || `${session.date || ""}T00:00:00.000Z`;
  }

  function mergeSessions(localSessions, remoteSessions) {
    const map = new Map();
    for (const session of [...(remoteSessions || []), ...(localSessions || [])]) {
      if (!session?.id || !session?.date || !session?.workoutId) continue;
      const prev = map.get(session.id);
      if (!prev || sessionStamp(session) >= sessionStamp(prev)) map.set(session.id, session);
    }
    return [...map.values()];
  }

  function setSyncStatus(status, message) {
    state.sync.status = status;
    state.sync.message = message;
    const label = $("#sync-label");
    if (label) label.textContent = `${message} · ${program.shortSplit}`;
  }

  function historyPayload() {
    return {
      updatedAt: new Date().toISOString(),
      block: state.block,
      profile,
      sessions: state.sessions,
    };
  }

  async function applyRemote(remote) {
    if (!remote) return false;
    const merged = mergeSessions(state.sessions, remote.sessions);
    const changed =
      merged.length !== state.sessions.length ||
      merged.some((session) => {
        const local = state.sessions.find((item) => item.id === session.id);
        return !local || sessionStamp(local) !== sessionStamp(session);
      });
    if (changed) {
      await db.replaceAllSessions(merged);
      await refreshSessions();
    }
    if (remote.block?.startedAt && remote.block?.minWeeks) {
      state.block = { ...defaultBlock, ...remote.block };
      await db.setMeta("block", state.block);
    }
    return changed;
  }

  async function syncNow({ push = true, quiet = false } = {}) {
    const creds = syncApi.loadCreds();
    state.sync.creds = creds;
    if (!creds) {
      setSyncStatus("local", "Só neste aparelho");
      return;
    }
    setSyncStatus("syncing", "Sincronizando");
    try {
      const remote = await syncApi.pull(creds);
      await applyRemote(remote);
      if (push) await syncApi.push(historyPayload(), creds);
      state.sync.lastSyncAt = new Date().toISOString();
      await db.setMeta("lastSyncAt", state.sync.lastSyncAt);
      setSyncStatus("ok", "Sincronizado");
      if (!quiet) toast("Histórico sincronizado");
    } catch (err) {
      setSyncStatus("error", "Sem sincronizar");
      if (!quiet) toast(err?.message || "Falha ao sincronizar");
    }
  }

  function renderSyncSetup() {
    if (state.sync.creds) return "";
    return `
      <section class="card stack">
        <p class="eyebrow">Qualquer aparelho</p>
        <h3>Ligar sincronização</h3>
        <p class="muted">Isso se faz uma vez em cada aparelho. Se o código já foi criado no Safari ou em outro aparelho, cole esse código. Não crie outro.</p>
        <button class="btn btn-primary btn-block" data-action="sync-create">Criar código</button>
        <div class="field">
          <label>Já tenho um código</label>
          <input type="text" id="sync-code-input" autocomplete="off" placeholder="cole o código aqui">
        </div>
        <button class="btn btn-secondary btn-block" data-action="sync-connect">Entrar com código</button>
      </section>`;
  }

  function renderSyncCodeNotice() {
    if (!state.sync.creds || !state.sync.needsSaveCode) return "";
    const code = state.sync.revealedCode || syncApi.formatCode(state.sync.creds);
    return `
      <section class="card stack">
        <p class="eyebrow">Guarde este código</p>
        <h3>Código criado</h3>
        <p class="muted">Use o mesmo código no outro aparelho. Quem tiver o código vê este histórico.</p>
        <div class="sync-code">${escapeHtml(code)}</div>
        <button class="btn btn-secondary btn-block" data-action="sync-copy">Copiar código</button>
        <button class="btn btn-primary btn-block" data-action="sync-code-saved">Já guardei</button>
      </section>`;
  }

  function renderSyncDetails() {
    if (!state.sync.creds) return renderSyncSetup();
    const code = state.sync.revealedCode || "";
    return `
      <section class="card stack">
        <p class="eyebrow">Sincronização</p>
        <h3>${escapeHtml(state.sync.message)}</h3>
        <p class="muted">O histórico sobe e desce sozinho. Use estes botões só se precisar ver o código ou forçar uma atualização.</p>
        ${
          code
            ? `<div class="sync-code">${escapeHtml(code)}</div>
               <button class="btn btn-secondary btn-block" data-action="sync-copy">Copiar código</button>`
            : `<button class="btn btn-ghost btn-block" data-action="sync-reveal">Mostrar código</button>`
        }
        <button class="btn btn-secondary btn-block" data-action="sync-now">Atualizar agora</button>
      </section>`;
  }

  function suggestedWorkoutId() {
    const last = [...state.sessions]
      .sort(compareSessionsAsc)
      .at(-1);
    const order = program.order;
    if (last?.workoutId) {
      const i = order.indexOf(last.workoutId);
      if (i >= 0) return order[(i + 1) % order.length];
    }
    return weekdayMap[new Date().getDay()] || order[0];
  }

  function lastForExercise(workoutId, exerciseId) {
    const sessions = state.sessions
      .filter((s) => s.workoutId === workoutId)
      .sort(compareSessionsDesc);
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
    return (session.exercises || []).reduce((acc, ex) => {
      const normalized = normalizeExercise(ex);
      return (
        acc +
        normalized.sets.reduce((sum, reps, i) => sum + (Number(normalized.loads[i]) || 0) * (Number(reps) || 0), 0)
      );
    }, 0);
  }

  function totalReps(exercise) {
    return normalizeExercise(exercise).sets.reduce((sum, r) => sum + (Number(r) || 0), 0);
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
      currentExercise: 0,
      currentSet: 0,
      phase: "exercise",
      exercises: w.exercises.map((ex) => {
        const prev = lastForExercise(workoutId, ex.id);
        const prevEx = prev ? normalizeExercise(prev.exercise, ex.sets) : null;
        const loads = Array.from({ length: ex.sets }, (_, i) => {
          if (prevEx && !isBlank(prevEx.loads[i])) return prevEx.loads[i];
          if (prevEx && !isBlank(prevEx.loadKg)) return prevEx.loadKg;
          return "";
        });
        const loadKg = peakLoad(loads);
        const loadLabel = prevEx?.loadLabel || (loadKg !== "" ? `${loadKg} kg` : "");
        return {
          slotId: ex.id,
          exerciseId: ex.id,
          originalName: ex.name,
          name: ex.name,
          substitutedFrom: "",
          setsPlanned: ex.sets,
          repsRange: ex.reps,
          type: ex.type,
          note: ex.note,
          loadKg,
          loadLabel,
          loads,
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

  function setNavVisible(visible) {
    $("#main-nav")?.classList.toggle("hidden", !visible);
  }

  function setView(next) {
    view = next;
    $$(".nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
    render();
    document.querySelector(".app")?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showPicker() {
    state.profileId = null;
    view = "picker";
    setNavVisible(false);
    const label = $("#sync-label");
    if (label) label.textContent = "Escolha o perfil";
    render();
    document.querySelector(".app")?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function completedSetsCount(sessionLike) {
    return (sessionLike.exercises || []).reduce((acc, ex) => {
      const normalized = normalizeExercise(ex);
      return acc + normalized.sets.filter((r) => !isBlank(r)).length;
    }, 0);
  }

  function exerciseIsComplete(ex) {
    const normalized = normalizeExercise(ex, ex.setsPlanned);
    return normalized.sets.every((reps, i) => !isBlank(reps) && !isBlank(normalized.loads[i]));
  }

  function elapsedMinutes(startedAt) {
    if (!startedAt) return "";
    return Math.max(1, Math.round((Date.now() - Number(startedAt)) / 60000));
  }

  function spreadLoadForward(ex, setIndex) {
    const value = ex.loads[setIndex];
    if (isBlank(value)) return;
    for (let i = setIndex + 1; i < ex.loads.length; i += 1) {
      if (isBlank(ex.sets[i])) ex.loads[i] = value;
    }
    ex.loadKg = peakLoad(ex.loads);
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
          : `Mínimo de ${minWeeks} semanas neste bloco. Continue a progressão dupla e registre cada sessão.`,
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

  function renderPicker() {
    return `
      <section class="card stack">
        <p class="eyebrow">Quem vai treinar</p>
        <h2>Escolha o perfil</h2>
        <p class="muted">Cada pessoa entra no próprio acompanhamento.</p>
      </section>
      <div class="profile-grid">
        <button class="profile-card" data-action="pick-profile" data-id="denes">
          <span class="eyebrow">Treino ativo</span>
          <strong>DENES</strong>
          <span class="muted">PPL 2× · hipertrofia</span>
        </button>
        <button class="profile-card" data-action="pick-profile" data-id="marilia">
          <span class="eyebrow">Treino ativo</span>
          <strong>Marília</strong>
          <span class="muted">Inferiores / Superiores · 6 dias</span>
        </button>
      </div>`;
  }

  function render() {
    const root = $("#view");
    if (view === "picker") {
      document.body.classList.remove("session-live");
      setNavVisible(false);
      root.innerHTML = renderPicker();
      bindView();
      return;
    }
    if (!state.ready) {
      root.innerHTML = `<section class="card"><p class="muted">Carregando base local…</p></section>`;
      return;
    }
    setNavVisible(true);
    document.body.classList.toggle("session-live", view === "session" && Boolean(draft));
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
    const last = [...state.sessions].sort(compareSessionsDesc)[0];
    const dayHint = weekdayMap[new Date().getDay()];
    const advice = blockAdvice();
    return `
      <section class="card stack">
        <div class="row wrap" style="justify-content:space-between">
          <div>
            <p class="eyebrow">Perfil</p>
            <h2>${escapeHtml(program.name)}</h2>
          </div>
          <button class="btn btn-ghost" data-action="back-picker">Trocar</button>
        </div>
      </section>

      <section class="card stack">
        <p class="eyebrow">Bloco atual</p>
        <h2>${escapeHtml(state.block.name)}</h2>
        <p class="muted">Início ${formatDate(state.block.startedAt)} · semana ${weeksOnBlock()}</p>
        <span class="chip ${advice.tone}">${escapeHtml(advice.title)}</span>
        <p class="muted">${escapeHtml(advice.text)}</p>
        <p class="muted">${escapeHtml(state.block.rationale)}</p>
      </section>

      ${renderSyncSetup()}
      ${renderSyncCodeNotice()}

      <section class="card stack">
        <p class="eyebrow">Próximo da sequência</p>
        <h2>${next.name}</h2>
        <p class="muted">${next.focus} · ${next.totalSets} séries</p>
        ${next.objective ? `<p class="muted">${escapeHtml(next.objective)}</p>` : ""}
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
        <p class="muted">${
          profile.heightM && profile.weightKg
            ? `${profile.heightM} m · ${profile.weightKg} kg · ${profile.split}`
            : `${profile.split} · ${profile.frequency}`
        }</p>
        <ul class="rules muted">
          ${rules.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}
        </ul>
        <p class="muted">Com o código de sincronização, o mesmo histórico aparece em qualquer aparelho. O backup JSON continua disponível no Histórico.</p>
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

    draft = normalizeDraft(draft);
    const w = workouts[draft.workoutId];
    const done = completedSetsCount(draft);
    const total = plannedSetsCount(draft.workoutId);
    const pct = Math.min(100, Math.round((done / total) * 100));

    if (draft.phase === "wrapup") {
      const durationValue = draft.durationMin === "" ? elapsedMinutes(draft.startedAt) : draft.durationMin;
      return `
        <section class="card stack">
          <div class="row wrap" style="justify-content:space-between">
            <div>
              <p class="eyebrow">Fechar sessão</p>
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
          <div class="field">
            <label>Duração (min)</label>
            <input type="number" id="session-duration" min="1" step="1" value="${durationValue}" placeholder="80">
          </div>
          <div class="field">
            <label>Observações da sessão</label>
            <textarea id="session-notes" placeholder="Recuperação, dor, execução, ajustes...">${escapeHtml(draft.notes || "")}</textarea>
          </div>
          <button class="btn btn-primary btn-block" data-action="finish-session">Salvar sessão</button>
          <button class="btn btn-secondary btn-block" data-action="session-back">Voltar à última série</button>
          <button class="btn btn-ghost btn-block" data-action="cancel-session">Cancelar sessão</button>
        </section>`;
    }

    const idx = draft.currentExercise;
    const sIdx = draft.currentSet;
    const ex = draft.exercises[idx];
    const prev = lastForExercise(draft.workoutId, ex.exerciseId);
    const prevSetLoad = prev ? normalizeExercise(prev.exercise).loads[sIdx] : "";
    const prevSetReps = prev ? normalizeExercise(prev.exercise).sets[sIdx] : "";
    const prevText = prev
      ? `Última (${formatDate(prev.session.date)}): ${
          !isBlank(prevSetLoad) || !isBlank(prevSetReps)
            ? `${prev.exercise.loadLabel || `${prevSetLoad} kg`} · ${isBlank(prevSetReps) ? "—" : prevSetReps} reps`
            : formatExerciseLog(prev.exercise)
        }`
      : "Sem histórico — baseline: 1ª série no início/meio da faixa, 1–2 reps de reserva.";
    const { max } = parseRepRange(ex.repsRange);
    const lastSet = sIdx === ex.sets.length - 1;
    const lastExercise = idx === draft.exercises.length - 1;
    const canGoBack = idx > 0 || sIdx > 0;

    return `
      <section class="card stack session-head">
        <div class="row wrap" style="justify-content:space-between">
          <div>
            <p class="eyebrow">${w.name}</p>
            <h2>Exercício ${idx + 1} de ${draft.exercises.length}</h2>
          </div>
          <span class="chip">${done}/${total} séries</span>
        </div>
        <div class="progress-bar"><span style="width:${pct}%"></span></div>
        ${w.caution && idx === 0 && sIdx === 0 ? `<p class="chip warn">${w.caution}</p>` : ""}
        ${w.objective && idx === 0 && sIdx === 0 ? `<p class="muted">${escapeHtml(w.objective)}</p>` : ""}
      </section>

      <section class="card exercise" data-ex-index="${idx}">
        <div class="exercise-head">
          <div>
            <p class="eyebrow">Série ${sIdx + 1} de ${ex.sets.length}</p>
            <h3>${escapeHtml(ex.name)}</h3>
            <p class="muted">${ex.setsPlanned}×${ex.repsRange} · ${ex.type === "compound" ? "composto ~2–3 min" : "isolador ~60–90 s"}</p>
            ${ex.substitutedFrom ? `<p class="chip">No lugar de ${escapeHtml(ex.substitutedFrom)}</p>` : ""}
          </div>
          <div class="meta">${escapeHtml(ex.note || "")}</div>
        </div>
        <div class="prev">${escapeHtml(prevText)}${prev?.exercise.decision ? `<br><strong>Alvo:</strong> ${escapeHtml(prev.exercise.decision)}` : ""}</div>
        <div class="field">
          <label>Como anotar a carga</label>
          <input type="text" data-field="loadLabel" data-ex="${idx}" value="${escapeHtml(ex.loadLabel || "")}" placeholder="ex.: kg/lado">
        </div>
        <div class="field">
          <label>Carga desta série</label>
          <div class="stepper">
            <button class="btn-icon" data-action="bump-load" data-ex="${idx}" data-set="${sIdx}" data-delta="-1">−</button>
            <input type="number" inputmode="decimal" data-field="loadKg" data-ex="${idx}" data-set="${sIdx}" value="${ex.loads[sIdx]}" step="0.1" placeholder="kg">
            <button class="btn-icon" data-action="bump-load" data-ex="${idx}" data-set="${sIdx}" data-delta="1">+</button>
          </div>
        </div>
        <div class="field">
          <label>Repetições</label>
          <div class="stepper">
            <button class="btn-icon" data-action="bump-reps" data-ex="${idx}" data-set="${sIdx}" data-delta="-1">−</button>
            <input class="reps-cell" type="number" inputmode="numeric" data-field="reps" data-ex="${idx}" data-set="${sIdx}" value="${ex.sets[sIdx]}" min="0" max="50" placeholder="${max}">
            <button class="btn-icon" data-action="bump-reps" data-ex="${idx}" data-set="${sIdx}" data-delta="1">+</button>
          </div>
        </div>
      </section>

      ${renderUpcomingExercises(draft)}
      ${renderSubstituteOptions(draft.workoutId, ex)}

      <div class="session-actions">
        <button class="btn btn-primary btn-block" data-action="confirm-set">${
          lastExercise && lastSet ? "Confirmar série e fechar" : lastSet ? "Confirmar e próximo exercício" : "Confirmar série"
        }</button>
        ${canGoBack ? `<button class="btn btn-secondary btn-block" data-action="session-back">Voltar</button>` : ""}
        <button class="btn btn-ghost btn-block" data-action="cancel-session">Cancelar sessão</button>
      </div>
    `;
  }

  function renderSubstituteOptions(workoutId, ex) {
    const planned = plannedExercise(workoutId, ex.slotId || ex.exerciseId);
    const options = planned?.substitutes || [];
    if (!options.length) return "";
    return `
      <section class="card stack">
        <details class="subs">
          <summary>Trocar este exercício</summary>
          <p class="muted">Se a academia estiver lotada ou o aparelho não estiver livre, use uma destas opções no mesmo padrão de movimento.</p>
          <div class="sub-list">
            ${options
              .map(
                (name) => `
              <button class="btn btn-secondary btn-block" data-action="swap-exercise" data-name="${escapeHtml(name)}">${escapeHtml(name)}</button>`
              )
              .join("")}
            ${
              ex.substitutedFrom
                ? `<button class="btn btn-ghost btn-block" data-action="restore-exercise">Voltar para ${escapeHtml(ex.originalName || ex.substitutedFrom)}</button>`
                : ""
            }
          </div>
        </details>
      </section>`;
  }

  function renderUpcomingExercises(currentDraft) {
    const upcoming = currentDraft.exercises.slice(currentDraft.currentExercise + 1);
    const current = currentDraft.exercises[currentDraft.currentExercise];
    const setsLeft = Math.max(0, (current?.sets.length || 0) - (currentDraft.currentSet + 1));
    return `
      <section class="card stack upcoming">
        <p class="eyebrow">A seguir</p>
        ${
          setsLeft
            ? `<p class="muted">Ainda faltam ${setsLeft} ${setsLeft === 1 ? "série" : "séries"} deste exercício.</p>`
            : ""
        }
        ${
          upcoming.length
            ? `<ol class="upcoming-list">
                ${upcoming
                  .map(
                    (item, i) => `
                  <li>
                    <strong>${currentDraft.currentExercise + i + 2}. ${escapeHtml(item.name)}</strong>
                    <span class="muted">${item.setsPlanned}×${item.repsRange}</span>
                  </li>`
                  )
                  .join("")}
              </ol>`
            : `<p class="muted">Este é o último exercício. Depois de confirmar, fecha a sessão.</p>`
        }
      </section>`;
  }

  function renderHistory() {
    const sessions = [...state.sessions].sort(compareSessionsDesc);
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
                                `<li><strong>${escapeHtml(e.name)}</strong>${e.substitutedFrom ? ` <span class="muted">(no lugar de ${escapeHtml(e.substitutedFrom)})</span>` : ""}: ${escapeHtml(formatExerciseLog(e))}${e.decision ? ` — ${escapeHtml(e.decision)}` : ""}</li>`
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

      ${renderSyncDetails()}

      <section class="card stack">
        <p class="eyebrow">Backup</p>
        <h3>Cópia de segurança</h3>
        <p class="muted">Exporte um JSON para guardar uma cópia. A importação substitui o histórico atual e depois sincroniza.</p>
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
      .sort(compareSessionsAsc);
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
          <p class="muted">${escapeHtml(exercise.name)} · maior carga</p>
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
      .sort(compareSessionsAsc)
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
      .sort(compareSessionsAsc)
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
      pointsForExercise(exerciseChartLoad),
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
    const normalized = normalizeExercise(ex, ex.setsPlanned);
    const filled = normalized.sets.map((r) => Number(r)).filter((n) => Number.isFinite(n) && n > 0);
    if (!filled.length) return "Sem dados suficientes.";
    const { max } = parseRepRange(ex.repsRange);
    const loads = normalized.loads.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    const varied = loads.length > 1 && loads.some((load) => load !== loads[0]);
    const hitTop = filled.length === ex.setsPlanned && filled.every((n) => n >= max);
    if (varied) {
      return hitTop
        ? `Topo da faixa (${max}) com cargas diferentes entre as séries. Manter essa estrutura e avaliar a série mais pesada.`
        : `Cargas diferentes entre as séries. Buscar ${Array(ex.setsPlanned).fill(max).join(" / ")} em cada série antes de subir.`;
    }
    if (hitTop) return `Topo da faixa (${max}) em todas as séries. Na próxima, considerar menor incremento de carga.`;
    return `Manter carga. Buscar ${Array(ex.setsPlanned).fill(max).join(" / ")} antes de subir.`;
  }

  async function finishSession() {
    syncDraftMetaFromDom();
    const incomplete = draft.exercises.some((ex) => !exerciseIsComplete(ex));
    if (incomplete && !confirm("Há séries em branco. Salvar mesmo assim?")) return;

    const durationMin =
      draft.durationMin === "" ? elapsedMinutes(draft.startedAt) : Number(draft.durationMin);

    const session = {
      id: `sess-${draft.date}-${draft.workoutId}-${Date.now()}`,
      date: draft.date,
      workoutId: draft.workoutId,
      durationMin: durationMin === "" ? null : Number(durationMin),
      effort: Number(draft.effort) || null,
      notes: draft.notes || "",
      blockId: state.block.id,
      updatedAt: new Date().toISOString(),
      exercises: draft.exercises.map((ex) => {
        const normalized = normalizeExercise(ex, ex.setsPlanned);
        const loads = normalized.loads.map((load) => (isBlank(load) ? null : Number(load)));
        const peak = peakLoad(loads);
        return {
          exerciseId: ex.exerciseId,
          slotId: ex.slotId || ex.exerciseId,
          name: ex.name,
          originalName: ex.originalName || ex.name,
          substitutedFrom: ex.substitutedFrom || "",
          loadLabel: ex.loadLabel || (peak !== "" ? `${peak} kg` : ""),
          loadKg: peak === "" ? null : peak,
          loads,
          sets: normalized.sets.map((r) => (isBlank(r) ? null : Number(r))),
          decision: decideLoad({ ...ex, ...normalized }),
        };
      }),
    };

    await db.putSession(session);
    draft = null;
    await persistDraft();
    await refreshSessions();
    await syncNow({ push: true, quiet: true });
    toast(state.sync.creds ? "Sessão salva e sincronizada" : "Sessão salva neste aparelho");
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
    await syncNow({ push: true, quiet: true });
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
          const sIdx = Number(el.dataset.set);
          ex.loads[sIdx] = el.value === "" ? "" : Number(el.value);
          spreadLoadForward(ex, sIdx);
          if (!ex.loadLabel || /^[\d.,]+\s*kg$/i.test(ex.loadLabel)) {
            const peak = peakLoad(ex.loads);
            ex.loadLabel = peak === "" ? "" : `${peak} kg`;
            const labelInput = $(`input[data-field="loadLabel"][data-ex="${exIdx}"]`);
            if (labelInput) labelInput.value = ex.loadLabel;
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

    if (action === "pick-profile") {
      await enterProfile(btn.dataset.id);
      return;
    }
    if (action === "back-picker") {
      if (view === "session") {
        syncDraftMetaFromDom();
        await persistDraft();
      }
      showPicker();
      return;
    }
    if (action === "start") {
      if (draft && !confirm("Há uma sessão aberta. Começar outra e descartar o rascunho?")) return;
      draft = emptyDraft(btn.dataset.id);
      await persistDraft();
      setView("session");
      toast(`${workouts[btn.dataset.id].name} iniciado`);
      return;
    }
    if (action === "resume-draft") {
      draft = normalizeDraft(draft);
      setView("session");
      return;
    }
    if (action === "swap-exercise") {
      draft = normalizeDraft(draft);
      const current = draft.exercises[draft.currentExercise];
      const nextName = btn.dataset.name;
      if (!nextName || nextName === current.name) return;
      current.name = nextName;
      current.substitutedFrom = current.originalName || current.substitutedFrom;
      if (isBlank(current.sets[draft.currentSet])) {
        current.loads[draft.currentSet] = "";
        current.loadLabel = "";
      }
      await persistDraft();
      render();
      toast(`Trocado para ${nextName}`);
      return;
    }
    if (action === "restore-exercise") {
      draft = normalizeDraft(draft);
      const current = draft.exercises[draft.currentExercise];
      current.name = current.originalName || current.name;
      current.substitutedFrom = "";
      await persistDraft();
      render();
      toast("Exercício da ficha restaurado");
      return;
    }
    if (action === "confirm-set") {
      draft = normalizeDraft(draft);
      const current = draft.exercises[draft.currentExercise];
      const sIdx = draft.currentSet;
      if (isBlank(current.loads[sIdx]) || isBlank(current.sets[sIdx])) {
        toast("Preencha a carga e as reps desta série");
        return;
      }
      const lastSet = sIdx >= current.sets.length - 1;
      if (!lastSet) {
        draft.currentSet = sIdx + 1;
        if (isBlank(current.sets[draft.currentSet])) current.loads[draft.currentSet] = current.loads[sIdx];
      } else if (draft.currentExercise >= draft.exercises.length - 1) {
        draft.phase = "wrapup";
        if (draft.durationMin === "") draft.durationMin = elapsedMinutes(draft.startedAt);
      } else {
        draft.currentExercise += 1;
        draft.currentSet = 0;
      }
      await persistDraft();
      render();
      document.querySelector(".app")?.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (action === "session-back") {
      draft = normalizeDraft(draft);
      if (draft.phase === "wrapup") {
        draft.phase = "exercise";
        draft.currentExercise = draft.exercises.length - 1;
        draft.currentSet = draft.exercises[draft.currentExercise].sets.length - 1;
      } else if (draft.currentSet > 0) {
        draft.currentSet -= 1;
      } else if (draft.currentExercise > 0) {
        draft.currentExercise -= 1;
        draft.currentSet = draft.exercises[draft.currentExercise].sets.length - 1;
      }
      await persistDraft();
      render();
      document.querySelector(".app")?.scrollTo({ top: 0, behavior: "smooth" });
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
      const sIdx = Number(btn.dataset.set);
      const ex = draft.exercises[idx];
      const current = Number(ex.loads[sIdx]) || 0;
      const delta = Number(btn.dataset.delta);
      const step = current >= 20 ? 2.5 : current >= 10 ? 1 : 0.5;
      ex.loads[sIdx] = Math.max(0, Math.round((current + delta * step) * 10) / 10);
      spreadLoadForward(ex, sIdx);
      if (!ex.loadLabel || /^[\d.,]+\s*kg$/i.test(ex.loadLabel)) {
        const peak = peakLoad(ex.loads);
        ex.loadLabel = peak === "" ? "" : `${peak} kg`;
      }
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
    if (action === "sync-create") {
      try {
        const creds = await syncApi.createVault();
        state.sync.creds = creds;
        state.sync.revealedCode = syncApi.formatCode(creds);
        state.sync.needsSaveCode = true;
        await syncNow({ push: true, quiet: true });
        toast("Código criado. Copie e guarde.");
        render();
      } catch (err) {
        toast(err?.message || "Não foi possível criar o código");
      }
      return;
    }
    if (action === "sync-connect") {
      const input = $("#sync-code-input");
      try {
        const creds = await syncApi.connect(input?.value || "");
        state.sync.creds = creds;
        state.sync.revealedCode = "";
        state.sync.needsSaveCode = false;
        await syncNow({ push: true, quiet: true });
        toast("Aparelho conectado");
        render();
      } catch (err) {
        toast(err?.message || "Não foi possível entrar com esse código");
      }
      return;
    }
    if (action === "sync-reveal") {
      const creds = syncApi.loadCreds();
      if (!creds) return;
      state.sync.revealedCode = syncApi.formatCode(creds);
      render();
      return;
    }
    if (action === "sync-copy") {
      const code = state.sync.revealedCode || (state.sync.creds ? syncApi.formatCode(state.sync.creds) : "");
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        toast("Código copiado");
      } catch {
        toast("Copie o código manualmente");
      }
      return;
    }
    if (action === "sync-code-saved") {
      state.sync.needsSaveCode = false;
      state.sync.revealedCode = "";
      render();
      return;
    }
    if (action === "sync-now") {
      await syncNow({ push: true });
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
      if (!state.profileId || !programs[state.profileId]) return;
      if (btn.dataset.view === "session" && !draft) {
        toast("Abra um treino pelo início");
        setView("home");
        return;
      }
      if (view === "session") {
        syncDraftMetaFromDom();
        await persistDraft();
      }
      if (btn.dataset.view === "session" && draft) draft = normalizeDraft(draft);
      setView(btn.dataset.view);
    });
  });

  function activateProgram(profileId) {
    program = programs[profileId] || programs.denes;
    workouts = program.workouts;
    weekdayMap = program.weekdayMap;
    seedSessions = program.seedSessions;
    rules = program.rules;
    profile = program.profile;
    defaultBlock = program.block;
    db.useProfile(program.id);
    syncApi.useProfile(program.id);
    perfWorkoutId = program.order[0];
    perfExerciseId = null;
  }

  async function enterProfile(profileId) {
    if (!programs[profileId]) return;
    if (state.profileId && state.profileId !== profileId && view === "session") {
      syncDraftMetaFromDom();
      await persistDraft();
    }
    activateProgram(profileId);
    state.profileId = profileId;
    view = "home";
    setNavVisible(true);
    state.ready = false;
    state.sessions = [];
    state.block = { ...defaultBlock };
    draft = null;
    state.sync.creds = null;
    state.sync.revealedCode = "";
    state.sync.needsSaveCode = false;
    render();
    try {
      const bootState = await db.bootstrap(seedSessions, defaultBlock, { useLegacy: profileId === "denes" });
      state.sessions = (bootState.sessions || []).filter(isValidSession);
      if (state.sessions.length !== (bootState.sessions || []).length) {
        await db.replaceAllSessions(state.sessions);
      }
      state.block = bootState.block || { ...defaultBlock };
      draft = bootState.draft ? normalizeDraft(bootState.draft) : null;
      state.sync.creds = syncApi.loadCreds();
      state.sync.lastSyncAt = await db.getMeta("lastSyncAt", null);
      state.ready = true;
      state.loadedProfileId = profileId;
      if (state.sync.creds) setSyncStatus("syncing", "Sincronizando");
      else setSyncStatus("local", `${program.name} · só neste aparelho`);
      render();
      if (state.sync.creds) {
        await syncNow({ push: true, quiet: true });
        render();
      }
    } catch (err) {
      state.ready = true;
      $("#view").innerHTML = `<section class="card stack"><h2>Falha ao abrir o histórico</h2><p class="muted">${escapeHtml(err?.message || err)}</p><button class="btn btn-primary" data-action="back-picker">Voltar aos perfis</button></section>`;
      bindView();
    }
  }

  async function boot() {
    $("#today-label").textContent = formatDate(todayISO());
    state.ready = true;
    showPicker();
  }

  window.addEventListener("resize", () => {
    if (view === "performance") drawPerformanceCharts();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.profileId && state.ready && syncApi.loadCreds()) {
      syncNow({ push: false, quiet: true }).then(() => {
        if (view !== "session") render();
      });
    }
  });

  boot();
})();

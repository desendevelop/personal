(() => {
  const BASE = "https://mantledb.sh/v2";
  let CREDS_KEY = "treino-sync-creds-v1";

  function useProfile(profileId) {
    CREDS_KEY = profileId === "marilia" ? "treino-sync-creds-marilia-v1" : "treino-sync-creds-v1";
  }
  const MAX_BYTES = 58000;

  function loadCreds() {
    try {
      const raw = localStorage.getItem(CREDS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed?.namespace || !parsed?.key) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function saveCreds(creds) {
    localStorage.setItem(CREDS_KEY, JSON.stringify(creds));
  }

  function clearCreds() {
    localStorage.removeItem(CREDS_KEY);
  }

  function formatCode(creds) {
    return `${creds.namespace}.${creds.key}`;
  }

  function parseCode(raw) {
    const text = String(raw || "").trim();
    const dot = text.indexOf(".");
    if (dot < 3 || dot === text.length - 1) {
      throw new Error("Código inválido. Cole o código completo.");
    }
    const namespace = text.slice(0, dot).toLowerCase();
    const key = text.slice(dot + 1).trim();
    if (!/^[a-z0-9]+$/.test(namespace) || key.length < 16) {
      throw new Error("Código inválido. Cole o código completo.");
    }
    return { namespace, key };
  }

  function randomNamespace() {
    const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    let out = "p";
    for (const b of bytes) out += alphabet[b % alphabet.length];
    return out;
  }

  async function api(path, { method = "GET", key, body } = {}) {
    const headers = {};
    if (key) headers["X-Mantle-Key"] = key;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const err = new Error(data?.message || data?.error || `Falha de sincronização (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function createVault() {
    let lastError = null;
    for (let i = 0; i < 5; i += 1) {
      const namespace = randomNamespace();
      try {
        const claimed = await api(`/claim/${namespace}`);
        if (!claimed?.key) throw new Error("A nuvem não devolveu a chave.");
        const creds = {
          namespace,
          key: claimed.key,
          linkedAt: new Date().toISOString(),
        };
        saveCreds(creds);
        return creds;
      } catch (err) {
        lastError = err;
        if (err.status && err.status !== 400 && err.status !== 401) throw err;
      }
    }
    throw lastError || new Error("Não foi possível criar o código agora.");
  }

  async function connect(code) {
    const parsed = parseCode(code);
    try {
      await api(`/list/${parsed.namespace}`, { key: parsed.key });
    } catch (err) {
      if (err.status === 401 || err.status === 404) {
        throw new Error("Código não encontrado ou incorreto.");
      }
      throw err;
    }
    const creds = { ...parsed, linkedAt: new Date().toISOString() };
    saveCreds(creds);
    return creds;
  }

  function pack(payload) {
    const single = JSON.stringify(payload);
    if (single.length <= MAX_BYTES) {
      return [{ path: "history", body: payload }];
    }
    const sessions = payload.sessions || [];
    const chunks = [];
    let current = [];
    let size = 2;
    for (const session of sessions) {
      const piece = JSON.stringify(session);
      if (current.length && size + piece.length + 1 > MAX_BYTES) {
        chunks.push(current);
        current = [];
        size = 2;
      }
      current.push(session);
      size += piece.length + 1;
    }
    if (current.length) chunks.push(current);
    const parts = chunks.map((group, i) => ({
      path: `history-${i + 1}`,
      body: { sessions: group },
    }));
    parts.unshift({
      path: "history",
      body: {
        chunked: true,
        parts: chunks.length,
        updatedAt: payload.updatedAt,
        block: payload.block,
        profile: payload.profile,
      },
    });
    return parts;
  }

  function unpack(exported) {
    const entries = exported?.entries || {};
    const head = entries.history;
    if (!head) return null;
    if (!head.chunked) {
      return {
        block: head.block || null,
        sessions: Array.isArray(head.sessions) ? head.sessions : [],
        updatedAt: head.updatedAt || null,
      };
    }
    const sessions = [];
    for (let i = 1; i <= Number(head.parts || 0); i += 1) {
      const chunk = entries[`history-${i}`];
      if (Array.isArray(chunk?.sessions)) sessions.push(...chunk.sessions);
    }
    return {
      block: head.block || null,
      sessions,
      updatedAt: head.updatedAt || null,
    };
  }

  async function pull(creds = loadCreds()) {
    if (!creds) return null;
    const exported = await api(`/export/${creds.namespace}`, { key: creds.key });
    return unpack(exported);
  }

  async function push(payload, creds = loadCreds()) {
    if (!creds) return null;
    const parts = pack(payload);
    for (const part of parts) {
      const encoded = JSON.stringify(part.body);
      if (encoded.length > 64000) {
        throw new Error("Um bloco do histórico passou do limite da nuvem.");
      }
      await api(`/${creds.namespace}/${part.path}`, {
        method: "POST",
        key: creds.key,
        body: part.body,
      });
    }
    return { parts: parts.length, updatedAt: payload.updatedAt };
  }

  window.TreinoSync = {
    useProfile,
    loadCreds,
    saveCreds,
    clearCreds,
    formatCode,
    createVault,
    connect,
    pull,
    push,
  };
})();

/* Release metadata only. Never download, evaluate, or install remote code. */
(function (scope) {
  "use strict";
  const DAY = 24 * 60 * 60 * 1000;
  function versionParts(value) {
    const match = typeof value === "string" && /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
    if (!match) throw new Error("A versão publicada deve usar o formato v1.2.3.");
    const parts = match.slice(1).map(Number);
    if (!parts.every(Number.isSafeInteger)) throw new Error("Versão inválida.");
    return parts;
  }
  function compareVersions(left, right) {
    const a = versionParts(left), b = versionParts(right);
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
    return 0;
  }
  function releaseInfo(data, config) {
    if (!data || data.draft !== false || data.prerelease !== false) throw new Error("A resposta não contém uma versão estável publicada.");
    versionParts(data.tag_name);
    return Object.freeze({
      latestVersion: data.tag_name.replace(/^v/, ""),
      tag: data.tag_name,
      // Ignore all server-provided URLs, HTML and release notes.
      releaseUrl: "https://github.com/" + config.repository + "/releases/tag/" + encodeURIComponent(data.tag_name),
    });
  }
  function create({ config, get, put, request, enabled, online, notify, now = Date.now }) {
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(config.repository)) throw new Error("Repositório de atualizações inválido.");
    versionParts(config.version);
    const endpoint = "https://api.github.com/repos/" + config.repository + "/releases/latest";
    const listeners = new Set();
    let inFlight = null, destroyed = false;
    let state = Object.freeze({ phase: "idle", available: false, currentVersion: config.version, latestVersion: "", releaseUrl: "", lastChecked: Number(get("last-success", "")) || 0, error: "" });
    try {
      const cached = releaseInfo(JSON.parse(get("release", "null")), config);
      const available = compareVersions(cached.latestVersion, config.version) > 0;
      state = Object.freeze({ ...state, ...cached, available, phase: available ? "available" : "current" });
    } catch (_) { /* Missing or obsolete cache is harmless. */ }
    function publish(changes) {
      if (destroyed) return state;
      state = Object.freeze({ ...state, ...changes });
      for (const listener of listeners) {
        try { listener(state); } catch (_) { /* One closed UI must not interrupt the checker. */ }
      }
      return state;
    }
    function recent(time, interval) {
      const stamp = Number(time);
      return Number.isFinite(stamp) && stamp > 0 && now() >= stamp && now() - stamp < interval;
    }
    async function run(automatic) {
      if (destroyed) return state;
      put("last-attempt", String(now()));
      publish({ phase: "checking", error: "" });
      try {
        const response = await request(endpoint);
        if (destroyed) return state;
        if (response.url !== endpoint) throw new Error("A consulta foi redirecionada. Tente novamente mais tarde.");
        if (response.status === 404) {
          put("release", "null"); put("last-success", String(now()));
          return publish({ phase: "no-release", available: false, latestVersion: "", releaseUrl: "", lastChecked: now(), error: "" });
        }
        if (response.status === 403 || response.status === 429) throw new Error("O GitHub limitou as consultas. Tente novamente mais tarde.");
        if (response.status !== 200) throw new Error("Não foi possível consultar o GitHub. Tente novamente mais tarde.");
        if (typeof response.text !== "string" || response.text.length > 1024 * 1024) throw new Error("Resposta de atualização inválida.");
        let data;
        try { data = JSON.parse(response.text); } catch (_) { throw new Error("Resposta de atualização inválida."); }
        const info = releaseInfo(data, config);
        const available = compareVersions(info.latestVersion, config.version) > 0;
        put("release", JSON.stringify({ tag_name: info.tag, draft: false, prerelease: false }));
        put("last-success", String(now()));
        publish({ ...info, available, phase: available ? "available" : "current", lastChecked: now(), error: "" });
        if (automatic && available && enabled() && get("last-notified", "") !== info.tag) {
          try { if (await notify(info)) put("last-notified", info.tag); } catch (_) { /* Keep the available result even if a window closes. */ }
        }
        return state;
      } catch (error) {
        return publish({ phase: "error", error: error.message || "Falha na conexão. Verifique sua internet e tente novamente." });
      }
    }
    return Object.freeze({
      config,
      get state() { return state; },
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      check({ automatic = false } = {}) {
        if (destroyed || (automatic && !enabled())) return Promise.resolve(state);
        if (inFlight) return inFlight;
        if (automatic && recent(get("last-attempt", ""), DAY)) return Promise.resolve(state);
        if (!online()) return Promise.resolve(automatic ? state : publish({ phase: "error", error: "Você está offline. Conecte-se à internet e tente novamente." }));
        if (!automatic && recent(get("last-attempt", ""), 30 * 1000)) {
          return Promise.resolve(publish({ phase: "error", error: "Aguarde 30 segundos entre consultas." }));
        }
        inFlight = Promise.resolve().then(() => run(automatic)).finally(() => { inFlight = null; });
        return inFlight;
      },
      destroy() { destroyed = true; listeners.clear(); },
    });
  }
  scope.GoldenGateUpdateCore = Object.freeze({ create, compareVersions, releaseInfo });
})(this);

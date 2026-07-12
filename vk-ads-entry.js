/* global vkBridge */
(function () {
  var AD_COOLDOWN_MS = 32000;
  var LS_KEY = "zmei_last_interstitial_ok";
  var APP_ID = 54660972;
  var MAX_LOG = 60;

  var AD_CODE = {
    12: "Uninitialized App",
    13: "Custom handler error",
    20: "No ads",
    1051: "getAppAdvertisementConfig",
  };

  var TYPE_LABEL = {
    interstitial: "Межстраничная",
    reward: "Видео",
    banner: "Баннер",
    entry: "При входе",
    ok_prep: "OK без VK ID",
  };

  var logEntries = [];

  function escHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function stringifyVal(v) {
    if (v == null || v === "") return "";
    if (typeof v === "string") return v;
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    try {
      return JSON.stringify(v);
    } catch (e) {
      return String(v);
    }
  }

  function fmtTime(ts) {
    var d = new Date(ts);
    return (
      String(d.getHours()).padStart(2, "0") +
      ":" +
      String(d.getMinutes()).padStart(2, "0") +
      ":" +
      String(d.getSeconds()).padStart(2, "0")
    );
  }

  function parseVkError(err) {
    if (!err) return { text: "неизвестная ошибка", code: null, raw: null };
    var data = err.error_data || err.data || (err.detail && err.detail.data) || err;
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
      } catch (e) {
        data = { error_description: data };
      }
    }
    var code = data.error_code != null ? data.error_code : err.error_code != null ? err.error_code : null;
    var blob = stringifyVal(err).toLowerCase();
    if (blob.indexOf("1051") !== -1 || blob.indexOf("getappadvertisementconfig") !== -1) code = 1051;
    var parts = [];
    if (err.error_type) parts.push("type: " + err.error_type);
    if (code != null) parts.push("code " + code + (AD_CODE[code] ? " (" + AD_CODE[code] + ")" : ""));
    var reason = stringifyVal(data.error_reason || data.error_description || err.message);
    if (reason && reason.length < 100) parts.push(reason);
    else if (reason) parts.push(reason.slice(0, 97) + "…");
    if (!parts.length) parts.push(stringifyVal(err));
    return { text: parts.join(" · "), code: code, raw: err };
  }

  function logClass(status) {
    if (status === "ok") return "adLog__line--ok";
    if (status === "start") return "adLog__line--start";
    return "adLog__line--fail";
  }

  function pushLog(entry) {
    logEntries.unshift(entry);
    if (logEntries.length > MAX_LOG) logEntries.length = MAX_LOG;
    window.__vkAdLog = logEntries;
    window.dispatchEvent(new CustomEvent("vk-ads-log", { detail: entry }));
    renderLog();
  }

  function adLog(type, method, status, detail) {
    var entry = {
      ts: Date.now(),
      type: type,
      label: TYPE_LABEL[type] || type,
      method: method,
      status: status,
      detail: detail || "",
    };
    pushLog(entry);
    return entry;
  }

  function renderLog() {
    var el = document.getElementById("adLog");
    if (!el) return;
    if (!logEntries.length) {
      el.innerHTML = '<div class="adLog__line adLog__line--muted">Лог пуст.</div>';
      return;
    }
    el.innerHTML = logEntries
      .map(function (e) {
        var line =
          fmtTime(e.ts) +
          " · " +
          e.label +
          " · " +
          e.method +
          " · " +
          e.status.toUpperCase();
        if (e.detail) line += " · " + e.detail;
        return '<div class="adLog__line ' + logClass(e.status) + '">' + escHtml(line) + "</div>";
      })
      .join("");
  }

  function setAdStatus(text, kind) {
    var el = document.getElementById("adStatus");
    if (!el) return;
    el.textContent = text;
    el.className = "adStatus adStatus--" + (kind || "wait");
  }

  function detectHostApp() {
    var host = (location.hostname || "").toLowerCase();
    if (host.indexOf("ok.ru") !== -1) return "ok";
    if (host.indexOf("vk.ru") !== -1 || host.indexOf("vk.com") !== -1) return "vk";
    try {
      if (new URLSearchParams(location.search || "").get("vk_client") === "ok") return "ok";
    } catch (e) {}
    return "unknown";
  }

  function envLabel(env) {
    if (!env) return "Bridge";
    var app = env.app === "ok" ? "OK" : env.app === "vk" ? "VK" : "Bridge";
    return env.platform ? app + " · " + env.platform : app;
  }

  function isOkWithoutVk(env) {
    if (!env || env.app !== "ok") return false;
    var p = env.raw || {};
    var uid = p.vk_user_id;
    try {
      if (!uid) uid = new URLSearchParams(location.search || "").get("vk_user_id");
    } catch (e) {}
    return !uid || String(uid) === "0";
  }

  function getLastAdTs() {
    try {
      return Number(sessionStorage.getItem(LS_KEY) || "0") || 0;
    } catch (e) {
      return 0;
    }
  }

  function markAdShown() {
    try {
      sessionStorage.setItem(LS_KEY, String(Date.now()));
    } catch (e) {}
  }

  function cooldownLeftMs() {
    var last = getLastAdTs();
    if (!last) return 0;
    var left = AD_COOLDOWN_MS - (Date.now() - last);
    return left > 0 ? left : 0;
  }

  function waitUpdateConfig(ms) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        resolve(null);
      }, ms);

      function onEvent(e) {
        if (!e || !e.detail || e.detail.type !== "VKWebAppUpdateConfig") return;
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (typeof vkBridge.unsubscribe === "function") {
          try {
            vkBridge.unsubscribe(onEvent);
          } catch (err) {}
        }
        resolve(e.detail.data || null);
      }

      if (typeof vkBridge.subscribe === "function") vkBridge.subscribe(onEvent);
    });
  }

  function getClientEnv() {
    if (typeof vkBridge === "undefined") {
      return Promise.resolve({ app: detectHostApp(), platform: "unknown", raw: null });
    }
    return vkBridge
      .send("VKWebAppGetLaunchParams")
      .then(function (p) {
        var pl = ((p && p.vk_platform) || "unknown").toLowerCase();
        var app = pl.indexOf("ok") !== -1 ? "ok" : detectHostApp();
        return { app: app, platform: pl, raw: p };
      })
      .catch(function () {
        return vkBridge
          .send("VKWebAppGetClientVersion")
          .then(function (v) {
            var app = (v && v.app) || (v && v.environment === "ok" ? "ok" : null) || detectHostApp();
            return { app: app, platform: ((v && v.platform) || "unknown").toLowerCase(), raw: v };
          })
          .catch(function () {
            return { app: detectHostApp(), platform: "unknown", raw: null };
          });
      });
  }

  function bridgeCall(type, method, params, failEvent) {
    adLog(type, method, "start", params ? stringifyVal(params) : "");
    if (typeof vkBridge === "undefined") {
      adLog(type, method, "fail", "нет vkBridge");
      return Promise.reject({ error_type: "client_error", error_data: { error_code: 12 } });
    }

    return new Promise(function (resolve, reject) {
      var settled = false;
      var onFail = null;

      function settle(ok, payload) {
        if (settled) return;
        settled = true;
        if (onFail && typeof vkBridge.unsubscribe === "function") {
          try {
            vkBridge.unsubscribe(onFail);
          } catch (e) {}
        }
        if (ok) {
          var bad = payload && payload.result === false;
          adLog(type, method, bad ? "fail" : "ok", bad ? "result=false" : "OK");
          if (bad) reject(payload);
          else resolve(payload);
        } else {
          adLog(type, method, "fail", parseVkError(payload).text);
          reject(payload);
        }
      }

      if (failEvent) {
        onFail = function (e) {
          if (!e || !e.detail || e.detail.type !== failEvent) return;
          settle(false, e.detail.data || e.detail);
        };
        vkBridge.subscribe(onFail);
      }

      vkBridge
        .send(method, params)
        .then(function (data) {
          settle(true, data);
        })
        .catch(function (err) {
          settle(false, err);
        });
    });
  }

  function bridgeCallSilent(type, method, params) {
    return bridgeCall(type, method, params).catch(function () {
      return null;
    });
  }

  /** OK без VK ID: пробуем local API перед ShowNativeAds (dev.vk.com/ru/ok/development/bridge) */
  function prepareOkWithoutVk(env) {
    if (!isOkWithoutVk(env)) return Promise.resolve(false);
    if (window.__okLocalPrepared) return Promise.resolve(true);

    var appId = (env.raw && env.raw.vk_app_id) || APP_ID;
    adLog("ok_prep", "prepare", "start", "OK без VK ID → local API");

    return bridgeCallSilent("ok_prep", "VKWebAppGetUserInfo", { use_local: true })
      .then(function () {
        return bridgeCallSilent("ok_prep", "VKWebAppGetAuthToken", {
          app_id: Number(appId),
          scope: "",
          append_local: true,
        });
      })
      .then(function (auth) {
        var token = auth && (auth.local_access_token || auth.access_token);
        if (!token) return null;
        return bridgeCallSilent("ok_prep", "OKWebAppCallAPIMethod", {
          method: "apps.getAppAdvertisementConfig",
          params: { application_key: "", access_token: token, app_id: String(appId), format: "json" },
        });
      })
      .then(function () {
        return bridgeCallSilent("ok_prep", "VKWebAppCallAPIMethod", {
          method: "apps.getAppAdvertisementConfig",
          params: { app_id: appId, v: "5.205" },
          use_local: true,
        });
      })
      .then(function () {
        window.__okLocalPrepared = true;
        adLog("ok_prep", "prepare", "ok", "local API попытка завершена");
        return true;
      })
      .catch(function () {
        adLog("ok_prep", "prepare", "fail", "local API недоступен");
        return false;
      });
  }

  function ensureBridgeInit() {
    if (window.__vkBridgeReady) return window.__vkBridgeReady;
    window.__vkBridgeReady = new Promise(function (resolve, reject) {
      if (typeof vkBridge === "undefined") {
        reject(new Error("no_bridge"));
        return;
      }
      window.__vkBridgeInitSent = true;
      vkBridge
        .send("VKWebAppInit")
        .then(function (d) {
          if (!d || !d.result) {
            reject({ error_type: "client_error", error_data: { error_code: 12 } });
            return;
          }
          return getClientEnv();
        })
        .then(function (env) {
          window.__vkAdEnv = env;
          return prepareOkWithoutVk(env).then(function () {
            resolve(env);
          });
        })
        .catch(reject);
    });
    return window.__vkBridgeReady;
  }

  function beforeShow() {
    return ensureBridgeInit().then(function (env) {
      if (isOkWithoutVk(env)) return prepareOkWithoutVk(env);
    });
  }

  var api = {
    clearLog: function () {
      logEntries.length = 0;
      renderLog();
    },

    showInterstitial: function () {
      return beforeShow().then(function () {
        return bridgeCall(
          "interstitial",
          "VKWebAppShowNativeAds",
          { ad_format: "interstitial" },
          "VKWebAppShowNativeAdsFailed"
        );
      });
    },

    showReward: function () {
      return beforeShow().then(function () {
        return bridgeCall(
          "reward",
          "VKWebAppShowNativeAds",
          { ad_format: "reward", use_waterfall: true },
          "VKWebAppShowNativeAdsFailed"
        );
      });
    },

    showBanner: function () {
      return beforeShow().then(function () {
        return bridgeCall(
          "banner",
          "VKWebAppShowBannerAd",
          { banner_location: "bottom", layout_type: "resize", can_close: true },
          "VKWebAppShowBannerAdFailed"
        ).then(function (data) {
          var sp = document.getElementById("bannerSpacer");
          if (sp) sp.style.height = "52px";
          return data;
        });
      });
    },
  };

  function delay(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  function isNoAdsOr1051(err) {
    var c = parseVkError(err).code;
    return c === 20 || c === 1051;
  }

  function runEntryChain(env) {
    adLog("entry", "VKWebAppInit", "ok", envLabel(env));

    return bridgeCallSilent("entry", "VKWebAppCheckNativeAds", { ad_format: "interstitial" })
      .then(function () {
        setAdStatus(envLabel(env) + " · ShowNativeAds…", "wait");
        return api.showInterstitial();
      })
      .then(function (data) {
        if (data && data.result) {
          markAdShown();
          return { method: "ShowNativeAds", result: true };
        }
        throw { error_type: "client_error", error_data: { error_code: 20 } };
      })
      .catch(function (err) {
        if (!isNoAdsOr1051(err)) throw err;
        return delay(1500).then(function () {
          return api.showInterstitial();
        });
      })
      .then(function (data) {
        if (data && data.result) {
          markAdShown();
          return { method: "ShowNativeAds.retry", result: true };
        }
        if (data && data.method) return data;
        throw { error_type: "client_error", error_data: { error_code: 20 } };
      })
      .catch(function (err) {
        if (!isNoAdsOr1051(err)) throw err;
        return api.showReward().then(function (data) {
          if (data && data.result) {
            markAdShown();
            return { method: "ShowNativeAds.waterfall", result: true };
          }
          throw err;
        });
      });
  }

  function finish(payload) {
    if (window.__vkAdsDone) return;
    window.__vkEntryAd = payload;
    window.__vkAdsDone = true;
    document.body.classList.remove("vk-ads-pending");

    var label = envLabel(payload.env || window.__vkAdEnv);
    if (payload.status === "done") {
      setAdStatus(label + " · показана OK", "ok");
    } else if (payload.status === "skip") {
      setAdStatus(label + " · " + (payload.reasonText || "пропуск"), "cooldown");
    } else if (payload.status === "error") {
      setAdStatus(label + " · " + (payload.parsed || parseVkError(payload.error)).text, "fail");
    }

    window.dispatchEvent(new Event("vk-ads-done"));
  }

  function runEntryAd() {
    window.__vkAdsDone = false;
    setAdStatus("Init…", "wait");
    renderLog();

    var left = cooldownLeftMs();
    if (left > 0) {
      adLog("entry", "cooldown", "fail", Math.ceil(left / 1000) + " сек");
      finish({
        status: "skip",
        reasonText: "Кулдаун " + Math.ceil(left / 1000) + " сек",
        env: window.__vkAdEnv,
      });
      return;
    }

    if (typeof vkBridge === "undefined") {
      finish({ status: "skip", reasonText: "нет bridge", env: { app: detectHostApp() } });
      return;
    }

    ensureBridgeInit()
      .then(function () {
        adLog("entry", "VKWebAppUpdateConfig", "start", "");
        setAdStatus("UpdateConfig…", "wait");
        return waitUpdateConfig(3000).then(function () {
          adLog("entry", "VKWebAppUpdateConfig", "ok", "");
        });
      })
      .then(function () {
        return getClientEnv();
      })
      .then(function (env) {
        window.__vkAdEnv = env;
        return runEntryChain(env);
      })
      .then(function (res) {
        finish({ status: "done", result: true, env: window.__vkAdEnv, method: res.method });
      })
      .catch(function (err) {
        finish({ status: "error", error: err, parsed: parseVkError(err), env: window.__vkAdEnv });
      });
  }

  window.__vkAds = api;
  runEntryAd();
})();

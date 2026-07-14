/* global mailru */
(function () {
  var cfg = window.__GAME_CONFIG || {};
  var APP_ID = cfg.mailAppId || "791969";
  var PRIVATE_KEY = cfg.mailPrivateKey || "";
  var AD_COOLDOWN_MS = 32000;
  var LS_KEY = "zmei_mail_last_interstitial";
  var MAX_LOG = 60;

  var TYPE_LABEL = {
    interstitial: "Межстраничная",
    reward: "Видео",
    entry: "При входе",
    init: "Init",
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

  function logClass(status) {
    if (status === "ok") return "adLog__line--ok";
    if (status === "start") return "adLog__line--start";
    return "adLog__line--fail";
  }

  function pushLog(entry) {
    logEntries.unshift(entry);
    if (logEntries.length > MAX_LOG) logEntries.length = MAX_LOG;
    window.__mailAdLog = logEntries;
    window.dispatchEvent(new CustomEvent("mail-ads-log", { detail: entry }));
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

  function mailruReady() {
    return (
      typeof mailru !== "undefined" &&
      mailru.loader &&
      typeof mailru.loader.require === "function"
    );
  }

  function ensureMailruInit() {
    if (window.__mailruReady) return window.__mailruReady;

    window.__mailruReady = new Promise(function (resolve, reject) {
      if (!mailruReady()) {
        reject(new Error("no_mailru_loader"));
        return;
      }
      if (!PRIVATE_KEY) {
        reject(new Error("no_private_key"));
        return;
      }

      mailru.loader.require("api", function () {
        adLog("init", "mailru.app.init", "start", "app " + APP_ID);
        try {
          mailru.app.init(PRIVATE_KEY);
          adLog("init", "mailru.app.init", "ok", "Mail.ru API");
          resolve({ appId: APP_ID });
        } catch (e) {
          adLog("init", "mailru.app.init", "fail", stringifyVal(e));
          reject(e);
        }
      });
    });

    return window.__mailruReady;
  }

  function callMailru(type, method, run) {
    adLog(type, method, "start", "");
    return ensureMailruInit().then(function () {
      return new Promise(function (resolve, reject) {
        try {
          run(function (result) {
            var ok =
              result &&
              result.result === "ok" &&
              (result.status === "ad_shown" ||
                result.status === "complete" ||
                result.status === "ready" ||
                result.status === "ad_prepared");
            if (ok) {
              adLog(type, method, "ok", result.status || "OK");
              resolve({ result: true, data: result });
            } else {
              var detail = result ? result.status || stringifyVal(result) : "no response";
              adLog(type, method, "fail", detail);
              reject(result || { result: "error", status: "unknown" });
            }
          });
        } catch (e) {
          adLog(type, method, "fail", stringifyVal(e));
          reject(e);
        }
      });
    });
  }

  var api = {
    clearLog: function () {
      logEntries.length = 0;
      renderLog();
    },

    showInterstitial: function () {
      return callMailru("interstitial", "mailru.ads.interstitial.show", function (cb) {
        mailru.ads.interstitial.show(cb);
      }).then(function (data) {
        markAdShown();
        return data;
      });
    },

    showReward: function () {
      return ensureMailruInit().then(function () {
        return new Promise(function (resolve, reject) {
          adLog("reward", "mailru.ads.rewarded.load", "start", "");
          mailru.ads.rewarded.load(function (loadResult) {
            if (!loadResult || loadResult.result !== "ok" || loadResult.status !== "ready") {
              adLog(
                "reward",
                "mailru.ads.rewarded.load",
                "fail",
                loadResult ? loadResult.status : "empty"
              );
              reject(loadResult || { result: "error", status: "empty" });
              return;
            }
            adLog("reward", "mailru.ads.rewarded.load", "ok", "ready");
            mailru.ads.rewarded.show(function (showResult) {
              if (showResult && showResult.result === "ok" && showResult.status === "complete") {
                adLog("reward", "mailru.ads.rewarded.show", "ok", "complete");
                markAdShown();
                resolve({ result: true, data: showResult });
              } else {
                adLog(
                  "reward",
                  "mailru.ads.rewarded.show",
                  "fail",
                  showResult ? showResult.status : "error"
                );
                reject(showResult || { result: "error" });
              }
            });
          });
        });
      });
    },

    showBanner: function () {
      return Promise.reject({
        result: "error",
        status: "not_supported",
        message: "Mail.ru JS API не поддерживает баннерную рекламу",
      });
    },
  };

  function finish(payload) {
    if (window.__mailAdsDone) return;
    window.__mailEntryAd = payload;
    window.__mailAdsDone = true;
    document.body.classList.remove("mail-ads-pending");

    if (payload.status === "done") {
      setAdStatus("Мой Мир · показана OK", "ok");
    } else if (payload.status === "skip") {
      setAdStatus("Мой Мир · " + (payload.reasonText || "пропуск"), "cooldown");
    } else if (payload.status === "error") {
      setAdStatus("Мой Мир · " + (payload.reasonText || "ошибка"), "fail");
    }

    window.dispatchEvent(new Event("mail-ads-done"));
  }

  function runEntryAd() {
    window.__mailAdsDone = false;
    setAdStatus("Mail.ru Init…", "wait");
    renderLog();

    var left = cooldownLeftMs();
    if (left > 0) {
      adLog("entry", "cooldown", "fail", Math.ceil(left / 1000) + " сек");
      finish({
        status: "skip",
        reasonText: "Кулдаун " + Math.ceil(left / 1000) + " сек",
      });
      return;
    }

    if (!mailruReady()) {
      finish({ status: "skip", reasonText: "нет Mail.ru loader (откройте в Моём Мире)" });
      return;
    }

    api
      .showInterstitial()
      .then(function () {
        finish({ status: "done", result: true, method: "interstitial" });
      })
      .catch(function (err) {
        var status = err && err.status;
        if (status === "no_ads" || status === "empty" || status === "call_limit") {
          return api
            .showReward()
            .then(function () {
              finish({ status: "done", result: true, method: "reward" });
            })
            .catch(function (err2) {
              finish({
                status: "error",
                reasonText: (err2 && err2.status) || status || "нет рекламы",
                error: err2 || err,
              });
            });
        }
        finish({
          status: "error",
          reasonText: status || stringifyVal(err),
          error: err,
        });
      });
  }

  window.__mailRunEntryAd = runEntryAd;
  window.__mailAds = api;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", runEntryAd);
  } else {
    runEntryAd();
  }
})();

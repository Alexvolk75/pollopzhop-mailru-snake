/* global mailru */
(() => {
  async function init() {
    if (window.__mailruReady) {
      try {
        await window.__mailruReady;
        return { available: true };
      } catch {
        return { available: false };
      }
    }
    return { available: false };
  }

  async function share(text) {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true, method: "clipboard" };
    } catch {
      return { ok: false, method: "none" };
    }
  }

  async function showAd({ format = "interstitial" } = {}) {
    const ads = window.__mailAds;
    if (!ads) return { ok: false, reason: "no_ads_api" };

    try {
      const data =
        format === "reward"
          ? await ads.showReward()
          : format === "banner"
            ? await ads.showBanner()
            : await ads.showInterstitial();
      return { ok: !!data?.result, data };
    } catch (e) {
      return {
        ok: false,
        reason: e?.status || e?.message || "ads_error",
        error: e,
      };
    }
  }

  window.MailMini = { init, share, showAd };
})();

(() => {
    "use strict";
    const bridge = window.vkBridge;
    const params = new URLSearchParams(location.search);
    const locale = params.get("vk_language") || params.get("language") ||
        ({"0":"ru","3":"en","4":"es","6":"de","7":"fr"})[params.get("vk_lang")] || navigator.language || "ru";
    const messages = {
        ru: ["Советский ломбард", "Открываем приёмную…", "Не удалось запустить игру. Обновите страницу."],
        en: ["Soviet Pawnshop", "Opening the shop…", "The game could not start. Reload the page."],
        de: ["Sowjetisches Pfandhaus", "Das Pfandhaus öffnet…", "Spielstart fehlgeschlagen. Lade die Seite neu."],
        es: ["Casa de empeños soviética", "Abriendo la tienda…", "No se pudo iniciar el juego. Recarga la página."],
        fr: ["Le mont-de-piété soviétique", "Ouverture du comptoir…", "Impossible de lancer le jeu. Rechargez la page."],
        pt: ["Casa de penhores soviética", "A abrir a loja…", "Não foi possível iniciar o jogo. Recarregue a página."]
    };

    const code = locale.split(/[-_]/)[0].toLowerCase();
    const lang = Object.hasOwnProperty.call(messages, code) ? code : "ru";
    const [title, loading, errorText] = messages[lang];
    document.documentElement.lang = lang;
    document.title = title;
    document.getElementById("game-title").textContent = title;
    document.getElementById("status").textContent = loading;
    let unity, connected = false, initialized = false, ads = false, visible = true;
    let blurred = false, hidden = false, playing = false, busy = false, result = 0;
    let elapsed = 0, started = null;
    const interval = 180000;
    const stats = { reward: { requests:0, available:0, successes:0 },
        interstitial: { requests:0, available:0, successes:0 } };

    function paused() { return !visible || blurred || hidden || document.hidden; }
    function track() {
        const now = performance.now();
        if (started !== null) elapsed += Math.max(0, now - started);
        started = playing && !paused() && !busy ? now : null;
    }
    function syncPause() {
        track();
        if (paused()) unity?.SendMessage("Lombard Reimagined", "OnBrowserSuspended");
    }
    document.addEventListener("visibilitychange", syncPause);
    window.addEventListener("blur", () => { blurred = true; syncPause(); });
    window.addEventListener("focus", () => { blurred = false; syncPause(); });
    window.addEventListener("pagehide", () => { hidden = true; syncPause(); });
    window.addEventListener("pageshow", () => { hidden = false; blurred = false; syncPause(); });

    async function send(name, args, timeout) {
        let timer;
        try {
            return await Promise.race([
                bridge.send(name, args),
                new Promise(resolve => { timer = setTimeout(() => resolve(null), timeout); })
            ]);
        } catch (_) { return null; }
        finally { clearTimeout(timer); }
    }
    async function init() {
        try {
            if (!bridge || !(bridge.isEmbedded() || bridge.isWebView())) return;
            bridge.subscribe(({ detail }) => {
                if (detail?.type === "VKWebAppViewHide") visible = false;
                else if (detail?.type === "VKWebAppViewRestore") { visible = true; blurred = false; }
                else return;
                syncPause();
            });
            const response = await send("VKWebAppInit", {}, 4000);
            connected = !!response && response.result !== false;
            ads = connected && bridge.supports("VKWebAppCheckNativeAds") && bridge.supports("VKWebAppShowNativeAds");
        } catch (_) { ads = false; }
        finally { initialized = true; }
    }
    function interstitialReady() {
        track();
        return ads && !busy && !paused() && elapsed >= interval;
    }
    async function requestAd(rewarded) {
        if (busy) return;
        result = 0;
        if (!ads || paused() || (!rewarded && !interstitialReady())) return;
        busy = true;
        track();
        const ad_format = rewarded ? "reward" : "interstitial";
        const counts = stats[ad_format];
        counts.requests++;
        try {
            const check = await send("VKWebAppCheckNativeAds", { ad_format }, 3500);
            if (check?.result !== true || paused()) return;
            counts.available++;
            // Never substitute an interstitial for an optional reward.
            elapsed = 0;
            const shown = await send("VKWebAppShowNativeAds", { ad_format }, 120000);
            if (shown?.result === true) { counts.successes++; result = 1; }
        } finally {
            busy = false;
            track();
        }
    }
    window.LombardVK = {
        bindUnity(instance) { unity = instance; syncPause(); },
        status: () => initialized ? 1 : 0,
        language: () => lang,
        ready() { document.getElementById("loading")?.remove(); },
        bootFailed(error) {
            const label = document.getElementById("status");
            if (label) label.textContent = errorText;
            if (error) console.error(error);
        },
        gameplay(active) { playing = active; track(); },
        paused, adsEnabled: () => ads, interstitialReady, requestAd,
        adState: () => busy ? -1 : result,
        diagnostics() { track(); return { initialized, connected, ads, elapsed, stats: JSON.parse(JSON.stringify(stats)) }; }
    };
    init();
})();

/* تثبيت خميلة على الجهاز: زر تثبيت حقيقي على أندرويد/كمبيوتر (beforeinstallprompt)
   وإرشاد «إضافة إلى الشاشة الرئيسية» على iOS. طبقة تثبيت فقط، لا تمس التطبيق. */
(function () {
  "use strict";
  var KEY = "khamila-install-dismissed-at";
  var standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  if (standalone) return;
  try {
    var dismissed = Number(localStorage.getItem(KEY) || 0);
    if (dismissed && Date.now() - dismissed < 14 * 24 * 3600 * 1000) return;
  } catch (_) {}

  var deferred = null;
  var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);

  function dismiss(bar) {
    try { localStorage.setItem(KEY, String(Date.now())); } catch (_) {}
    bar.remove();
  }

  function showBar(mode) {
    if (document.getElementById("kh-install-bar")) return;
    var bar = document.createElement("div");
    bar.id = "kh-install-bar";
    bar.setAttribute("dir", "rtl");
    bar.setAttribute("role", "dialog");
    bar.setAttribute("aria-label", "تثبيت تطبيق خميلة");
    bar.style.cssText =
      "position:fixed;inset-inline:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:99999;" +
      "display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:18px;" +
      "background:#171717;color:#FAF7F2;border:1px solid rgba(182,154,101,.55);" +
      "box-shadow:0 18px 44px rgba(23,23,23,.38);font-family:'IBM Plex Sans Arabic',system-ui,sans-serif;" +
      "max-width:480px;margin-inline:auto;";
    var text = mode === "ios"
      ? "<strong style='display:block;font-size:15px'>ثبّتي خميلة على جهازك</strong>" +
        "<span style='font-size:13px;color:#D8D2C6'>اضغطي زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»</span>"
      : "<strong style='display:block;font-size:15px'>ثبّتي خميلة على جهازك</strong>" +
        "<span style='font-size:13px;color:#D8D2C6'>تطبيق كامل الشاشة بأيقونة على الشاشة الرئيسية</span>";
    bar.innerHTML =
      "<img src='/icon-192.png' alt='' width='44' height='44' style='border-radius:12px;background:#F4F0E9;flex:none'>" +
      "<div style='flex:1;min-width:0'>" + text + "</div>" +
      (mode === "prompt"
        ? "<button id='kh-install-btn' style='flex:none;border:0;cursor:pointer;border-radius:12px;padding:10px 16px;background:#B69A65;color:#171717;font-weight:700;font-size:14px;font-family:inherit'>تثبيت</button>"
        : "") +
      "<button id='kh-install-close' aria-label='إغلاق' style='flex:none;border:0;cursor:pointer;background:transparent;color:#D8D2C6;font-size:18px;line-height:1;padding:6px'>×</button>";
    document.body.appendChild(bar);
    bar.querySelector("#kh-install-close").addEventListener("click", function () { dismiss(bar); });
    var btn = bar.querySelector("#kh-install-btn");
    if (btn) {
      btn.addEventListener("click", function () {
        if (!deferred) return;
        deferred.prompt();
        deferred.userChoice.then(function (choice) {
          if (choice && choice.outcome === "accepted") bar.remove();
          else dismiss(bar);
          deferred = null;
        }).catch(function () { dismiss(bar); });
      });
    }
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferred = e;
    showBar("prompt");
  });
  window.addEventListener("appinstalled", function () {
    var bar = document.getElementById("kh-install-bar");
    if (bar) bar.remove();
    deferred = null;
  });
  if (isIOS && isSafari) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { showBar("ios"); });
    } else {
      showBar("ios");
    }
  }
})();

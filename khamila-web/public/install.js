/* التقاط مبكر لحدث تثبيت خميلة قبل تحميل التطبيق:
   زر «تثبيت التطبيق على هذا الجهاز» في شاشة تسجيل الدخول يستدعي
   هذا الحدث عند الضغط فيظهر تثبيت النظام الحقيقي (أندرويد/تابلت/
   لابتوب/كمبيوتر). على آيفون/آيباد لا يوجد حدث تثبيت في سفاري،
   والزر نفسه يعرض خطوات «إضافة إلى الشاشة الرئيسية».
   لا شريط عائم ولا إزعاج: التثبيت من زر الدخول فقط. */
(function () {
  "use strict";
  window.__khDeferredInstallPrompt = null;
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    window.__khDeferredInstallPrompt = e;
    window.dispatchEvent(new Event("kh-install-prompt-ready"));
  });
  window.addEventListener("appinstalled", function () {
    window.__khDeferredInstallPrompt = null;
  });
})();

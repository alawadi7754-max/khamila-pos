/* بديل ويب لماكرو actionFields: يرجع خصائص فارغة لأي مسار،
   فتبقى الحقول كما هي بصرياً ووظيفياً والتحقق النهائي على الخادم بنفس مخططات zod. */
const empty: Record<string, unknown> = {};
const proxy: any = new Proxy(empty, {
  get(_t, prop) {
    if (prop === Symbol.iterator) return undefined;
    return proxy;
  },
});
export function actionFields<T = any>(): any {
  return proxy;
}

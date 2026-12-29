/* بديل @hatch/space-sdk داخل Worker: z من المدقق الخفيف، وdefineAction هوية. */
import { z } from "./zod-lite.mjs";
export { z };
export function defineAction(def) { return def; }

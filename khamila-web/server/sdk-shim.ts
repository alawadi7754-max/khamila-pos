/* بديل خادم الويب لواجهات @hatch/space-sdk: defineAction هوية، وz من zod نفسه. */
import { z } from "zod";
export { z };

export interface Ctx {
  db<T = any>(): any;
  blobs: {
    put(key: string, bytes: Uint8Array, opts?: { contentType?: string }): Promise<void>;
    getUrl(key: string): Promise<string>;
  };
  inference: {
    complete(prompt: string, opts: { schema: any; system?: string; images?: any[]; timeout_secs?: number }): Promise<any>;
  };
  invalidateQueries(): void;
}

export interface ActionDef {
  description: string;
  request: z.ZodType;
  response: z.ZodType;
  handler: (ctx: Ctx, args: any) => Promise<any>;
}
export type ActionsModule = Record<string, ActionDef>;
export function defineAction(def: ActionDef): ActionDef {
  return def;
}

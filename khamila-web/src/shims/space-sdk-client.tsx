/* بديل ويب لواجهات @hatch/space-sdk/client بنفس الأسماء والسلوك الظاهر. */
import { QueryClient } from "@tanstack/react-query";
import type { CSSProperties } from "react";

export const spaceQueryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 5000 } },
});

export function SafeAreaTopScrim({ backgroundColor }: { backgroundColor?: string }) {
  const style: CSSProperties = {
    position: "fixed", top: 0, left: 0, right: 0,
    height: "env(safe-area-inset-top, 0px)",
    backgroundColor: backgroundColor || "transparent",
    zIndex: 60, pointerEvents: "none",
  };
  return <div style={style} aria-hidden="true" />;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk)
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

export async function fileToBase64(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  const buf = new Uint8Array(await file.arrayBuffer());
  return { dataBase64: bytesToBase64(buf), mimeType: file.type || "application/octet-stream" };
}

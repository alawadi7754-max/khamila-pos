declare module "*.css";
declare module "*.jpg" { const src: string; export default src; }
declare module "*.png" { const src: string; export default src; }
declare module "*.webp" { const src: string; export default src; }
declare module "*.mp4" { const src: string; export default src; }
declare module "*.webm" { const src: string; export default src; }
declare module "qrcode" {
  const QRCode: { toDataURL: (text: string, opts?: Record<string, unknown>) => Promise<string> };
  export default QRCode;
}
interface ImportMeta {
  glob: (pattern: string, options?: Record<string, unknown>) => Record<string, unknown>;
}
declare module "*.m4a" { const src: string; export default src; }

// Names the app's plain scripts share through window (cutout/index.html loads them in order), and browser
// features newer than TypeScript's DOM types. Used only by the type check (tsconfig.json, npm run typecheck);
// nothing here is built or shipped.
declare function cutoutPatchFill(data: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, method?: string): unknown;
interface Window {
  CutoutPixels: any; CutoutScan: any; CutoutSnap: any; CutoutExpr: any; CutoutFigma: any; Cutout: any; CUTOUT_VERSION: string;
  cutoutNative?: any; cutoutHost?: any;
  fzstd: any; kiwi: any;
  showSaveFilePicker?: (options?: any) => Promise<any>;
  EyeDropper?: any;
}
interface Navigator { userAgentData?: { platform?: string; getHighEntropyValues?: (hints: string[]) => Promise<any> } }

import { requireOptionalNativeModule } from "expo";
import type { PickedPhoto } from "./discover";

/**
 * Shrink a photo before upload: long edge ≤ 1600px, JPEG. Cuts a multi-MB original to a few
 * hundred KB, which is most of the wait on a mobile connection, and is still well above what the
 * vision model looks at. Re-encoding also drops EXIF (GPS etc.); the shooting time is read from
 * the picker before this runs.
 *
 * expo-image-manipulator is a native module. On a dev build made before it was added, the native
 * side is missing; we check for it first and upload the original instead. (A try/catch around the
 * require is not enough: in dev, Metro reports a module that throws while loading as an error
 * before our catch sees it.)
 */
const MAX_EDGE = 1600;

type Manipulator = typeof import("expo-image-manipulator");
let mod: Manipulator | null | undefined;
function load(): Manipulator | null {
  if (mod === undefined) {
    if (!requireOptionalNativeModule("ExpoImageManipulator")) return (mod = null);
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      mod = require("expo-image-manipulator") as Manipulator;
    } catch {
      mod = null;
    }
  }
  return mod;
}

export async function shrinkForUpload(photo: PickedPhoto): Promise<{ uri: string; mimeType: string }> {
  const original = { uri: photo.uri, mimeType: photo.mimeType };
  const long = Math.max(photo.width || 0, photo.height || 0);
  const isJpeg = photo.mimeType.toLowerCase() === "image/jpeg";
  if (long > 0 && long <= MAX_EDGE && isJpeg) return original;
  const m = load();
  if (!m) return original;
  try {
    let ctx = m.ImageManipulator.manipulate(photo.uri);
    if (long > MAX_EDGE) ctx = ctx.resize(photo.width >= photo.height ? { width: MAX_EDGE } : { height: MAX_EDGE });
    const image = await ctx.renderAsync();
    const out = await image.saveAsync({ compress: 0.8, format: m.SaveFormat.JPEG });
    return { uri: out.uri, mimeType: "image/jpeg" };
  } catch {
    return original;
  }
}

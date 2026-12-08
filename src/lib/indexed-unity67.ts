import { unstable_cache } from "next/cache";
import { getTrackedVersionLines } from "./db/repositories";
import { parseUnityVersion } from "./parsers/version";
import type { ReleaseGuide } from "./release-guides";

const cachedUnity67 = unstable_cache(async () => {
  const line = (await getTrackedVersionLines()).find(({ minorLine }) => minorLine === "6000.7");
  return line ? { ...line, stable: !parseUnityVersion(line.latestVersion).isPrerelease } : null;
}, ["whats-new-indexed-unity-6-7"], { revalidate: 300 });

export async function loadIndexedUnity67() {
  try {
    return await cachedUnity67();
  } catch (error) {
    console.error("Could not check the indexed Unity 6.7 release", error);
    return null;
  }
}

export function indexedSuccessor(guide: ReleaseGuide, unity67: Awaited<ReturnType<typeof loadIndexedUnity67>>) {
  return guide.version === "6.6" && unity67?.stable ? "Unity 6.7" : undefined;
}

export async function loadIndexedSuccessor(guide: ReleaseGuide) {
  return guide.version === "6.6" ? indexedSuccessor(guide, await loadIndexedUnity67()) : undefined;
}

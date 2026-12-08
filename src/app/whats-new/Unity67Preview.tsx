import { loadIndexedUnity67 } from "@/lib/indexed-unity67";
import { SUPPORT_SOURCE, UNITY_67_GUIDE_PATH } from "@/lib/release-guides";
import { pageSocialMetadata } from "@/lib/site";
import { UNITE_TOKYO_PATH } from "@/lib/unite-event-paths";
import { UNITE_TOKYO_ATRIO_IMAGE, UNITE_TOKYO_BUNNY_BLITZ_IMAGE } from "@/lib/unite-tokyo";
import { ExternalLink } from "../_components/ExternalLink";
import { CardImage } from "./CardImage";
import styles from "./unity-6-7-preview.module.css";

const title = "What’s new in Unity 6.7?";
const description = "Explore Unity 6.7 with sample projects for real-time lighting and 2D physics, plus UI Toolkit, Shader Graph, and experimental runtime features.";
export const unity67PreviewMetadata = {
  title, description, alternates: { canonical: UNITY_67_GUIDE_PATH },
  ...pageSocialMetadata({ title, description, path: UNITY_67_GUIDE_PATH })
};

const samples = [
  {
    title: "Light changing scenes in real time",
    name: "Atrio",
    image: UNITE_TOKYO_ATRIO_IMAGE,
    summary: "Surface Cache GI gives URP real-time bounced lighting without a lightmap bake. In Atrio, move the sun or point the flashlight at a wall to see the indirect light update. The sample also shows screen-space reflections and ambient occlusion.",
    setup: "Unity published the sample for 6000.7.0b8 or later and URP 17.7.0. After importing the Asset Store version, run Tools → Atrio → Apply Project Settings.",
    walkthrough: "https://discussions.unity.com/t/atrio-is-here-a-new-sample-project-announced-during-unite-tokyo-2026/1742672/1"
  },
  {
    title: "Build destructible 2D scenes",
    name: "Bunny Blitz Physics",
    image: UNITE_TOKYO_BUNNY_BLITZ_IMAGE,
    summary: "Use Physics Pose to add a GameObject to the simulation, Physics Area to give it a shape, and constraints to connect bodies. Bunny Blitz Physics shows those components working together in breakable tilemaps, rotating rooms, and puzzles with many moving objects.",
    setup: "The sample targets 6000.7.0b9 with URP. Physics Core 2D and Rigidbody 2D run separate simulations, so bodies interact only within their own system.",
    walkthrough: "https://discussions.unity.com/t/bunny-blitz-2d-physics-core-sample-project-and-walkthrough/1743050"
  }
] as const;

const features = [
  {
    title: "Edit and animate UI in the Scene view",
    summary: "UI Toolkit lets you place screen-space or world-space UI in the scene and keyframe visual elements in the Animation window. A single clip can animate UI and GameObjects together. USS adds gap, z-index, and background gradients.",
    detail: "CSS Grid and reusable visual element components are separate experimental options in Project Settings → UI Toolkit.",
    source: "https://discussions.unity.com/t/state-of-ui-toolkit-in-unity-6-7/1736756",
    sourceLabel: "Unity’s UI Toolkit update"
  },
  {
    title: "Set stencil rules in Shader Graph",
    summary: "URP Lit and Unlit Shader Graph materials can set their own stencil rules and depth overrides. Use this to mask draws by material and choose which shader passes apply the override.",
    detail: "In Package Manager, open the URP package’s Samples tab and import Shader Graph Stencil Override Samples.",
    source: "https://discussions.unity.com/t/graphics-updates-with-the-unity-6-7-beta-release-we-want-to-hear-your-feedback/1737140",
    sourceLabel: "Unity’s graphics update"
  },
  {
    title: "Try CoreCLR in a desktop Player",
    status: "Experimental",
    summary: "Unity 6.7 offers an experimental CoreCLR desktop Player so you can test your project’s runtime compatibility. The 6.7 Editor still runs on Mono. CoreCLR in the Editor is part of Unity 7’s transition.",
    detail: "Install the experimental CoreCLR Build Support module for your target. Unity lists modules for Windows, macOS, and Linux.",
    source: "https://discussions.unity.com/t/coreclr-scripting-and-net-update-october-2026/1738338",
    sourceLabel: "Unity’s CoreCLR update"
  },
  {
    title: "Test neural texture compression",
    status: "Experimental",
    summary: "Neural Texture Compression packs a set of URP material textures together. A small neural network reconstructs the maps at runtime. The memory savings depend on the texture set and the compression you used before.",
    detail: "Unity provides an Atrio branch for comparing the compressed materials with the original scene. Its setup guide lists the supported graphics APIs and hardware.",
    source: "https://discussions.unity.com/t/neural-texture-compression-in-unity-6-7/1742548",
    sourceLabel: "Unity’s texture compression setup"
  }
];

export async function Unity67Preview() {
  const release = await loadIndexedUnity67();
  const beta = release?.stream === "beta" && !release.stable;
  const build = release?.latestVersion;
  const notes = release?.stable ? `/releases/${encodeURIComponent(release.latestVersion)}` : "/explorer?minorLine=6000.7";
  const download = beta ? `https://unity.com/releases/editor/beta/${encodeURIComponent(release.latestVersion)}` : "https://unity.com/releases/editor/archive";

  return <article className="release-guide">
    <nav className="guide-breadcrumb" aria-label="Breadcrumb">
      <a href="/whats-new">What’s new</a><span aria-hidden="true"> / </span><span aria-current="page">Unity 6.7</span>
    </nav>
    <header className="guide-hero">
      <h1>{title}</h1>
      {release && <div className="guide-badges">
        {beta && <span className="guide-badge guide-badge--quiet">Beta</span>}
        {release.stable && <span className="guide-badge guide-badge--active">{release.stream === "LTS" ? "Long-term support" : "Stable release"}</span>}
        <span className="guide-badge">{build}</span>
      </div>}
      <nav className={styles.actions} aria-label="Unity 6.7 downloads and notes">
        <ExternalLink href={download} className="btn btn--primary">{beta ? "Download the beta" : "Unity download archive"}</ExternalLink>
        <a className="btn btn--secondary" href={notes}>Release notes</a>
      </nav>
    </header>
    <section aria-labelledby="unity-67-samples" className={styles.section}>
      <h2 id="unity-67-samples">Sample projects</h2>
      <div className="guide-grid">
        {samples.map(sample => <article key={sample.name} className={styles.card}>
          <CardImage image={sample.image} eager />
          <div className={styles.copy}>
            <h3>{sample.title}</h3>
            <p>{sample.summary}</p>
            <p>{sample.setup}</p>
            <div className={styles.links}>
              <ExternalLink href={sample.image.source}>Get {sample.name}</ExternalLink>
              <ExternalLink href={sample.walkthrough}>{sample.name} walkthrough</ExternalLink>
            </div>
          </div>
        </article>)}
      </div>
    </section>
    <section aria-labelledby="unity-67-features" className={styles.section}>
      <h2 id="unity-67-features">More changes in 6.7</h2>
      <div className="guide-grid">
        {features.map(feature => <article key={feature.title} className={styles.card}>
          <div className={styles.copy}>
            <h3>{feature.title}</h3>
            {feature.status && <div className="guide-badges"><span className="guide-badge guide-badge--quiet">{feature.status}</span></div>}
            <p>{feature.summary}</p>
            <p>{feature.detail}</p>
            <div className={styles.links}><ExternalLink href={feature.source}>{feature.sourceLabel}</ExternalLink></div>
          </div>
        </article>)}
      </div>
    </section>
    <nav className={styles.actions} aria-label="More Unity 6.7 resources">
      <ExternalLink href="https://docs.unity.com/en-us/engine/6000.7/manual">Unity 6.7 manual</ExternalLink>
      <a href="/compare">Compare Editor versions</a>
      <ExternalLink href={SUPPORT_SOURCE}>Unity 6 support policy</ExternalLink>
      <a href={`${UNITE_TOKYO_PATH}/unity-6-7-and-unity-7`}>Unity 6.7 and Unity 7 at Unite Tokyo</a>
    </nav>
  </article>;
}

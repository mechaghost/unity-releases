import { LocalUpdatedTime } from "../_components/LocalUpdatedTime";
import { indexedSuccessor, loadIndexedUnity67 } from "@/lib/indexed-unity67";
import { lastDataUpdate } from "@/lib/last-data-update";
import { RELEASE_GUIDES, RELEASE_GUIDES_REVIEWED, formatGuideDate, guideStatus } from "@/lib/release-guides";
import { pageSocialMetadata } from "@/lib/site";
import { UNITY_EVENTS_PATH, UNITE_TOKYO_PATH } from "@/lib/unite-event-paths";
import { UNITE_TOKYO_ATRIO_IMAGE } from "@/lib/unite-tokyo";
import { GuideCard, ReleaseOverviewCard } from "./GuideParts";
import { ToolingCards } from "./ToolingGuides";
import { MoreUpdates } from "./MoreUpdates";
import { EngineFeatureCards } from "./by-feature/EngineFeatureCards";
import { EventCards } from "./events/EventCards";
import engineFeatureStyles from "./by-feature/engine-features.module.css";

export const dynamic = "force-dynamic";
const description = "Explore what changed across Unity 6 releases and check the support status of each version.";
export const metadata = {
  title: "What’s new in Unity", description,
  alternates: { canonical: "/" },
  ...pageSocialMetadata({ title: "What’s new in Unity", description, path: "/" })
};

function Unity67Card({ release }: { release: Awaited<ReturnType<typeof loadIndexedUnity67>> }) {
  const stable = release?.stable ? release : null;
  const isBeta = release?.stream === "beta";
  const title = stable?.stream === "LTS" ? "Unity 6.7 LTS" : "Unity 6.7";
  const href = stable ? `/releases/${encodeURIComponent(stable.latestVersion)}` : `${UNITE_TOKYO_PATH}/unity-6-7-and-unity-7`;
  const action = stable ? "View release notes" : isBeta ? "Explore the beta" : "View overview";
  const linkLabel = stable ? `View release notes for ${title}` : isBeta ? "Explore the Unity 6.7 beta" : "View the Unity 6.7 overview";
  const summary = stable
    ? "Changes, fixes, and known issues in the latest Unity 6.7 build."
    : "Surface Cache GI in URP, Physics Core 2D improvements, and experimental CoreCLR for desktop players.";

  return <ReleaseOverviewCard title={title} href={href} linkLabel={linkLabel} action={action} summary={summary}
    image={UNITE_TOKYO_ATRIO_IMAGE} eager highPriority>
    {(stable || isBeta) && <div className="guide-badges">
      <span className="guide-badge guide-badge--quiet">{stable ? "Stable release" : "Beta"}</span>
    </div>}
    {stable && <div className="guide-card-support">Latest indexed build {stable.latestVersion}</div>}
    {isBeta && <div className="guide-card-support">Preview of the next LTS release</div>}
  </ReleaseOverviewCard>;
}

export default async function WhatsNewPage() {
  const now = new Date();
  const published = RELEASE_GUIDES.filter(guide => guide.released <= now.toISOString().slice(0, 10));
  const hasUnity67Guide = published.some(guide => guide.version === "6.7");
  const [updatedAt, unity67] = await Promise.all([lastDataUpdate(), hasUnity67Guide ? null : loadIndexedUnity67()]);
  const current = published.filter(guide => guideStatus(guide, now, indexedSuccessor(guide, unity67)).label !== "Superseded");
  return <div className="release-guide">
    <header className="guide-hero page-header__title-row"><h1>What’s new in Unity?</h1><LocalUpdatedTime timestamp={updatedAt} /></header>
    <section id="release-guides" aria-label="Release guides">
      <div className="guide-grid">
        {!hasUnity67Guide && <Unity67Card release={unity67} />}
        {current.map((guide, index) => <GuideCard key={guide.slug} guide={guide} now={now} eager={index === 0} highPriority={hasUnity67Guide && index === 0} />)}
      </div>
      <nav className="guide-browse-links" aria-label="Browse release guides">
        <a href="/whats-new/unity-6-features">Browse all Unity 6 features <span aria-hidden="true">→</span></a>
        <a href="/whats-new/past-releases">Past releases <span aria-hidden="true">→</span></a>
      </nav>
    </section>
    <section className={engineFeatureStyles.areaSection} aria-labelledby="unity-events-heading">
      <h2 id="unity-events-heading">Events</h2>
      <EventCards headingLevel={3} />
      <nav className="guide-browse-links" aria-label="Browse events">
        <a href={UNITY_EVENTS_PATH}>All events <span aria-hidden="true">→</span></a>
      </nav>
    </section>
    <section className={engineFeatureStyles.areaSection} aria-labelledby="browse-engine-features">
      <h2 id="browse-engine-features">Browse by engine feature</h2>
      <EngineFeatureCards headingLevel={3} />
    </section>
    <ToolingCards />
    <MoreUpdates />
    <footer className="guide-footer">Independent guides · Reviewed <time dateTime={RELEASE_GUIDES_REVIEWED}>{formatGuideDate(RELEASE_GUIDES_REVIEWED)}</time>. <a href="/releases">All Editor releases</a></footer>
  </div>;
}

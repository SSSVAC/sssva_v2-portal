import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { ReportShell } from "@/components/reports/report-shell";
import { CATEGORY_META, getReport, REPORT_REGISTRY } from "@/lib/reports/registry";
import { requireViewerForPath, viewerChrome } from "@/lib/auth/viewer";
import { ShareLinkButton } from "@/components/share/share-link-button";
import {
  guestCanSeeMonthReport,
  guestCanSeeReport,
  isMonthKey,
  isMonthScopedReport,
  reportScopePath
} from "@/lib/auth/guest-scope";
import type { ReportCategory } from "@/lib/reports/types";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ category: string; slug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

// The browser tab names the report — "Monthly Report (Dec 2026) - SSSVA
// Portal" when a month is pinned in the URL. Auth runs first here too, so a
// valid slug and a typo still look alike to someone who isn't signed in.
export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { category, slug } = await params;
  const query = await searchParams;
  await requireViewerForPath(reportScopePath(category, slug, query.month));
  const definition = getReport(category, slug);

  if (!definition) return {};

  const [year, month] = isMonthKey(query.month) ? query.month.split("-").map(Number) : [];
  const monthLabel = year
    ? new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(
        new Date(year, month - 1, 1)
      )
    : null;

  return {
    title: `${definition.title}${monthLabel && isMonthScopedReport(category, slug) ? ` (${monthLabel})` : ""} - SSSVA Portal`
  };
}

export default async function ReportPage({ params, searchParams }: PageProps) {
  // Auth always runs BEFORE the registry lookup, so an anonymous visitor
  // gets the same redirect for a valid slug and a typo. Don't reorder this.
  const { category, slug } = await params;
  const query = await searchParams;
  // A month-scoped report is checked against its path WITH the month, so a
  // link made for one month redirects back to it from any other month.
  const viewer = await requireViewerForPath(reportScopePath(category, slug, query.month));
  const definition = getReport(category, slug);
  if (!definition) notFound();
  if (
    viewer.kind === "guest" &&
    !guestCanSeeReport(category, slug) &&
    !guestCanSeeMonthReport(viewer.scopePath, category, slug, query.month)
  ) {
    notFound();
  }

  const data = await definition.loader({
    supabase: viewer.supabase,
    searchParams: query,
    isGuest: viewer.kind === "guest"
  });
  const monthScoped = isMonthScopedReport(category, slug);
  const Component = definition.Component;

  return (
    <AppShell
      viewer={viewerChrome(viewer)}
      crumbs={[
        { label: "Reports", href: "/reports" },
        { label: CATEGORY_META[definition.category].short, href: `/reports/${definition.category}` },
        { label: definition.title }
      ]}
    >
      <ReportShell
        category={definition.category}
        slug={definition.slug}
        title={definition.title}
        description={definition.description}
        actions={
          viewer.isAdmin && (guestCanSeeReport(category, slug) || monthScoped) ? (
            <ShareLinkButton
              path={`/reports/${category}/${slug}`}
              title={definition.title}
              monthScoped={monthScoped}
            />
          ) : undefined
        }
      >
        <Component {...data} />
      </ReportShell>
    </AppShell>
  );
}

export async function generateStaticParams() {
  return REPORT_REGISTRY.map((report) => ({
    category: report.category as ReportCategory,
    slug: report.slug
  }));
}

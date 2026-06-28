import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Opportunity Radar",
  description: "Evidence-first YouTube channel opportunity research",
};

export default function YouTubeOpportunitiesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}

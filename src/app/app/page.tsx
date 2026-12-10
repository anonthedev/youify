import type { Metadata } from "next";
import { Suspense } from "react";
import WorkspaceDashboard from "@/components/WorkspaceDashboard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Transfer Studio",
  description:
    "Connect Spotify or YouTube, paste a playlist link or pick from your library, and track your playlist transfers.",
  alternates: {
    canonical: "/app",
  },
};

export default function AppStudioPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-zinc-400">
          Loading Youify Studio...
        </div>
      }
    >
      <WorkspaceDashboard />
    </Suspense>
  );
}

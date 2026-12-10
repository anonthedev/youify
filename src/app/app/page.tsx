import { Suspense } from "react";
import WorkspaceDashboard from "@/components/WorkspaceDashboard";

export const dynamic = "force-dynamic";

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

import type { Metadata } from "next";
import TransferReviewClient from "@/components/TransferReviewClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Transfer Review",
  description: "Review matched tracks and save your transferred playlist.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function TransferDetailPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const { jobId } = await params;
  return <TransferReviewClient jobId={jobId} />;
}

import TransferReviewClient from "@/components/TransferReviewClient";

export const dynamic = "force-dynamic";

export default async function TransferDetailPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const { jobId } = await params;
  return <TransferReviewClient jobId={jobId} />;
}

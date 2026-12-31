import { notFound } from "next/navigation";

import { ReviewPanel } from "@/components/review-panel";
import { getReviewByToken, getReviewComments } from "@/lib/db/resumes";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const };

type Props = { params: Promise<{ token: string }> };

export default async function ReviewPage({ params }: Props) {
  const { token } = await params;
  const review = await getReviewByToken(token);
  if (!review) notFound();
  return <ReviewPanel token={token} resume={review.resume} initialComments={await getReviewComments(review.shareId)} />;
}

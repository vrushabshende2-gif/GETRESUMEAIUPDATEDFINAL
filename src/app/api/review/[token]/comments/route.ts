import { addReviewComment, getReviewByToken, getReviewComments } from "@/lib/db/resumes";
import { consumeRateLimit } from "@/lib/ai/rate-limit";

export const runtime = "nodejs";

type Context = { params: Promise<{ token: string }> };

export async function GET(_: Request, { params }: Context) {
  const { token } = await params;
  const review = await getReviewByToken(token);
  if (!review) return Response.json({ error: "This review link is not available." }, { status: 404 });
  return Response.json({ comments: await getReviewComments(review.shareId) });
}

export async function POST(request: Request, { params }: Context) {
  const { token } = await params;
  if (!(await consumeRateLimit("review-comment:" + token, 6, 60_000))) return Response.json({ error: "Too many comments. Please wait a minute." }, { status: 429 });
  const review = await getReviewByToken(token);
  if (!review) return Response.json({ error: "This review link is not available." }, { status: 404 });
  const input = await request.json() as { authorName?: unknown; body?: unknown };
  if (typeof input.authorName !== "string" || input.authorName.trim().length < 2 || input.authorName.trim().length > 80 || typeof input.body !== "string" || input.body.trim().length < 2 || input.body.trim().length > 1200) {
    return Response.json({ error: "Add your name and a comment between 2 and 1,200 characters." }, { status: 400 });
  }
  return Response.json({ comment: await addReviewComment(review.shareId, input.authorName, input.body) }, { status: 201 });
}

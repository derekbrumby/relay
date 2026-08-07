import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "../../../../lib/store";

const ReviewForm = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), output: z.string().max(1_000_000) }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(1).max(500) }),
]);

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host !== host)
    return new NextResponse("Invalid origin", { status: 403 });
  if (!/^run_[a-z0-9]+$/i.test(id)) return new NextResponse("Invalid run id", { status: 400 });
  const formData = await request.formData();
  const parsed = ReviewForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return new NextResponse("Invalid review decision", { status: 400 });
  const store = getStore();
  if (parsed.data.action === "approve") {
    let output: unknown;
    try {
      output = JSON.parse(parsed.data.output);
    } catch {
      return new NextResponse("Output is not valid JSON", { status: 400 });
    }
    await store.approveRun(id, output, "local-dashboard");
  } else {
    await store.rejectRun(id, parsed.data.reason, "local-dashboard");
  }
  return NextResponse.redirect(new URL(`/runs/${id}`, request.url), 303);
}

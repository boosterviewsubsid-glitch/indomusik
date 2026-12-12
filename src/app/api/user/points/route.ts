import { NextRequest, NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth-server";
import { getUserPoints, topUpUserPoints } from "@/lib/songs-repository";

export async function GET(request: NextRequest) {
  try {
    const user = await resolveRequestUser(request);
    const points = await getUserPoints(user.uid);
    return NextResponse.json({ uid: user.uid, points, isGuest: user.isGuest });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED_TOKEN") {
      return NextResponse.json({ error: "Token tidak valid." }, { status: 401 });
    }
    console.error("[API /api/user/points GET] Error:", error);
    return NextResponse.json({ points: 50 }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await resolveRequestUser(request);
    const body = (await request.json()) as { amount?: number };
    const amount = Math.min(Math.max(Number(body.amount) || 50, 10), 500);

    const points = await topUpUserPoints(user.uid, amount);
    return NextResponse.json({
      uid: user.uid,
      added: amount,
      points,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED_TOKEN") {
      return NextResponse.json({ error: "Token tidak valid." }, { status: 401 });
    }
    console.error("[API /api/user/points POST] Error:", error);
    return NextResponse.json(
      { error: "Gagal melakukan top-up poin." },
      { status: 500 }
    );
  }
}

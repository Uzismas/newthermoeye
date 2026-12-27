import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  addAudit,
  apiError,
  getConsoleState,
  noStoreHeaders,
  requireConsoleSession,
  sessionCookieName,
  sessionCookieValue,
  sessionUser,
} from "@/features/clinical-console/server/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessionCookie = (await cookies()).get(sessionCookieName);

  if (sessionCookie?.value !== sessionCookieValue) {
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: "Clinical console session is not active." },
      { status: 401, headers: noStoreHeaders() },
    );
  }

  return NextResponse.json({ user: sessionUser }, { headers: noStoreHeaders() });
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  const body = contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")
    ? await readFormBody(request)
    : ((await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null);

  if (typeof body?.email !== "string" || typeof body.password !== "string") {
    return apiError("BAD_REQUEST", "Email and password are required.", 400);
  }

  const email = process.env.THERMOEYE_DEMO_EMAIL ?? "doctor@thermoeye.demo";
  const password = process.env.THERMOEYE_DEMO_PASSWORD ?? "pilot-access";
  const hasValidCredential = body.email.trim().toLowerCase() === email.toLowerCase() && body.password === password;

  if (!hasValidCredential) {
    return apiError("UNAUTHORIZED", "Invalid clinical console credentials.", 401);
  }

  await auditSession(`${sessionUser.name} signed in as ${sessionUser.role}`);

  // Keep the login form usable if client-side hydration is delayed or fails.
  // JavaScript fetches still receive the JSON response below.
  const acceptsHtml = request.headers.get("accept")?.includes("text/html");
  if (acceptsHtml) {
    const response = NextResponse.redirect(new URL("/console/dashboard", request.url));
    response.cookies.set(sessionCookieName, sessionCookieValue, {
      httpOnly: true,
      maxAge: 60 * 60 * 8,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
    return response;
  }

  const response = NextResponse.json({ user: sessionUser }, { headers: noStoreHeaders() });
  response.cookies.set(sessionCookieName, sessionCookieValue, {
    httpOnly: true,
    maxAge: 60 * 60 * 8,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}

// A storage outage must not lock people out, or leave them signed in.
async function auditSession(message: string) {
  try { await addAudit(await getConsoleState(), message); }
  catch (error) { console.error("Session audit event was not saved", error); }
}

async function readFormBody(request: Request) {
  const form = await request.formData().catch(() => null);
  return form
    ? { email: form.get("email"), password: form.get("password") }
    : null;
}

export async function DELETE(request: Request) {
  if (!requireConsoleSession(request)) await auditSession(`${sessionUser.name} signed out`);

  const response = NextResponse.json({ ok: true }, { headers: noStoreHeaders() });
  response.cookies.set(sessionCookieName, "", {
    httpOnly: true,
    maxAge: 0,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}

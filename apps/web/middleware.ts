import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { hasClerkKeys, isAuthBypass } from "@/lib/auth-env";

const isPublic = createRouteMatcher([
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/invite(.*)",
  // Shared run links: the token in the URL is the access check (lib/run-share.ts).
  "/share(.*)",
  "/api(.*)",
  "/fixtures(.*)",
]);

function hasBearer(request: NextRequest) {
  return request.headers.get("authorization")?.toLowerCase().startsWith("bearer ") ?? false;
}

/** Headers token auth reads to refuse deletes and log writes; always overwritten here, never trusted from the client. */
const TOKEN_METHOD_HEADER = "x-witness-method";
const TOKEN_PATH_HEADER = "x-witness-path";

export default function middleware(request: NextRequest, event: NextFetchEvent) {
  // Health checks answer whatever the sign-in setup.
  if (request.nextUrl.pathname === "/api/health") {
    return NextResponse.next();
  }
  // Without Clerk keys there is no Clerk session to check: pages and API routes decide (open in
  // local development, refused with a clear message on a production server; lib/auth.ts).
  if (isAuthBypass() || !hasClerkKeys() || hasBearer(request)) {
    const forwarded = new Headers(request.headers);
    forwarded.set(TOKEN_METHOD_HEADER, request.method);
    forwarded.set(TOKEN_PATH_HEADER, request.nextUrl.pathname);
    return NextResponse.next({ request: { headers: forwarded } });
  }
  return clerkMiddleware(async (auth, req) => {
    if (!isPublic(req)) {
      await auth.protect();
    }
  })(request, event);
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webm)).*)",
    "/(api|trpc)(.*)",
  ],
};

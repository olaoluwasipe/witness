import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { isAuthBypass } from "@/lib/auth-env";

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
  if (isAuthBypass() || hasBearer(request)) {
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

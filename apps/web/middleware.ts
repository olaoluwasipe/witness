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

export default function middleware(request: NextRequest, event: NextFetchEvent) {
  if (isAuthBypass() || hasBearer(request)) {
    return NextResponse.next();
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

import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { clerkEnabled } from "@/lib/auth-env";
import "./globals.css";

export const metadata: Metadata = {
  title: "WitnessAI",
  description: "English cases to traces, videos, and tours",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full overflow-hidden bg-zinc-950 text-zinc-100 antialiased">
        {clerkEnabled() ? (
          <ClerkProvider afterSignOutUrl="/sign-in">
            {children}
          </ClerkProvider>
        ) : (
          children
        )}
      </body>
    </html>
  );
}

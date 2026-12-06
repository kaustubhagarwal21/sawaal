import type { Metadata, Viewport } from "next";
import { Anek_Latin, Castoro } from "next/font/google";

import { ServiceWorker } from "@/components/shell/ServiceWorker";
import { APP_NAME, ONE_LINE } from "@/config/brand";

import "./globals.css";

/**
 * Two typefaces, each with a job.
 *
 * Castoro sets everything a person wrote (questions, answers, messages) and
 * the headings. It was drawn as the Latin companion to a family of Indian
 * scripts, so it sits comfortably beside Hindi, Kannada or Tamil.
 *
 * Anek sets the interface itself (buttons, labels, navigation). It is an
 * Indian family with matching Kannada, Tamil, Telugu and Devanagari, so the
 * interface can later speak those languages in the same voice.
 */
const castoro = Castoro({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-castoro",
  display: "swap",
});

const anek = Anek_Latin({
  subsets: ["latin"],
  variable: "--font-anek",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  description: ONE_LINE,
};

export const viewport: Viewport = {
  themeColor: "#dce8f2",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${castoro.variable} ${anek.variable} antialiased`}>
      <body className="min-h-dvh">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}

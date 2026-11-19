/**
 * This deployment is a demonstration.
 *
 * In demo mode the app is filled with invented members (each labelled "Demo
 * persona"), offers one-click sign-in as a few of them, and lets the visitor
 * move the clock forward so that rules measured in days can be seen in
 * minutes. Set DEMO_MODE=off to run without any of that.
 */
export const DEMO_MODE = process.env.DEMO_MODE !== "off";

/** Every demo persona's email ends with this. It is a reserved test domain: no mail can ever be delivered to it. */
export const DEMO_EMAIL_DOMAIN = "demo.sawaal.example";

export function demoEmail(key: string): string {
  return `${key}@${DEMO_EMAIL_DOMAIN}`;
}

/**
 * The shared password of the demo personas, printed on the sign-in screen.
 * Demo accounts hold only invented data, so there is nothing for it to protect.
 */
export const DEMO_PASSWORD = "sawaal-demo";

/** The demo account that sees the founder's pages. */
export const FOUNDER_KEY = "founder";

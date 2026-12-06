import Link from "next/link";

import { noticesSentence } from "./home-view";

/** One line pointing to unread notices, and nothing at all when there are none. */
export function NoticesLine({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <p className="mb-6 text-[0.9375rem]">
      {noticesSentence(count)}{" "}
      <Link href="/outbox" className="link">
        {count === 1 ? "Read it" : "Read them"}
      </Link>
    </p>
  );
}

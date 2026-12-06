"use client";

import { useEffect } from "react";

import { markNoticesReadAction } from "./actions";

/**
 * Marks the notices on the page as read once the page is showing them.
 *
 * Drawing a page must never change anything, so this is an action sent after
 * the page has appeared. It draws nothing itself.
 */
export function MarkRead({ newestId }: { newestId: number }) {
  useEffect(() => {
    void markNoticesReadAction(newestId);
  }, [newestId]);
  return null;
}

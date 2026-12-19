"use client";

import { createContext } from "react";

/** Temporary view state. Never overwrite the user's saved panel preferences. */
export const FocusMode = createContext<{ active: boolean; leave: () => void; assist: () => void }>({
  active: false,
  leave: () => {},
  assist: () => {},
});

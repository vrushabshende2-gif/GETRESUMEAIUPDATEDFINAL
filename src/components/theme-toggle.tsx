"use client";

import { useEffect, useState } from "react";

function preferredTheme() {
  if (typeof window === "undefined") return "light";
  const stored = window.localStorage.getItem("getresume:theme");
  if (stored === "light" || stored === "dark") return stored;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const current = preferredTheme() as "light" | "dark";
    document.documentElement.dataset.theme = current;
    const timeout = window.setTimeout(() => setTheme(current), 0);
    return () => window.clearTimeout(timeout);
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("getresume:theme", next);
  }

  return <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} aria-pressed={theme === "dark"}><span aria-hidden="true">{theme === "dark" ? "☼" : "☾"}</span><b>{theme === "dark" ? "Light" : "Dark"}</b></button>;
}

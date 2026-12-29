"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCurrentUser } from "@/hooks/useAuth";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import styles from "../../../app/shell.module.css";

interface AppShellProps {
  children: React.ReactNode;
}

export const AppShell = ({ children }: AppShellProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const router = useRouter();
  const { data: user, isLoading, isError, error, refetch } = useCurrentUser();

  useEffect(() => {
    if (!isLoading && !isError && !user) {
      router.replace("/login");
    }
  }, [isLoading, isError, user, router]);

  if (isLoading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--background)",
          color: "var(--muted)",
          fontSize: "0.95rem",
        }}
        role="status"
        aria-live="polite"
      >
        Verifying your session…
      </div>
    );
  }

  if (isError && !user) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "0.75rem",
          padding: "2rem",
          textAlign: "center",
          background: "var(--background)",
          color: "var(--foreground)",
        }}
        role="alert"
      >
        <h2 style={{ margin: 0, fontSize: "1.25rem" }}>
          Unable to verify your session
        </h2>
        <p style={{ margin: 0, color: "var(--muted)", maxWidth: "420px" }}>
          {error instanceof Error
            ? error.message
            : "The server could not be reached. Please try again."}
        </p>
        <div style={{ display: "flex", gap: "0.75rem", marginTop: "0.5rem" }}>
          <button
            type="button"
            onClick={() => refetch()}
            style={{
              padding: "0.55rem 1.25rem",
              borderRadius: "8px",
              border: "none",
              background: "var(--primary)",
              color: "#fff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Retry
          </button>
          <button
            type="button"
            onClick={() => router.replace("/login")}
            style={{
              padding: "0.55rem 1.25rem",
              borderRadius: "8px",
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--foreground)",
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Go to Login
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <div className={styles.appShell}>
      <Sidebar isOpen={isOpen} setIsOpen={setIsOpen} />
      <div className={styles.appShellMain}>
        <Header />
        <main className={styles.appMain}>
          {children}
        </main>
      </div>
      <button
        className={styles.mobileToggle}
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Toggle Menu"
      >
        {isOpen ? "✕" : "☰"}
      </button>
      {isOpen && (
        <div
          className={styles.mobileOverlay}
          onClick={() => setIsOpen(false)}
        />
      )}
    </div>
  );
};

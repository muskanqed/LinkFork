"use client";

import React, { useState } from "react";
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { ApiError } from "@/lib/api";

interface QueryProviderProps {
  children: React.ReactNode;
}

export function QueryProvider({ children }: QueryProviderProps) {
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      queryCache: new QueryCache({
        onError: (error, query) => {
          // If a protected query fails with 401, re-check auth state so expired
          // or invalid sessions redirect cleanly to /login.
          if (
            error instanceof ApiError &&
            error.status === 401 &&
            query.queryKey[0] !== "auth"
          ) {
            client.setQueryData(["auth", "user"], null);
            client.invalidateQueries({ queryKey: ["auth", "user"] });
          }
        },
      }),
      defaultOptions: {
        queries: {
          staleTime: 60 * 1000,
          refetchOnWindowFocus: false,
        },
      },
    });
    return client;
  });

  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  );
}

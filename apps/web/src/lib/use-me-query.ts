"use client";

import { useEffect, useState } from "react";
import { useAuth } from "./auth-context";
import { fetchMe } from "./api-client";

interface QueryState<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
}

/** Hook simples de data-fetching para os endpoints `/me/**` autenticados. */
/**
 * `refreshMs`: recarrega em segundo plano nesse intervalo (ex.: fila do dia
 * nas Unidades), mantendo os dados atuais na tela enquanto busca; uma falha
 * nessa recarga não apaga o que já está sendo mostrado.
 */
export function useMeQuery<T>(path: string, options?: { refreshMs?: number }): QueryState<T> {
  const refreshMs = options?.refreshMs;
  const { accessToken, isLoading: authLoading } = useAuth();
  const [state, setState] = useState<QueryState<T>>({ data: null, isLoading: true, error: null });

  useEffect(() => {
    if (authLoading) return;
    if (!accessToken) {
      setState({ data: null, isLoading: false, error: "Não autenticado" });
      return;
    }

    let cancelled = false;
    setState((s) => ({ ...s, isLoading: true }));

    fetchMe<T>(path, accessToken)
      .then((data) => {
        if (!cancelled) setState({ data, isLoading: false, error: null });
      })
      .catch((err) => {
        if (!cancelled) setState({ data: null, isLoading: false, error: err.message });
      });

    const timer = refreshMs
      ? setInterval(() => {
          fetchMe<T>(path, accessToken)
            .then((data) => {
              if (!cancelled) setState({ data, isLoading: false, error: null });
            })
            .catch(() => {});
        }, refreshMs)
      : null;

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [path, accessToken, authLoading, refreshMs]);

  return state;
}

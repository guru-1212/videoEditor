"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import type { ProjectSummary } from "@/lib/engine/types";

export function useProjects() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setProjects(await api.listProjects());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    let alive = true;
    api
      .listProjects()
      .then((p) => alive && setProjects(p))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, []);

  const rename = async (id: string, name: string) => {
    const p = await api.getProject(id);
    await api.saveProject({ ...p, name });
    void reload();
  };
  const duplicate = async (id: string) => {
    await api.duplicateProject(id);
    void reload();
  };
  const remove = async (id: string, name: string) => {
    if (!confirm(`Delete "${name}"? This can't be undone. (Media stays in your library.)`)) return;
    await api.deleteProject(id);
    void reload();
  };
  return { projects, error, reload, rename, duplicate, remove };
}

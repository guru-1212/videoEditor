"use client";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Editor } from "./Editor";

/** Phone build: the project id comes from ?id= because the page is static. */
function FromQuery() {
  const id = useSearchParams().get("id");
  if (!id) return <p className="p-6 text-sm text-muted">No project selected.</p>;
  return <Editor key={id} id={id} />;
}

export function LocalEditor() {
  return (
    <Suspense fallback={null}>
      <FromQuery />
    </Suspense>
  );
}

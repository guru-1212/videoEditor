import type { Metadata } from "next";
import { Editor } from "@/components/editor/Editor";
import { LocalEditor } from "@/components/editor/LocalEditor";

export const metadata: Metadata = { title: "Editor" };

/**
 * The phone build is static (no server), so it gets one editor page, /editor/open?id=…, and
 * reads the project id in the browser. The server build renders /editor/<id> on demand.
 */
export function generateStaticParams() {
  return process.env.NEXT_PUBLIC_LOCAL_MODE === "1" ? [{ id: "open" }] : [];
}

export default async function EditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id === "open" && process.env.NEXT_PUBLIC_LOCAL_MODE === "1") return <LocalEditor />;
  return <Editor id={id} />;
}

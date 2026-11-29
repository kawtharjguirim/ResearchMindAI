import { Suspense } from "react";
import { KnowledgeGraphView } from "./knowledge-graph-view";

export const metadata = { title: "Knowledge Graph" };

// Suspense : la vue lit ?project= dans l'URL (useSearchParams).
export default function Page() {
  return (
    <Suspense fallback={null}>
      <KnowledgeGraphView />
    </Suspense>
  );
}

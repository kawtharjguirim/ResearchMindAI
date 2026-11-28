import { Suspense } from "react";
import { ResearchTwinView } from "./research-twin-view";

export const metadata = { title: "Research Twin" };

// Suspense : la vue lit ?project= dans l'URL (useSearchParams).
export default function Page() {
  return (
    <Suspense fallback={null}>
      <ResearchTwinView />
    </Suspense>
  );
}

import { Suspense } from "react";
import { AssistantView } from "./assistant-view";

export const metadata = { title: "Research assistant" };

// Suspense : la vue lit le projet choisi dans l'adresse (?project=…).
export default function Page() {
  return (
    <Suspense>
      <AssistantView />
    </Suspense>
  );
}

/** Under a mentor answer: the knowledge base sections it rests on. */
export function MentorSources({ sources }: { sources?: { id: string; title: string }[] }) {
  if (!sources?.length) return null;
  return (
    <p className="mt-1 text-meta text-muted-foreground">
      From your knowledge base: {sources.map((s) => s.title).join(" · ")}
    </p>
  );
}

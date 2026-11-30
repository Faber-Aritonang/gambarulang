import { LangProvider } from '@/components/lang-provider';
import { ReviewWorkspace } from '@/components/review-workspace';

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  return (
    <LangProvider>
      <ReviewWorkspace jobId={id} />
    </LangProvider>
  );
}

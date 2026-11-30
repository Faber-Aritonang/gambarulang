import { LangProvider } from '@/components/lang-provider';
import { UploadView } from '@/components/upload-view';

export default function HomePage() {
  return (
    <LangProvider>
      <UploadView />
    </LangProvider>
  );
}

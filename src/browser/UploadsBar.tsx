import React from 'react';
import { plural } from '../texts';
import { UploadBar } from '../ui/States';
import type { UploadEntry, UploadProgress } from '../uploads';
import { countUploads, sortUploads } from './transferTexts';

type Props = {
  uploads: UploadEntry[];
  progress: Record<string, UploadProgress>;
  onPress: () => void;
};

// Bandeau des envois : celui en cours, sinon ceux en attente ou en échec.
export default function UploadsBar({ uploads, progress, onPress }: Props) {
  const { running, waiting, failed } = sortUploads(uploads);
  if (running) {
    const p = progress[running.id];
    const fraction = p && p.total > 0 ? p.sent / p.total : null;
    const percent = fraction === null ? [] : [`${Math.floor(fraction * 100)} %`];
    return (
      <UploadBar
        state="running"
        title={`Envoi de « ${running.name} »`}
        detail={[...percent, ...countUploads(uploads)].join(' · ')}
        progress={fraction}
        onPress={onPress}
      />
    );
  }
  if (failed.length > 0) {
    const single = failed.length === 1;
    return (
      <UploadBar
        state="failed"
        title={single ? "Un envoi n'a pas abouti" : `${failed.length} envois n'ont pas abouti`}
        detail={single ? `« ${failed[0].name} »` : 'Touche pour voir la liste.'}
        progress={null}
        onPress={onPress}
      />
    );
  }
  if (waiting.length === 0) return null;
  return (
    <UploadBar
      state="waiting"
      title={`${plural(waiting.length, 'envoi', 'envois')} en attente`}
      progress={null}
      onPress={onPress}
    />
  );
}

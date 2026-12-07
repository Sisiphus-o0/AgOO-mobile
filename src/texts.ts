// Petits textes communs à plusieurs écrans (sans dépendance).

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}

// Ce que deviennent les envois en attente quand on se déconnecte.
export function cancelledUploads(n: number): string {
  return `${plural(n, 'envoi sera annulé', 'envois seront annulés')} et les fichiers en attente retirés de ce téléphone.`;
}

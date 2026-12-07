// Règles du formulaire de connexion (sans dépendance à l'exécution :
// testées sous Node, voir test/loginForm.test.ts).
import type { AgooConfig } from './agoo';

// Reconstruit le lien personnel affiché à partir de la config sauvegardée
// (baseUrl + user), pour pré-remplir le champ unique de l'écran.
export function linkFromConfig(cfg: AgooConfig | null): string {
  if (!cfg) return '';
  return `${cfg.baseUrl.replace(/\/+$/, '')}/${cfg.user}`;
}

// Le lien reçu ("https://agoo.saitis.net/xxxxx") doit être découpé en
// baseUrl (origine) + user (segment après le domaine) pour l'API. Un seul
// champ évite la confusion qui menait à des URL mal formées (ex: le lien
// complet collé dans "URL du serveur" + l'identifiant recopié dans un
// second champ "Utilisateur").
export function parseLink(link: string): { baseUrl: string; user: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(link.trim());
  } catch {
    return null;
  }
  const user = parsed.pathname.replace(/^\/+|\/+$/g, '');
  if (!user || parsed.protocol !== 'https:') return null;
  return { baseUrl: parsed.origin, user };
}

// Ce qui ne va pas dans le lien, ou null : lien valable, ou pas encore saisi.
export function linkProblem(link: string): string | null {
  const typed = link.trim();
  if (typed === '' || parseLink(typed)) return null;
  return /^https:\/\//i.test(typed)
    ? "Ce lien est incomplet : colle-le en entier, tel qu'il t'a été envoyé."
    : "Le lien doit commencer par https:// : colle-le tel qu'il t'a été envoyé.";
}

// Mot de passe enregistré utilisable pour cette connexion, ou null.
//
// Il n'est jamais placé dans le champ : le bouton « œil » le montrerait
// en clair à qui tient le téléphone (l'écran de connexion revient après
// une session expirée, sans demander l'empreinte si le verrouillage est
// désactivé). Et il ne sert que pour le compte enregistré (même serveur,
// même espace, même identifiant) : sinon, il suffirait de changer le
// lien pour l'envoyer à un autre serveur.
export function savedPasswordFor(
  saved: AgooConfig | null,
  link: string,
  login: string
): string | null {
  if (!saved?.password) return null;
  const parsed = parseLink(link);
  if (!parsed) return null;
  const sameAccount =
    parsed.baseUrl === saved.baseUrl && parsed.user === saved.user && login.trim() === saved.login;
  return sameAccount ? saved.password : null;
}

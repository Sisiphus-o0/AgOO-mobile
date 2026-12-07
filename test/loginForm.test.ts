// Tests des règles du formulaire de connexion (src/loginForm.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AgooConfig } from '../src/agoo.ts';
import { linkFromConfig, parseLink, savedPasswordFor } from '../src/loginForm.ts';

const SAVED: AgooConfig = {
  baseUrl: 'https://agoo.example.com',
  user: 'alice',
  login: 'alice',
  password: 'secret',
};
const LINK = 'https://agoo.example.com/alice';

describe('lien personnel', () => {
  it('découpe le lien en serveur + espace', () => {
    assert.deepEqual(parseLink(' https://agoo.example.com/alice/ '), {
      baseUrl: 'https://agoo.example.com',
      user: 'alice',
    });
  });

  it('refuse http, un lien sans espace ou illisible', () => {
    assert.equal(parseLink('http://agoo.example.com/alice'), null);
    assert.equal(parseLink('https://agoo.example.com/'), null);
    assert.equal(parseLink('agoo.example.com/alice'), null);
  });

  it('reconstruit le lien enregistré', () => {
    assert.equal(linkFromConfig(SAVED), LINK);
    assert.equal(linkFromConfig(null), '');
  });
});

describe('mot de passe enregistré (sécurité)', () => {
  it('utilisé pour le même compte', () => {
    assert.equal(savedPasswordFor(SAVED, LINK, 'alice'), 'secret');
    assert.equal(savedPasswordFor(SAVED, `${LINK}/`, ' alice '), 'secret');
  });

  it('jamais envoyé à un autre serveur, même si l’on change le lien', () => {
    assert.equal(savedPasswordFor(SAVED, 'https://evil.example.net/alice', 'alice'), null);
    assert.equal(savedPasswordFor(SAVED, 'https://agoo.example.com:8443/alice', 'alice'), null);
    assert.equal(savedPasswordFor(SAVED, 'https://agoo.example.com.evil.net/alice', 'alice'), null);
  });

  it('ni à un autre espace ou un autre identifiant', () => {
    assert.equal(savedPasswordFor(SAVED, 'https://agoo.example.com/bob', 'alice'), null);
    assert.equal(savedPasswordFor(SAVED, LINK, 'bob'), null);
  });

  it('rien sans compte enregistré ou avec un lien invalide', () => {
    assert.equal(savedPasswordFor(null, LINK, 'alice'), null);
    assert.equal(savedPasswordFor(SAVED, 'pas un lien', 'alice'), null);
  });
});

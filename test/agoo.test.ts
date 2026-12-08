// Tests du client API agOO (npm run test:client).
// Exécutés directement par Node (>= 22.18, suppression des types
// intégrée), sans dépendance : le serveur est simulé par un faux fetch et
// les transferts natifs par un faux FileTransfer.
import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import {
  AgooClient,
  AgooError,
  BAD_CREDENTIALS_MESSAGE,
  httpStatusFromDownloadError,
  isCancelledError,
  isInFolder,
  isSessionExpiredError,
  isUploadConflictError,
  NAME_TAKEN_MESSAGE,
  NETWORK_MESSAGE,
  REDIRECT_REFUSED_MESSAGE,
  RELOGIN_FAILED_MESSAGE,
  RENAME_REFUSED_MESSAGE,
  safeLocalFileName,
  SAME_FOLDER_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  TIMEOUT_MESSAGE,
  UNEXPECTED_ERROR_MESSAGE,
  userMessage,
  type DownloadResult,
  type FileTransfer,
} from '../src/agoo.ts';

const BASE = 'https://agoo.example.com';
const ROOT = `${BASE}/alice`;
const WAKE_URL = `${BASE}/cgi-bin/start-fb.cgi`;
// Bien plus qu'aucun test n'en fait.
const MAX_CALLS = 100;

type Call = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  redirect?: RequestRedirect;
};
type Reply = Response | (() => Promise<Response>);
type Handler = (call: Call, index: number) => Reply;

function text(body: string, status = 200): Response {
  return new Response(status === 204 ? null : body, { status });
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Faux serveur : `handler` reçoit chaque requête fetch (dans l'ordre).
function setup(
  handler: Handler,
  opts: {
    transfer?: Partial<FileTransfer>;
    requestTimeoutMs?: number;
    uploadChunkSize?: number;
    uploadRetryDelaysMs?: number[];
  } = {}
) {
  const calls: Call[] = [];
  const transferCalls: {
    kind: string;
    url: string;
    headers: Record<string, string>;
    offset?: number;
    length?: number;
    // Téléchargement repris : la taille déjà reçue.
    from?: number;
  }[] = [];
  const expired: string[] = [];

  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const call: Call = {
      method: String(init.method),
      url,
      headers: { ...(init.headers as Record<string, string>) },
      body: init.body,
      redirect: init.redirect,
    };
    calls.push(call);
    // Une régression qui tournerait sans fin échoue au lieu de bloquer.
    if (calls.length > MAX_CALLS) throw new Error('trop de requêtes');
    const reply = handler(call, calls.length - 1);
    if (typeof reply !== 'function') return reply;
    // Réponse lente : abandonnée si le signal du client se déclenche.
    return new Promise((resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
      reply().then(resolve, reject);
    });
  };

  const transfer: FileTransfer = {
    fileSize: async () => 0,
    upload: async () => ({ status: 204 }),
    download: async () => ({ status: 200, file: { uri: 'file:///cache/agoo-downloads/x' } }),
    canResume: false,
    discardDownload: () => {},
    ...opts.transfer,
  };
  // Enregistre les appels de transfert en plus du comportement fourni.
  const recorded: FileTransfer = {
    fileSize: (uri) => transfer.fileSize(uri),
    upload: (url, uri, o) => {
      transferCalls.push({
        kind: 'upload',
        url,
        headers: { ...o.headers },
        offset: o.offset,
        length: o.length,
      });
      return transfer.upload(url, uri, o);
    },
    download: (url, name, headers, o) => {
      transferCalls.push({ kind: 'download', url, headers: { ...headers }, from: o?.resume?.size });
      return transfer.download(url, name, headers, o);
    },
    canResume: transfer.canResume,
    discardDownload: (uri) => transfer.discardDownload(uri),
  };

  const client = new AgooClient(
    { baseUrl: BASE, user: 'alice', login: 'alice', password: 'secret' },
    {
      transfer: recorded,
      fetch,
      onSessionExpired: (m) => expired.push(m),
      requestTimeoutMs: opts.requestTimeoutMs ?? 1_000,
      wakeWaitMs: 0,
      uploadChunkSize: opts.uploadChunkSize,
      uploadRetryDelaysMs: opts.uploadRetryDelaysMs ?? [0, 0, 0],
    }
  );
  return { client, calls, transferCalls, expired };
}

// Gestionnaire de base : login -> jeton T1, T2... (un nouveau par login).
function withLogin(rest: Handler): Handler {
  let logins = 0;
  return (call, i) => {
    if (call.url === `${ROOT}/api/login`) {
      logins += 1;
      return text(`T${logins}\n`);
    }
    return rest(call, i);
  };
}

describe('connexion et requêtes', () => {
  it('se connecte puis envoie le jeton dans X-Auth', async () => {
    const { client, calls } = setup(
      withLogin((call) => {
        assert.equal(call.url, `${ROOT}/api/resources/Docs%20perso/`);
        return json({ items: [{ name: 'a.txt', path: '/Docs perso/a.txt' }] });
      })
    );
    await client.login();
    assert.equal(client.isLoggedIn(), true);
    assert.deepEqual(JSON.parse(String(calls[0].body)), {
      username: 'alice',
      recaptcha: '',
      password: 'secret',
    });
    assert.equal(calls[0].headers['X-Auth'], undefined);
    const items = await client.listResources('Docs perso');
    assert.equal(items.length, 1);
    assert.equal(calls[1].headers['X-Auth'], 'T1');
  });

  it('401 : session expirée signalée à l’app', async () => {
    const { client, expired } = setup(withLogin(() => text('', 401)));
    await client.login();
    await assert.rejects(client.listResources(''), (e) => isSessionExpiredError(e));
    assert.deepEqual(expired, [SESSION_EXPIRED_MESSAGE]);
    assert.equal(client.isLoggedIn(), false);
  });

  it('502 : réveille le serveur, se reconnecte puis rejoue la requête', async () => {
    let listed = 0;
    const { client, calls, expired } = setup(
      withLogin((call) => {
        if (call.url === WAKE_URL) return text('ok');
        listed += 1;
        return listed === 1 ? text('', 502) : json([]);
      })
    );
    await client.login();
    assert.deepEqual(await client.listResources(''), []);
    const urls = calls.map((c) => c.url.replace(BASE, ''));
    assert.deepEqual(urls, [
      '/alice/api/login',
      '/alice/api/resources/',
      '/cgi-bin/start-fb.cgi',
      '/alice/api/login',
      '/alice/api/resources/',
    ]);
    assert.equal(calls[4].headers['X-Auth'], 'T2'); // nouveau jeton
    assert.deepEqual(expired, []);
  });

  it('502 : échec du réveil -> erreur claire', async () => {
    const { client } = setup(
      withLogin((call) => (call.url === WAKE_URL ? text('', 500) : text('', 502)))
    );
    await client.login();
    await assert.rejects(client.listResources(''), /réveil a échoué \(HTTP 500\)/);
  });

  it('reconnexion ratée après le réveil : retour à la connexion (point 3)', async () => {
    let logins = 0;
    const { client, calls, expired } = setup((call) => {
      if (call.url === `${ROOT}/api/login`) {
        logins += 1;
        return logins === 1 ? text('T1') : text('', 403); // mot de passe refusé
      }
      if (call.url === WAKE_URL) return text('ok');
      return text('', 502);
    });
    await client.login();
    await assert.rejects(client.listResources(''), (e) => {
      assert.ok(isSessionExpiredError(e));
      assert.equal((e as Error).message, RELOGIN_FAILED_MESSAGE);
      return true;
    });
    assert.deepEqual(expired, [RELOGIN_FAILED_MESSAGE]);
    assert.equal(client.isLoggedIn(), false);
    // Pas de nouvelle tentative sans jeton après l'échec.
    assert.equal(calls.at(-1)?.url, `${ROOT}/api/login`);
  });

  it('les requêtes d’API restent limitées par le délai global', async () => {
    const { client } = setup(
      withLogin(() => async () => {
        await sleep(200);
        return json([]);
      }),
      { requestTimeoutMs: 50 }
    );
    await client.login();
    await assert.rejects(client.listResources(''), /délai d'attente dépassé/);
  });
});

// Jetons acceptés par le faux serveur : le dernier donné à la connexion,
// tant que expire() n'a pas été appelé. `login` remplace la réponse à une
// reconnexion (la première connexion réussit toujours) ; undefined : la
// réponse ordinaire.
function sessionServer(
  opts: { login?: () => Reply | undefined; rest?: (call: Call) => Reply } = {}
) {
  let logins = 0;
  let valid = '';
  const accepts = (headers: Record<string, string>) => headers['X-Auth'] === valid;
  const handler: Handler = (call) => {
    if (call.url === `${ROOT}/api/login`) {
      logins += 1;
      const reply = logins > 1 ? opts.login?.() : undefined;
      if (reply) return reply;
      valid = `T${logins}`;
      return text(valid);
    }
    if (call.url === WAKE_URL) return text('ok');
    if (!accepts(call.headers)) return text('', 401);
    return opts.rest?.(call) ?? json([]);
  };
  return {
    handler,
    accepts,
    expire: () => {
      valid = 'aucun';
    },
    logins: () => logins,
  };
}

// Réponse en retard : la requête une fois arrivée (asked), elle attend send().
function lateReply(response: Response) {
  let arrived!: () => void;
  let send!: () => void;
  const asked = new Promise<void>((resolve) => (arrived = resolve));
  const sent = new Promise<void>((resolve) => (send = resolve));
  const reply = async () => {
    arrived();
    await sent;
    return response;
  };
  return { reply, asked, send };
}

const networkDown = () => async (): Promise<Response> => {
  throw new TypeError('Network request failed');
};

describe('la session se renouvelle seule', () => {
  it('401 : une reconnexion silencieuse, puis la requête est rejouée', async () => {
    const server = sessionServer();
    const { client, calls, expired } = setup(server.handler);
    await client.login();
    server.expire();
    assert.deepEqual(await client.listResources(''), []);
    assert.equal(server.logins(), 2);
    assert.deepEqual(
      calls.map((c) => [c.url.replace(ROOT, ''), c.headers['X-Auth']]),
      [
        ['/api/login', undefined],
        ['/api/resources/', 'T1'],
        ['/api/login', undefined],
        ['/api/resources/', 'T2'],
      ]
    );
    assert.deepEqual(expired, []);
  });

  it('chaque expiration est rattrapée, pas seulement la première', async () => {
    const server = sessionServer();
    const { client, expired } = setup(server.handler);
    await client.login();
    for (let i = 0; i < 3; i++) {
      server.expire();
      await client.listResources('');
    }
    assert.equal(server.logins(), 4);
    assert.deepEqual(expired, []);
  });

  it('second 401 : session perdue, sans insister', async () => {
    const { client, calls, expired } = setup(withLogin(() => text('', 401)));
    await client.login();
    await assert.rejects(client.listResources(''), isSessionExpiredError);
    assert.equal(calls.filter((c) => c.url.endsWith('/api/login')).length, 2);
    assert.equal(calls.length, 4);
    assert.deepEqual(expired, [SESSION_EXPIRED_MESSAGE]);
    assert.equal(client.isLoggedIn(), false);
  });

  for (const status of [401, 403]) {
    it(`mot de passe refusé (${status}) à la reconnexion : session perdue`, async () => {
      const server = sessionServer({ login: () => text('', status) });
      const { client, expired } = setup(server.handler);
      await client.login();
      server.expire();
      await assert.rejects(client.listResources(''), isSessionExpiredError);
      assert.equal(server.logins(), 2);
      assert.deepEqual(expired, [SESSION_EXPIRED_MESSAGE]);
      assert.equal(client.isLoggedIn(), false);
    });
  }

  it('requêtes simultanées : une seule reconnexion, toutes rejouées', async () => {
    const server = sessionServer({
      rest: (call) => (call.url.endsWith('/api/usage') ? json({ total: 10, used: 1 }) : json([])),
    });
    const { client, transferCalls, expired } = setup(server.handler, {
      transfer: {
        download: async (_url, _name, headers) => ({
          status: server.accepts(headers) ? 200 : 401,
          file: { uri: 'file:///x' },
        }),
      },
    });
    await client.login();
    server.expire();
    await Promise.all([
      client.listResources(''),
      client.listResources('Docs'),
      client.getUsage(),
      client.downloadFile('a.txt', 'a.txt'),
    ]);
    assert.equal(server.logins(), 2);
    assert.deepEqual(
      transferCalls.map((c) => c.headers['X-Auth']),
      ['T1', 'T2']
    );
    assert.deepEqual(expired, []);
  });

  it('requêtes simultanées et mot de passe refusé : une tentative, un seul signalement', async () => {
    const server = sessionServer({ login: () => text('', 403) });
    const { client, expired } = setup(server.handler);
    await client.login();
    server.expire();
    const results = await Promise.allSettled([
      client.listResources(''),
      client.listResources('Docs'),
      client.getUsage(),
    ]);
    for (const result of results) {
      assert.ok(result.status === 'rejected' && isSessionExpiredError(result.reason));
    }
    assert.equal(server.logins(), 2);
    assert.deepEqual(expired, [SESSION_EXPIRED_MESSAGE]);
  });

  it('jeton déjà remplacé entre-temps : rejouée sans reconnexion', async () => {
    const late = lateReply(text('', 401));
    const server = sessionServer({
      rest: (call) =>
        call.url.endsWith('/Lent/') && call.headers['X-Auth'] === 'T1' ? late.reply : json([]),
    });
    const { client, calls, expired } = setup(server.handler);
    await client.login();
    const slow = client.listResources('Lent'); // part avec T1
    server.expire();
    await client.listResources(''); // reconnexion : T2
    assert.equal(server.logins(), 2);
    late.send();
    assert.deepEqual(await slow, []);
    assert.equal(server.logins(), 2);
    assert.equal(calls.at(-1)?.headers['X-Auth'], 'T2');
    assert.deepEqual(expired, []);
  });

  it('502 pendant la reconnexion : le serveur est réveillé, puis tout reprend', async () => {
    const server = sessionServer({
      login: () => (calls.some((c) => c.url === WAKE_URL) ? undefined : text('', 502)),
    });
    const { client, calls, expired } = setup(server.handler);
    await client.login();
    server.expire();
    assert.deepEqual(await client.listResources(''), []);
    assert.deepEqual(expired, []);
  });
});

describe('panne pendant la reconnexion : ce n’est pas une session perdue', () => {
  // [nom, réponse à la reconnexion, erreur attendue]
  const failures: [string, () => Reply, (e: AgooError) => boolean][] = [
    ['réseau coupé', networkDown, (e) => e.network === true && e.message === NETWORK_MESSAGE],
    ['erreur du serveur', () => text('', 500), (e) => e.status === 500],
    ['page d’un portail Wi-Fi', () => text('<html>'), (e) => e.status === undefined],
  ];
  for (const [name, reply, expected] of failures) {
    it(`après un 401 : ${name}, puis tout reprend`, async () => {
      let broken = true;
      const server = sessionServer({ login: () => (broken ? reply() : undefined) });
      const { client, expired } = setup(server.handler);
      await client.login();
      server.expire();
      await assert.rejects(
        client.listResources(''),
        (e) => e instanceof AgooError && !isSessionExpiredError(e) && expected(e)
      );
      assert.deepEqual(expired, []);
      assert.equal(client.isLoggedIn(), true);
      broken = false;
      assert.deepEqual(await client.listResources(''), []);
      assert.deepEqual(expired, []);
    });

    it(`après un réveil (502) : ${name}, puis tout reprend`, async () => {
      let broken = true;
      const server = sessionServer({
        login: () => (broken ? reply() : undefined),
        rest: () => (broken ? text('', 502) : json([])),
      });
      const { client, expired } = setup(server.handler);
      await client.login();
      await assert.rejects(
        client.listResources(''),
        (e) => e instanceof AgooError && !isSessionExpiredError(e) && expected(e)
      );
      assert.deepEqual(expired, []);
      assert.equal(client.isLoggedIn(), true);
      broken = false;
      assert.deepEqual(await client.listResources(''), []);
    });
  }
});

describe('après logout(), une réponse en retard ne reconnecte jamais', () => {
  for (const status of [401, 502]) {
    it(`réponse ${status} en retard`, async () => {
      const late = lateReply(text('', status));
      const { client, calls, expired } = setup(withLogin(() => late.reply));
      await client.login();
      const pending = client.listResources('');
      client.logout();
      late.send();
      await assert.rejects(pending, isSessionExpiredError);
      assert.equal(calls.length, 2); // connexion et liste : ni réveil ni reconnexion
      assert.deepEqual(expired, []); // l'app s'est déjà déconnectée d'elle-même
      assert.equal(client.isLoggedIn(), false);
    });
  }

  it('déconnexion pendant la reconnexion : le nouveau jeton est jeté', async () => {
    const late = lateReply(text('T2'));
    const server = sessionServer({ login: () => late.reply });
    const { client, calls, expired } = setup(server.handler);
    await client.login();
    server.expire();
    const pending = client.listResources('');
    await late.asked;
    client.logout();
    late.send();
    await assert.rejects(pending, isSessionExpiredError);
    assert.equal(client.isLoggedIn(), false);
    assert.equal(calls.length, 3); // la liste n'est pas rejouée
    assert.deepEqual(expired, []);
  });

  it('déconnexion pendant le réveil du serveur : pas de reconnexion', async () => {
    const late = lateReply(text('ok'));
    const { client, calls, expired } = setup(
      withLogin((call) => (call.url === WAKE_URL ? late.reply : text('', 502)))
    );
    await client.login();
    const pending = client.listResources('');
    await late.asked;
    client.logout();
    late.send();
    await assert.rejects(pending, isSessionExpiredError);
    assert.equal(calls.at(-1)?.url, WAKE_URL);
    assert.deepEqual(expired, []);
  });

  // Une opération en plusieurs requêtes s'arrête à la première qui suit la
  // déconnexion, au lieu de partir sans jeton puis de se reconnecter.
  it('déconnexion entre deux morceaux d’un envoi : plus aucune requête', async () => {
    const server = sessionServer({ rest: () => text('', 201) });
    const { client, calls, transferCalls } = setup(server.handler, {
      uploadChunkSize: 10,
      transfer: {
        fileSize: async () => 30,
        upload: async () => {
          client.logout();
          return { status: 204 };
        },
      },
    });
    await client.login();
    await assert.rejects(client.uploadFile('a.bin', 'file:///x'), isSessionExpiredError);
    assert.equal(transferCalls.length, 1);
    assert.equal(calls.length, 2); // connexion et création de l'envoi
  });

  it('déconnexion pendant la vérification d’un déplacement : rien n’est déplacé', async () => {
    const { client, calls } = setup(
      withLogin(() => {
        client.logout();
        return text('', 404);
      })
    );
    await client.login();
    await assert.rejects(client.moveFile('/a.txt', 'Docs'), isSessionExpiredError);
    assert.equal(calls.length, 2); // connexion et vérification
  });

  it('une nouvelle connexion, elle, fonctionne', async () => {
    const server = sessionServer();
    const { client } = setup(server.handler);
    await client.login();
    client.logout();
    await assert.rejects(client.listResources(''), /Non connecté/);
    await client.login();
    server.expire();
    assert.deepEqual(await client.listResources(''), []);
    assert.equal(server.logins(), 3);
  });
});

describe('session renouvelée pendant un transfert', () => {
  it('envoi : le morceau refusé est renvoyé, les autres suivent', async () => {
    const server = sessionServer({ rest: () => text('', 201) });
    let chunks = 0;
    const { client, calls, transferCalls, expired } = setup(server.handler, {
      uploadChunkSize: 10,
      transfer: {
        fileSize: async () => 30,
        upload: async (_url, _file, o) => {
          chunks += 1;
          if (chunks === 2) server.expire();
          return { status: server.accepts(o.headers) ? 204 : 401 };
        },
      },
    });
    await client.login();
    await client.uploadFile('a.bin', 'file:///x');
    assert.deepEqual(
      transferCalls.map((c) => [c.offset, c.headers['X-Auth']]),
      [
        [0, 'T1'],
        [10, 'T1'],
        [10, 'T2'],
        [20, 'T2'],
      ]
    );
    assert.equal(server.logins(), 2);
    assert.equal(calls.filter((c) => c.method === 'POST' && c.url.includes('/tus/')).length, 1);
    assert.deepEqual(expired, []);
  });

  it('envoi : réseau coupé pendant la reconnexion, l’envoi reprend là où il en était', async () => {
    const server = sessionServer({
      // Seule la première reconnexion échoue.
      login: () => (server.logins() === 2 ? networkDown() : undefined),
      rest: (call) => (call.method === 'HEAD' ? tusHead(10, 20) : text('', 201)),
    });
    let chunks = 0;
    const { client, transferCalls, expired } = setup(server.handler, {
      uploadChunkSize: 10,
      transfer: {
        fileSize: async () => 20,
        upload: async (_url, _file, o) => {
          chunks += 1;
          if (chunks === 2) server.expire();
          return { status: server.accepts(o.headers) ? 204 : 401 };
        },
      },
    });
    await client.login();
    await client.uploadFile('a.bin', 'file:///x');
    assert.deepEqual(
      transferCalls.map((c) => c.offset),
      [0, 10, 10]
    );
    assert.deepEqual(expired, []);
  });

  it('téléchargement : rejoué avec le nouveau jeton', async () => {
    const server = sessionServer();
    const { client, transferCalls, expired } = setup(server.handler, {
      transfer: {
        download: async (_url, _name, headers) =>
          server.accepts(headers)
            ? { status: 200, file: { uri: 'file:///cache/agoo-downloads/a.txt' } }
            : { status: 401 },
      },
    });
    await client.login();
    server.expire();
    assert.equal(
      (await client.downloadFile('a.txt', 'a.txt')).uri,
      'file:///cache/agoo-downloads/a.txt'
    );
    assert.deepEqual(
      transferCalls.map((c) => c.headers['X-Auth']),
      ['T1', 'T2']
    );
    assert.equal(server.logins(), 2);
    assert.deepEqual(expired, []);
  });
});

describe('stat() (point 15)', () => {
  it('JSON illisible -> AgooError rattrapée', async () => {
    const { client } = setup(withLogin(() => text('<html>oops</html>')));
    await client.login();
    await assert.rejects(client.stat('a.txt'), (e) => {
      assert.ok(e instanceof AgooError);
      assert.match((e as Error).message, /JSON invalide/);
      return true;
    });
  });

  it('404 -> null, sinon les métadonnées', async () => {
    const { client } = setup(
      withLogin((call) =>
        call.url.endsWith('absent.txt') ? text('', 404) : json({ name: 'a.txt', size: 3 })
      )
    );
    await client.login();
    assert.equal(await client.stat('absent.txt'), null);
    assert.deepEqual(await client.stat('a.txt'), { name: 'a.txt', size: 3 });
  });
});

describe('envoi', () => {
  it('Upload-Length = taille réelle du fichier local (point 4)', async () => {
    const { client, calls, transferCalls } = setup(
      withLogin(() => text('', 201)),
      {
        transfer: { fileSize: async () => 123_456 },
      }
    );
    await client.login();
    await client.uploadFile('Docs/photo.png', 'file:///cache/DocumentPicker/photo.png');
    const post = calls[1];
    assert.equal(post.method, 'POST');
    assert.equal(post.url, `${ROOT}/api/tus/Docs/photo.png?override=false`);
    assert.equal(post.headers['Upload-Length'], '123456');
    assert.equal(transferCalls.length, 1);
    assert.equal(transferCalls[0].url, `${ROOT}/api/tus/Docs/photo.png`);
    assert.deepEqual(transferCalls[0].headers, {
      'Content-Type': 'application/offset+octet-stream',
      'Tus-Resumable': '1.0.0',
      'Upload-Offset': '0',
      'X-Auth': 'T1',
    });
    assert.equal(post.headers['Tus-Resumable'], '1.0.0');
  });

  it('un envoi plus long que le délai des requêtes n’est pas coupé (point 2)', async () => {
    const { client } = setup(
      withLogin(() => text('', 201)),
      {
        requestTimeoutMs: 50,
        transfer: {
          fileSize: async () => 10,
          upload: async () => {
            await sleep(200); // 4x le délai des requêtes d'API
            return { status: 204 };
          },
        },
      }
    );
    await client.login();
    await client.uploadFile('gros.bin', 'file:///cache/gros.bin');
  });

  it('409 -> conflit typé ; override=true pour remplacer', async () => {
    const { client, calls } = setup(
      withLogin((call) => (call.url.endsWith('override=false') ? text('', 409) : text('', 201))),
      { transfer: { fileSize: async () => 1 } }
    );
    await client.login();
    await assert.rejects(client.uploadFile('a.txt', 'file:///cache/a.txt'), (e) =>
      isUploadConflictError(e)
    );
    await client.uploadFile('a.txt', 'file:///cache/a.txt', { override: true });
    assert.equal(calls.at(-1)?.url, `${ROOT}/api/tus/a.txt?override=true`);
  });

  it('401 pendant l’envoi du contenu -> session expirée', async () => {
    const { client, expired } = setup(
      withLogin(() => text('', 201)),
      {
        transfer: { fileSize: async () => 1, upload: async () => ({ status: 401 }) },
      }
    );
    await client.login();
    await assert.rejects(client.uploadFile('a.txt', 'file:///cache/a.txt'), (e) =>
      isSessionExpiredError(e)
    );
    assert.deepEqual(expired, [SESSION_EXPIRED_MESSAGE]);
  });
});

// Réponse TUS à HEAD : position atteinte et taille annoncée.
function tusHead(offset: number, length: number): Response {
  return new Response(null, {
    status: 200,
    headers: { 'Upload-Offset': String(offset), 'Upload-Length': String(length) },
  });
}

// Réponse TUS à HEAD avec des en-têtes bruts (vides, par exemple).
function tusHeadRaw(offset: string, length: string): Response {
  return new Response(null, {
    status: 200,
    headers: { 'Upload-Offset': offset, 'Upload-Length': length },
  });
}

describe('envoi par morceaux avec reprise', () => {
  const TUS = `${ROOT}/api/tus/Docs/video.mp4`;
  const STAT = `${ROOT}/api/resources/Docs/video.mp4`;

  it('découpe le fichier en morceaux envoyés à la suite (Upload-Offset)', async () => {
    const progress: number[] = [];
    let created = 0;
    const { client, calls, transferCalls } = setup(
      withLogin(() => text('', 201)),
      {
        uploadChunkSize: 10,
        transfer: { fileSize: async () => 25 },
      }
    );
    await client.login();
    await client.uploadFile('Docs/video.mp4', 'file:///x', {
      onCreated: () => (created += 1),
      onProgress: (sent, total) => {
        assert.equal(total, 25);
        progress.push(sent);
      },
    });
    assert.equal(created, 1);
    assert.equal(calls.filter((c) => c.method === 'POST' && c.url.startsWith(TUS)).length, 1);
    assert.deepEqual(
      transferCalls.map((t) => [t.offset, t.length, t.headers['Upload-Offset']]),
      [
        [0, 10, '0'],
        [10, 10, '10'],
        [20, 5, '20'],
      ]
    );
    assert.equal(progress.at(-1), 25);
    assert.ok(
      progress.every((v, i) => i === 0 || v >= progress[i - 1]),
      'progression croissante'
    );
  });

  it('suit la position renvoyée par le serveur', async () => {
    const { client, transferCalls } = setup(
      withLogin(() => text('', 201)),
      {
        uploadChunkSize: 10,
        transfer: {
          fileSize: async () => 20,
          // Le serveur n'a gardé que 7 octets du premier morceau.
          upload: async (_u, _f, o) => ({
            status: 204,
            uploadOffset: o.offset === 0 ? 7 : o.offset + o.length,
          }),
        },
      }
    );
    await client.login();
    await client.uploadFile('Docs/video.mp4', 'file:///x');
    assert.deepEqual(
      transferCalls.map((t) => [t.offset, t.length]),
      [
        [0, 10],
        [7, 10],
        [17, 3],
      ]
    );
  });

  it('coupure réseau : demande la position au serveur puis continue', async () => {
    let attempts = 0;
    const { client, calls, transferCalls } = setup(
      withLogin((call) => (call.method === 'HEAD' ? tusHead(15, 25) : text('', 201))),
      {
        uploadChunkSize: 10,
        transfer: {
          fileSize: async () => 25,
          upload: async () => {
            attempts += 1;
            if (attempts === 2) throw new Error('The network connection was lost.');
            return { status: 204 };
          },
        },
      }
    );
    await client.login();
    await client.uploadFile('Docs/video.mp4', 'file:///x');
    assert.equal(calls.filter((c) => c.method === 'HEAD').length, 1);
    assert.deepEqual(
      transferCalls.map((t) => t.offset),
      [0, 10, 15]
    );
  });

  it('envoi oublié par le serveur (instance redémarrée) : recommence en remplaçant', async () => {
    let attempts = 0;
    const { client, calls, transferCalls } = setup(
      withLogin((call) => {
        if (call.method === 'HEAD') return text('', 404);
        if (call.method === 'GET' && call.url === STAT) return text('', 404);
        return text('', 201);
      }),
      {
        uploadChunkSize: 10,
        transfer: {
          fileSize: async () => 15,
          upload: async () => {
            attempts += 1;
            return { status: attempts === 2 ? 404 : 204 };
          },
        },
      }
    );
    await client.login();
    await client.uploadFile('Docs/video.mp4', 'file:///x');
    const posts = calls
      .filter((c) => c.method === 'POST' && c.url.startsWith(TUS))
      .map((c) => c.url);
    assert.deepEqual(posts, [`${TUS}?override=false`, `${TUS}?override=true`]);
    assert.deepEqual(
      transferCalls.map((t) => t.offset),
      [0, 10, 0, 10]
    );
  });

  it('reprise au lancement : continue là où le serveur s’est arrêté, sans recréer', async () => {
    const { client, calls, transferCalls } = setup(
      withLogin((call) => (call.method === 'HEAD' ? tusHead(20, 25) : text('', 500))),
      { uploadChunkSize: 10, transfer: { fileSize: async () => 25 } }
    );
    await client.login();
    await client.uploadFile('Docs/video.mp4', 'file:///x', { resume: true });
    assert.equal(calls.filter((c) => c.method === 'POST' && c.url.startsWith(TUS)).length, 0);
    assert.deepEqual(
      transferCalls.map((t) => [t.offset, t.length]),
      [[20, 5]]
    );
  });

  it('reprise au lancement : fichier déjà complet sur le serveur -> rien à renvoyer', async () => {
    const { client, transferCalls } = setup(
      withLogin((call) => {
        if (call.method === 'HEAD') return text('', 404);
        if (call.url === STAT)
          return json({ name: 'video.mp4', path: '/Docs/video.mp4', size: 25, isDir: false });
        return text('', 500);
      }),
      { uploadChunkSize: 10, transfer: { fileSize: async () => 25 } }
    );
    await client.login();
    let finalProgress = -1;
    await client.uploadFile('Docs/video.mp4', 'file:///x', {
      resume: true,
      onProgress: (sent) => (finalProgress = sent),
    });
    assert.equal(transferCalls.length, 0);
    assert.equal(finalProgress, 25);
  });

  it('reprise au lancement : envoi d’une autre taille ou incomplet perdu -> recommence', async () => {
    const { client, calls, transferCalls } = setup(
      withLogin((call) => {
        if (call.method === 'HEAD') return tusHead(5, 999);
        if (call.url === STAT)
          return json({ name: 'video.mp4', path: '/Docs/video.mp4', size: 5, isDir: false });
        return text('', 201);
      }),
      { uploadChunkSize: 10, transfer: { fileSize: async () => 12 } }
    );
    await client.login();
    await client.uploadFile('Docs/video.mp4', 'file:///x', { resume: true });
    assert.deepEqual(
      calls.filter((c) => c.method === 'POST' && c.url.startsWith(TUS)).map((c) => c.url),
      [`${TUS}?override=true`]
    );
    assert.deepEqual(
      transferCalls.map((t) => t.offset),
      [0, 10]
    );
  });

  it('reprise : HEAD sans Upload-Offset -> position inconnue, l’envoi est recréé', async () => {
    for (const head of [new Response(null, { status: 200 }), tusHeadRaw('', '12')]) {
      const { client, calls, transferCalls } = setup(
        withLogin((call) => {
          if (call.method === 'HEAD') return head.clone();
          if (call.url === STAT)
            return json({ name: 'video.mp4', path: '/Docs/video.mp4', size: 5, isDir: false });
          return text('', 201);
        }),
        { uploadChunkSize: 10, transfer: { fileSize: async () => 12 } }
      );
      await client.login();
      await client.uploadFile('Docs/video.mp4', 'file:///x', { resume: true });
      assert.deepEqual(
        calls.filter((c) => c.method === 'POST' && c.url.startsWith(TUS)).map((c) => c.url),
        [`${TUS}?override=true`],
        'recréé avant de renvoyer depuis 0'
      );
      assert.deepEqual(
        transferCalls.map((t) => t.offset),
        [0, 10]
      );
    }
  });

  it('409 répété pendant l’envoi des morceaux : pas pris pour un conflit de nom', async () => {
    const { client } = setup(
      withLogin((call) => (call.method === 'HEAD' ? tusHead(0, 25) : text('', 201))),
      {
        uploadChunkSize: 10,
        uploadRetryDelaysMs: [0, 0],
        transfer: { fileSize: async () => 25, upload: async () => ({ status: 409 }) },
      }
    );
    await client.login();
    await assert.rejects(
      client.uploadFile('Docs/video.mp4', 'file:///x'),
      (e: any) => e.status === 409 && !isUploadConflictError(e)
    );
  });

  it('abandonne après plusieurs échecs de suite, avec une erreur réseau', async () => {
    const { client, transferCalls } = setup(
      withLogin((call) => (call.method === 'HEAD' ? tusHead(0, 25) : text('', 201))),
      {
        uploadChunkSize: 10,
        uploadRetryDelaysMs: [0, 0],
        transfer: {
          fileSize: async () => 25,
          upload: async () => {
            throw new Error('offline');
          },
        },
      }
    );
    await client.login();
    await assert.rejects(
      client.uploadFile('Docs/video.mp4', 'file:///x'),
      (e: any) => e.network === true
    );
    assert.equal(transferCalls.length, 3); // 1 essai + 2 nouvelles tentatives
  });

  it('annulation : arrête l’envoi avec une erreur « annulé »', async () => {
    const controller = new AbortController();
    const { client, transferCalls } = setup(
      withLogin(() => text('', 201)),
      {
        uploadChunkSize: 10,
        transfer: {
          fileSize: async () => 30,
          upload: async (_u, _f, o) => {
            if (o.offset === 10) {
              controller.abort();
              const err = new Error('aborted');
              err.name = 'AbortError';
              throw err;
            }
            return { status: 204 };
          },
        },
      }
    );
    await client.login();
    await assert.rejects(
      client.uploadFile('Docs/video.mp4', 'file:///x', { signal: controller.signal }),
      (e) => isCancelledError(e)
    );
    assert.equal(transferCalls.length, 2);
  });
});

// Coupure pendant un envoi de 25 octets, par morceaux de 10 : le deuxième
// morceau échoue, puis `cut` dit, à chaque requête de la reprise, si elle
// échoue aussi (une erreur à lever, ou le code HTTP d'un refus).
describe('coupure qui dure pendant un envoi', () => {
  const TUS = `${ROOT}/api/tus/a.bin`;
  type Failure = 'réseau' | number | undefined;
  type Step = 'HEAD' | 'GET' | 'POST' | 'PATCH';

  const count = (steps: Step[], step: Step) => steps.filter((s) => s === step).length;
  const isNetwork = (e: any) => e.network === true;

  function cutUpload(opts: {
    // n : combien de fois cette étape a déjà été tentée depuis la coupure.
    cut: (step: Step, n: number) => Failure;
    resume?: boolean;
    // Le serveur a oublié l'envoi : il faudra le recréer.
    forgotten?: boolean;
    delays?: number[];
    onStep?: (step: Step) => void;
  }) {
    const steps: Step[] = [];
    let received = 0;
    let isCut = opts.resume === true;
    let { forgotten } = opts;
    const fails = (step: Step): number | null => {
      if (!isCut) return null;
      const n = count(steps, step);
      steps.push(step);
      opts.onStep?.(step);
      const failure = opts.cut(step, n);
      if (failure === 'réseau') throw new TypeError('Network request failed');
      return failure ?? null;
    };
    const env = setup(
      withLogin((call) => {
        const status = fails(call.method as Step);
        if (status !== null) return text('', status);
        if (call.method === 'POST') {
          received = 0;
          if (isCut) forgotten = false;
          return text('', 201);
        }
        if (call.method === 'HEAD') return forgotten ? text('', 404) : tusHead(received, 25);
        return text('', 404);
      }),
      {
        uploadChunkSize: 10,
        uploadRetryDelaysMs: opts.delays ?? [0, 0, 0, 0, 0],
        transfer: {
          fileSize: async () => 25,
          upload: async (_url, _uri, { offset, length }) => {
            if (!isCut && offset === 10) {
              isCut = true;
              throw new TypeError('Network request failed');
            }
            const status = fails('PATCH');
            if (status !== null) return { status };
            received = offset + length;
            return { status: 204 };
          },
        },
      }
    );
    const send = async (more: { signal?: AbortSignal; onCreated?: () => void } = {}) => {
      await env.client.login();
      await env.client.uploadFile('a.bin', 'file:///x', { resume: opts.resume, ...more });
    };
    const posts = () =>
      env.calls.filter((c) => c.method === 'POST' && c.url.startsWith(TUS)).map((c) => c.url);
    return { ...env, send, steps, posts, received: () => received };
  }

  for (const lasts of [1, 4]) {
    it(`pendant la demande de position, ${lasts} essai(s) : l’envoi continue`, async () => {
      const { send, steps, received, posts } = cutUpload({
        cut: (step, n) => (step === 'HEAD' && n < lasts ? 'réseau' : undefined),
      });
      await send();
      assert.equal(received(), 25);
      assert.equal(count(steps, 'HEAD'), lasts + 1);
      assert.equal(posts().length, 1, 'rien n’est recréé');
    });
  }

  it('pendant la demande de position, 5 essais : échec réseau, sans insister', async () => {
    const { send, steps } = cutUpload({ cut: (step) => (step === 'HEAD' ? 'réseau' : undefined) });
    await assert.rejects(send(), isNetwork);
    assert.deepEqual(steps, ['HEAD', 'HEAD', 'HEAD', 'HEAD', 'HEAD']);
  });

  it('attend de plus en plus longtemps entre deux essais', async () => {
    const settle = async () => {
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    };
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const { send, steps } = cutUpload({
        cut: () => 'réseau',
        delays: [2_000, 5_000, 10_000],
      });
      const sent = assert.rejects(send(), isNetwork);
      const seen: number[] = [];
      for (let second = 1; second <= 20; second++) {
        await settle();
        mock.timers.tick(1_000);
        await settle();
        while (seen.length < steps.length) seen.push(second);
      }
      assert.deepEqual(seen, [2, 7, 17]);
      await sent;
    } finally {
      mock.timers.reset();
    }
  });

  for (const lasts of [1, 4]) {
    it(`pendant la recréation, ${lasts} essai(s) : recréé puis envoyé en entier`, async () => {
      const { send, steps, received, posts } = cutUpload({
        forgotten: true,
        cut: (step, n) => (step === 'POST' && n < lasts ? 'réseau' : undefined),
      });
      await send();
      assert.equal(received(), 25);
      assert.equal(count(steps, 'POST'), lasts + 1);
      assert.deepEqual(new Set(posts().slice(1)), new Set([`${TUS}?override=true`]));
    });
  }

  it('pendant la recréation, 5 essais : échec réseau', async () => {
    const { send, steps } = cutUpload({
      forgotten: true,
      cut: (step) => (step === 'POST' ? 'réseau' : undefined),
    });
    await assert.rejects(send(), isNetwork);
    assert.equal(count(steps, 'POST'), 5);
  });

  for (const lasts of [1, 4, 5]) {
    it(`au début d’une reprise, ${lasts} essai(s) : continue`, async () => {
      const { send, steps, received, posts } = cutUpload({
        resume: true,
        cut: (step, n) => (step === 'HEAD' && n < lasts ? 'réseau' : undefined),
      });
      await send();
      assert.equal(received(), 25);
      assert.equal(count(steps, 'HEAD'), lasts + 1);
      assert.deepEqual(posts(), []);
    });
  }

  it('au début d’une reprise : échec après le premier essai et 5 autres', async () => {
    const { send, steps } = cutUpload({ resume: true, cut: () => 'réseau' });
    await assert.rejects(send(), isNetwork);
    assert.equal(steps.length, 6);
  });

  it('erreur du serveur (503) pendant la demande : passagère aussi', async () => {
    const { send, received } = cutUpload({
      cut: (step, n) => (step === 'HEAD' && n < 3 ? 503 : undefined),
    });
    await send();
    assert.equal(received(), 25);
  });

  it('un morceau reçu remet le compte à zéro', async () => {
    // Neuf essais ratés, en deux fois : un morceau et 3 demandes, puis, après
    // un morceau reçu, un morceau et 4 demandes.
    const { send, received } = cutUpload({
      cut: (step, n) =>
        (step === 'HEAD' && (n < 3 || (n > 3 && n < 8))) || (step === 'PATCH' && n === 1)
          ? 'réseau'
          : undefined,
    });
    await send();
    assert.equal(received(), 25);
  });

  it('une position obtenue ne suffit pas : la demande passe, le morceau échoue', async () => {
    const { send, steps } = cutUpload({
      cut: (step) => (step === 'PATCH' ? 'réseau' : undefined),
    });
    await assert.rejects(send(), isNetwork);
    assert.equal(count(steps, 'HEAD'), 5);
    assert.equal(count(steps, 'PATCH'), 5);
  });

  it('création d’un envoi neuf : jamais rejouée', async () => {
    let posts = 0;
    const { client, transferCalls } = setup(
      withLogin(() => {
        posts += 1;
        throw new TypeError('Network request failed');
      }),
      { transfer: { fileSize: async () => 25 } }
    );
    await client.login();
    await assert.rejects(client.uploadFile('a.bin', 'file:///x'), isNetwork);
    assert.equal(posts, 1);
    assert.equal(transferCalls.length, 0);
  });

  for (const status of [403, 413]) {
    it(`refus (${status}) pendant la demande : sort tout de suite`, async () => {
      const { send, steps } = cutUpload({ cut: () => status });
      await assert.rejects(send(), (e: any) => e.status === status);
      assert.deepEqual(steps, ['HEAD']);
    });

    it(`refus (${status}) à la recréation : sort tout de suite`, async () => {
      const { send, steps } = cutUpload({
        forgotten: true,
        cut: (step) => (step === 'POST' ? status : undefined),
      });
      await assert.rejects(send(), (e: any) => e.status === status);
      assert.equal(count(steps, 'POST'), 1);
    });
  }

  it('session perdue pendant la demande : sort tout de suite', async () => {
    const { send, steps, expired } = cutUpload({ cut: () => 401 });
    await assert.rejects(send(), (e) => isSessionExpiredError(e));
    assert.equal(count(steps, 'HEAD'), 2); // une fois avec le jeton renouvelé
    assert.equal(expired.length, 1);
  });

  it('annulé pendant la demande : s’arrête, sans rien recréer', async () => {
    const controller = new AbortController();
    const { send, steps } = cutUpload({
      forgotten: true,
      cut: () => undefined,
      onStep: (step) => step === 'HEAD' && controller.abort(),
    });
    await assert.rejects(send({ signal: controller.signal }), (e) => isCancelledError(e));
    assert.equal(count(steps, 'POST'), 0);
  });

  it('annulé pendant l’attente : s’arrête aussitôt', async () => {
    const controller = new AbortController();
    const { send, steps } = cutUpload({ cut: () => 'réseau', delays: [60_000] });
    const sent = assert.rejects(send({ signal: controller.signal }), (e) => isCancelledError(e));
    await sleep(5);
    controller.abort();
    await sent;
    assert.deepEqual(steps, []);
  });

  it('reprise d’un fichier vide, oublié du serveur : recréé et envoyé', async () => {
    const { client, transferCalls } = setup(
      withLogin((call) => (call.method === 'POST' ? text('', 201) : text('', 404))),
      { transfer: { fileSize: async () => 0 } }
    );
    await client.login();
    await client.uploadFile('vide.txt', 'file:///x', { resume: true });
    assert.equal(transferCalls.length, 1);
  });
});

describe('téléchargement (point 5)', () => {
  it('401 -> session expirée, comme les autres requêtes', async () => {
    const { client, expired } = setup(
      withLogin(() => text('', 500)),
      {
        transfer: { download: async () => ({ status: 401 }) },
      }
    );
    await client.login();
    await assert.rejects(client.downloadFile('a.txt', 'a.txt'), (e) => isSessionExpiredError(e));
    assert.deepEqual(expired, [SESSION_EXPIRED_MESSAGE]);
  });

  it('502 -> réveil, reconnexion et nouvelle tentative avec le nouveau jeton', async () => {
    let attempts = 0;
    const { client, calls, transferCalls } = setup(
      withLogin((call) => (call.url === WAKE_URL ? text('ok') : text('', 500))),
      {
        transfer: {
          download: async () => {
            attempts += 1;
            return attempts === 1
              ? { status: 502 }
              : { status: 200, file: { uri: 'file:///cache/agoo-downloads/a.txt' } };
          },
        },
      }
    );
    await client.login();
    const file = await client.downloadFile('Docs/a b.txt', 'a b.txt');
    assert.equal(file.uri, 'file:///cache/agoo-downloads/a.txt');
    assert.equal(transferCalls[0].url, `${ROOT}/api/raw/Docs/a%20b.txt`);
    assert.equal(transferCalls[0].headers['X-Auth'], 'T1');
    assert.equal(transferCalls[1].headers['X-Auth'], 'T2');
    assert.ok(calls.some((c) => c.url === WAKE_URL));
  });

  it('erreur réseau -> message « connexion impossible », sans le texte système', async () => {
    const cause = new Error('The Internet connection appears to be offline.');
    const { client } = setup(
      withLogin(() => text('', 500)),
      {
        transfer: {
          download: async () => {
            throw cause;
          },
        },
      }
    );
    await client.login();
    await assert.rejects(client.downloadFile('a.txt', 'a.txt'), (e: any) => {
      assert.equal(e.message, NETWORK_MESSAGE);
      assert.equal(e.network, true);
      assert.equal(e.cause, cause); // gardé pour le débogage
      return true;
    });
  });

  it('transmet l’avancement, tel que le transfert natif le donne', async () => {
    const progress: [number, number][] = [];
    const { client } = setup(
      withLogin(() => text('', 500)),
      {
        transfer: {
          download: async (_url, _name, _headers, o) => {
            o?.onProgress?.(10, -1);
            o?.onProgress?.(20, 40);
            return { status: 200, file: { uri: 'file:///x' } };
          },
        },
      }
    );
    await client.login();
    await client.downloadFile('a.txt', 'a.txt', {
      onProgress: (received, total) => progress.push([received, total]),
    });
    assert.deepEqual(progress, [
      [10, -1],
      [20, 40],
    ]);
  });

  describe('annulation', () => {
    // `download` joue le transfert natif et peut annuler le téléchargement.
    function cancelSetup(
      handler: Handler,
      download: (abort: () => void) => Promise<DownloadResult>
    ) {
      const controller = new AbortController();
      const made = setup(handler, {
        transfer: { download: () => download(() => controller.abort()) },
      });
      const run = () => made.client.downloadFile('a.txt', 'a.txt', { signal: controller.signal });
      return { ...made, controller, run };
    }

    it('avant : aucun transfert', async () => {
      const { client, controller, transferCalls, run } = cancelSetup(
        withLogin(() => text('')),
        async () => ({ status: 200 })
      );
      await client.login();
      controller.abort();
      await assert.rejects(run(), isCancelledError);
      assert.equal(transferCalls.length, 0);
    });

    it('pendant : « annulé », pas une erreur réseau', async () => {
      const { client, run, expired } = cancelSetup(
        withLogin(() => text('')),
        async (abort) => {
          abort();
          throw new Error('The operation was aborted.');
        }
      );
      await client.login();
      await assert.rejects(run(), isCancelledError);
      assert.deepEqual(expired, []);
    });

    for (const status of [401, 502]) {
      it(`pendant la reprise après un ${status} : le transfert n’est pas relancé`, async () => {
        const { client, transferCalls, run, expired } = cancelSetup(
          withLogin(() => text('ok')),
          async (abort) => {
            abort();
            return { status };
          }
        );
        await client.login();
        await assert.rejects(run(), isCancelledError);
        assert.equal(transferCalls.length, 1);
        assert.deepEqual(expired, []);
      });
    }
  });

  it('extrait le code HTTP des erreurs d’expo-file-system', () => {
    assert.equal(
      httpStatusFromDownloadError('Unable to download a file: server returned HTTP 401'),
      401
    );
    assert.equal(httpStatusFromDownloadError('Unable to download a file: HTTP 502'), 502);
    assert.equal(
      httpStatusFromDownloadError('Unable to download a file: Unable to download a file: HTTP 404'),
      404
    );
    assert.equal(
      httpStatusFromDownloadError('Unable to download a file: response has status: 401'),
      401
    );
    assert.equal(httpStatusFromDownloadError('Unable to download a file: timed out'), null);
    assert.equal(httpStatusFromDownloadError(undefined), null);
  });
});

describe('nom de fichier local (point 13)', () => {
  const unsafe = /[/\\%?#\u0000-\u001f]/;

  for (const name of [
    '../../../Documents/secret.txt',
    '..',
    '.',
    '../',
    'a/b\\c.txt',
    '%2e%2e%2fsecret',
    '..%2F..%2Fx',
    'x?y#z',
    'nul\u0000\n\tbyte',
    '/etc/passwd',
    '',
  ]) {
    it(`« ${JSON.stringify(name)} » reste un nom simple dans le dossier prévu`, () => {
      const safe = safeLocalFileName(name);
      assert.ok(safe.length > 0);
      assert.doesNotMatch(safe, unsafe);
      assert.ok(!safe.startsWith('.'), safe);
    });
  }

  it('garde les noms ordinaires', () => {
    assert.equal(safeLocalFileName('Café été 2025.pdf'), 'Café été 2025.pdf');
    assert.equal(safeLocalFileName('rapport-mensuel.txt'), 'rapport-mensuel.txt');
  });

  it('remplace les séparateurs et retire le point initial', () => {
    assert.equal(safeLocalFileName('../../x.txt'), '_.._x.txt');
    assert.equal(safeLocalFileName('.bashrc'), 'bashrc');
    assert.equal(safeLocalFileName('..'), 'fichier');
  });

  it('tronque les noms trop longs en gardant l’extension', () => {
    const safe = safeLocalFileName(`${'é'.repeat(300)}.pdf`);
    assert.ok(Buffer.byteLength(safe, 'utf8') <= 200);
    assert.ok(safe.endsWith('.pdf'));
  });
});

describe('espace de stockage', () => {
  it('GET api/usage avec le jeton, réponse vérifiée', async () => {
    const { client, calls } = setup(
      withLogin(() => json({ total: 100, used: 40, totalArch: 1000, usedArch: 10 }))
    );
    await client.login();
    assert.deepEqual(await client.getUsage(), {
      total: 100,
      used: 40,
      totalArch: 1000,
      usedArch: 10,
    });
    assert.equal(calls[1].method, 'GET');
    assert.equal(calls[1].url, `${ROOT}/api/usage`);
    assert.equal(calls[1].headers['X-Auth'], 'T1');
  });

  it('réponse inattendue : erreur claire', async () => {
    const { client } = setup(withLogin(() => json({ quota: 'illimité' })));
    await client.login();
    await assert.rejects(client.getUsage(), (e: any) => {
      assert.ok(e instanceof AgooError);
      assert.match(e.message, /espace de stockage/);
      return true;
    });
  });
});

describe('synchronisation', () => {
  const FINISHED = `${ROOT}/api/raw/_sgbdb/finished.`;

  it('rend l’identifiant déposé sur le serveur', async () => {
    const { client, calls } = setup(withLogin(() => text('', 201)));
    await client.login();
    const id = await client.synchronize();
    assert.match(id, /^[0-9a-f]+$/);
    const sent = calls.at(-1)!;
    assert.equal(sent.method, 'PATCH');
    assert.equal(sent.url, `${ROOT}/api/tus/_sgbdb/archUnarchAsked`);
    assert.ok(String(sent.body).includes(`%ID:${id}%`));
    assert.notEqual(await client.synchronize(), id);
  });

  async function status(reply: Reply) {
    const { client, calls } = setup(withLogin(() => reply));
    await client.login();
    const result = await client.syncStatus('2026abc');
    assert.equal(calls.at(-1)?.method, 'GET');
    assert.equal(calls.at(-1)?.url, `${FINISHED}2026abc`);
    return result;
  }

  it('pas encore finie (404) : null', async () => {
    assert.equal(await status(text('', 404)), null);
  });

  it('finie : son code, 0 si elle a réussi', async () => {
    assert.equal(await status(text('Status: 0\n')), 0);
    assert.equal(await status(text('Date: lundi\nStatus: 0\nFin')), 0);
    assert.equal(await status(text('Status: 12')), 12);
    assert.equal(await status(text('Status: 0\r\n')), 0);
  });

  it('réponse illisible (fichier en cours d’écriture, page d’un portail) : pas encore finie', async () => {
    for (const body of ['', 'Stat', 'Status: ', 'Status: ok', '<p>Status: 0</p>', 'xStatus: 0']) {
      assert.equal(await status(text(body)), null, body);
    }
  });

  it('ne réveille jamais le serveur : un 502 est rendu tel quel', async () => {
    const { client, calls, expired } = setup(withLogin(() => text('', 502)));
    await client.login();
    await assert.rejects(client.syncStatus('1'), (e) => e instanceof AgooError && e.status === 502);
    assert.equal(calls.length, 2); // connexion et lecture : ni réveil ni reconnexion
    assert.deepEqual(expired, []);
  });

  it('jeton expiré : ni reconnexion (qui pourrait réveiller le serveur) ni session perdue', async () => {
    const { client, calls, expired } = setup(withLogin(() => text('', 401)));
    await client.login();
    await assert.rejects(
      client.syncStatus('1'),
      (e) => e instanceof AgooError && e.status === 401 && !isSessionExpiredError(e)
    );
    assert.equal(calls.length, 2);
    assert.deepEqual(expired, []);
    assert.equal(client.isLoggedIn(), true);
  });
});

describe('déplacement (point 11)', () => {
  // `stat` répond à la vérification de la destination : libre (404) par défaut.
  function moveSetup(stat: Handler = () => text('', 404)) {
    return setup(withLogin((call, i) => (call.method === 'GET' ? stat(call, i) : text(''))));
  }

  it('garde la requête actuelle (action=copy, rename=true)', async () => {
    const { client, calls } = moveSetup();
    await client.login();
    await client.moveFile('/Docs/a b.txt', 'Archives/2025');
    const call = calls.at(-1)!;
    assert.equal(call.method, 'PATCH');
    assert.equal(
      call.url,
      `${ROOT}/api/resources/Docs/a%20b.txt?action=copy&override=true&rename=true&destination=/Archives/2025/a%20b.txt`
    );
  });

  it('demande d’abord si la destination est libre, puis déplace : deux requêtes', async () => {
    const { client, calls } = moveSetup();
    await client.login();
    await client.moveFile('/Docs/a b.txt', '/Archives//2025/');
    assert.deepEqual(
      calls.slice(1).map((c) => [c.method, c.url.replace(ROOT, '')]),
      [
        ['GET', '/api/resources/Archives/2025/a%20b.txt'],
        [
          'PATCH',
          '/api/resources/Docs/a%20b.txt?action=copy&override=true&rename=true&destination=/Archives/2025/a%20b.txt',
        ],
      ]
    );
  });

  it('depuis et vers la racine', async () => {
    const { client, calls } = moveSetup();
    await client.login();
    await client.moveFile('/Docs/a.txt', '');
    assert.ok(calls.at(-1)!.url.endsWith('&destination=/a.txt'));
    await client.moveFile('a.txt', 'Docs');
    assert.ok(calls.at(-1)!.url.endsWith('&destination=/Docs/a.txt'));
  });

  // Vers son propre dossier, la requête serait celle qui retire le fichier
  // du cache pour ne garder que l'archive (schedule_migrate du client de
  // référence) : rien ne doit partir.
  const sameFolder: [source: string, destination: string][] = [
    ['/Docs/a.txt', 'Docs'],
    ['/Docs/a.txt', '/Docs'],
    ['/Docs/a.txt', 'Docs/'],
    ['/Docs/a.txt', '/Docs/'],
    ['/Docs/a.txt', '//Docs//'],
    ['Docs/a.txt', 'Docs'],
    ['//Docs//a.txt', 'Docs'],
    ['/Docs/2025/a.txt', 'Docs//2025'],
    ['/a.txt', ''],
    ['/a.txt', '/'],
    ['/a.txt', '//'],
    ['a.txt', ''],
    ['//a.txt', '/'],
  ];
  for (const [source, destination] of sameFolder) {
    it(`« ${source} » vers « ${destination} » : même dossier, aucune requête`, async () => {
      const { client, calls } = moveSetup();
      await client.login();
      await assert.rejects(
        client.moveFile(source, destination),
        (e) => e instanceof AgooError && e.message === SAME_FOLDER_MESSAGE
      );
      assert.equal(calls.length, 1); // la connexion seule
    });
  }

  it('chemin forgé (« . », « .. ») : refusé, aucune requête', async () => {
    const { client, calls } = moveSetup();
    await client.login();
    for (const [source, destination] of [
      ['/Docs/a.txt', 'Docs/.'],
      ['/Docs/a.txt', 'Docs/../Docs'],
      ['/Docs/./a.txt', 'Archives'],
      ['/Docs/..', 'Archives'],
      ['/', 'Archives'],
    ]) {
      await assert.rejects(client.moveFile(source, destination), AgooError);
    }
    assert.equal(calls.length, 1);
  });

  for (const isDir of [false, true]) {
    it(`nom déjà pris par un ${isDir ? 'dossier' : 'fichier'} : refusé, rien n’est déplacé`, async () => {
      const { client, calls } = moveSetup((call) => {
        assert.equal(call.url, `${ROOT}/api/resources/Archives/a.txt`);
        return json({ name: 'a.txt', isDir, size: 3 });
      });
      await client.login();
      await assert.rejects(
        client.moveFile('/Docs/a.txt', 'Archives'),
        (e) => e instanceof AgooError && e.message === NAME_TAKEN_MESSAGE
      );
      assert.ok(calls.every((c) => c.method !== 'PATCH'));
    });
  }

  it('destination impossible à vérifier : rien n’est déplacé', async () => {
    for (const reply of [() => text('', 500), () => text('<html>'), () => text('', 403)]) {
      const { client, calls } = moveSetup(reply);
      await client.login();
      await assert.rejects(client.moveFile('/Docs/a.txt', 'Archives'), AgooError);
      assert.ok(calls.every((c) => c.method !== 'PATCH'));
    }
  });

  it('isInFolder : le dossier qui contient directement le fichier, et lui seul', () => {
    for (const [source, destination] of sameFolder) {
      assert.equal(isInFolder(source, destination), true, `${source} dans ${destination}`);
    }
    for (const [file, folder] of [
      ['/Docs/a.txt', ''],
      ['/Docs/a.txt', 'Doc'],
      ['/Docs/a.txt', 'docs'],
      ['/Docs/2025/a.txt', 'Docs'],
      ['/Docs/a.txt', 'Docs/2025'],
      ['/a.txt', 'a.txt'],
      ['/', ''],
      ['', ''],
    ]) {
      assert.equal(isInFolder(file, folder), false, `${file} pas dans ${folder}`);
    }
  });
});

describe('téléchargement coupé : reprise (phase 3)', () => {
  const CONTENT = 'abcdefghij'.repeat(10); // 100 octets
  const STAT_URL = `${ROOT}/api/resources/Docs/a.txt`;
  type Step =
    | { cut: number } // coupure après ce nombre d'octets en tout
    | { status: number } // réponse d'erreur, sans rien écrire
    | 'ok';

  // Faux transfert : un disque, et un serveur qui répond selon `steps`, un
  // essai après l'autre. `ignoresRange` : il renvoie tout le fichier même
  // à une reprise. `content` : le fichier sur le serveur, à cet instant.
  function resumeSetup(
    steps: Step[],
    {
      canResume = true,
      ignoresRange = false,
      content = () => CONTENT,
      stat = () => json({ name: 'a.txt', isDir: false, size: content().length }),
      delays = [0, 0, 0, 0, 0],
    }: {
      canResume?: boolean;
      ignoresRange?: boolean;
      content?: () => string;
      stat?: () => Reply;
      delays?: number[];
    } = {}
  ) {
    const disk = new Map<string, string>();
    const discarded: string[] = [];
    const ranges: (number | undefined)[] = [];
    let made = 0;
    const transfer: Partial<FileTransfer> = {
      canResume,
      discardDownload: (uri) => {
        disk.delete(uri);
        discarded.push(uri);
      },
      download: async (_url, name, _headers, o = {}) => {
        const step = steps.shift() ?? 'ok';
        const uri = o.resume?.uri ?? `file:///cache/agoo-downloads/${++made}/${name}`;
        ranges.push(o.resume?.size);
        if (typeof step === 'object' && 'status' in step) {
          o.onPartial?.(disk.has(uri) ? { uri, size: disk.get(uri)!.length } : null);
          return { status: step.status };
        }
        const full = content();
        const start = o.resume && !ignoresRange ? o.resume.size : 0;
        const end = step === 'ok' ? full.length : step.cut;
        const before = start > 0 ? (disk.get(uri) ?? '').slice(0, start) : '';
        disk.set(uri, before + full.slice(start, end));
        if (end > start) o.onProgress?.(end, full.length);
        if (step === 'ok') return { status: 200, file: { uri } };
        o.onPartial?.({ uri, size: disk.get(uri)!.length });
        throw new TypeError('Network request failed');
      },
    };
    const handler = withLogin((call) => (call.url === STAT_URL ? stat() : text('', 500)));
    const made_ = setup(handler, { transfer, uploadRetryDelaysMs: delays });
    const stats = () => made_.calls.filter((c) => c.url === STAT_URL).length;
    return { ...made_, disk, discarded, ranges, stats };
  }

  it('coupure à 40 % : reprise à 40 (Range), fichier final identique', async () => {
    const { client, disk, ranges, stats, transferCalls } = resumeSetup([{ cut: 40 }, 'ok']);
    await client.login();
    const file = await client.downloadFile('Docs/a.txt', 'a.txt');
    assert.deepEqual(ranges, [undefined, 40]);
    assert.equal(disk.get(file.uri), CONTENT);
    assert.equal(stats(), 1); // la taille, vérifiée avant de reprendre
    assert.deepEqual(
      transferCalls.map((c) => c.url),
      [`${ROOT}/api/raw/Docs/a.txt`, `${ROOT}/api/raw/Docs/a.txt`]
    );
  });

  it('plusieurs coupures qui avancent : chaque reprise part d’où l’autre s’est arrêtée', async () => {
    const { client, disk, ranges } = resumeSetup([
      { cut: 10 },
      { cut: 30 },
      { cut: 50 },
      { cut: 70 },
      { cut: 80 },
      { cut: 90 },
      { cut: 95 },
      'ok',
    ]);
    await client.login();
    const file = await client.downloadFile('Docs/a.txt', 'a.txt');
    assert.deepEqual(ranges, [undefined, 10, 30, 50, 70, 80, 90, 95]);
    assert.equal(disk.get(file.uri), CONTENT);
  });

  it('5 nouveaux essais ratés de suite, sans un octet : échec, fichier partiel effacé', async () => {
    const { client, disk, discarded, transferCalls } = resumeSetup([
      { cut: 40 },
      ...Array.from({ length: 5 }, () => ({ cut: 40 })),
    ]);
    await client.login();
    await assert.rejects(
      client.downloadFile('Docs/a.txt', 'a.txt'),
      (e) => e instanceof AgooError && e.network === true && e.message === NETWORK_MESSAGE
    );
    assert.equal(transferCalls.length, 6);
    assert.equal(disk.size, 0);
    assert.equal(discarded.length, 1);
  });

  it('le compte repart de zéro dès que des octets arrivent', async () => {
    const stuck = (n: number) => Array.from({ length: n }, () => ({ cut: 20 }));
    const { client, disk } = resumeSetup([
      { cut: 20 },
      ...stuck(4),
      { cut: 60 }, // des octets : le compte repart de zéro
      ...Array.from({ length: 4 }, () => ({ cut: 60 })),
      'ok',
    ]);
    await client.login();
    // 10 essais ratés en tout, jamais plus de 5 de suite sans un octet.
    const file = await client.downloadFile('Docs/a.txt', 'a.txt');
    assert.equal(disk.get(file.uri), CONTENT);
  });

  it('taille changée sur le serveur : on repart de zéro, l’ancien partiel effacé', async () => {
    let content = CONTENT;
    const { client, disk, discarded, ranges } = resumeSetup([{ cut: 40 }, 'ok'], {
      content: () => content,
    });
    await client.login();
    const downloading = client.downloadFile('Docs/a.txt', 'a.txt');
    content = 'nouvelle version, plus courte';
    const file = await downloading;
    assert.deepEqual(ranges, [undefined, undefined]);
    assert.equal(disk.get(file.uri), content);
    assert.equal(discarded.length, 1);
    assert.notEqual(discarded[0], file.uri);
  });

  it('serveur qui ignore Range (200) : le fichier est réécrit, et complet', async () => {
    const { client, disk, ranges } = resumeSetup([{ cut: 40 }, 'ok'], { ignoresRange: true });
    await client.login();
    const file = await client.downloadFile('Docs/a.txt', 'a.txt');
    assert.deepEqual(ranges, [undefined, 40]);
    assert.equal(disk.get(file.uri), CONTENT);
  });

  it('401 pendant une reprise : reconnexion, et la reprise continue d’où elle en était', async () => {
    const { client, disk, ranges, transferCalls, calls } = resumeSetup([
      { cut: 40 },
      { status: 401 },
      'ok',
    ]);
    await client.login();
    const file = await client.downloadFile('Docs/a.txt', 'a.txt');
    assert.deepEqual(ranges, [undefined, 40, 40]);
    assert.deepEqual(
      transferCalls.map((c) => c.headers['X-Auth']),
      ['T1', 'T1', 'T2']
    );
    assert.equal(calls.filter((c) => c.url.endsWith('/api/login')).length, 2);
    assert.equal(disk.get(file.uri), CONTENT);
  });

  it('annulation pendant l’attente : fichier partiel effacé, plus aucune requête', async () => {
    const controller = new AbortController();
    const waiting: boolean[] = [];
    const { client, disk, transferCalls, calls } = resumeSetup([{ cut: 40 }], {
      delays: [60_000],
    });
    await client.login();
    const started = Date.now();
    const downloading = client.downloadFile('Docs/a.txt', 'a.txt', {
      signal: controller.signal,
      onWaiting: (w) => {
        waiting.push(w);
        if (w) controller.abort();
      },
    });
    await assert.rejects(downloading, isCancelledError);
    // Annulé juste avant l'attente d'une minute : elle n'a pas lieu.
    assert.ok(Date.now() - started < 10_000);
    assert.deepEqual(waiting, [true]);
    assert.equal(disk.size, 0);
    assert.equal(transferCalls.length, 1);
    assert.equal(calls.length, 1); // la connexion seule : pas même la taille
  });

  it('l’attente est signalée, puis sa fin', async () => {
    const waiting: boolean[] = [];
    const { client } = resumeSetup([{ cut: 40 }, { cut: 40 }, 'ok']);
    await client.login();
    await client.downloadFile('Docs/a.txt', 'a.txt', { onWaiting: (w) => waiting.push(w) });
    assert.deepEqual(waiting, [true, false, true, false]);
  });

  it('canResume faux (iOS) : chaque essai repart de zéro, sans demander la taille', async () => {
    const { client, disk, discarded, ranges, stats } = resumeSetup([{ cut: 40 }, 'ok'], {
      canResume: false,
    });
    await client.login();
    const file = await client.downloadFile('Docs/a.txt', 'a.txt');
    assert.deepEqual(ranges, [undefined, undefined]);
    assert.equal(disk.get(file.uri), CONTENT);
    assert.equal(discarded.length, 1);
    assert.equal(stats(), 0);
  });

  it('coupure pendant la demande de taille : un essai raté, puis la reprise', async () => {
    let statCalls = 0;
    const { client, disk, ranges } = resumeSetup([{ cut: 40 }, 'ok'], {
      stat: () => {
        statCalls += 1;
        return statCalls === 1
          ? networkDown()
          : json({ name: 'a.txt', isDir: false, size: CONTENT.length });
      },
    });
    await client.login();
    const file = await client.downloadFile('Docs/a.txt', 'a.txt');
    assert.equal(statCalls, 2);
    assert.deepEqual(ranges, [undefined, 40]);
    assert.equal(disk.get(file.uri), CONTENT);
  });

  for (const [why, stat, check] of [
    ['fichier disparu (404)', () => text('', 404), (e: AgooError) => e.status === 404],
    ['accès refusé (403)', () => text('', 403), (e: AgooError) => e.status === 403],
  ] as const) {
    it(`${why} à la reprise : on sort tout de suite, fichier partiel effacé`, async () => {
      const { client, disk, transferCalls } = resumeSetup([{ cut: 40 }, 'ok'], { stat });
      await client.login();
      await assert.rejects(client.downloadFile('Docs/a.txt', 'a.txt'), check);
      assert.equal(transferCalls.length, 1);
      assert.equal(disk.size, 0);
    });
  }

  for (const status of [403, 404]) {
    it(`${status} pendant une reprise : on sort tout de suite, fichier partiel effacé`, async () => {
      const { client, disk, transferCalls } = resumeSetup([{ cut: 40 }, { status }, 'ok']);
      await client.login();
      await assert.rejects(
        client.downloadFile('Docs/a.txt', 'a.txt'),
        (e) => e instanceof AgooError && e.status === status
      );
      assert.equal(transferCalls.length, 2);
      assert.equal(disk.size, 0);
    });
  }

  it('session perdue pendant une reprise : on sort, fichier partiel effacé', async () => {
    const { client, disk, expired } = resumeSetup([{ cut: 40 }, { status: 401 }, { status: 401 }]);
    await client.login();
    await assert.rejects(client.downloadFile('Docs/a.txt', 'a.txt'), isSessionExpiredError);
    assert.deepEqual(expired, [SESSION_EXPIRED_MESSAGE]);
    assert.equal(disk.size, 0);
  });

  it('coupé après le dernier octet : on repart de zéro plutôt que de demander au-delà', async () => {
    const { client, disk, ranges } = resumeSetup([{ cut: CONTENT.length }, 'ok']);
    await client.login();
    const file = await client.downloadFile('Docs/a.txt', 'a.txt');
    assert.deepEqual(ranges, [undefined, undefined]);
    assert.equal(disk.get(file.uri), CONTENT);
  });

  it('taille inconnue au premier essai : on repart de zéro plutôt que de deviner', async () => {
    // Le serveur n'annonce pas la taille : aucun avancement n'est donné.
    const { client, disk, ranges } = resumeSetup([{ cut: 0 }, 'ok']);
    await client.login();
    const file = await client.downloadFile('Docs/a.txt', 'a.txt');
    assert.deepEqual(ranges, [undefined, undefined]);
    assert.equal(disk.get(file.uri), CONTENT);
  });
});

describe('création d’un dossier et renommage (phase 3)', () => {
  const FILE = { name: 'a b.txt', isDir: false, size: 3, isOffline: false, unarchiveAsked: false };
  // Le serveur : `stats` répond aux lectures (chemin -> réponse, 404 par
  // défaut), `change` aux requêtes qui modifient (POST, PATCH).
  function namingSetup(stats: Record<string, () => Reply> = {}, change: Handler = () => text('')) {
    return setup(
      withLogin((call, i) => {
        if (call.method !== 'GET') return change(call, i);
        const path = decodeURIComponent(call.url.replace(`${ROOT}/api/resources/`, ''));
        return (stats[path] ?? (() => text('', 404)))();
      })
    );
  }
  const requests = (calls: Call[]) =>
    calls.slice(1).map((c) => [c.method, c.url.replace(ROOT, '')]);

  describe('créer un dossier', () => {
    it('vérifie que le nom est libre, puis POST sur le chemin, barre finale, sans corps', async () => {
      const { client, calls } = namingSetup();
      await client.login();
      await client.createFolder('/Docs//2026/', 'Factures été');
      assert.deepEqual(requests(calls), [
        ['GET', '/api/resources/Docs/2026/Factures%20%C3%A9t%C3%A9'],
        ['POST', '/api/resources/Docs/2026/Factures%20%C3%A9t%C3%A9/'],
      ]);
      assert.equal(calls.at(-1)!.body, undefined);
      assert.equal(calls.at(-1)!.headers['X-Auth'], 'T1');
    });

    it('à la racine, et avec un nom entouré d’espaces', async () => {
      const { client, calls } = namingSetup();
      await client.login();
      await client.createFolder('', '  Nouveau  ');
      await client.createFolder('/', 'Autre');
      assert.deepEqual(
        calls.filter((c) => c.method === 'POST' && !c.url.endsWith('/api/login')).map((c) => c.url),
        [`${ROOT}/api/resources/Nouveau/`, `${ROOT}/api/resources/Autre/`]
      );
    });

    for (const [name, why] of [
      ['', 'vide'],
      ['   ', 'que des espaces'],
      ['..', '« .. »'],
      ['.', '« . »'],
      ['a/b', '« / »'],
      ['a\\b', '« \\ »'],
      ['x'.repeat(256), 'plus de 255 octets'],
    ]) {
      it(`nom ${why} : refusé, aucune requête`, async () => {
        const { client, calls } = namingSetup();
        await client.login();
        await assert.rejects(client.createFolder('Docs', name), AgooError);
        assert.equal(calls.length, 1); // la connexion seule
      });
    }

    it('dossier parent forgé (« .. ») : refusé, aucune requête', async () => {
      const { client, calls } = namingSetup();
      await client.login();
      await assert.rejects(client.createFolder('Docs/..', 'x'), AgooError);
      assert.equal(calls.length, 1);
    });

    for (const isDir of [false, true]) {
      it(`nom pris par un ${isDir ? 'dossier' : 'fichier'} : refusé, rien n’est créé`, async () => {
        const { client, calls } = namingSetup({
          'Docs/x': () => json({ ...FILE, name: 'x', isDir }),
        });
        await client.login();
        await assert.rejects(
          client.createFolder('Docs', 'x'),
          (e) => e instanceof AgooError && e.message === NAME_TAKEN_MESSAGE
        );
        assert.deepEqual(requests(calls), [['GET', '/api/resources/Docs/x']]);
      });
    }

    it('409 du serveur : le nom est pris', async () => {
      const { client } = namingSetup({}, () => text('', 409));
      await client.login();
      await assert.rejects(
        client.createFolder('Docs', 'x'),
        (e) => e instanceof AgooError && e.message === NAME_TAKEN_MESSAGE && e.status === 409
      );
    });

    it('nom impossible à vérifier : rien n’est créé', async () => {
      for (const reply of [() => text('', 500), () => text('<html>'), networkDown]) {
        const { client, calls } = namingSetup({ 'Docs/x': reply });
        await client.login();
        await assert.rejects(client.createFolder('Docs', 'x'), AgooError);
        assert.ok(calls.every((c) => c.method !== 'POST' || c.url.endsWith('/api/login')));
      }
    });

    it('réseau coupé pendant la création : erreur réseau', async () => {
      const { client } = namingSetup({}, networkDown);
      await client.login();
      await assert.rejects(
        client.createFolder('Docs', 'x'),
        (e) => e instanceof AgooError && e.network === true && e.message === NETWORK_MESSAGE
      );
    });

    it('session perdue : rien n’est créé', async () => {
      const { client, calls } = setup(withLogin(() => text('', 401)));
      await client.login();
      await assert.rejects(client.createFolder('Docs', 'x'), isSessionExpiredError);
      assert.ok(calls.every((c) => c.method !== 'POST' || c.url.endsWith('/api/login')));
    });
  });

  describe('renommer un fichier', () => {
    const SOURCE = 'Docs/a b.txt';
    const online = { [SOURCE]: () => json(FILE) };

    it('vérifie la cible, puis la source, puis PATCH action=rename', async () => {
      const { client, calls } = namingSetup(online);
      await client.login();
      await client.renameFile('/Docs/a b.txt', ' c d.txt ');
      assert.deepEqual(requests(calls), [
        ['GET', '/api/resources/Docs/c%20d.txt'],
        ['GET', '/api/resources/Docs/a%20b.txt'],
        [
          'PATCH',
          '/api/resources/Docs/a%20b.txt?action=rename&destination=/Docs/c%20d.txt&override=false&rename=false',
        ],
      ]);
    });

    it('à la racine', async () => {
      const { client, calls } = namingSetup({ 'a.txt': () => json({ ...FILE, name: 'a.txt' }) });
      await client.login();
      await client.renameFile('a.txt', 'b.txt');
      assert.equal(
        calls.at(-1)!.url,
        `${ROOT}/api/resources/a.txt?action=rename&destination=/b.txt&override=false&rename=false`
      );
    });

    for (const [path, name, why] of [
      ['', 'b.txt', 'la racine'],
      ['/', 'b.txt', 'la racine (/)'],
      ['//', 'b.txt', 'la racine (//)'],
      ['/Docs/a b.txt', 'a b.txt', 'le même nom'],
      ['/Docs/a b.txt', '  a b.txt ', 'le même nom, entouré d’espaces'],
      ['/Docs/a b.txt', '', 'un nom vide'],
      ['/Docs/a b.txt', '..', '« .. »'],
      ['/Docs/a b.txt', 'x/y', '« / »'],
      ['/Docs/a b.txt', 'é'.repeat(128), 'plus de 255 octets'],
      ['/Docs/../a.txt', 'b.txt', 'un chemin forgé'],
    ]) {
      it(`${why} : refusé, aucune requête`, async () => {
        const { client, calls } = namingSetup(online);
        await client.login();
        await assert.rejects(client.renameFile(path, name), AgooError);
        assert.equal(calls.length, 1);
      });
    }

    it('nom pris dans le dossier : refusé, rien n’est renommé', async () => {
      const { client, calls } = namingSetup({ ...online, 'Docs/c.txt': () => json(FILE) });
      await client.login();
      await assert.rejects(
        client.renameFile(SOURCE, 'c.txt'),
        (e) => e instanceof AgooError && e.message === NAME_TAKEN_MESSAGE
      );
      assert.ok(calls.every((c) => c.method !== 'PATCH'));
    });

    for (const [why, item] of [
      ['un dossier', { ...FILE, isDir: true }],
      ['un fichier archivé', { ...FILE, isOffline: true }],
      ['un rappel en cours', { ...FILE, isOffline: true, unarchiveAsked: true }],
      ['un rappel en cours (drapeau seul)', { ...FILE, unarchiveAsked: true }],
    ] as const) {
      it(`${why} : refusé juste avant la requête, rien n’est renommé`, async () => {
        const { client, calls } = namingSetup({ [SOURCE]: () => json(item) });
        await client.login();
        await assert.rejects(
          client.renameFile(SOURCE, 'c.txt'),
          (e) => e instanceof AgooError && e.message === RENAME_REFUSED_MESSAGE
        );
        assert.ok(calls.every((c) => c.method !== 'PATCH'));
      });
    }

    it('source disparue (404) : rien n’est renommé', async () => {
      const { client, calls } = namingSetup();
      await client.login();
      await assert.rejects(
        client.renameFile(SOURCE, 'c.txt'),
        (e) => e instanceof AgooError && e.status === 404
      );
      assert.ok(calls.every((c) => c.method !== 'PATCH'));
    });

    it('dans le doute (erreur, réponse illisible ou incomplète) : rien n’est renommé', async () => {
      for (const reply of [
        () => text('', 500),
        () => text('', 403),
        () => text('<html>'),
        () => json({ name: 'a b.txt' }),
        () => json(null),
        networkDown,
      ]) {
        const { client, calls } = namingSetup({ [SOURCE]: reply });
        await client.login();
        await assert.rejects(client.renameFile(SOURCE, 'c.txt'), AgooError);
        assert.ok(calls.every((c) => c.method !== 'PATCH'));
      }
    });

    it('409 du serveur : le nom est pris', async () => {
      const { client } = namingSetup(online, () => text('', 409));
      await client.login();
      await assert.rejects(
        client.renameFile(SOURCE, 'c.txt'),
        (e) => e instanceof AgooError && e.message === NAME_TAKEN_MESSAGE
      );
    });

    it('réseau coupé pendant le renommage : erreur réseau', async () => {
      const { client } = namingSetup(online, networkDown);
      await client.login();
      await assert.rejects(
        client.renameFile(SOURCE, 'c.txt'),
        (e) => e instanceof AgooError && e.network === true
      );
    });

    it('session perdue : rien n’est renommé', async () => {
      const { client, calls } = setup(withLogin(() => text('', 401)));
      await client.login();
      await assert.rejects(client.renameFile(SOURCE, 'c.txt'), isSessionExpiredError);
      assert.ok(calls.every((c) => c.method !== 'PATCH'));
    });

    it('déconnexion pendant la vérification : rien n’est renommé', async () => {
      const { client, calls } = setup(
        withLogin(() => {
          client.logout();
          return text('', 404);
        })
      );
      await client.login();
      await assert.rejects(client.renameFile(SOURCE, 'c.txt'), isSessionExpiredError);
      assert.equal(calls.length, 2); // connexion et vérification de la cible
    });
  });
});

// Réponse de redirection (le faux fetch ne suit rien : c'est au client de
// décider, comme avec redirect: 'manual').
function redirect(location: string, status = 302): Response {
  return new Response(null, { status, headers: { Location: location } });
}

describe('suppression', () => {
  it('une requête, sur ce fichier', async () => {
    const { client, calls } = setup(withLogin(() => text('')));
    await client.login();
    await client.deleteFile('/Docs/été 1.txt');
    assert.deepEqual(
      calls.slice(1).map((c) => `${c.method} ${c.url}`),
      [`DELETE ${ROOT}/api/resources/Docs/%C3%A9t%C3%A9%201.txt`]
    );
  });

  for (const path of ['', '/', '//']) {
    it(`chemin « ${path} » (la racine) : refusé, aucune requête`, async () => {
      const { client, calls } = setup(withLogin(() => text('')));
      await client.login();
      await assert.rejects(client.deleteFile(path), (e) => e instanceof AgooError);
      assert.equal(calls.length, 1);
    });
  }
});

describe('sécurité : messages d’erreur', () => {
  // Le lien personnel (serveur + espace) ne doit apparaître dans aucun
  // message montré à l'utilisateur.
  function assertNoUrl(e: unknown) {
    assert.ok(e instanceof AgooError);
    assert.ok(!e.message.includes('agoo.example.com'), e.message);
    assert.ok(!e.message.includes('alice'), e.message);
    assert.ok(!e.message.includes('http'), e.message);
    return true;
  }

  it('erreur HTTP : code affiché, sans URL', async () => {
    const { client } = setup(withLogin(() => text('', 500)));
    await client.login();
    await assert.rejects(client.listResources('Docs'), (e: any) => {
      assertNoUrl(e);
      assert.match(e.message, /HTTP 500/);
      assert.equal(e.status, 500);
      return true;
    });
  });

  it('réseau, délai dépassé, réveil raté, serveur indisponible : sans URL', async () => {
    const offline = setup(
      withLogin(() => {
        throw new TypeError('Network request failed for https://agoo.example.com/alice');
      })
    );
    await offline.client.login();
    await assert.rejects(offline.client.listResources(''), (e: any) => {
      assertNoUrl(e);
      assert.equal(e.message, NETWORK_MESSAGE);
      return true;
    });

    const slow = setup(
      withLogin(() => async () => {
        await sleep(200);
        return json([]);
      }),
      { requestTimeoutMs: 50 }
    );
    await slow.client.login();
    await assert.rejects(slow.client.listResources(''), (e: any) => {
      assertNoUrl(e);
      assert.equal(e.message, TIMEOUT_MESSAGE);
      assert.equal(e.network, true);
      return true;
    });

    // Réveil raté : la raison est donnée, mais jamais l'URL.
    const wakeFailures: [() => Reply, string][] = [
      [() => text('', 500), 'HTTP 500'],
      [
        () => async () => {
          await sleep(200);
          return text('ok');
        },
        "délai d'attente dépassé",
      ],
      [
        () => {
          throw new TypeError('Network request failed for https://agoo.example.com/alice');
        },
        'connexion impossible',
      ],
    ];
    for (const [wake, reason] of wakeFailures) {
      const asleep = setup(
        withLogin((c) => (c.url === WAKE_URL ? wake() : text('', 502))),
        { requestTimeoutMs: 50 }
      );
      await asleep.client.login();
      await assert.rejects(asleep.client.listResources(''), (e: any) => {
        assertNoUrl(e);
        assert.ok(e.message.includes(`réveil a échoué (${reason})`), e.message);
        return true;
      });
    }

    const down = setup(withLogin((c) => (c.url === WAKE_URL ? text('ok') : text('', 502))));
    await down.client.login();
    await assert.rejects(down.client.listResources(''), assertNoUrl);
  });

  it('délai dépassé reconnu quelle que soit l’erreur levée par fetch (expo/fetch)', async () => {
    // expo/fetch rejette avec une FetchError (name « Error »), pas une
    // AbortError : le délai est reconnu au signal, pas au nom de l'erreur.
    const { client } = setup(
      withLogin(() => text('', 500)),
      { requestTimeoutMs: 20 }
    );
    (client as any).fetchImpl = (url: string, init: RequestInit) =>
      url.endsWith('/api/login')
        ? Promise.resolve(text('T1'))
        : new Promise((_r, reject) =>
            init.signal?.addEventListener('abort', () =>
              reject(new Error('fetch failed: The operation was aborted.'))
            )
          );
    await client.login();
    await assert.rejects(client.listResources(''), (e: any) => e.message === TIMEOUT_MESSAGE);
  });

  it('mauvais mot de passe (403 de File Browser) : message clair', async () => {
    const { client } = setup(() => text('', 403));
    await assert.rejects(client.login(), (e: any) => {
      assert.equal(e.message, BAD_CREDENTIALS_MESSAGE);
      return true;
    });
    assert.equal(client.isLoggedIn(), false);
  });

  it('fichier local illisible : sans le chemin local', async () => {
    const { client } = setup(
      withLogin(() => text('', 201)),
      {
        transfer: {
          fileSize: async () => {
            throw new Error('File not found: /data/user/0/io.github.agoo/files/agoo-uploads/x');
          },
        },
      }
    );
    await client.login();
    await assert.rejects(client.uploadFile('a.txt', 'file:///x'), (e: any) => {
      assert.ok(!e.message.includes('/data/'), e.message);
      return true;
    });
  });

  it('userMessage : message d’une AgooError, sinon message générique', () => {
    assert.equal(userMessage(new AgooError('Envoi annulé')), 'Envoi annulé');
    assert.equal(
      userMessage(new Error('ENOENT: /data/user/0/io.github.agoo/cache/x')),
      UNEXPECTED_ERROR_MESSAGE
    );
    assert.equal(userMessage('texte', 'Échec.'), 'Échec.');
  });
});

describe('sécurité : redirections', () => {
  it('les requêtes demandent redirect: manual (suivi décidé par le client)', async () => {
    const { client, calls } = setup(withLogin(() => json([])));
    await client.login();
    await client.listResources('');
    assert.deepEqual(
      calls.map((c) => c.redirect),
      ['manual', 'manual']
    );
  });

  it('connexion redirigée vers un autre serveur : refusée, mot de passe jamais envoyé', async () => {
    const { client, calls } = setup((call) => {
      if (call.url === `${ROOT}/api/login`) return redirect('https://evil.example.net/steal', 307);
      return text('T-evil');
    });
    await assert.rejects(client.login(), (e: any) => e.message === REDIRECT_REFUSED_MESSAGE);
    assert.equal(calls.length, 1);
    assert.ok(calls.every((c) => c.url.startsWith(`${BASE}/`)));
    assert.equal(client.isLoggedIn(), false);
  });

  it('redirection vers http (même hôte) : refusée', async () => {
    const { client, calls } = setup(
      withLogin(() => redirect('http://agoo.example.com/alice/api/resources/'))
    );
    await client.login();
    await assert.rejects(
      client.listResources(''),
      (e: any) => e.message === REDIRECT_REFUSED_MESSAGE
    );
    assert.equal(calls.length, 2);
  });

  it('jeton jamais envoyé à un autre serveur', async () => {
    const { client, calls } = setup(
      withLogin((call) =>
        call.url.startsWith(BASE) ? redirect('https://cdn.example.org/x', 301) : json([])
      )
    );
    await client.login();
    await assert.rejects(client.listResources(''));
    assert.ok(calls.every((c) => new URL(c.url).origin === BASE));
  });

  it('redirection sur le même serveur : suivie, avec le jeton', async () => {
    const { client, calls } = setup(
      withLogin((call) =>
        call.url === `${ROOT}/api/resources/Docs/`
          ? redirect('/alice/api/resources/Documents/', 308)
          : json([{ name: 'a.txt' }])
      )
    );
    await client.login();
    assert.equal((await client.listResources('Docs')).length, 1);
    assert.equal(calls[2].url, `${ROOT}/api/resources/Documents/`);
    assert.equal(calls[2].headers['X-Auth'], 'T1');
  });

  it('307 garde méthode et corps ; 303 repasse en GET sans corps', async () => {
    const kept = setup((call, i) => (i === 0 ? redirect(`${ROOT}/api/login2`, 307) : text('T1')));
    await kept.client.login();
    assert.equal(kept.calls[1].method, 'POST');
    assert.equal(kept.calls[1].body, kept.calls[0].body);

    const toGet = setup((call, i) => (i === 0 ? redirect(`${ROOT}/api/token`, 303) : text('T1')));
    await toGet.client.login();
    assert.equal(toGet.calls[1].method, 'GET');
    assert.equal(toGet.calls[1].body, undefined);
    assert.equal(toGet.calls[1].headers['Content-Type'], undefined);
  });

  it('redirections en boucle : arrêt', async () => {
    const { client, calls } = setup(withLogin(() => redirect(`${ROOT}/api/resources/`)));
    await client.login();
    await assert.rejects(client.listResources(''), /trop de redirections/);
    assert.ok(calls.length <= 1 + 6);
  });

  it('réponse venue d’une autre origine (redirection suivie par la plateforme) : refusée', async () => {
    const { client } = setup(
      withLogin(() => {
        const res = json([]);
        Object.defineProperty(res, 'url', { value: 'https://evil.example.net/x' });
        return res;
      })
    );
    await client.login();
    await assert.rejects(
      client.listResources(''),
      (e: any) => e.message === REDIRECT_REFUSED_MESSAGE
    );
  });

  it('le réveil du serveur (sans secret) suit les redirections normalement', async () => {
    let listed = 0;
    const { client, calls } = setup(
      withLogin((call) => {
        if (call.url === WAKE_URL) return text('ok');
        listed += 1;
        return listed === 1 ? text('', 502) : json([]);
      })
    );
    await client.login();
    await client.listResources('');
    const wake = calls.find((c) => c.url === WAKE_URL);
    assert.equal(wake?.redirect, undefined);
    assert.equal(wake?.headers['X-Auth'], undefined);
  });
});

describe('sécurité : chemins et jeton', () => {
  for (const path of ['..', '../bob', 'Docs/../../bob', './x', 'a/./b']) {
    it(`chemin « ${path} » refusé sans requête`, async () => {
      const { client, calls, transferCalls } = setup(withLogin(() => json([])));
      await client.login();
      await assert.rejects(client.listResources(path), /Chemin invalide/);
      await assert.rejects(client.deleteFile(path), /Chemin invalide/);
      await assert.rejects(client.downloadFile(path, 'x'), /Chemin invalide/);
      assert.equal(calls.length, 1); // le login seulement
      assert.equal(transferCalls.length, 0);
    });
  }

  it('les noms qui contiennent des points restent acceptés', async () => {
    const { client, calls } = setup(withLogin(() => json([])));
    await client.login();
    await client.listResources('.config/..x/a..b/...');
    assert.equal(calls[1].url, `${ROOT}/api/resources/.config/..x/a..b/.../`);
  });

  it('réponse de connexion qui n’est pas un jeton (page HTML) : refusée', async () => {
    for (const body of ['<html><body>Wi-Fi</body></html>', '', 'a b', 'x'.repeat(9000)]) {
      const { client } = setup(() => text(body));
      await assert.rejects(client.login(), AgooError);
      assert.equal(client.isLoggedIn(), false);
    }
  });

  it('accepte un JWT', async () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyIjp7ImlkIjoxfX0.abc-DEF_123';
    const { client, calls } = setup((call) =>
      call.url.endsWith('/api/login') ? text(`${jwt}\n`) : json([])
    );
    await client.login();
    await client.listResources('');
    assert.equal(calls[1].headers['X-Auth'], jwt);
  });

  it('lien du serveur en http : refusé', () => {
    assert.throws(
      () =>
        new AgooClient(
          { baseUrl: 'http://agoo.example.com', user: 'alice', login: 'a', password: 'p' },
          { transfer: {} as FileTransfer }
        ),
      /https/
    );
  });
});

// Tests du client API agOO (npm run test:client).
// Exécutés directement par Node (>= 22.18, suppression des types
// intégrée), sans dépendance : le serveur est simulé par un faux fetch et
// les transferts natifs par un faux FileTransfer.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AgooClient,
  AgooError,
  httpStatusFromDownloadError,
  isCancelledError,
  isSessionExpiredError,
  isUploadConflictError,
  RELOGIN_FAILED_MESSAGE,
  safeLocalFileName,
  SESSION_EXPIRED_MESSAGE,
  type FileTransfer,
} from '../src/agoo.ts';

const BASE = 'https://agoo.example.com';
const ROOT = `${BASE}/alice`;
const WAKE_URL = `${BASE}/cgi-bin/start-fb.cgi`;

type Call = { method: string; url: string; headers: Record<string, string>; body?: unknown };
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
  const transferCalls: Array<{
    kind: string;
    url: string;
    headers: Record<string, string>;
    offset?: number;
    length?: number;
  }> = [];
  const expired: string[] = [];

  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const call: Call = {
      method: String(init.method),
      url,
      headers: { ...(init.headers as Record<string, string>) },
      body: init.body,
    };
    calls.push(call);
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
    download: (url, name, headers) => {
      transferCalls.push({ kind: 'download', url, headers: { ...headers } });
      return transfer.download(url, name, headers);
    },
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
    await assert.rejects(client.listResources(''), /réveil a échoué : .*start-fb\.cgi a répondu HTTP 500/);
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

  it('délai dépassé reconnu avec le fetch d’Expo (erreur « canceled »)', async () => {
    const client = new AgooClient(
      { baseUrl: BASE, user: 'alice', login: 'alice', password: 'secret' },
      {
        transfer: {} as FileTransfer,
        requestTimeoutMs: 50,
        // Comme expo/fetch : rejet avec une Error ordinaire à l'annulation.
        fetch: (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () =>
              reject(new Error('fetch failed: Fetch request has been canceled'))
            );
          }),
      }
    );
    await assert.rejects(client.login(), /délai d'attente dépassé/);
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
    const { client, calls, transferCalls } = setup(withLogin(() => text('', 201)), {
      transfer: { fileSize: async () => 123_456 },
    });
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
    const { client } = setup(withLogin(() => text('', 201)), {
      requestTimeoutMs: 50,
      transfer: {
        fileSize: async () => 10,
        upload: async () => {
          await sleep(200); // 4x le délai des requêtes d'API
          return { status: 204 };
        },
      },
    });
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
    const { client, expired } = setup(withLogin(() => text('', 201)), {
      transfer: { fileSize: async () => 1, upload: async () => ({ status: 401 }) },
    });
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
  return new Response(null, { status: 200, headers: { 'Upload-Offset': offset, 'Upload-Length': length } });
}

describe('envoi par morceaux avec reprise', () => {
  const TUS = `${ROOT}/api/tus/Docs/video.mp4`;
  const STAT = `${ROOT}/api/resources/Docs/video.mp4`;

  it('découpe le fichier en morceaux envoyés à la suite (Upload-Offset)', async () => {
    const progress: number[] = [];
    let created = 0;
    const { client, calls, transferCalls } = setup(withLogin(() => text('', 201)), {
      uploadChunkSize: 10,
      transfer: { fileSize: async () => 25 },
    });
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
    assert.ok(progress.every((v, i) => i === 0 || v >= progress[i - 1]), 'progression croissante');
  });

  it('suit la position renvoyée par le serveur', async () => {
    const { client, transferCalls } = setup(withLogin(() => text('', 201)), {
      uploadChunkSize: 10,
      transfer: {
        fileSize: async () => 20,
        // Le serveur n'a gardé que 7 octets du premier morceau.
        upload: async (_u, _f, o) => ({ status: 204, uploadOffset: o.offset === 0 ? 7 : o.offset + o.length }),
      },
    });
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
    const posts = calls.filter((c) => c.method === 'POST' && c.url.startsWith(TUS)).map((c) => c.url);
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
        if (call.url === STAT) return json({ name: 'video.mp4', path: '/Docs/video.mp4', size: 25, isDir: false });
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
        if (call.url === STAT) return json({ name: 'video.mp4', path: '/Docs/video.mp4', size: 5, isDir: false });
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
          if (call.url === STAT) return json({ name: 'video.mp4', path: '/Docs/video.mp4', size: 5, isDir: false });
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
    await assert.rejects(client.uploadFile('Docs/video.mp4', 'file:///x'), (e: any) => e.network === true);
    assert.equal(transferCalls.length, 3); // 1 essai + 2 nouvelles tentatives
  });

  it('annulation : arrête l’envoi avec une erreur « annulé »', async () => {
    const controller = new AbortController();
    const { client, transferCalls } = setup(withLogin(() => text('', 201)), {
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
    });
    await client.login();
    await assert.rejects(
      client.uploadFile('Docs/video.mp4', 'file:///x', { signal: controller.signal }),
      (e) => isCancelledError(e)
    );
    assert.equal(transferCalls.length, 2);
  });
});

describe('téléchargement (point 5)', () => {
  it('401 -> session expirée, comme les autres requêtes', async () => {
    const { client, expired } = setup(withLogin(() => text('', 500)), {
      transfer: { download: async () => ({ status: 401 }) },
    });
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

  it('erreur réseau -> message « connexion impossible »', async () => {
    const { client } = setup(withLogin(() => text('', 500)), {
      transfer: {
        download: async () => {
          throw new Error('The Internet connection appears to be offline.');
        },
      },
    });
    await client.login();
    await assert.rejects(client.downloadFile('a.txt', 'a.txt'), /connexion impossible/);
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
    assert.equal(httpStatusFromDownloadError('Unable to download a file: response has status: 401'), 401);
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

describe('déplacement (point 11)', () => {
  it('garde la requête actuelle (action=copy, rename=true)', async () => {
    const { client, calls } = setup(withLogin(() => text('')));
    await client.login();
    await client.moveFile('/Docs/a b.txt', 'Archives/2025');
    const call = calls.at(-1)!;
    assert.equal(call.method, 'PATCH');
    assert.equal(
      call.url,
      `${ROOT}/api/resources/Docs/a%20b.txt?action=copy&override=true&rename=true&destination=/Archives/2025/a%20b.txt`
    );
  });
});

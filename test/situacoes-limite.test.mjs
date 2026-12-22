/**
 * Situações-limite do servidor (sem rede e sem Cloudflare): casos em que o site
 * mostrava dado errado, saía do ar ou perdia histórico.
 * Uso: npm test
 */
import assert from 'node:assert/strict';

const WORKER = new URL('../src/worker.js', import.meta.url).href;
const TIMEOUT_DA_CONSULTA_MS = 25000;
const realSetTimeout = globalThis.setTimeout;
let esperas = [];
globalThis.setTimeout = (fn, ms, ...a) => {
  if (ms === TIMEOUT_DA_CONSULTA_MS) return realSetTimeout(fn, ms, ...a);
  esperas.push(ms);
  return realSetTimeout(fn, 0, ...a);
};
const RealDate = Date;
let fakeNow = 0;
Date.now = () => fakeNow;

// ---------------------------------------------------------------------------
// Júpiter de mentira: a lista oficial e a página de cada disciplina.
const enchimento = '<!-- -->'.repeat(20);
const nomes = { PNV2616: 'Aspectos Políticos do Uso do Mar', PNV3100: 'Introdução ao Projeto de Engenharia', PNV3415: 'Projeto de Navios', PNV3520: 'Trabalho de Formatura II' };
// Ativação e desativação de cada linha da sigla: uma linha por versão da disciplina.
const versoes = { PNV2616: [['01/01/2014']], PNV3100: [['01/01/2014']], PNV3415: [['01/01/2014']], PNV3520: [['01/01/2014']] };
const lista = () => `<html><body>${enchimento}<table><tr><td>Sigla</td><td>Nome</td><td>Ativação</td><td>Desativação</td></tr>${Object.entries(versoes).flatMap(([sigla, linhas]) => linhas.map(([ativacao, fim = '']) => `<tr><td>${sigla}</td><td><a href=obterDisciplina?sgldis=${sigla}&verdis=1 class="link_gray">${nomes[sigla]}</a>
  </td><td>${ativacao}</td><td>${fim}</td></tr>`)).join('')}</table></body></html>`;

const vaga = (tipo, vagas, inscritos = 0) => `<tr><td>${tipo}</td><td>${vagas}</td><td>${inscritos}</td><td>0</td><td>${inscritos}</td></tr>`;
const turma = ({ codigo, tipo = 'Teórica', teorica = '', fim = '19/12/2026', vagas }) => `
<table><tr><td>Código da Turma:</td><td>${codigo}</td></tr>
<tr><td>Início:</td><td>03/08/2026</td></tr><tr><td>Fim:</td><td>${fim}</td></tr>
<tr><td>Tipo da Turma:</td><td>${tipo}</td></tr>${teorica && `<tr><td>Código da Turma Teórica:</td><td>${teorica}</td></tr>`}</table>
<table><tr><td>Horário</td><td></td><td></td><td>Prof(a).</td></tr>
<tr><td>ter</td><td>14:00</td><td>15:40</td><td>Ana Paula de Souza Lima</td></tr></table>
<table><tr><td></td><td>Vagas</td><td>Inscritos</td><td>Pendentes</td><td>Matriculados</td></tr>${vagas.join('')}</table>`;
const pagina = (sigla, turmas) => `<html><body>${enchimento}<div>Disciplina: ${sigla} - ${nomes[sigla]}</div><div>Lista de Turmas oferecidas</div>${turmas.map(turma).join('')}</body></html>`;

const turmas = {
  PNV3100: [{ codigo: '2026250', vagas: [vaga('Obrigatória', 60, 40), vaga('Optativa Livre', 0, 3), vaga('Alunos Especiais', 0)] }],
  // Teórica e prática vinculadas, como o Júpiter mostra em PNV3415 e PNV3425.
  PNV3415: [
    { codigo: '2026250', tipo: 'Teórica Vinculada', vagas: [vaga('Obrigatória', 57, 28)] },
    { codigo: '2026251', tipo: 'Prática Vinculada', teorica: '2026250', vagas: [vaga('Obrigatória', 19, 16)] }
  ],
  PNV3520: [{ codigo: '2026250', vagas: [vaga('Obrigatória', 0), vaga('Alunos Especiais', 0)] }]
};
let limitado = false; // responde 429 pedindo duas horas de pausa
let consultadas = [];
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  const html = { headers: { 'content-type': 'text/html; charset=utf-8' } };
  if (u.pathname.endsWith('/jupDisciplinaLista')) return new Response(lista(), html);
  const sigla = u.searchParams.get('sgldis');
  consultadas.push(sigla);
  if (limitado) return new Response('', { status: 429, headers: { 'retry-after': '7200' } });
  return new Response(turmas[sigla] ? pagina(sigla, turmas[sigla]) : `<html>${enchimento} Não existe oferecimento para a sigla ${sigla}</html>`, html);
};

// ---------------------------------------------------------------------------
const kv = new Map();
let erroAoGravar = null; // chave que o KV recusa, com a mensagem da cota diária
let leituras = 0;
let apagadas = [];
const env = {
  PNV_MONITOR: {
    get: async (k) => { leituras += 1; return kv.get(k) ?? null; },
    put: async (k, v) => {
      if (erroAoGravar?.test(k)) throw new Error('KV put() limit exceeded for the day.');
      kv.set(k, v);
    },
    delete: async (k) => { apagadas.push(k); kv.delete(k); }
  },
  ASSETS: { fetch: async () => new Response('asset') }
};
const worker = (await import(WORKER)).default;

async function tick(iso) {
  fakeNow = RealDate.parse(iso);
  const pendentes = [];
  await worker.scheduled({ scheduledTime: fakeNow }, env, { waitUntil: (p) => pendentes.push(p) });
  await Promise.all(pendentes);
}
const pedir = async (caminho) => {
  const resposta = await worker.fetch(new Request(`https://x${caminho}`), env, {});
  assert.equal(resposta.status, 200, caminho);
  return resposta.json();
};
const api = (caminho = '/api/monitor?semestre=2026-2') => {
  fakeNow += 60_000; // cada leitura num minuto novo, fora da memória das rotas públicas
  return pedir(caminho);
};
const disciplina = (d, codigo) => d.disciplinas.find((x) => x.codigo === codigo);
const cenario = async (nome, provar) => {
  try { await provar(); } catch (erro) { erro.message = `[${nome}] ${erro.message}`; throw erro; }
};

// ---------------------------------------------------------------------------
await tick('2026-12-28T12:00:00Z');

await cenario('tipo da turma prática sem o código da teórica, também em dados já gravados', async () => {
  const tipos = (d) => disciplina(d, 'PNV3415').turmas.map((t) => [t.codigo, t.tipoTurma, t.turmaTeoricaVinculada]);
  const esperados = [['2026250', 'Teórica Vinculada', null], ['2026251', 'Prática Vinculada', '2026250']];
  assert.deepEqual(tipos(await api()), esperados);
  const gravado = JSON.parse(kv.get('monitor:latest'));
  gravado.semestres['2026-2'].disciplinas.PNV3415.turmas[1].tipoTurma = 'Prática Vinculada Código da Turma Teórica: 2026250';
  kv.set('monitor:latest', JSON.stringify(gravado));
  assert.deepEqual(tipos(await api()), esperados);
});

await cenario('turma com zero vagas aparece; tipo sem vaga e sem ninguém, só quando é o que há', async () => {
  const d = await api();
  const vagas = (codigo) => disciplina(d, codigo)?.turmas.map((t) => [t.categoria, t.total, t.inscritosTotal]);
  assert.deepEqual(vagas('PNV3520'), [['Obrigatória', 0, 0], ['Alunos Especiais', 0, 0]]);
  assert.deepEqual(vagas('PNV3100'), [['Obrigatória', 60, 40], ['Optativa Livre', 0, 3]]);
  assert.equal(d.meta.ultimoErro, null);
});

await cenario('o histórico tem o nome de todas as disciplinas, com turma ou sem', async () => {
  const { catalogo } = await api('/api/historico');
  assert.deepEqual(catalogo.map((x) => [x.codigo, x.nome.replace(`${x.codigo} - `, '')]), Object.entries(nomes));
});

await cenario('período absurdo no endereço do histórico', async () => {
  const inteira = await api('/api/historico?codigo=PNV3100&dias=todo');
  assert.ok(inteira.serie.length > 0);
  for (const dias of ['999999999999', '1e30', '36500']) {
    assert.deepEqual((await api(`/api/historico?codigo=PNV3100&dias=${dias}`)).serie.at(-1), inteira.serie.at(-1), `dias=${dias}`);
  }
});

await cenario('data impossível numa turma não derruba o site nem a varredura do dia seguinte', async () => {
  for (const fim of ['31/13/2026', '00/00/0000', '31/12/9999']) {
    turmas.PNV3100[0].fim = fim;
    await tick('2026-12-29T12:00:00Z');
    await tick('2026-12-30T12:00:00Z');
    const d = await api();
    assert.equal(disciplina(d, 'PNV3100').turmas[0].fim, null, fim);
    assert.equal(d.semestre.fim, '2026-12-19', `${fim}: vale a data das outras turmas`);
  }
  delete turmas.PNV3100[0].fim;
  await tick('2026-12-31T12:00:00Z');
  assert.equal(disciplina(await api(), 'PNV3100').turmas[0].fim, '2026-12-19');
});

await cenario('disciplina desativada com turma no ar é lida até o Júpiter retirar a turma', async () => {
  versoes.PNV3415 = [['01/01/2014', '31/12/2026']];
  turmas.PNV3415[0].vagas = [vaga('Obrigatória', 57, 30)];
  await tick('2027-01-01T12:00:00Z');
  let d = await api();
  assert.deepEqual(d.desativadas.map((x) => [x.codigo, x.nome, x.desativacao, x.ultimaOferta]), [
    ['PNV3415', 'Projeto de Navios', '2026-12-31', { semestre: '2026-2', inscritos: 0, pendentes: 0, matriculados: 28, pessoas: 28 }]
  ]);
  assert.equal(disciplina(d, 'PNV3415').turmas[0].matriculados, 30, 'números novos');
  assert.equal(disciplina(d, 'PNV3415').noJupiter, true);

  const retirada = turmas.PNV3415;
  delete turmas.PNV3415;
  await tick('2027-01-01T12:05:00Z');
  d = await api();
  assert.equal(disciplina(d, 'PNV3415').noJupiter, false, 'retirada do Júpiter: o último retrato fica congelado');
  assert.equal(disciplina(d, 'PNV3415').turmas.length, retirada.length);
  assert.equal(d.semestre.situacao, 'parcial');

  consultadas = [];
  await tick('2027-01-02T12:00:00Z');
  assert.ok(!consultadas.includes('PNV3415'), 'sem turma e fora da lista oficial, não é mais consultada');
  assert.equal((await api()).desativadas[0].ultimaOferta.pessoas, 30, 'a última oferta vem do semestre, com a turma já retirada');
});

await cenario('disciplina reformulada, com a versão antiga encerrada, continua ativa', async () => {
  // A lista real de 22/12/2026 trazia a PNV1221 assim, com a versão nova antes.
  const nova = ['01/01/2027'];
  const antiga = ['01/01/2014', '31/12/2026'];
  for (const [dia, linhas] of [['2027-01-03', [nova, antiga]], ['2027-01-04', [antiga, nova]]]) {
    versoes.PNV2616 = linhas;
    consultadas = [];
    await tick(`${dia}T12:00:00Z`);
    assert.deepEqual((await api()).desativadas.map((x) => x.codigo), ['PNV3415'], dia);
    assert.ok(consultadas.includes('PNV2616'), `${dia}: sem turma, mas ativa: o monitor procura turma nova`);
  }
});

await cenario('Júpiter pede pausa longa: o ciclo não dorme, grava, avisa e não diz que atualizou', async () => {
  limitado = true;
  esperas = [];
  await tick('2027-01-04T12:05:00Z');
  assert.ok(esperas.every((ms) => ms <= 60_000), `esperas do ciclo: ${esperas.join(', ')} ms`);
  let d = await api();
  assert.deepEqual(d.meta.ultimoErro, { em: RealDate.parse('2027-01-04T12:05:00Z'), mensagem: 'O Júpiter não respondeu à última consulta.' });
  assert.equal(d.meta.ultimaAtualizacao, RealDate.parse('2027-01-04T12:00:00Z'));
  assert.equal(disciplina(d, 'PNV3100').turmas.length, 2, 'os dados anteriores continuam no site');

  limitado = false;
  await tick('2027-01-04T12:10:00Z');
  d = await api();
  assert.equal(d.meta.ultimaAtualizacao, RealDate.parse('2027-01-04T12:10:00Z'));
  assert.equal(d.meta.ultimoErro, null);
});

await cenario('cota diária de gravações do KV esgotada não apaga o histórico', async () => {
  const meses = () => [...kv.keys()].filter((chave) => chave.includes(':history:month:')).map((chave) => chave.slice(-7)).sort();
  assert.deepEqual(meses(), ['2026-12', '2027-01']);
  apagadas = [];
  erroAoGravar = /:history:/;
  await tick('2027-01-05T12:00:00Z');
  erroAoGravar = null;
  assert.deepEqual(apagadas, []);
  assert.deepEqual(meses(), ['2026-12', '2027-01']);
});

await cenario('muitas visitas seguidas não gastam a cota de leituras do KV', async () => {
  fakeNow += 60_000;
  leituras = 0;
  for (let segundo = 0; segundo < 300; segundo += 1) {
    await pedir('/api/monitor');
    fakeNow += 1000;
  }
  assert.ok(leituras <= 20, `300 pedidos em 5 minutos custaram ${leituras} leituras`);
});

console.log('ok - situações-limite: datas impossíveis, zero vagas, desativação, Júpiter fora do ar e cotas do KV');

/**
 * Teste das contas e dos textos da página (public/cartoes.js), sem navegador.
 * O arquivo é um script clássico; aqui ele roda num contexto isolado do vm.
 * Uso: npm test
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../public/cartoes.js', import.meta.url), 'utf8'), ctx);
// Listas criadas dentro do vm são de outro "realm"; a cópia por JSON permite
// compará-las com deepEqual estrito.
const plain = (valor) => JSON.parse(JSON.stringify(valor));

assert.equal(ctx.formatarEncontros('seg 08:20 10:10 qua 10:00 11:40 qua 14:00 15:40'), 'seg 08:20-10:10 · qua 10:00-11:40 · qua 14:00-15:40');
assert.equal(ctx.formatarEncontros('sáb 08:00 12:00'), 'sáb 08:00-12:00');
assert.equal(ctx.formatarEncontros('Horário não informado'), 'Horário não informado');
assert.equal(ctx.formatarEncontros(''), 'Horário não informado');

assert.equal(ctx.nomeSemCodigo('PNV3412 - Sistemas Oceânicos', 'PNV3412'), 'Sistemas Oceânicos');
assert.equal(ctx.nomeSemCodigo('PNV3412 \u2014 Sistemas Oceânicos', 'PNV3412'), 'Sistemas Oceânicos');
assert.equal(ctx.nomeSemCodigo('PNV3412 \u2013 Sistemas Oceânicos', 'PNV3412'), 'Sistemas Oceânicos');
assert.equal(ctx.nomeSemCodigo('Sistemas Oceânicos', 'PNV3412'), 'Sistemas Oceânicos');
assert.equal(ctx.nomeSemCodigo('Disciplina PNV3412', 'PNV3412'), '');
assert.equal(ctx.nomeSemCodigo('PNV3412', 'PNV3412'), '');

// Seletor do Histórico: o nome do catálogo já começa com a sigla.
assert.equal(ctx.rotuloDisciplina('PNV1100', 'PNV1100 - Introdução ao Projeto de Engenharia'), 'PNV1100 - Introdução ao Projeto de Engenharia');
assert.equal(ctx.rotuloDisciplina('PNV1120', 'PNV1120'), 'PNV1120');
assert.equal(ctx.rotuloDisciplina('PNV1120', 'Disciplina PNV1120'), 'PNV1120');

assert.equal(ctx.inscritosDoJupiter({ inscritosTotal: 52, inscritos: 12, pendentes: 0, matriculados: 40 }), 52);
assert.equal(ctx.inscritosDoJupiter({ inscritos: 2, pendentes: 1, matriculados: 1 }), 4);

// Vagas sem curso vinculado: PNV1100, turma 2027102, em 22/12/2026 (90 vagas no
// tipo e 80 no único curso listado; os 7 inscritos são todos desse curso).
const producao = { nome: 'EP - Engenharia de Produção (EC-DCN)', vagas: 80, inscritosTotal: 7, pendentes: 0, matriculados: 0 };
assert.deepEqual(plain(ctx.vagasSemCurso({ total: 90, inscritosTotal: 7, pendentes: 0, matriculados: 0, cursos: [producao] })), { vagas: 10, inscritos: 0, pendentes: 0, matriculados: 0 });
assert.equal(ctx.vagasSemCurso({ total: 80, inscritosTotal: 7, cursos: [producao] }), null, 'a soma fecha');
assert.equal(ctx.vagasSemCurso({ total: 60, inscritosTotal: 6, cursos: [] }), null, 'tipo sem curso listado, como Optativa Eletiva');
assert.equal(ctx.vagasSemCurso({ total: 60, inscritosTotal: 6 }), null, 'dados antigos, sem a lista de cursos');
assert.equal(ctx.vagasSemCurso({ total: 70, inscritosTotal: 7, cursos: [producao] }), null, 'cursos somando mais que o tipo');

assert.deepEqual(['2027150', '2027102', '2027101'].sort(ctx.compararCodigos), ['2027101', '2027102', '2027150']);

const grupos = ctx.agruparTurmas([
  { codigo: '2027150', tipoTurma: 'Teórica', inicio: '2027-02-22', fim: '2027-07-03', horario: 'seg 08:20 10:10', professores: ['Marcos Mendes de Oliveira Pinto'], categoria: 'Obrigatória' },
  { codigo: '2027150', tipoTurma: 'Teórica', inicio: '2027-02-22', fim: '2027-07-03', horario: 'seg 08:20 10:10', professores: ['Marcos Mendes de Oliveira Pinto', 'Paula Birocchi'], categoria: 'Optativa Livre' },
  { codigo: '2027101', tipoTurma: '', inicio: null, fim: null, horario: 'Horário não informado', professores: [], categoria: 'Obrigatória' },
  { codigo: '2027101', tipoTurma: 'Prática', turmaTeoricaVinculada: '2027150', inicio: '2027-02-22', fim: null, horario: 'ter 10:00 11:40', professores: ['Ana Paula de Souza Lima'], categoria: 'Optativa Eletiva' }
]);
assert.deepEqual(plain(grupos.map((g) => g.codigo)), ['2027101', '2027150']);
assert.deepEqual(plain(grupos[1].professores), ['Marcos Mendes de Oliveira Pinto', 'Paula Birocchi']);
assert.deepEqual(plain(grupos[1].vagas.map((v) => v.categoria)), ['Obrigatória', 'Optativa Livre']);
assert.equal(grupos[0].horario, 'ter 10:00 11:40');
assert.equal(grupos[0].tipoTurma, 'Prática');
assert.equal(grupos[0].turmaTeoricaVinculada, '2027150');
assert.equal(grupos[0].inicio, '2027-02-22');
assert.equal(grupos[0].fim, null);
assert.deepEqual(plain(grupos[0].professores), ['Ana Paula de Souza Lima']);

// Vagas livres e situação: "inscritos" já vem sem pendentes e matriculados.
assert.deepEqual(plain(ctx.contagemDaVaga({ total: 54, inscritos: 10, pendentes: 2, matriculados: 30 })), { inscritos: 10, pendentes: 2, matriculados: 30, total: 54, pessoas: 42, disponiveis: 12 });
assert.equal(ctx.contagemDaVaga({ total: 3, inscritos: 5 }).disponiveis, 0);
assert.equal(ctx.situacaoDaVaga({ total: 10, inscritos: 7 }), 'disponiveis');
assert.equal(ctx.situacaoDaVaga({ total: 10, inscritos: 8 }), 'poucos');
assert.equal(ctx.situacaoDaVaga({ total: 10, inscritos: 10 }), 'lotadas');
assert.equal(ctx.situacaoDaVaga({ total: 0 }), 'lotadas');

// Filtros: "Com vagas" inclui os tipos com poucas, onde também sobra lugar.
const comTipos = (...vagas) => ({ turmas: vagas });
const filtros = (disciplina) => ['todos', 'disponiveis', 'poucos', 'lotadas'].filter((filtro) => ctx.disciplinaPassa(disciplina, filtro));
assert.deepEqual(filtros(comTipos({ total: 50, inscritos: 40 })), ['todos', 'disponiveis', 'poucos']);
assert.deepEqual(filtros(comTipos({ total: 50, inscritos: 39 })), ['todos', 'disponiveis']);
assert.deepEqual(filtros(comTipos({ total: 3, inscritos: 3 })), ['todos', 'lotadas']);
assert.deepEqual(filtros(comTipos({ total: 60, inscritos: 20 }, { total: 3, inscritos: 3 })), ['todos', 'disponiveis', 'lotadas']);
assert.deepEqual(filtros(comTipos({ total: 0 })), ['todos', 'lotadas']);

// Quem está na teórica e na prática vinculada conta uma vez só.
const teorica = { codigo: '2027250', grupoTurma: '2027250', inscritos: 30 };
const praticas = [{ codigo: '2027201', grupoTurma: '2027250', inscritos: 14 }, { codigo: '2027202', grupoTurma: '2027250', inscritos: 16 }];
assert.equal(ctx.pessoasDaDisciplina({ turmas: [teorica, ...praticas] }), 30);
assert.equal(ctx.pessoasDaDisciplina({ turmas: praticas }), 16);
assert.equal(ctx.pessoasDaDisciplina({ turmas: [{ codigo: '2027101', inscritos: 1 }, { codigo: '2027102', inscritos: 7 }] }), 8);
assert.equal(ctx.pessoasDaDisciplina({ turmas: [] }), 0);

assert.equal(ctx.nomeCursoCurto('Escola Politécnica - Habilitação em Engenharia Naval'), 'Engenharia Naval');
assert.equal(ctx.nomeCursoCurto('EP - Engenharia Naval (EC-DCN)'), 'EP - Engenharia Naval (EC-DCN)');

// Busca por código, nome, turma ou docente, sem acento e em qualquer ordem.
const buscada = { codigo: 'PNV3413', nome: 'PNV3413 - Hidrodinâmica II', turmas: [{ codigo: '2027150', professores: ['Alexandre Nicolaos Simos'] }] };
for (const busca of ['', '  ', '3413', 'hidrodinamica', 'HIDRODINÂMICA ii', 'simos alexandre', '2027150']) assert.equal(ctx.disciplinaCombina(buscada, busca), true, busca);
for (const busca of ['3414', 'hidrodinamica simões']) assert.equal(ctx.disciplinaCombina(buscada, busca), false, busca);

// Datas no horário de Brasília, com o dia quando não é hoje.
assert.equal(ctx.rotuloCurtoSemestre('2027-1'), '2027/1');
assert.equal(ctx.dataBr('2026-12-22'), '22/12/2026');
assert.equal(ctx.dataBr(null), '-');
const agora = Date.parse('2026-12-22T03:10:00Z'); // 00:10 em Brasília
assert.equal(ctx.quando(Date.parse('2026-12-22T03:00:00Z'), agora), 'hoje às 00:00');
assert.equal(ctx.quando(Date.parse('2026-12-22T02:59:00Z'), agora), 'ontem às 23:59');
assert.equal(ctx.quando(Date.parse('2026-11-12T13:05:00Z'), agora), 'em 12/11/2026 às 10:05');

// Eixos do gráfico: passos iguais e redondos, sem passar do espaço que há.
assert.deepEqual(plain(ctx.marcasDoEixo(0)), [0, 1]);
assert.deepEqual(plain(ctx.marcasDoEixo(8)), [0, 2, 4, 6, 8]);
assert.deepEqual(plain(ctx.marcasDoEixo(41)), [0, 10, 20, 30, 40, 50]);
const rotulos = (...periodo) => plain(ctx.marcasDoTempo(...periodo).map((marca) => marca.rotulo));
assert.deepEqual(rotulos('2026-11-12', '2026-12-22', 12), ['12/11', '19/11', '26/11', '03/12', '10/12', '17/12']);
assert.deepEqual(rotulos('2025-12-23', '2026-12-22', 5), ['01/2026', '04/2026', '07/2026', '10/2026']);
assert.deepEqual(rotulos('2026-12-22', '2026-12-22', 4), ['22/12']);

console.log('ok - contas e textos da página: turmas, vagas, busca, datas e eixos do gráfico');

/**
 * Comportamento da página: lê a API do próprio site e desenha as três abas.
 * As contas e os textos ficam em cartoes.js, que tem testes.
 *
 * public/_headers só libera script e estilo vindos de arquivo. Nada de
 * onclick="", style="" nem <script> com código dentro do HTML: o navegador
 * bloqueia.
 */

const INTERVALO_MS = 60_000; // entre uma consulta à API e a seguinte
const ESPERA_MAXIMA_MS = 20_000; // sem resposta depois disso, conta como falha
const DADOS_PARADOS_MS = 30 * 60_000; // o servidor lê o Júpiter a cada 5 minutos
const VALIDADE_DO_HISTORICO_MS = 5 * 60_000;

// Até esta data o monitor só lia o primeiro encontro semanal de cada turma. As
// turmas de 2026/2 saíram do Júpiter antes da correção e não podem ser relidas.
const LEITURA_DE_TODOS_OS_ENCONTROS = Date.UTC(2026, 10, 13, 18, 43);

const STATUS_SEMESTRE = { proximo: 'próximo', em_andamento: 'em andamento', encerrado: 'encerrado' };
const STATUS_POR_EXTENSO = { proximo: 'Próximo semestre', em_andamento: 'Semestre em andamento', encerrado: 'Semestre encerrado' };
const CONTAGENS = { inscritos: 'Inscritos', pendentes: 'Pendentes', matriculados: 'Matriculados', pessoas: 'Pessoas' };

const elemento = (id) => document.getElementById(id);
const formatoNumero = new Intl.NumberFormat('pt-BR');
const numero = (valor) => formatoNumero.format(valor || 0);
const contar = (quantidade, um, varios) => `${numero(quantidade)} ${Number(quantidade) === 1 ? um : varios}`;
const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]);

// Só mexe na tela quando o conteúdo mudou. Redesenhar tudo a cada minuto
// apagava a seleção de texto e o foco de quem estava conferindo os números.
const desenhado = new WeakMap();
function desenhar(alvo, html) {
  if (desenhado.get(alvo) === html) return;
  desenhado.set(alvo, html);
  alvo.innerHTML = html;
}

async function buscarJson(endereco) {
  const resposta = await fetch(endereco, { cache: 'no-store', signal: AbortSignal.timeout(ESPERA_MAXIMA_MS) });
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return resposta.json();
}

/* ---------- Dados do monitor ---------- */

const semestreDoEndereco = () => new URLSearchParams(location.search).get('semestre') || '';
const estado = {
  semestre: semestreDoEndereco(), // vazio = o que o servidor escolher
  trocandoSemestre: false,
  filtro: 'todos',
  busca: '',
  dados: null, // última resposta de /api/monitor
  falhou: false, // a última tentativa de leitura falhou
  adiantado: 0 // quanto o relógio deste computador está à frente do servidor, em ms
};
const agoraNoServidor = () => Date.now() - estado.adiantado;

let cargaAtual = 0;
let inicioDaCarga = 0;
let proximaCarga = 0;

async function carregarMonitor() {
  // Cada carga tem um número. Se outra começar antes da resposta, a atrasada é
  // descartada: sem isso ela cobria o semestre escolhido por último.
  const carga = ++cargaAtual;
  clearTimeout(proximaCarga);
  inicioDaCarga = Date.now();
  let dados = null;
  try {
    const resposta = await buscarJson(`/api/monitor${estado.semestre ? `?semestre=${encodeURIComponent(estado.semestre)}` : ''}`);
    estado.adiantado = Date.now() - resposta.meta.geradoEm;
    dados = resposta;
  } catch (erro) {
    console.warn('Falha ao ler /api/monitor:', erro);
  }
  if (carga !== cargaAtual) return;
  estado.falhou = !dados;
  if (dados) {
    estado.dados = dados;
    estado.trocandoSemestre = false;
  }
  agendarCarga();
  desenharMonitor();
}

// Com a página escondida não há consulta. Na volta, se já passou um minuto, os
// dados são lidos na hora.
function agendarCarga() {
  clearTimeout(proximaCarga);
  if (document.hidden) return;
  proximaCarga = setTimeout(carregarMonitor, Math.max(0, INTERVALO_MS - (Date.now() - inicioDaCarga)));
}

function desenharMonitor() {
  desenharSituacao();
  desenharSemestre();
  desenharRegistro();
  desenharDesativadas();
}

function desenharSituacao() {
  const meta = estado.dados?.meta;
  const agora = agoraNoServidor();
  const completa = meta?.fullScan?.emAndamento ? meta.fullScan : null;
  let situacao = 'Carregando os dados…';
  if (meta?.ultimaAtualizacao) situacao = `Atualizado ${quando(meta.ultimaAtualizacao, agora)}`;
  else if (meta) situacao = 'Aguardando a primeira consulta ao Júpiter';
  else if (estado.falhou) situacao = 'Dados indisponíveis';
  elemento('situacao').textContent = situacao;

  let proxima = '';
  if (completa) proxima = `Relendo a lista completa: ${numero(completa.concluidas)} de ${numero(completa.total)}`;
  else if (meta?.proximaAtualizacaoCurta > agora) proxima = `Próxima consulta às ${horaEmBrasilia(meta.proximaAtualizacaoCurta)}`;
  elemento('proxima').textContent = proxima;

  const avisos = [];
  if (meta && estado.falhou) avisos.push('Não foi possível falar com o servidor agora. Os números abaixo são da última leitura; a página tenta de novo em 1 minuto.');
  if (meta?.ultimaAtualizacao && meta.geradoEm - meta.ultimaAtualizacao > DADOS_PARADOS_MS) avisos.push(`Sem leitura nova do Júpiter desde ${quando(meta.ultimaAtualizacao, agora).replace(/^em /, '')}. Os números podem estar desatualizados.`);
  if (meta?.ultimoErro?.mensagem) avisos.push(meta.ultimoErro.mensagem);
  elemento('aviso').textContent = avisos.join(' ');
  elemento('aviso').hidden = !avisos.length;
}

/* ---------- Semestre ---------- */

function desenharSemestre() {
  const { semestre, semestrePadrao, semestres = [], arquivo = [] } = estado.dados || {};
  const escolhido = estado.trocandoSemestre ? estado.semestre || semestrePadrao : semestre?.id;

  desenhar(elemento('semestres'), semestres.map((item) => `<button type="button" data-semestre="${escapar(item.id)}"><b>${escapar(rotuloCurtoSemestre(item.id))}</b> ${escapar(STATUS_SEMESTRE[item.status] || '')}</button>`).join(''));
  marcar(elemento('semestres').children, (botao) => botao.dataset.semestre === escolhido);

  elemento('arquivo').hidden = !arquivo.length;
  desenhar(elemento('arquivoSemestres'), `<option value="">Semestres encerrados</option>${arquivo.map((item) => `<option value="${escapar(item.id)}">${escapar(rotuloCurtoSemestre(item.id))} (${contar(item.totalDisciplinas, 'disciplina', 'disciplinas')})</option>`).join('')}`);
  elemento('arquivoSemestres').value = arquivo.some((item) => item.id === escolhido) ? escolhido : '';

  if (!semestre) return;
  elemento('semestreTitulo').textContent = semestre.rotulo;
  desenhar(elemento('semestreNota'), notaDoSemestre(semestre, estado.dados.disciplinas));
}

function notaDoSemestre(semestre, disciplinas) {
  const desde = (ms) => dataBr(diaEmBrasilia(ms));
  const aproximado = semestre.fonteDatas !== 'jupiter';
  const textos = {
    arquivado: () => `<b>Arquivado</b> em ${desde(semestre.arquivadoEm)}: somente consulta, sem novas atualizações.`,
    aguardando: () => '<b>Aguardando cadastro</b>: as turmas ainda não aparecem no Júpiter.',
    congelado: () => `<b>Congelado</b>: o Júpiter não mostra mais estas turmas${semestre.congeladoEm ? ` desde ${desde(semestre.congeladoEm)}` : ''}. Abaixo está a última leitura confirmada. Vai para o arquivo em ${dataBr(semestre.arquivamentoPrevistoEm)}.`,
    parcial: () => `<b>Parcial</b>: ${numero(semestre.disciplinasNoJupiter)} de ${numero(semestre.totalDisciplinas)} disciplinas ainda aparecem no Júpiter; as outras mostram a última leitura confirmada.`
  };
  const texto = textos[semestre.situacao]?.() || `${STATUS_POR_EXTENSO[semestre.status] || 'Semestre'}, com dados ao vivo do Júpiter.`;
  const horariosIncompletos = disciplinas.some((disciplina) => disciplina.atualizadaEm < LEITURA_DE_TODOS_OS_ENCONTROS);
  return `${texto} <span>Período${aproximado ? ' aproximado' : ''}: ${dataBr(semestre.inicio)} a ${dataBr(semestre.fim)}.</span>${horariosIncompletos
    ? ' <span>Os horários podem trazer só o primeiro encontro da semana: foram lidos antes de 13/11/2026.</span>' : ''}`;
}

function escolherSemestre(id) {
  const { semestre, semestrePadrao } = estado.dados || {};
  estado.semestre = id && id !== semestrePadrao ? id : '';
  estado.trocandoSemestre = (id || semestrePadrao) !== semestre?.id;
  const endereco = new URL(location.href);
  if (estado.semestre) endereco.searchParams.set('semestre', estado.semestre);
  else endereco.searchParams.delete('semestre');
  history.replaceState(null, '', endereco);
  desenharSemestre();
  desenharRegistro();
  carregarMonitor();
}

/* ---------- Registro das turmas ---------- */

const corpos = new Map(); // código da disciplina -> <tbody>

function desenharRegistro() {
  const { disciplinas = [], semestre } = estado.dados || {};
  const tabela = elemento('registro');
  const ordenadas = [...disciplinas].sort((a, b) => compararCodigos(a.codigo, b.codigo));

  for (const botao of document.querySelectorAll('.filtro')) {
    botao.lastElementChild.textContent = ordenadas.length ? numero(ordenadas.filter((disciplina) => disciplinaPassa(disciplina, botao.dataset.filtro)).length) : '';
  }

  // Um <tbody> por disciplina: a que não mudou continua intacta na tela.
  const linhas = ordenadas.map((disciplina) => {
    if (!corpos.has(disciplina.codigo)) {
      const novo = document.createElement('tbody');
      novo.setAttribute('role', 'rowgroup');
      corpos.set(disciplina.codigo, novo);
    }
    const corpo = corpos.get(disciplina.codigo);
    desenhar(corpo, htmlDisciplina(disciplina, semestre));
    corpo.hidden = !disciplinaPassa(disciplina, estado.filtro) || !disciplinaCombina(disciplina, estado.busca);
    return corpo;
  });
  if (linhas.length !== tabela.tBodies.length || linhas.some((corpo, indice) => corpo !== tabela.tBodies[indice])) {
    tabela.replaceChildren(tabela.tHead, ...linhas);
  }

  const visiveis = linhas.filter((corpo) => !corpo.hidden).length;
  const semDados = estado.falhou && (!estado.dados || estado.trocandoSemestre);
  tabela.hidden = !visiveis || semDados;
  tabela.setAttribute('aria-busy', String(estado.trocandoSemestre));

  elemento('contagem').textContent = !linhas.length || semDados ? '' : visiveis === linhas.length ? contar(visiveis, 'disciplina', 'disciplinas') : `${numero(visiveis)} de ${contar(linhas.length, 'disciplina', 'disciplinas')}`;

  let vazio = '';
  if (semDados) vazio = 'Não foi possível carregar os dados. A página tenta de novo em 1 minuto.';
  else if (!estado.dados) vazio = 'Carregando as turmas…';
  else if (!linhas.length) vazio = semestre?.situacao === 'aguardando' ? `As turmas do ${semestre.rotulo} ainda não foram cadastradas no Júpiter. Esta lista se preenche sozinha quando a primeira for publicada.` : 'Nenhuma turma registrada.';
  else if (!visiveis) vazio = 'Nenhuma disciplina corresponde ao filtro e à busca.';
  elemento('vazio').textContent = vazio;
  elemento('vazio').hidden = !vazio;
}

function htmlDisciplina(disciplina, semestre) {
  const nome = nomeSemCodigo(disciplina.nome, disciplina.codigo);
  const retirada = disciplina.noJupiter === false && semestre?.situacao === 'parcial'
    ? `<span class="retirada">Fora do Júpiter${disciplina.retiradaDoJupiterEm ? ` desde ${dataBr(diaEmBrasilia(disciplina.retiradaDoJupiterEm))}` : ''}: última leitura confirmada</span>`
    : '';
  return `<tr class="disciplina" role="row"><td colspan="9" role="cell"><div>
    <h3><b>${escapar(disciplina.codigo)}</b> ${escapar(nome)}</h3>${retirada}
    <span class="pessoas">${contar(pessoasDaDisciplina(disciplina), 'pessoa', 'pessoas')}</span>
    <a href="#historico/${encodeURIComponent(disciplina.codigo)}" aria-label="Histórico de ${escapar(disciplina.codigo)}">Histórico</a>
  </div></td></tr>${agruparTurmas(disciplina.turmas).map(htmlTurma).join('')}`;
}

// A primeira linha de cada turma traz os dados dela, que valem para todas as
// linhas de vaga (rowspan). No celular o CSS põe esses dados acima das vagas.
function htmlTurma(turma) {
  const linhas = turma.vagas.flatMap(linhasDaVaga);
  const periodo = turma.inicio || turma.fim ? `<small>${dataBr(turma.inicio)} a ${dataBr(turma.fim)}</small>` : '';
  // "Prática Vinculada" + teórica 2026250 = "Prática Vinculada à teórica 2026250"
  const teorica = turma.turmaTeoricaVinculada ? `${/vinculada$/i.test(turma.tipoTurma) ? '' : ' vinculada'} à teórica ${turma.turmaTeoricaVinculada}` : '';
  const tipo = `${turma.tipoTurma}${teorica}`.trim();
  const celula = (classe, conteudo) => `<td class="dado ${classe}" role="cell" rowspan="${linhas.length}">${conteudo}</td>`;
  const dados = celula('turma', `<b><i>Turma </i>${escapar(turma.codigo)}</b>${tipo && `<small>${escapar(tipo)}</small>`}`)
    + celula('horario', `${formatarEncontros(turma.horario).split(' · ').map((encontro) => `<span>${escapar(encontro)}</span>`).join('')}${periodo}`)
    + celula('docentes', turma.professores.length ? turma.professores.map((nome) => `<span>${escapar(nome)}</span>`).join('') : '<span class="ausente">Docente não informado no Júpiter</span>');
  return linhas.map(({ classe, html }, indice) => `<tr role="row" class="${classe}${indice ? '' : ' primeira'}${indice === linhas.length - 1 ? ' ultima' : ''}">${indice ? '' : dados}${html}</tr>`).join('');
}

function linhasDaVaga(vaga) {
  const contagem = contagemDaVaga(vaga);
  const lotada = contagem.total > 0 && contagem.disponiveis === 0;
  const valor = (quantidade) => `<td role="cell"${quantidade ? '' : ' class="zero"'}>${numero(quantidade)}</td>`;
  const linha = (classe, rotulo, dica, valores, livres = '<td role="cell"></td>') => ({
    classe,
    html: `<th scope="row" role="rowheader"${dica ? ` title="${escapar(dica)}"` : ''}>${escapar(rotulo)}</th>${valores.map(valor).join('')}${livres}`
  });

  const linhas = [linha('vaga', vaga.categoria, '', [contagem.total, inscritosDoJupiter(vaga), contagem.pendentes, contagem.matriculados],
    `<td role="cell" class="livres ${contagem.total ? situacaoDaVaga(vaga) : 'zero'}">${lotada ? 'lotada' : numero(contagem.disponiveis)}</td>`)];
  for (const curso of vaga.cursos || []) {
    linhas.push(linha('curso', nomeCursoCurto(curso.nome), curso.nome, [curso.vagas, inscritosDoJupiter(curso), curso.pendentes, curso.matriculados]));
  }
  const resto = vagasSemCurso(vaga);
  if (resto) {
    linhas.push(linha('curso sem-curso', 'Sem curso vinculado', 'Vagas deste tipo que o Júpiter não vincula a nenhum curso', [resto.vagas, resto.inscritos, resto.pendentes, resto.matriculados]));
  }
  return linhas;
}

/* ---------- Histórico ---------- */

const historico = {
  catalogo: null,
  codigo: '',
  dias: '365',
  serie: 'detalhado',
  dia: '', // só quando alguém escolhe; vazio = última leitura com oferta
  dados: null, // última resposta de /api/historico?codigo=
  lidoEm: 0
};
let cargaDoHistorico = 0;
let escala = null; // posição de cada dia no gráfico desenhado

async function abrirHistorico(codigo) {
  if (codigo) historico.codigo = codigo.toUpperCase();
  if (!historico.catalogo) {
    avisarHistorico('Carregando o histórico…');
    try {
      const resposta = await buscarJson('/api/historico');
      historico.catalogo = [...(resposta.catalogo || [])].sort((a, b) => compararCodigos(a.codigo, b.codigo));
    } catch (erro) {
      console.warn('Falha ao ler /api/historico:', erro);
      avisarHistorico('Não foi possível carregar o histórico.', true);
      return;
    }
    desenhar(elemento('historyCourse'), historico.catalogo.map((item) => `<option value="${escapar(item.codigo)}">${escapar(rotuloDisciplina(item.codigo, item.nome))}</option>`).join(''));
    elemento('historyCourse').disabled = !historico.catalogo.length;
  }
  if (!historico.catalogo.length) {
    historico.catalogo = null; // na próxima visita à aba pergunta de novo
    avisarHistorico('O histórico começa depois que a primeira leitura completa do Júpiter terminar.');
    return;
  }
  const existe = (item) => historico.catalogo.some((curso) => curso.codigo === item);
  if (!historico.codigo) {
    const doMonitor = (estado.dados?.disciplinas || []).map((disciplina) => disciplina.codigo).sort(compararCodigos).find(existe);
    historico.codigo = doMonitor || historico.catalogo[0].codigo;
  }
  elemento('historyCourse').value = historico.codigo;
  if (!existe(historico.codigo)) {
    historico.catalogo = null; // idem: o primeiro registro pode ter saído
    avisarHistorico(`Ainda não há histórico de ${historico.codigo}.`);
    return;
  }
  if (abaAtual === 'historico') history.replaceState(null, '', `#historico/${historico.codigo}`);
  const atual = historico.dados?.codigo === historico.codigo && Date.now() - historico.lidoEm < VALIDADE_DO_HISTORICO_MS;
  if (atual) desenharHistorico();
  else await carregarSerie();
}

async function carregarSerie() {
  const carga = ++cargaDoHistorico;
  const { codigo } = historico;
  const atrasada = () => carga !== cargaDoHistorico || codigo !== historico.codigo;
  elemento('historicoCorpo').setAttribute('aria-busy', 'true'); // o gráfico anterior fica na tela, esmaecido
  try {
    const dados = await buscarJson(`/api/historico?codigo=${encodeURIComponent(codigo)}&dias=${historico.dias}`);
    if (atrasada()) return;
    historico.dados = dados;
    historico.lidoEm = Date.now();
    desenharHistorico();
  } catch (erro) {
    if (atrasada()) return;
    console.warn('Falha ao ler o histórico da disciplina:', erro);
    historico.dados = null;
    avisarHistorico(`Não foi possível carregar o histórico de ${codigo}.`, true);
  }
}

function avisarHistorico(texto, repetir = false) {
  desenhar(elemento('historicoVazio'), `${escapar(texto)}${repetir ? ' <button type="button" class="ligacao" data-repetir>Tentar de novo</button>' : ''}`);
  elemento('historicoVazio').hidden = false;
  elemento('historicoCorpo').hidden = true;
}

// Dias sem leitura antes do primeiro registro não são lacuna: o monitor ainda
// não acompanhava a disciplina.
function serieDoHistorico() {
  const serie = historico.dados?.serie || [];
  const primeiro = serie.findIndex((ponto) => ponto.ofertada !== null);
  return primeiro < 0 ? [] : serie.slice(primeiro);
}

const comOferta = (ponto) => ponto?.ofertada === true;

function desenharHistorico() {
  const serie = serieDoHistorico();
  if (!serie.length) {
    avisarHistorico(historico.dados.serie?.length ? 'Sem leitura desta disciplina no período escolhido.' : 'Ainda não há dias registrados para esta disciplina.');
    return;
  }
  elemento('historicoVazio').hidden = true;
  elemento('historicoCorpo').hidden = false;
  elemento('historicoCorpo').setAttribute('aria-busy', 'false');

  const dias = serie.filter(comOferta).length;
  elemento('graficoTitulo').textContent = `${rotuloDisciplina(historico.dados.codigo, historico.dados.nome)}, de ${dataBr(serie[0].data)} a ${dataBr(serie.at(-1).data)}: ${contar(dias, 'dia', 'dias')} com oferta`;
  desenharGrafico();
  desenharDia();
}

const seriesVisiveis = () => (historico.serie === 'detalhado' ? ['pessoas', 'inscritos', 'pendentes', 'matriculados'] : [historico.serie]);

function desenharGrafico() {
  const serie = serieDoHistorico();
  const area = elemento('graficoArea');
  const largura = Math.round(area.clientWidth);
  if (!serie.length || !largura) return;

  const altura = largura < 560 ? 230 : 300;
  const margem = { topo: 10, direita: 12, base: 26, esquerda: 38 };
  const base = altura - margem.base;
  const util = largura - margem.esquerda - margem.direita;
  const passo = util / Math.max(1, serie.length - 1);
  const chaves = seriesVisiveis();
  const marcas = marcasDoEixo(Math.max(0, ...serie.filter(comOferta).flatMap((ponto) => chaves.map((chave) => ponto[chave] || 0))));
  const x = (indice) => (serie.length === 1 ? margem.esquerda + util / 2 : margem.esquerda + indice * passo);
  const y = (valor) => base - (valor / marcas.at(-1)) * (base - margem.topo);
  const p = (valor) => valor.toFixed(1);

  // Faixas dos dias sem linha: sem oferta, ou sem leitura confirmada.
  let faixas = '';
  const semLinha = new Set();
  for (let i = 0; i < serie.length; i += 1) {
    if (comOferta(serie[i])) continue;
    let fim = i;
    while (fim + 1 < serie.length && serie[fim + 1].ofertada === serie[i].ofertada) fim += 1;
    const tipo = serie[i].ofertada === false ? 'sem-oferta' : 'sem-leitura';
    const de = Math.max(margem.esquerda, x(i) - passo / 2);
    const ate = Math.min(largura - margem.direita, x(fim) + passo / 2);
    faixas += `<rect class="${tipo}" x="${p(de)}" y="${margem.topo}" width="${p(Math.max(1, ate - de))}" height="${p(base - margem.topo)}"/>`;
    semLinha.add(tipo);
    i = fim;
  }

  const grade = marcas.map((valor) => `<line class="grade" x1="${margem.esquerda}" x2="${largura - margem.direita}" y1="${p(y(valor))}" y2="${p(y(valor))}"/><text x="${margem.esquerda - 8}" y="${p(y(valor) + 4)}" text-anchor="end">${numero(valor)}</text>`).join('');
  const indiceDe = new Map(serie.map((ponto, indice) => [ponto.data, indice]));
  const datas = marcasDoTempo(serie[0].data, serie.at(-1).data, Math.floor(util / 64)).map(({ data, rotulo }) => {
    const posicao = x(indiceDe.get(data));
    const ancora = posicao < margem.esquerda + 18 ? 'start' : posicao > largura - margem.direita - 18 ? 'end' : 'middle';
    return `<line class="marca" x1="${p(posicao)}" x2="${p(posicao)}" y1="${base}" y2="${base + 4}"/><text x="${p(posicao)}" y="${base + 18}" text-anchor="${ancora}">${rotulo}</text>`;
  }).join('');

  const linhas = chaves.map((chave) => {
    let caminho = '';
    serie.forEach((ponto, indice) => {
      if (!comOferta(ponto)) return;
      const lugar = `${p(x(indice))},${p(y(ponto[chave] || 0))}`;
      // O "L" repetido desenha um ponto quando o dia está isolado entre lacunas.
      caminho += comOferta(serie[indice - 1]) ? `L${lugar}` : `M${lugar}L${lugar}`;
    });
    return caminho && `<path class="linha ${chave}" d="${caminho}"/>`;
  }).join('');

  desenhar(area, `<svg width="${largura}" height="${altura}" role="img" aria-label="Gráfico de ${escapar(elemento('graficoTitulo').textContent)}. Os números de cada dia estão na consulta por dia.">
    <defs><pattern id="hachura" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6"/></pattern></defs>
    ${faixas}${grade}${datas}${linhas}<line class="dia-marcado" y1="${margem.topo}" y2="${base}"/><line class="cursor" y1="${margem.topo}" y2="${base}" visibility="hidden"/></svg><div class="dica" hidden></div>`);
  desenhar(elemento('legendaFaixas'), (semLinha.has('sem-oferta') ? '<li><i class="sem-oferta"></i>Sem oferta</li>' : '')
    + (semLinha.has('sem-leitura') ? '<li><i class="sem-leitura"></i>Sem leitura confirmada</li>' : ''));
  escala = { serie, x, passo, esquerda: margem.esquerda, largura };
  marcarDia();
}

function indiceNoGrafico(evento) {
  const dentro = evento.clientX - elemento('graficoArea').getBoundingClientRect().left;
  const indice = escala.serie.length === 1 ? 0 : Math.round((dentro - escala.esquerda) / escala.passo);
  return Math.min(escala.serie.length - 1, Math.max(0, indice));
}

function mostrarDica(evento) {
  if (!escala) return;
  const indice = indiceNoGrafico(evento);
  const ponto = escala.serie[indice];
  const area = elemento('graficoArea');
  const cursor = area.querySelector('.cursor');
  cursor.setAttribute('x1', escala.x(indice));
  cursor.setAttribute('x2', escala.x(indice));
  cursor.setAttribute('visibility', 'visible');
  const dica = area.querySelector('.dica');
  const valores = comOferta(ponto)
    ? seriesVisiveis().map((chave) => `<li><i class="${chave}"></i>${CONTAGENS[chave]} <b>${numero(ponto[chave])}</b></li>`).join('')
    : `<li>${ponto.ofertada === false ? 'Sem oferta' : 'Sem leitura confirmada'}</li>`;
  desenhar(dica, `<strong>${dataBr(ponto.data)}</strong><ul>${valores}</ul>`);
  dica.hidden = false;
  const aDireita = escala.x(indice) + 12;
  dica.style.left = `${aDireita + dica.offsetWidth > escala.largura ? Math.max(0, escala.x(indice) - 12 - dica.offsetWidth) : aDireita}px`;
}

function esconderDica() {
  const area = elemento('graficoArea');
  area.querySelector('.cursor')?.setAttribute('visibility', 'hidden');
  const dica = area.querySelector('.dica');
  if (dica) dica.hidden = true;
}

/* ---------- Consulta por dia ---------- */

function diaConsultado(serie) {
  if (historico.dia && historico.dia >= serie[0].data && historico.dia <= serie.at(-1).data) return historico.dia;
  return (serie.findLast(comOferta) || serie.at(-1)).data;
}

function marcarDia() {
  const linha = elemento('graficoArea').querySelector('.dia-marcado');
  const posicao = escala.x(escala.serie.findIndex((ponto) => ponto.data === diaConsultado(escala.serie)));
  linha.setAttribute('x1', posicao);
  linha.setAttribute('x2', posicao);
}

function desenharDia() {
  const serie = serieDoHistorico();
  const data = diaConsultado(serie);
  // Regravar o campo sem necessidade apaga o que está sendo digitado nele.
  const campo = elemento('historyDay');
  for (const [atributo, valor] of [['min', serie[0].data], ['max', serie.at(-1).data], ['value', data]]) {
    if (campo[atributo] !== valor) campo[atributo] = valor;
  }

  const indice = serie.findIndex((ponto) => ponto.data === data);
  const ponto = serie[indice];
  const anterior = serie.slice(0, indice).findLast((item) => item.ofertada !== null);
  if (ponto.ofertada === null) {
    desenhar(elemento('diaCorpo'), '<p><b>Sem leitura confirmada nesta data.</b> A consulta ao Júpiter não foi concluída, então não dá para dizer se houve mudança.</p>');
    return;
  }
  if (ponto.ofertada === false) {
    const antes = !anterior ? '' : comOferta(anterior) ? 'Havia oferta na leitura anterior. A retirada não prova cancelamentos: pode ser fim do período, troca de semestre ou alteração administrativa.' : 'Também não havia oferta na leitura anterior.';
    desenhar(elemento('diaCorpo'), `<p><b>Sem oferta no Júpiter nesta data.</b> ${antes}</p>`);
    return;
  }

  const inicio = serie.find(comOferta);
  const comparar = (chave, base) => {
    const diferenca = (ponto[chave] || 0) - (base[chave] || 0);
    return `<td${diferenca ? '' : ' class="zero"'}>${diferenca > 0 ? '+' : ''}${numero(diferenca)}</td>`;
  };
  const semAnoRepetido = (outra) => (outra.slice(0, 4) === data.slice(0, 4) ? dataBr(outra).slice(0, 5) : dataBr(outra));
  const bases = [];
  if (comOferta(anterior)) bases.push(anterior);
  if (inicio !== ponto && inicio !== anterior) bases.push(inicio);
  desenhar(elemento('diaCorpo'), `<table>
    <thead><tr><td></td><th scope="col">${dataBr(data)}</th>${bases.map((base) => `<th scope="col">desde ${semAnoRepetido(base.data)}</th>`).join('')}</tr></thead>
    <tbody>${['inscritos', 'pendentes', 'matriculados', 'pessoas'].map((chave) => `<tr class="${chave}"><th scope="row">${CONTAGENS[chave]}</th><td>${numero(ponto[chave])}</td>${bases.map((base) => comparar(chave, base)).join('')}</tr>`).join('')}</tbody>
  </table><p>${leituraDoDia(ponto, anterior)}</p>`);
}

function leituraDoDia(ponto, anterior) {
  if (!anterior) return 'Primeira leitura do período: não há anterior para comparar.';
  if (!comOferta(anterior)) return `Na leitura anterior, de ${dataBr(anterior.data)}, não havia oferta no Júpiter.`;
  const mudou = (chave) => (ponto[chave] || 0) - (anterior[chave] || 0);
  const pessoas = mudou('pessoas');
  if (pessoas < 0) return `Queda líquida de ${contar(-pessoas, 'pessoa', 'pessoas')} desde ${dataBr(anterior.data)}. Pode ser cancelamento, trancamento ou outra saída: o Júpiter não informa o motivo.`;
  if (pessoas > 0) return `Aumento líquido de ${contar(pessoas, 'pessoa', 'pessoas')} desde ${dataBr(anterior.data)}.`;
  if (mudou('inscritos') < 0 && mudou('matriculados') > 0) return 'Inscritos viraram matriculados, sem queda no total de pessoas.';
  if (mudou('inscritos') || mudou('pendentes') || mudou('matriculados')) return 'Houve mudança de situação, sem alterar o total de pessoas.';
  return `Sem mudança desde ${dataBr(anterior.data)}.`;
}

function escolherDia(data) {
  if (!data) return;
  const serie = serieDoHistorico();
  // Quem digita a data passa por outras no caminho (o mês 12 começa como 01).
  if (!serie.some((ponto) => ponto.data === data)) {
    desenhar(elemento('diaCorpo'), '<p>Não há registro para a data escolhida.</p>');
    return;
  }
  historico.dia = data;
  marcarDia();
  desenharDia();
}

/* ---------- Desativadas ---------- */

function desenharDesativadas() {
  const lista = estado.dados?.desativadas;
  if (!lista?.length) {
    const texto = lista ? 'Nenhuma disciplina PNV está desativada na lista oficial do Júpiter.'
      : estado.falhou ? 'Não foi possível carregar os dados. A página tenta de novo em 1 minuto.' : 'Carregando…';
    desenhar(elemento('desativadasCorpo'), `<p class="vazio">${texto}</p>`);
    return;
  }
  desenhar(elemento('desativadasCorpo'), `<table class="desativadas"><thead><tr><th scope="col">Disciplina</th><th scope="col">Ativação</th><th scope="col">Desativação</th><th scope="col">Última oferta registrada</th></tr></thead><tbody>${lista.map((item) => {
    const { ultimaOferta: oferta, substituidaPor: nova } = item;
    const pessoas = oferta ? `${oferta.semestre ? `${rotuloCurtoSemestre(oferta.semestre)}: ` : ''}${contar(oferta.pessoas, 'pessoa', 'pessoas')} (${contar(oferta.inscritos, 'inscrito', 'inscritos')}, ${contar(oferta.pendentes, 'pendente', 'pendentes')}, ${contar(oferta.matriculados, 'matriculado', 'matriculados')})` : 'Sem registro no monitor';
    return `<tr><th scope="row"><a href="https://uspdigital.usp.br/jupiterweb/jupDisciplina?sgldis=${encodeURIComponent(item.codigo)}" target="_blank" rel="noopener">${escapar(item.codigo)}</a> ${escapar(nomeSemCodigo(item.nome, item.codigo))}${nova ? `<small>Substituída por ${escapar(nova.codigo ? rotuloDisciplina(nova.codigo, nova.nome) : nova.nome)}</small>` : ''}</th><td data-rotulo="Ativação">${dataBr(item.ativacao)}</td><td data-rotulo="Desativação">${dataBr(item.desativacao)}</td><td data-rotulo="Última oferta">${escapar(pessoas)}</td></tr>`;
  }).join('')}</tbody></table>`);
}

/* ---------- Abas ---------- */

const ABAS = { monitor: 'monitorView', historico: 'historyView', desativadas: 'deactivatedView' };
let abaAtual = 'monitor';
let alturaDoMonitor = 0;

// A aba fica no endereço (#historico/PNV3411): recarregar, voltar e
// compartilhar o link levam ao mesmo lugar.
function abrirAba() {
  const [pedida, codigo] = location.hash.slice(1).split('/');
  const aba = Object.hasOwn(ABAS, pedida) ? pedida : 'monitor';
  if (aba !== abaAtual) {
    const anterior = elemento(ABAS[abaAtual]);
    const focoDentro = anterior.contains(document.activeElement);
    if (abaAtual === 'monitor') alturaDoMonitor = window.scrollY;
    for (const [nome, id] of Object.entries(ABAS)) elemento(id).hidden = nome !== aba;
    abaAtual = aba;
    window.scrollTo(0, aba === 'monitor' ? alturaDoMonitor : 0);
    if (focoDentro) elemento(ABAS[aba]).querySelector('h2').focus({ preventScroll: true });
  }
  for (const link of document.querySelectorAll('.view-tab')) {
    if (link.dataset.view === aba) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (aba === 'historico') abrirHistorico(codigo);
}

/* ---------- Eventos ---------- */

function marcar(botoes, ativo) {
  for (const botao of botoes) botao.setAttribute('aria-pressed', String(ativo(botao)));
}

function aoEscolher(seletor, acao) {
  const botoes = document.querySelectorAll(seletor);
  for (const botao of botoes) {
    botao.addEventListener('click', () => {
      marcar(botoes, (outro) => outro === botao);
      acao(botao.dataset);
    });
  }
}

aoEscolher('.filtro', ({ filtro }) => { estado.filtro = filtro; desenharRegistro(); });
aoEscolher('.periodo', ({ dias }) => { historico.dias = dias; if (historico.catalogo) carregarSerie(); else abrirHistorico(); });
aoEscolher('.serie', ({ serie }) => { historico.serie = serie; if (historico.dados) desenharGrafico(); });

elemento('busca').addEventListener('input', (evento) => { estado.busca = evento.target.value; desenharRegistro(); });
elemento('semestres').addEventListener('click', (evento) => {
  const botao = evento.target.closest('button');
  if (botao) escolherSemestre(botao.dataset.semestre);
});
elemento('arquivoSemestres').addEventListener('change', (evento) => escolherSemestre(evento.target.value));

elemento('historyCourse').addEventListener('change', (evento) => abrirHistorico(evento.target.value));
elemento('historyDay').addEventListener('change', (evento) => escolherDia(evento.target.value));
elemento('historicoVazio').addEventListener('click', (evento) => {
  if (evento.target.closest('[data-repetir]')) abrirHistorico();
});
elemento('graficoArea').addEventListener('pointermove', mostrarDica);
elemento('graficoArea').addEventListener('pointerleave', esconderDica);
elemento('graficoArea').addEventListener('click', (evento) => { if (escala) escolherDia(escala.serie[indiceNoGrafico(evento)].data); });

// O gráfico é desenhado na largura real, para o texto não encolher no celular.
// Só a largura importa: rolar a página no celular muda a altura da janela.
let larguraDoGrafico = 0;
new ResizeObserver(([medida]) => {
  const largura = Math.round(medida.contentRect.width);
  if (!largura || largura === larguraDoGrafico) return;
  larguraDoGrafico = largura;
  if (historico.dados) desenharGrafico();
}).observe(elemento('graficoArea'));

document.addEventListener('visibilitychange', () => {
  agendarCarga();
  if (!document.hidden) desenharSituacao(); // "hoje" pode ter virado "ontem"
});
// popstate vale para os links das abas e para voltar e avançar. O hashchange não
// dispara quando ?semestre= também muda entre as duas páginas.
window.addEventListener('popstate', () => {
  if (semestreDoEndereco() !== estado.semestre) escolherSemestre(semestreDoEndereco());
  abrirAba();
});

abrirAba();
carregarMonitor();

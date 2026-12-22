/**
 * Contas e textos da página (sem dependências e sem mexer na tela).
 *
 * Script clássico: as funções ficam globais, usadas por pagina.js e pelos
 * testes (node:vm). As de turma recebem os registros de vaga como /api/monitor
 * os entrega: um registro por turma e tipo de vaga.
 */

// Ordem de planilha: "2027101" antes de "2027150", "PNV3100" antes de "PNV3412".
function compararCodigos(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), 'pt-BR', { numeric: true });
}

// "seg 08:20 10:10 qua 10:00 11:40" -> ["seg 08:20-10:10", "qua 10:00-11:40"]
function encontrosDoHorario(horario) {
  const regex = /\b(seg|ter|qua|qui|sex|s[aá]b|dom)\s+(\d{1,2}:\d{2})\s+(\d{1,2}:\d{2})/gi;
  return Array.from(String(horario || '').matchAll(regex), (achado) => `${achado[1].toLowerCase()} ${achado[2]}-${achado[3]}`);
}

function formatarEncontros(horario) {
  const encontros = encontrosDoHorario(horario);
  if (encontros.length) return encontros.join(' · ');
  return String(horario || '').replace(/\s+/g, ' ').trim() || 'Horário não informado';
}

// "PNV3412 - Sistemas Oceânicos" -> "Sistemas Oceânicos". O Júpiter às vezes
// não traz o nome e a leitura grava "Disciplina PNV3412": nesse caso, vazio.
function nomeSemCodigo(nome, codigo) {
  const texto = String(nome || '').replace(/\s+/g, ' ').trim();
  const cod = String(codigo || '').trim();
  if (!texto || !cod) return texto;
  const escapado = cod.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`^Disciplina\\s+${escapado}$`, 'i').test(texto)) return '';
  return texto.replace(new RegExp(`^${escapado}\\s*[-\u2013\u2014·:]?\\s*`, 'i'), '').trim();
}

// "PNV1100 - Introdução ao Projeto de Engenharia"; sem nome no Júpiter, só a sigla.
function rotuloDisciplina(codigo, nome) {
  const resto = nomeSemCodigo(nome, codigo);
  return resto ? `${codigo} - ${resto}` : String(codigo || '');
}

// "Inscritos" como o Júpiter mostra (o total). Sem o campo, reconstrói a
// partir de quem aguarda vaga + pendentes + matriculados.
function inscritosDoJupiter(registro) {
  const total = registro?.inscritosTotal;
  if (total !== null && total !== undefined && total !== '' && Number.isFinite(Number(total))) return Number(total);
  const numero = (valor) => Math.max(0, Number(valor) || 0);
  return numero(registro?.inscritos) + numero(registro?.pendentes) + numero(registro?.matriculados);
}

// Vagas do tipo que o Júpiter não vinculou a nenhum curso: a diferença entre o
// total do tipo e a soma dos cursos listados abaixo dele (ex.: Obrigatória com
// 90 vagas e um único curso com 80). Sem cursos listados, ou com a soma
// fechando, não há o que mostrar.
function vagasSemCurso(vaga) {
  const cursos = vaga?.cursos || [];
  if (!cursos.length) return null;
  const numero = (valor) => Math.max(0, Number(valor) || 0);
  const resto = (total, valorDoCurso) => Math.max(0, numero(total) - cursos.reduce((soma, curso) => soma + numero(valorDoCurso(curso)), 0));
  const vagas = resto(vaga.total, (curso) => curso.vagas);
  if (!vagas) return null;
  return {
    vagas,
    inscritos: resto(inscritosDoJupiter(vaga), inscritosDoJupiter),
    pendentes: resto(vaga.pendentes, (curso) => curso.pendentes),
    matriculados: resto(vaga.matriculados, (curso) => curso.matriculados)
  };
}

// Junta os registros de vaga de cada turma: um item por código de turma, com
// os dados da turma uma vez só e os tipos de vaga em `vagas`, na ordem recebida.
function agruparTurmas(registros) {
  const porCodigo = new Map();
  for (const registro of registros || []) {
    const codigo = String(registro?.codigo ?? '');
    if (!porCodigo.has(codigo)) porCodigo.set(codigo, []);
    porCodigo.get(codigo).push(registro);
  }

  return Array.from(porCodigo, ([codigo, vagas]) => {
    const primeiro = (campo) => {
      for (const vaga of vagas) {
        const valor = vaga?.[campo];
        if (valor !== null && valor !== undefined && String(valor).trim() !== '') return valor;
      }
      return null;
    };
    const comEncontro = vagas.find((vaga) => encontrosDoHorario(vaga?.horario).length);
    const professores = [];
    for (const vaga of vagas) {
      for (const nome of vaga?.professores || []) {
        if (!professores.includes(nome)) professores.push(nome);
      }
    }
    return {
      codigo,
      tipoTurma: primeiro('tipoTurma') || '',
      turmaTeoricaVinculada: primeiro('turmaTeoricaVinculada'),
      inicio: primeiro('inicio'),
      fim: primeiro('fim'),
      horario: comEncontro ? comEncontro.horario : (primeiro('horario') || ''),
      professores,
      vagas
    };
  }).sort((a, b) => compararCodigos(a.codigo, b.codigo));
}

// Contagens de um tipo de vaga. O servidor já entrega "inscritos" como quem
// aguarda vaga (sem pendentes e matriculados): não subtrair de novo.
function contagemDaVaga(vaga) {
  const inscritos = Math.max(0, Number(vaga?.inscritos) || 0);
  const pendentes = Number(vaga?.pendentes) || 0;
  const matriculados = Number(vaga?.matriculados) || 0;
  const total = Number(vaga?.total) || 0;
  const pessoas = inscritos + pendentes + matriculados;
  return { inscritos, pendentes, matriculados, total, pessoas, disponiveis: Math.max(0, total - pessoas) };
}

// "lotadas" sem vaga livre; "poucos" com até 20% das vagas livres.
function situacaoDaVaga(vaga) {
  const { total, disponiveis } = contagemDaVaga(vaga);
  if (!total || disponiveis <= 0) return 'lotadas';
  return disponiveis / total <= 0.2 ? 'poucos' : 'disponiveis';
}

// A disciplina aparece no filtro se algum tipo de vaga dela atende. "Com vagas"
// inclui os tipos com poucas: neles também sobra lugar.
function disciplinaPassa(disciplina, filtro) {
  if (filtro === 'todos') return true;
  return (disciplina?.turmas || []).some((vaga) => (filtro === 'disponiveis' ? contagemDaVaga(vaga).disponiveis > 0 : situacaoDaVaga(vaga) === filtro));
}

// Pessoas da disciplina, sem contar duas vezes quem está na teórica e na prática
// vinculada: em cada grupo vale a teórica ou, sem ela, a turma com mais gente.
function pessoasDaDisciplina(disciplina) {
  const grupos = new Map();
  for (const vaga of disciplina?.turmas || []) {
    const grupo = vaga.grupoTurma || vaga.codigo;
    if (!grupos.has(grupo)) grupos.set(grupo, new Map());
    const turmas = grupos.get(grupo);
    turmas.set(vaga.codigo, (turmas.get(vaga.codigo) || 0) + contagemDaVaga(vaga).pessoas);
  }
  let pessoas = 0;
  for (const [grupo, turmas] of grupos) pessoas += turmas.has(grupo) ? turmas.get(grupo) : Math.max(0, ...turmas.values());
  return pessoas;
}

// Nome do curso sem o prefixo que se repete em todos (o completo vai no title).
function nomeCursoCurto(nome) {
  const texto = String(nome || '');
  return texto.replace(/^Escola\s+Polit[eé]cnica\s*[-\u2013]\s*/i, '').replace(/^Habilita[cç][aã]o\s+em\s+/i, '').trim() || texto;
}

// Busca sem diferenciar acento nem maiúscula: cada palavra digitada precisa
// aparecer no código, no nome, no código de uma turma ou no nome de um docente.
function disciplinaCombina(disciplina, busca) {
  const simples = (texto) => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const palavras = simples(busca).split(/\s+/).filter(Boolean);
  if (!palavras.length) return true;
  const turmas = disciplina?.turmas || [];
  const texto = simples([disciplina?.codigo, disciplina?.nome, ...turmas.flatMap((turma) => [turma.codigo, ...(turma.professores || [])])].join(' '));
  return palavras.every((palavra) => texto.includes(palavra));
}

// "2027-1" -> "2027/1"
function rotuloCurtoSemestre(id) {
  const [ano, periodo] = String(id || '').split('-');
  return ano && periodo ? `${ano}/${periodo}` : '-';
}

// "2026-12-22" -> "22/12/2026"; sem data, "-"
function dataBr(iso) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : '-';
}

// Dia (aaaa-mm-dd) e hora (hh:mm) de um instante, no horário de Brasília.
function diaEmBrasilia(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

function horaEmBrasilia(ms) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
}

// "hoje às 03:01", "ontem às 23:55" ou "em 12/11/2026 às 10:05". Só a hora, como
// era antes, fazia dados parados há dias parecerem de hoje.
function quando(ms, agora) {
  const dia = diaEmBrasilia(ms);
  const hora = horaEmBrasilia(ms);
  if (dia === diaEmBrasilia(agora)) return `hoje às ${hora}`;
  if (dia === diaEmBrasilia(agora - 86_400_000)) return `ontem às ${hora}`;
  return `em ${dataBr(dia)} às ${hora}`;
}

// Eixo das pessoas: de 0 até cobrir o máximo, em passos iguais e redondos.
function marcasDoEixo(maximo) {
  const teto = Math.max(1, Math.ceil(Number(maximo) || 0));
  const passo = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((valor) => teto / valor <= 5) || Math.ceil(teto / 5);
  const marcas = [0];
  while (marcas.at(-1) < teto) marcas.push(marcas.at(-1) + passo);
  return marcas;
}

// Eixo do tempo, sem passar de `maximo` marcas: dias ("07/12") em períodos
// curtos e começos de mês ("12/2026") nos longos.
function marcasDoTempo(inicio, fim, maximo) {
  const DIA_MS = 86_400_000;
  const primeiro = Date.parse(inicio);
  const ultimo = Date.parse(fim);
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const limite = Math.max(1, maximo);
  const passoEmDias = [1, 2, 7, 14].find((passo) => (ultimo - primeiro) / DIA_MS / passo + 1 <= limite);
  const marcas = [];
  if (passoEmDias) {
    for (let ms = primeiro; ms <= ultimo; ms += passoEmDias * DIA_MS) marcas.push({ data: iso(ms), rotulo: dataBr(iso(ms)).slice(0, 5) });
    return marcas;
  }
  const mesDe = (ms) => new Date(ms).getUTCFullYear() * 12 + new Date(ms).getUTCMonth();
  const passoEmMeses = [1, 2, 3, 6, 12, 24].find((passo) => (mesDe(ultimo) - mesDe(primeiro)) / passo + 1 <= limite) || 60;
  for (let mes = Math.ceil(mesDe(primeiro) / passoEmMeses) * passoEmMeses; mes <= mesDe(ultimo); mes += passoEmMeses) {
    const data = iso(Date.UTC(Math.floor(mes / 12), mes % 12, 1));
    if (Date.parse(data) >= primeiro) marcas.push({ data, rotulo: dataBr(data).slice(3) });
  }
  return marcas;
}

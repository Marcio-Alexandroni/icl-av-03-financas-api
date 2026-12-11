// Regras de validacao das movimentacoes e dos filtros de periodo

const TIPOS = ["RECEITA", "DESPESA"];
const CATEGORIAS = ["ALIMENTACAO", "TRANSPORTE", "MORADIA", "SAUDE", "EDUCACAO", "LAZER", "SALARIO",
    "INVESTIMENTOS", "OUTROS"];
const VALOR_MAXIMO = 1_000_000_000;

/** "Alimentação" -> "ALIMENTACAO" */
const normalizarCodigo = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .trim().toUpperCase().replace(/\s+/g, "_");

/** Data no formato AAAA-MM-DD que existe no calendario */
function dataValida(texto) {
    if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
    const d = new Date(`${texto}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texto;
}

/** Data de hoje (AAAA-MM-DD) no fuso informado */
function hoje(fuso = "America/Sao_Paulo") {
    return new Intl.DateTimeFormat("en-CA", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" })
        .format(new Date());
}

/** Aceita 150, 150.5, "150,50" ou "1.234,56"; devolve numero com 2 casas ou NaN */
function lerValor(valor) {
    if (typeof valor === "number") return Number.isFinite(valor) ? Math.round(valor * 100) / 100 : NaN;
    if (typeof valor !== "string") return NaN;
    const t = valor.replace(/R\$/i, "").trim();
    if (/^\d+(\.\d{1,2})?$/.test(t)) return Math.round(Number(t) * 100) / 100;          // 1234.56
    if (/^(\d{1,3}(\.\d{3})+|\d+),\d{1,2}$/.test(t)) {                                    // 1.234,56 ou 150,5
        return Math.round(Number(t.replace(/\./g, "").replace(",", ".")) * 100) / 100;
    }
    return NaN;
}

/**
 * Valida uma movimentacao. Retorna { dados, erros }.
 * opcoes.dataPadrao: usada quando a data nao e informada (cadastro).
 */
function validarMovimentacao(entrada, { dataPadrao } = {}) {
    const erros = [];
    if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) {
        return { dados: null, erros: ["Envie um objeto JSON com os dados da movimentacao"] };
    }

    const descricao = typeof entrada.descricao === "string" ? entrada.descricao.trim().replace(/\s+/g, " ") : "";
    if (!descricao || descricao.length > 200) erros.push("descricao: obrigatoria, ate 200 caracteres");

    const tipo = normalizarCodigo(entrada.tipo);
    if (!TIPOS.includes(tipo)) erros.push(`tipo: use ${TIPOS.join(" ou ")}`);

    const valor = lerValor(entrada.valor);
    if (!(valor > 0) || valor > VALOR_MAXIMO) erros.push("valor: numero maior que zero (ex.: 150.00)");

    const categoria = normalizarCodigo(entrada.categoria);
    if (!CATEGORIAS.includes(categoria)) erros.push(`categoria: use ${CATEGORIAS.join(", ")}`);

    const data = entrada.data === undefined || entrada.data === null || entrada.data === ""
        ? dataPadrao : String(entrada.data).trim();
    if (!dataValida(data)) erros.push("data: obrigatoria no formato AAAA-MM-DD");

    return { dados: { descricao, tipo, valor, categoria, data }, erros };
}

/**
 * Le ?mes=12&ano=2026. Sem os dois parametros, devolve periodo null (todas as movimentacoes),
 * a menos que seja obrigatorio.
 */
function validarPeriodo(query = {}, { obrigatorio = false } = {}) {
    const temMes = query.mes !== undefined && query.mes !== "";
    const temAno = query.ano !== undefined && query.ano !== "";
    if (!temMes && !temAno && !obrigatorio) return { periodo: null, erros: [] };

    const mes = Number(query.mes);
    const ano = Number(query.ano);
    const erros = [];
    if (!Number.isInteger(mes) || mes < 1 || mes > 12) erros.push("mes: informe de 1 a 12");
    if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) erros.push("ano: informe com 4 digitos (ex.: 2026)");
    if (erros.length) return { periodo: null, erros };

    const mm = String(mes).padStart(2, "0");
    const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    return { periodo: { mes, ano, inicio: `${ano}-${mm}-01`, fim: `${ano}-${mm}-${ultimoDia}` }, erros: [] };
}

module.exports = {
    TIPOS, CATEGORIAS, normalizarCodigo, dataValida, hoje, lerValor, validarMovimentacao, validarPeriodo,
};

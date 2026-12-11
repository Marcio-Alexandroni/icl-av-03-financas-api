// Calculos financeiros feitos pelo backend (o Gemini so interpreta os resultados)
// Os valores sao somados em centavos (inteiros) para evitar erros de arredondamento.

const centavos = (v) => Math.round(Number(v) * 100);
const reais = (c) => c / 100;
const percentual = (parte, total) => (total ? Math.round((parte / total) * 10000) / 100 : 0);

function resumir(movimentacoes) {
    let receitas = 0;
    let despesas = 0;
    for (const m of movimentacoes) {
        if (m.tipo === "RECEITA") receitas += centavos(m.valor);
        else if (m.tipo === "DESPESA") despesas += centavos(m.valor);
    }
    return {
        quantidade: movimentacoes.length,
        totalReceitas: reais(receitas),
        totalDespesas: reais(despesas),
        saldo: reais(receitas - despesas),
    };
}

/** Agrupa por categoria as movimentacoes de um tipo, do maior para o menor total */
function agruparPorCategoria(movimentacoes, tipo = "DESPESA") {
    const grupos = new Map();
    let total = 0;
    for (const m of movimentacoes.filter((x) => x.tipo === tipo)) {
        const g = grupos.get(m.categoria) || { categoria: m.categoria, total: 0, quantidade: 0 };
        g.total += centavos(m.valor);
        g.quantidade += 1;
        grupos.set(m.categoria, g);
        total += centavos(m.valor);
    }
    return [...grupos.values()]
        .sort((a, b) => b.total - a.total || a.categoria.localeCompare(b.categoria))
        .map((g) => ({ ...g, total: reais(g.total), percentual: percentual(g.total, total) }));
}

/** Resumo do periodo enviado ao Gemini e devolvido na analise */
function consolidar(movimentacoes) {
    const resumo = resumir(movimentacoes);
    const despesas = movimentacoes.filter((m) => m.tipo === "DESPESA");
    return {
        ...resumo,
        percentualDespesasSobreReceitas: percentual(centavos(resumo.totalDespesas), centavos(resumo.totalReceitas)),
        despesasPorCategoria: agruparPorCategoria(movimentacoes, "DESPESA"),
        receitasPorCategoria: agruparPorCategoria(movimentacoes, "RECEITA"),
        maioresDespesas: [...despesas]
            .sort((a, b) => b.valor - a.valor || String(a.data).localeCompare(String(b.data)))
            .slice(0, 5)
            .map(({ descricao, valor, categoria, data }) => ({ descricao, valor, categoria, data })),
    };
}

module.exports = { resumir, agruparPorCategoria, consolidar };

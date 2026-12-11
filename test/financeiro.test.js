const test = require("node:test");
const assert = require("node:assert");
const { resumir, agruparPorCategoria, consolidar } = require("../src/financeiro");

const movs = [
    { descricao: "Salario", tipo: "RECEITA", valor: 5000, categoria: "SALARIO", data: "2026-12-05" },
    { descricao: "Aluguel", tipo: "DESPESA", valor: 1500, categoria: "MORADIA", data: "2026-12-06" },
    { descricao: "Mercado", tipo: "DESPESA", valor: 0.1, categoria: "ALIMENTACAO", data: "2026-12-07" },
    { descricao: "Padaria", tipo: "DESPESA", valor: 0.2, categoria: "ALIMENTACAO", data: "2026-12-08" },
    { descricao: "Pizza", tipo: "DESPESA", valor: 120, categoria: "ALIMENTACAO", data: "2026-12-09" },
];

test("resumo sem erro de arredondamento", () => {
    assert.deepEqual(resumir(movs), { quantidade: 5, totalReceitas: 5000, totalDespesas: 1620.3, saldo: 3379.7 });
    assert.deepEqual(resumir([]), { quantidade: 0, totalReceitas: 0, totalDespesas: 0, saldo: 0 });
});

test("despesas por categoria, da maior para a menor", () => {
    assert.deepEqual(agruparPorCategoria(movs), [
        { categoria: "MORADIA", total: 1500, quantidade: 1, percentual: 92.58 },
        { categoria: "ALIMENTACAO", total: 120.3, quantidade: 3, percentual: 7.42 },
    ]);
});

test("consolidado enviado ao Gemini", () => {
    const c = consolidar(movs);
    assert.equal(c.percentualDespesasSobreReceitas, 32.41);
    assert.deepEqual(c.maioresDespesas.map((m) => m.descricao), ["Aluguel", "Pizza", "Padaria", "Mercado"]);
    assert.deepEqual(c.receitasPorCategoria, [{ categoria: "SALARIO", total: 5000, quantidade: 1, percentual: 100 }]);
});

const test = require("node:test");
const assert = require("node:assert");
const { validarMovimentacao, validarPeriodo, lerValor, dataValida } = require("../src/validacao");

test("valida e normaliza uma movimentacao", () => {
    const { dados, erros } = validarMovimentacao({ descricao: "  Pizza   com amigos ", tipo: "despesa",
        valor: "120,50", categoria: "Alimentação", data: "2026-12-10" });
    assert.deepEqual(erros, []);
    assert.deepEqual(dados, { descricao: "Pizza com amigos", tipo: "DESPESA", valor: 120.5,
        categoria: "ALIMENTACAO", data: "2026-12-10" });
});

test("aponta cada campo invalido", () => {
    const { erros } = validarMovimentacao({ descricao: "", tipo: "GASTO", valor: -3, categoria: "VIAGEM", data: "2026-02-30" });
    assert.equal(erros.length, 5);
    assert.deepEqual(validarMovimentacao(null).erros, ["Envie um objeto JSON com os dados da movimentacao"]);
    assert.deepEqual(validarMovimentacao([]).erros, ["Envie um objeto JSON com os dados da movimentacao"]);
});

test("data padrao so quando a data nao vem", () => {
    const base = { descricao: "Salario", tipo: "RECEITA", valor: 5000, categoria: "SALARIO" };
    assert.equal(validarMovimentacao(base, { dataPadrao: "2026-12-11" }).dados.data, "2026-12-11");
    assert.equal(validarMovimentacao(base).erros[0], "data: obrigatoria no formato AAAA-MM-DD");
});

test("valores em reais", () => {
    assert.equal(lerValor("1.234,56"), 1234.56);
    assert.equal(lerValor("R$ 99,90"), 99.9);
    assert.equal(lerValor(150), 150);
    assert.ok(Number.isNaN(lerValor("1.234")));
    assert.ok(Number.isNaN(lerValor("abc")));
    assert.ok(Number.isNaN(lerValor(true)));
});

test("datas e periodos", () => {
    assert.equal(dataValida("2028-02-29"), true);
    assert.equal(dataValida("2026-02-29"), false);
    assert.deepEqual(validarPeriodo({ mes: "2", ano: "2028" }).periodo,
        { mes: 2, ano: 2028, inicio: "2028-02-01", fim: "2028-02-29" });
    assert.equal(validarPeriodo({}).periodo, null);
    assert.equal(validarPeriodo({}, { obrigatorio: true }).erros.length, 2);
    assert.equal(validarPeriodo({ mes: "13", ano: "2026" }).erros.length, 1);
});

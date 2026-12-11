// Testes de ponta a ponta da API com o emulador do Firestore e um Gemini simulado.
// Rode antes: npm run emulador   (e defina FIRESTORE_EMULATOR_HOST=127.0.0.1:8085)
const test = require("node:test");
const assert = require("node:assert");

const emulador = process.env.FIRESTORE_EMULATOR_HOST;
process.env.GOOGLE_CLOUD_PROJECT = "demo-financas";
process.env.FIRESTORE_COLECAO = "movimentacoes_teste";
process.env.GEMINI_API_KEY = ""; // o teste do erro 503 precisa do Gemini sem chave (o dotenv nao sobrescreve)

const opcoes = { skip: emulador ? false : "defina FIRESTORE_EMULATOR_HOST (npm run emulador)" };

const { criarApp } = require("../src/app");
const repositorio = require("../src/firestore");
const { hoje } = require("../src/validacao");
const { ErroHttp } = require("../src/erros");

// Gemini simulado: registra o que recebeu e devolve respostas fixas
const chamadasGemini = [];
const gemini = {
    gerarConteudo: async (prompt) => { chamadasGemini.push(prompt); return "Educação financeira é planejar o uso do dinheiro."; },
    gerarJson: async (prompt) => {
        chamadasGemini.push(prompt);
        if (prompt.includes("<descricao>")) {
            if (prompt.includes("Bom dia")) return { identificado: false };
            if (prompt.includes("limite")) throw Object.assign(new ErroHttp(429, "Limite de uso do Gemini atingido. Tente novamente em instantes."), { retryAfter: 30 });
            return { identificado: true, tipo: "DESPESA", valor: 120, categoria: "ALIMENTACAO", descricao: "Pagamento em pizzaria" };
        }
        return { analise: "Moradia concentra a maior parte das despesas.", recomendacoes: ["Defina um teto para lazer.", "Reserve 10% da renda."] };
    },
};

let servidor;
let url;

async function chamar(metodo, caminho, corpo, cabecalhos = {}) {
    const resp = await fetch(url + caminho, {
        method: metodo,
        headers: corpo !== undefined ? { "Content-Type": "application/json", ...cabecalhos } : cabecalhos,
        body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    });
    const texto = await resp.text();
    return { status: resp.status, corpo: texto ? JSON.parse(texto) : null };
}

async function limparColecao() {
    await fetch(`http://${emulador}/emulator/v1/projects/demo-financas/databases/(default)/documents`, { method: "DELETE" });
}

test.before(async () => {
    if (!emulador) return;
    await limparColecao();
    await new Promise((r) => { servidor = criarApp({ gemini }).listen(0, r); });
    url = `http://localhost:${servidor.address().port}`;
});

test.after(async () => {
    if (!emulador) return;
    servidor.close();
    await repositorio.fechar();
});

test("CRUD de movimentacoes no Firestore", opcoes, async () => {
    const nova = { descricao: "Aluguel de dezembro", tipo: "DESPESA", valor: 1500, categoria: "MORADIA", data: "2026-12-05" };
    const criada = await chamar("POST", "/api/movimentacoes", nova);
    assert.equal(criada.status, 201);
    assert.match(criada.corpo.id, /^[A-Za-z0-9]{20}$/);
    assert.deepEqual({ ...criada.corpo, id: undefined, criadoEm: undefined, atualizadoEm: undefined },
        { ...nova, id: undefined, criadoEm: undefined, atualizadoEm: undefined });

    const id = criada.corpo.id;
    assert.equal((await chamar("GET", `/api/movimentacoes/${id}`)).corpo.descricao, "Aluguel de dezembro");

    const alterada = await chamar("PUT", `/api/movimentacoes/${id}`, { ...nova, valor: "1.650,00" });
    assert.equal(alterada.status, 200);
    assert.equal(alterada.corpo.valor, 1650);
    assert.equal(alterada.corpo.criadoEm, criada.corpo.criadoEm);
    assert.equal((await chamar("GET", `/api/movimentacoes/${id}`)).corpo.valor, 1650);

    assert.equal((await chamar("DELETE", `/api/movimentacoes/${id}`)).status, 204);
    assert.equal((await chamar("GET", `/api/movimentacoes/${id}`)).status, 404);
    assert.equal((await chamar("DELETE", `/api/movimentacoes/${id}`)).status, 404);
    assert.equal((await chamar("PUT", `/api/movimentacoes/${id}`, nova)).status, 404);
});

test("validacoes e erros", opcoes, async () => {
    const r = await chamar("POST", "/api/movimentacoes", { descricao: "", tipo: "X", valor: "abc", categoria: "Y", data: "31/12/2026" });
    assert.equal(r.status, 400);
    assert.equal(r.corpo.detalhes.length, 5);
    assert.equal((await chamar("POST", "/api/movimentacoes", "{quebrado")).status, 400);
    assert.equal((await chamar("POST", "/api/movimentacoes")).status, 400);
    assert.equal((await chamar("GET", "/api/movimentacoes/..")).status, 404);
    assert.equal((await chamar("GET", "/api/movimentacoes?tipo=GASTO")).status, 400);
    assert.equal((await chamar("GET", "/api/financeiro/saldo?mes=13&ano=2026")).status, 400);
    assert.equal((await chamar("GET", "/api/nao-existe")).status, 404);

    // sem data: usa a data de hoje
    const semData = await chamar("POST", "/api/movimentacoes", { descricao: "Cafe", tipo: "DESPESA", valor: 7.5, categoria: "ALIMENTACAO" });
    assert.equal(semData.corpo.data, hoje());
    await chamar("DELETE", `/api/movimentacoes/${semData.corpo.id}`);
});

test("consultas financeiras e filtros", opcoes, async () => {
    const movs = [
        { descricao: "Salario", tipo: "RECEITA", valor: 5000, categoria: "SALARIO", data: "2026-12-01" },
        { descricao: "Aluguel", tipo: "DESPESA", valor: 1500, categoria: "MORADIA", data: "2026-12-05" },
        { descricao: "Mercado", tipo: "DESPESA", valor: 450.35, categoria: "ALIMENTACAO", data: "2026-12-08" },
        { descricao: "Pizzaria", tipo: "DESPESA", valor: 120, categoria: "ALIMENTACAO", data: "2026-12-10" },
        { descricao: "Cinema", tipo: "DESPESA", valor: 60, categoria: "LAZER", data: "2026-12-31" },
        { descricao: "Freela de novembro", tipo: "RECEITA", valor: 800, categoria: "OUTROS", data: "2026-11-30" },
        { descricao: "Uber", tipo: "DESPESA", valor: 35.9, categoria: "TRANSPORTE", data: "2026-11-15" },
    ];
    for (const m of movs) assert.equal((await chamar("POST", "/api/movimentacoes", m)).status, 201);

    const todas = (await chamar("GET", "/api/movimentacoes")).corpo;
    assert.equal(todas.length, 7);
    assert.deepEqual(todas.map((m) => m.data), [...todas.map((m) => m.data)].sort().reverse());

    const dezembro = (await chamar("GET", "/api/movimentacoes?mes=12&ano=2026")).corpo;
    assert.equal(dezembro.length, 5);
    const alimentacao = (await chamar("GET", "/api/movimentacoes?mes=12&ano=2026&categoria=alimentação&tipo=despesa")).corpo;
    assert.deepEqual(alimentacao.map((m) => m.descricao).sort(), ["Mercado", "Pizzaria"]);

    assert.deepEqual((await chamar("GET", "/api/financeiro/saldo")).corpo, { saldo: 3633.75 });
    assert.deepEqual((await chamar("GET", "/api/financeiro/saldo?mes=12&ano=2026")).corpo,
        { periodo: { mes: 12, ano: 2026 }, saldo: 2869.65 });
    assert.deepEqual((await chamar("GET", "/api/financeiro/resumo?mes=12&ano=2026")).corpo,
        { periodo: { mes: 12, ano: 2026 }, quantidade: 5, totalReceitas: 5000, totalDespesas: 2130.35, saldo: 2869.65 });
    const cat = (await chamar("GET", "/api/financeiro/categorias?mes=12&ano=2026")).corpo;
    assert.equal(cat.totalDespesas, 2130.35);
    assert.deepEqual(cat.categorias.map((c) => [c.categoria, c.total]),
        [["MORADIA", 1500], ["ALIMENTACAO", 570.35], ["LAZER", 60]]);
});

test("IA: classificar (com e sem cadastro)", opcoes, async () => {
    const r = await chamar("POST", "/api/ia/classificar", { descricao: "Paguei 120 reais em uma pizzaria" });
    assert.equal(r.status, 200);
    assert.deepEqual(r.corpo, { descricao: "Pagamento em pizzaria", tipo: "DESPESA", valor: 120,
        categoria: "ALIMENTACAO", data: hoje() });
    assert.match(chamadasGemini.at(-1), /Paguei 120 reais em uma pizzaria/);

    const cadastrada = await chamar("POST", "/api/ia/classificar", { descricao: "Paguei 120 reais em uma pizzaria", cadastrar: true });
    assert.equal(cadastrada.status, 201);
    assert.equal((await chamar("GET", `/api/movimentacoes/${cadastrada.corpo.id}`)).corpo.categoria, "ALIMENTACAO");
    await chamar("DELETE", `/api/movimentacoes/${cadastrada.corpo.id}`);

    assert.equal((await chamar("POST", "/api/ia/classificar", { descricao: "Bom dia" })).status, 422);
    const limite = await fetch(`${url}/api/ia/classificar`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ descricao: "teste de limite" }) });
    assert.equal(limite.status, 429);
    assert.equal(limite.headers.get("retry-after"), "30");
    assert.equal((await chamar("POST", "/api/ia/classificar", {})).status, 400);
});

test("IA: analisar envia ao Gemini so os dados calculados do periodo", opcoes, async () => {
    const r = await chamar("GET", "/api/ia/analisar?mes=12&ano=2026");
    assert.equal(r.status, 200);
    assert.equal(r.corpo.analise, "Moradia concentra a maior parte das despesas.");
    assert.equal(r.corpo.recomendacoes.length, 2);
    assert.equal(r.corpo.resumo.saldo, 2869.65);
    assert.equal(r.corpo.resumo.maioresDespesas[0].descricao, "Aluguel");

    const prompt = chamadasGemini.at(-1);
    assert.match(prompt, /"totalDespesas": 2130.35/);
    assert.match(prompt, /Não recalcule/);
    assert.doesNotMatch(prompt, /Freela de novembro|Uber/); // so dezembro

    const antes = chamadasGemini.length;
    const vazio = await chamar("GET", "/api/ia/analisar?mes=1&ano=2027");
    assert.equal(vazio.status, 200);
    assert.equal(vazio.corpo.resumo.quantidade, 0);
    assert.equal(chamadasGemini.length, antes); // sem dados, nao chama o Gemini

    assert.equal((await chamar("GET", "/api/ia/analisar")).status, 400);
    assert.equal((await chamar("GET", "/api/ia/teste")).corpo.resposta, "Educação financeira é planejar o uso do dinheiro.");
});

test("sem GEMINI_API_KEY as rotas de IA respondem 503", opcoes, async () => {
    const app = criarApp(); // gemini real, sem chave
    const s = await new Promise((r) => { const x = app.listen(0, () => r(x)); });
    try {
        const resp = await fetch(`http://localhost:${s.address().port}/api/ia/classificar`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ descricao: "Paguei 10 reais" }),
        });
        assert.equal(resp.status, 503);
    } finally {
        s.close();
    }
});

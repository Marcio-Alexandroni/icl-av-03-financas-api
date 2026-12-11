// API REST de receitas e despesas pessoais (Express)
const express = require("express");
const config = require("./config");
const { ErroHttp } = require("./erros");
const { validarMovimentacao, validarPeriodo, normalizarCodigo, hoje, TIPOS, CATEGORIAS } = require("./validacao");
const financeiro = require("./financeiro");
const ia = require("./ia");

/**
 * Cria o app. As dependencias podem ser trocadas nos testes:
 * repositorio (Firestore) e gemini (Google Gemini).
 */
function criarApp({ repositorio = require("./firestore"), gemini = require("./gemini") } = {}) {
    const app = express();
    app.disable("x-powered-by");
    app.use(express.json({ limit: "100kb" }));

    const dataHoje = () => hoje(config.fuso);

    function periodoDaConsulta(query, opcoes) {
        const { periodo, erros } = validarPeriodo(query, opcoes);
        if (erros.length) throw new ErroHttp(400, "Periodo invalido", erros);
        return periodo;
    }

    async function movimentacoesDoPeriodo(periodo) {
        return repositorio.listar(periodo ? { inicio: periodo.inicio, fim: periodo.fim } : {});
    }

    async function buscarOu404(id) {
        const mov = await repositorio.buscar(id);
        if (!mov) throw new ErroHttp(404, "Movimentacao nao encontrada");
        return mov;
    }

    function dadosValidos(corpo, opcoes) {
        const { dados, erros } = validarMovimentacao(corpo, opcoes);
        if (erros.length) throw new ErroHttp(400, "Dados invalidos", erros);
        return dados;
    }

    app.get("/", (req, res) => {
        res.json({ servico: "API de receitas e despesas pessoais", status: "ok", documentacao: "README.md" });
    });

    // ---------- 3.1 Gerenciamento de movimentacoes ----------
    app.post("/api/movimentacoes", async (req, res) => {
        const dados = dadosValidos(req.body, { dataPadrao: dataHoje() });
        res.status(201).json(await repositorio.criar(dados));
    });

    // filtros opcionais: ?mes=12&ano=2026, ?tipo=DESPESA, ?categoria=ALIMENTACAO
    app.get("/api/movimentacoes", async (req, res) => {
        const periodo = periodoDaConsulta(req.query);
        const erros = [];
        const tipo = req.query.tipo ? normalizarCodigo(req.query.tipo) : null;
        const categoria = req.query.categoria ? normalizarCodigo(req.query.categoria) : null;
        if (tipo && !TIPOS.includes(tipo)) erros.push(`tipo: use ${TIPOS.join(" ou ")}`);
        if (categoria && !CATEGORIAS.includes(categoria)) erros.push(`categoria: use ${CATEGORIAS.join(", ")}`);
        if (erros.length) throw new ErroHttp(400, "Filtro invalido", erros);

        const lista = (await movimentacoesDoPeriodo(periodo))
            .filter((m) => (!tipo || m.tipo === tipo) && (!categoria || m.categoria === categoria));
        res.json(lista);
    });

    app.get("/api/movimentacoes/:id", async (req, res) => {
        res.json(await buscarOu404(req.params.id));
    });

    app.put("/api/movimentacoes/:id", async (req, res) => {
        const dados = dadosValidos(req.body);
        const atualizada = await repositorio.atualizar(req.params.id, dados);
        if (!atualizada) throw new ErroHttp(404, "Movimentacao nao encontrada");
        res.json(atualizada);
    });

    app.delete("/api/movimentacoes/:id", async (req, res) => {
        if (!(await repositorio.excluir(req.params.id))) throw new ErroHttp(404, "Movimentacao nao encontrada");
        res.status(204).end();
    });

    // ---------- 3.2 Consultas financeiras (opcional: ?mes=12&ano=2026) ----------
    const comPeriodo = (periodo, corpo) => (periodo ? { periodo: { mes: periodo.mes, ano: periodo.ano }, ...corpo } : corpo);

    app.get("/api/financeiro/saldo", async (req, res) => {
        const periodo = periodoDaConsulta(req.query);
        const { saldo } = financeiro.resumir(await movimentacoesDoPeriodo(periodo));
        res.json(comPeriodo(periodo, { saldo }));
    });

    app.get("/api/financeiro/resumo", async (req, res) => {
        const periodo = periodoDaConsulta(req.query);
        res.json(comPeriodo(periodo, financeiro.resumir(await movimentacoesDoPeriodo(periodo))));
    });

    app.get("/api/financeiro/categorias", async (req, res) => {
        const periodo = periodoDaConsulta(req.query);
        const movs = await movimentacoesDoPeriodo(periodo);
        const { totalDespesas } = financeiro.resumir(movs);
        res.json(comPeriodo(periodo, { totalDespesas, categorias: financeiro.agruparPorCategoria(movs, "DESPESA") }));
    });

    // ---------- 3.3 Inteligencia artificial (Gemini) ----------
    app.get("/api/ia/teste", async (req, res) => {
        const resposta = await gemini.gerarConteudo("Explique em poucas palavras o que é educação financeira.");
        res.json({ resposta });
    });

    // { "descricao": "Paguei 120 reais em uma pizzaria" } (+ "cadastrar": true para ja gravar no Firestore)
    app.post("/api/ia/classificar", async (req, res) => {
        const descricao = typeof req.body?.descricao === "string" ? req.body.descricao.trim() : "";
        if (!descricao || descricao.length > 500) {
            throw new ErroHttp(400, "Dados invalidos", ["descricao: obrigatoria, ate 500 caracteres"]);
        }
        const classificada = await ia.classificar(descricao, { gemini, dataHoje: dataHoje() });
        if (req.body.cadastrar === true) return res.status(201).json(await repositorio.criar(classificada));
        res.json(classificada);
    });

    app.get("/api/ia/analisar", async (req, res) => {
        const periodo = periodoDaConsulta(req.query, { obrigatorio: true });
        const consolidado = financeiro.consolidar(await movimentacoesDoPeriodo(periodo));
        const resposta = { periodo: { mes: periodo.mes, ano: periodo.ano }, resumo: consolidado };

        if (!consolidado.quantidade) {
            // nada para analisar: nao chama o Gemini
            return res.json({
                ...resposta,
                analise: `Nao ha movimentacoes cadastradas em ${String(periodo.mes).padStart(2, "0")}/${periodo.ano}.`,
                recomendacoes: ["Cadastre suas receitas e despesas do periodo para receber uma analise."],
            });
        }
        res.json({ ...resposta, ...(await ia.analisar(periodo, consolidado, { gemini })) });
    });

    // ---------- erros ----------
    app.use((req, res) => res.status(404).json({ erro: "Rota nao encontrada" }));

    // eslint-disable-next-line no-unused-vars
    app.use((erro, req, res, next) => {
        if (erro instanceof ErroHttp) {
            if (erro.retryAfter) res.set("Retry-After", String(erro.retryAfter));
            return res.status(erro.status).json({ erro: erro.message, ...(erro.detalhes ? { detalhes: erro.detalhes } : {}) });
        }
        if (erro.type === "entity.parse.failed") return res.status(400).json({ erro: "JSON invalido no corpo da requisicao" });
        if (erro.type === "entity.too.large") return res.status(413).json({ erro: "Corpo da requisicao muito grande" });
        console.error("Erro inesperado:", erro);
        res.status(500).json({ erro: "Erro interno ao processar a requisicao" });
    });

    return app;
}

module.exports = { criarApp };

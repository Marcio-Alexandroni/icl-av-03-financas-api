// Ponto de entrada (local e Cloud Run): o Cloud Run informa a porta na variavel PORT
const config = require("./config");
const { criarApp } = require("./app");

const servidor = criarApp().listen(config.porta, () => {
    console.log(`API de financas rodando na porta ${config.porta}`);
    if (!config.gemini.apiKey) console.warn("Atencao: GEMINI_API_KEY nao definida (rotas /api/ia respondem 503)");
});

// o Cloud Run envia SIGTERM antes de encerrar a instancia
process.on("SIGTERM", () => servidor.close(() => process.exit(0)));

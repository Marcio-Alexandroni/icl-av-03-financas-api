// Configuracoes lidas das variaveis de ambiente (localmente, do arquivo .env)
require("dotenv").config({ quiet: true });

const config = {
    porta: Number(process.env.PORT) || 8080,
    fuso: process.env.FUSO_HORARIO || "America/Sao_Paulo",
    firestore: {
        projectId: process.env.GOOGLE_CLOUD_PROJECT || undefined,
        databaseId: process.env.FIRESTORE_DATABASE || "(default)",
        colecao: process.env.FIRESTORE_COLECAO || "movimentacoes",
    },
    gemini: {
        apiKey: process.env.GEMINI_API_KEY,
        modelo: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
        baseUrl: process.env.GEMINI_BASE_URL || undefined, // so para testes automatizados
        // limite de uso atingido (429): espera ate este tempo (s) e tenta de novo uma vez
        esperaMaxima: Number(process.env.GEMINI_ESPERA_MAXIMA ?? 20),
    },
};

module.exports = config;

# API de Receitas e Despesas Pessoais — AV-ICL-03 (Google Cloud)

API REST para registrar e consultar receitas e despesas, com **inteligência artificial (Google Gemini)** para:
- interpretar frases como *"Paguei R$ 150,00 em um restaurante ontem"*;
- analisar os gastos de um mês.

| Tecnologia | Uso |
|---|---|
| **Node.js 22 + Express 5** | backend e endpoints REST |
| **Google Cloud Run** | publicação da API (contêiner) |
| **Firebase Firestore** | armazenamento das movimentações |
| **Google Gemini** (`@google/genai`) | classificação e análise financeira |
| **Secret Manager** | guarda a chave do Gemini no Cloud Run |

## Arquitetura

```mermaid
flowchart LR
    C[Postman / Insomnia] -->|HTTPS| R[Cloud Run<br/>API Node.js]
    R -->|movimentações| F[(Firestore)]
    R -->|prompt + dados calculados| G[Gemini]
    S[Secret Manager<br/>GEMINI_API_KEY] -.-> R
```

**Regra principal:** os cálculos (saldo, totais, categorias, percentuais) são feitos **pelo backend**, somando em centavos para evitar erros de arredondamento. O Gemini só **interpreta** esses números e escreve a análise. O prompt manda não recalcular nem inventar valores, e a resposta do Gemini é **validada** antes de ser usada.

## Endpoints

Base local: `http://localhost:8080`. No Cloud Run, use a URL pública do serviço.
A coleção pronta para o Postman está em [`docs/postman_collection.json`](docs/postman_collection.json): importe o arquivo e ajuste a variável `baseUrl`.

### Movimentações

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/movimentacoes` | Cadastrar (se a `data` não vier, usa a data de hoje) |
| GET | `/api/movimentacoes` | Consultar. Filtros opcionais: `?mes=12&ano=2026`, `?tipo=DESPESA`, `?categoria=ALIMENTACAO` |
| GET | `/api/movimentacoes/:id` | Consultar uma |
| PUT | `/api/movimentacoes/:id` | Atualizar (envie todos os campos) |
| DELETE | `/api/movimentacoes/:id` | Excluir (responde 204) |

Exemplo de cadastro:
```json
{ "descricao": "Restaurante", "tipo": "DESPESA", "valor": 150.00, "categoria": "ALIMENTACAO", "data": "2026-12-10" }
```
Resposta (201):
```json
{ "id": "OBiX6cNPI6EyCARxhKNs", "descricao": "Restaurante", "tipo": "DESPESA", "valor": 150, "categoria": "ALIMENTACAO",
  "data": "2026-12-10", "criadoEm": "2026-12-11T21:51:05.756Z", "atualizadoEm": "2026-12-11T21:51:05.756Z" }
```

**Regras de validação:**
- `tipo`: `RECEITA` ou `DESPESA`.
- `categoria`: `ALIMENTACAO`, `TRANSPORTE`, `MORADIA`, `SAUDE`, `EDUCACAO`, `LAZER`, `SALARIO`, `INVESTIMENTOS` ou `OUTROS`. Maiúsculas, minúsculas e acentos são aceitos (`alimentação` vira `ALIMENTACAO`).
- `valor`: maior que zero. Aceita `150`, `150.5`, `"150,50"` e `"1.234,56"`.
- `data`: `AAAA-MM-DD`.

Dados inválidos recebem **400** com a lista de erros em `detalhes`.

### Consultas financeiras (todas aceitam `?mes=12&ano=2026`)

| Rota | Resposta (exemplo real) |
|---|---|
| GET `/api/financeiro/saldo` | `{ "saldo": 4850 }` |
| GET `/api/financeiro/resumo?mes=12&ano=2026` | `{ "periodo": {"mes":12,"ano":2026}, "quantidade": 2, "totalReceitas": 5000, "totalDespesas": 150, "saldo": 4850 }` |
| GET `/api/financeiro/categorias` | `{ "totalDespesas": 150, "categorias": [{ "categoria": "ALIMENTACAO", "total": 150, "quantidade": 1, "percentual": 100 }] }` |

### Inteligência artificial (Gemini)

| Rota | Descrição |
|---|---|
| GET `/api/ia/teste` | Teste da integração (Etapa 5 do enunciado) |
| POST `/api/ia/classificar` | Interpreta uma descrição em linguagem natural. Não grava nada, a menos que o corpo tenha `"cadastrar": true` |
| GET `/api/ia/analisar?mes=12&ano=2026` | Busca o mês no Firestore, calcula os totais e pede ao Gemini a análise e as recomendações |

**Classificar:**
```json
POST /api/ia/classificar
{ "descricao": "Paguei 120 reais em uma pizzaria" }
```
```json
{ "descricao": "Pagamento em pizzaria", "tipo": "DESPESA", "valor": 120, "categoria": "ALIMENTACAO", "data": "2026-12-11" }
```
- O prompt informa a data de hoje (fuso de São Paulo), para o Gemini entender "ontem", "hoje" etc.
- A resposta é pedida em JSON com schema (*saída estruturada*). Se o modelo não aceitar o schema, a API repete o pedido só com o prompt.
- A resposta passa pela mesma validação do cadastro. Tipo, valor ou categoria inválidos geram **502**. Uma frase que não é movimentação financeira (ex.: "Bom dia") gera **422**.

**Analisar:** a resposta traz o `resumo` calculado pelo backend e, depois, a `analise` e as `recomendacoes` do Gemini.
```json
{
  "periodo": { "mes": 12, "ano": 2026 },
  "resumo": { "quantidade": 5, "totalReceitas": 5000, "totalDespesas": 2130.35, "saldo": 2869.65,
              "percentualDespesasSobreReceitas": 42.61,
              "despesasPorCategoria": [{ "categoria": "MORADIA", "total": 1500, "quantidade": 1, "percentual": 70.41 }, "..."],
              "maioresDespesas": [{ "descricao": "Aluguel", "valor": 1500, "categoria": "MORADIA", "data": "2026-12-05" }, "..."] },
  "analise": "(texto gerado pelo Gemini a partir desses números)",
  "recomendacoes": ["(sugestões geradas pelo Gemini)", "..."]
}
```
Se o mês não tiver movimentações, a API responde sem chamar o Gemini.

**Erros das rotas de IA:**
| Código | Quando acontece |
|---|---|
| 503 | Falta a `GEMINI_API_KEY` |
| 502 | O Gemini falhou ou respondeu algo inválido |

## Estrutura

```
├── src/
│   ├── server.js       inicia a API (porta da variável PORT, padrão 8080)
│   ├── app.js          rotas REST e tratamento de erros
│   ├── firestore.js    acesso ao Firestore (coleção "movimentacoes")
│   ├── gemini.js       integração com o Gemini (SDK @google/genai)
│   ├── ia.js           prompts, schemas e validação das respostas da IA
│   ├── financeiro.js   cálculos: saldo, resumo, categorias
│   ├── validacao.js    validação das movimentações e do período
│   └── config.js       variáveis de ambiente (.env)
├── test/               testes automatizados (node --test)
├── docs/postman_collection.json
├── Dockerfile          imagem para o Cloud Run
├── deploy.sh           publicação no Cloud Run (Firestore, Secret Manager e permissões)
└── .env.example        modelo de configuração
```

## Executar localmente

Requer **Node.js 22 ou superior**.

```bash
npm install
```
```bash
cp .env.example .env
```

Preencha o `.env`:
- **`GEMINI_API_KEY`:** crie a chave em https://aistudio.google.com/apikey.
- **`GEMINI_MODEL`:** um modelo disponível na sua conta (lista em https://aistudio.google.com/docs/models). O padrão é `gemini-3.5-flash-lite`.
- **Firestore:** escolha uma das opções abaixo.

**Firestore real.** Entre com a sua conta e preencha `GOOGLE_CLOUD_PROJECT` e `FIRESTORE_DATABASE` no `.env`:
```bash
gcloud auth application-default login
```

**Emulador local** (precisa do `gcloud` e do Java 11+). Em um terminal separado:
```bash
npm run emulador
```
E no `.env`, descomente `FIRESTORE_EMULATOR_HOST=127.0.0.1:8085`.

Depois, inicie a API:
```bash
npm start
```

## Testes

```bash
npm test
```

| Teste | O que verifica |
|---|---|
| `validacao` / `financeiro` | Regras dos campos, datas, valores em reais e cálculos (ex.: 0,10 + 0,20 sem erro de arredondamento) |
| `ia` | Validação das respostas do Gemini: JSON com Markdown, categoria inválida, "não é movimentação", data |
| `gemini` | O SDK oficial apontado para um servidor HTTP local que imita a API do Gemini: modelo, chave, saída estruturada, nova tentativa sem schema e falha de rede |
| `api` | Todas as rotas contra o **emulador do Firestore** (com o Gemini simulado). Só roda com `FIRESTORE_EMULATOR_HOST` definido |

Para rodar todos os testes, inclusive os da API:
```bash
npm run emulador
```
Em outro terminal:
```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npm test
```

## Publicar no Google Cloud Run

O `deploy.sh` faz tudo, seguindo os passos vistos em aula. Rode no **Cloud Shell** ou com o `gcloud` logado:

```bash
gcloud config set project SEU_PROJETO
```
```bash
./deploy.sh
```

O script:
1. Habilita as APIs do Cloud Run, Cloud Build, Artifact Registry, Firestore e Secret Manager.
2. Cria o banco do Firestore (`(default)`, em `southamerica-east1`), se ainda não existir.
3. Pede a chave do Gemini, sem mostrar na tela, e a guarda no **Secret Manager** (segredo `gemini-api-key`).
4. Cria a conta de serviço `financas-api-sa` só com as permissões necessárias:
   - `roles/datastore.user`, para acessar o Firestore;
   - `roles/secretmanager.secretAccessor`, apenas no segredo do Gemini.
5. Cria o repositório de imagens e gera a imagem com `gcloud builds submit`.
6. Publica com `gcloud run deploy`. A chave entra via `--set-secrets GEMINI_API_KEY=gemini-api-key:latest`, nunca em texto.
7. Mostra a URL pública.

Variáveis opcionais do script: `REGIAO`, `SERVICO`, `FIRESTORE_DATABASE` (para usar um banco com nome, como `app-pedido-$USER` da aula) e `GEMINI_MODEL`.
Exemplo:
```bash
FIRESTORE_DATABASE=financas-$USER ./deploy.sh
```

Para testar a versão publicada, troque a variável `baseUrl` da coleção do Postman pela URL do Cloud Run.

## O que foi verificado e o que não foi

**Verificado:**
- 25 testes automatizados passando, com o emulador do Firestore;
- a coleção do Postman executada com o `newman`: 15 requisições sem falha;
- a imagem Docker construída e o contêiner atendendo as rotas (rodando sem root e encerrando corretamente);
- cada comando e opção do `gcloud` usados no `deploy.sh` conferidos no Google Cloud SDK 570;
- o fluxo do `deploy.sh` executado com um `gcloud` simulado.

**Não verificado:**
- chamadas ao **Gemini real**: dependem da sua chave. O formato da chamada foi testado contra um servidor que imita a API;
- a publicação no **Cloud Run real**: depende do seu projeto no Google Cloud.

## Segurança

- O `.env` não vai para o Git, e a chave do Gemini no Cloud Run fica no Secret Manager.
- A API roda com uma conta de serviço própria, com permissão mínima, e o contêiner roda sem root.
- O texto do usuário vai ao Gemini delimitado como dado, com a instrução de ignorar ordens contidas nele. A resposta da IA nunca é gravada sem validação.
- Erros internos não expõem detalhes ao cliente; os detalhes ficam só no log.

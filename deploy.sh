#!/usr/bin/env bash
# Publica a API no Google Cloud Run (rode no Cloud Shell ou em um terminal com o gcloud logado).
#   ./deploy.sh
# Variaveis opcionais: PROJECT_ID, REGIAO, SERVICO, FIRESTORE_DATABASE, GEMINI_MODEL, GEMINI_API_KEY
# O script pode ser executado de novo: o que ja existe e reaproveitado.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null)}"
REGIAO="${REGIAO:-southamerica-east1}"
SERVICO="${SERVICO:-financas-api}"
REPOSITORIO="${REPOSITORIO:-cloud-run-source-deploy}"
FIRESTORE_DATABASE="${FIRESTORE_DATABASE:-(default)}"
GEMINI_MODEL="${GEMINI_MODEL:-gemini-3.5-flash-lite}"
SEGREDO="gemini-api-key"
CONTA="${SERVICO}-sa"
CONTA_EMAIL="${CONTA}@${PROJECT_ID}.iam.gserviceaccount.com"
IMAGEM="${REGIAO}-docker.pkg.dev/${PROJECT_ID}/${REPOSITORIO}/${SERVICO}"

if [ -z "$PROJECT_ID" ]; then
    echo "Defina o projeto: gcloud config set project SEU_PROJETO" >&2
    exit 1
fi
echo "Projeto: $PROJECT_ID | Regiao: $REGIAO | Servico: $SERVICO | Firestore: $FIRESTORE_DATABASE"

echo "1/7 Habilitando as APIs..."
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
    firestore.googleapis.com secretmanager.googleapis.com --project "$PROJECT_ID"

echo "2/7 Banco Firestore..."
if ! gcloud firestore databases describe --database="$FIRESTORE_DATABASE" --project "$PROJECT_ID" >/dev/null 2>&1; then
    gcloud firestore databases create --database="$FIRESTORE_DATABASE" --location="$REGIAO" --project "$PROJECT_ID"
fi

echo "3/7 Chave do Gemini no Secret Manager..."
if ! gcloud secrets describe "$SEGREDO" --project "$PROJECT_ID" >/dev/null 2>&1; then
    if [ -z "${GEMINI_API_KEY:-}" ]; then
        read -r -s -p "Cole a chave do Gemini (GEMINI_API_KEY) e tecle Enter: " GEMINI_API_KEY
        echo
    fi
    printf '%s' "$GEMINI_API_KEY" | gcloud secrets create "$SEGREDO" --data-file=- \
        --replication-policy=automatic --project "$PROJECT_ID"
fi

echo "4/7 Conta de servico da API e permissoes (Firestore + segredo)..."
if ! gcloud iam service-accounts describe "$CONTA_EMAIL" --project "$PROJECT_ID" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$CONTA" --display-name "API de financas (Cloud Run)" --project "$PROJECT_ID"
fi
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$CONTA_EMAIL" \
    --role roles/datastore.user --condition None >/dev/null
gcloud secrets add-iam-policy-binding "$SEGREDO" --member "serviceAccount:$CONTA_EMAIL" \
    --role roles/secretmanager.secretAccessor --project "$PROJECT_ID" >/dev/null

echo "5/7 Repositorio de imagens..."
if ! gcloud artifacts repositories describe "$REPOSITORIO" --location "$REGIAO" --project "$PROJECT_ID" >/dev/null 2>&1; then
    gcloud artifacts repositories create "$REPOSITORIO" --repository-format=docker --location="$REGIAO" \
        --description="Repositorio Docker para Cloud Run" --project "$PROJECT_ID"
fi

echo "6/7 Gerando a imagem (Cloud Build)..."
gcloud builds submit --tag "$IMAGEM" --project "$PROJECT_ID"

echo "7/7 Publicando no Cloud Run..."
for tentativa in 1 2 3; do
    # as permissoes novas podem levar alguns segundos para valer
    if gcloud run deploy "$SERVICO" --image "$IMAGEM" --region "$REGIAO" --allow-unauthenticated \
        --service-account "$CONTA_EMAIL" \
        --set-env-vars "GOOGLE_CLOUD_PROJECT=${PROJECT_ID},FIRESTORE_DATABASE=${FIRESTORE_DATABASE},GEMINI_MODEL=${GEMINI_MODEL}" \
        --set-secrets "GEMINI_API_KEY=${SEGREDO}:latest" --project "$PROJECT_ID"; then
        break
    fi
    [ "$tentativa" -eq 3 ] && exit 1
    echo "Tentando de novo em 30 s..."; sleep 30
done

URL=$(gcloud run services describe "$SERVICO" --region "$REGIAO" --project "$PROJECT_ID" --format 'value(status.url)')
echo
echo "Pronto! URL publica: $URL"
echo "Teste: curl $URL/api/financeiro/resumo"

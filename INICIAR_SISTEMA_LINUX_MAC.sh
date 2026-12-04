#!/bin/bash
cd "$(dirname "$0")"

echo "====================================================================="
echo "   SISTEMA POS Y FACTURACIÓN FISCAL VENEZUELA (NODE.JS)"
echo "====================================================================="
echo ""

if ! command -v node &> /dev/null; then
    echo "[ERROR] Node.js no está instalado. Instálalo desde https://nodejs.org/"
    exit 1
fi

if [ ! -d "node_modules" ]; then
    echo "[AVISO] Instalando dependencias con npm install --include=dev..."
    NODE_ENV="" npm install --include=dev --no-audit --no-fund
fi

echo "Iniciando servidor Node.js en http://localhost:3000 ..."
(
  for _ in $(seq 1 60); do
    if curl -fsS "http://127.0.0.1:3000/api/health" >/dev/null 2>&1; then
      (command -v xdg-open >/dev/null && xdg-open http://localhost:3000) || (command -v open >/dev/null && open http://localhost:3000)
      break
    fi
    sleep 0.4
  done
) &

if [ -f "dist/server.cjs" ] && [ -f "dist/index.html" ] && [ -d "dist/assets" ]; then
    NODE_ENV=production node dist/server.cjs
else
    NODE_ENV="" DISABLE_HMR=true npm run dev
fi
